import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./docs-only-scope.sh", import.meta.url));

// A git hook (for example pre-push) exports GIT_DIR and friends. Drop them so
// each temp repo is the repo git sees.
const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
);

function git(cwd, ...args) {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: cleanEnv,
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function write(cwd, path, text = "x\n") {
  mkdirSync(dirname(join(cwd, path)), { recursive: true });
  writeFileSync(join(cwd, path), text);
}

// A repo with one base commit. `change` edits the tree; the result is committed.
function repo(t, change) {
  const cwd = mkdtempSync(join(tmpdir(), "docs-only-scope-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  git(cwd, "init", "-q");
  git(cwd, "config", "user.email", "test@example.invalid");
  git(cwd, "config", "user.name", "test");
  git(cwd, "config", "commit.gpgsign", "false");
  write(cwd, "src/a.ts", "export const a = 1;\n");
  write(cwd, "README.md");
  git(cwd, "add", "-A");
  git(cwd, "commit", "-q", "-m", "base");
  const base = git(cwd, "rev-parse", "HEAD");
  change(cwd);
  git(cwd, "add", "-A");
  git(cwd, "commit", "-q", "--allow-empty", "-m", "change");
  return { cwd, base };
}

function run(cwd, mode, base, env = cleanEnv) {
  return spawnSync("bash", [script, mode, base], {
    cwd,
    encoding: "utf8",
    env,
  });
}

function scope(t, mode, change) {
  const { cwd, base } = repo(t, change);
  const result = run(cwd, mode, base);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

for (const mode of ["ci", "e2e"]) {
  test(`${mode}: docs-only diff is inert`, (t) => {
    const out = scope(t, mode, (cwd) => {
      write(cwd, "docs/guide.txt");
      write(cwd, "notes/x.md");
      write(cwd, ".opencode/agent.json");
    });
    assert.equal(out, "docs_only=true");
  });

  test(`${mode}: code file runs everything`, (t) => {
    assert.equal(
      scope(t, mode, (cwd) => write(cwd, "src/b.ts")),
      "docs_only=false",
    );
  });

  test(`${mode}: mixed docs and code runs everything`, (t) => {
    const out = scope(t, mode, (cwd) => {
      write(cwd, "docs/guide.md");
      write(cwd, "src/b.ts");
    });
    assert.equal(out, "docs_only=false");
  });

  test(`${mode}: renaming code into docs runs everything`, (t) => {
    const out = scope(t, mode, (cwd) => {
      mkdirSync(join(cwd, "docs"), { recursive: true });
      renameSync(join(cwd, "src/a.ts"), join(cwd, "docs/a.md"));
    });
    assert.equal(out, "docs_only=false");
  });

  test(`${mode}: docs names with a newline or non-ASCII stay inert`, (t) => {
    const out = scope(t, mode, (cwd) => {
      write(cwd, "notes/line\nbreak.md");
      write(cwd, "docs/café.txt");
    });
    assert.equal(out, "docs_only=true");
  });

  test(`${mode}: empty diff stays inert`, (t) => {
    assert.equal(
      scope(t, mode, () => {}),
      "docs_only=true",
    );
  });
}

test("ci: README.md runs everything, e2e: README.md is inert", (t) => {
  const change = (cwd) => write(cwd, "README.md", "changed\n");
  assert.equal(scope(t, "ci", change), "docs_only=false");
  assert.equal(scope(t, "e2e", change), "docs_only=true");
});

test("ci: docs/contract.md runs everything", (t) => {
  assert.equal(
    scope(t, "ci", (cwd) => write(cwd, "docs/contract.md")),
    "docs_only=false",
  );
});

test("ci: skills/weft/SKILL.md runs everything", (t) => {
  assert.equal(
    scope(t, "ci", (cwd) => write(cwd, "skills/weft/SKILL.md")),
    "docs_only=false",
  );
});

test("bad mode exits 2", (t) => {
  const { cwd, base } = repo(t, () => {});
  const result = run(cwd, "docs", base);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, "");
});

test("missing or empty mode exits 2", (t) => {
  const { cwd } = repo(t, () => {});
  for (const args of [[], [""]]) {
    const result = spawnSync("bash", [script, ...args], {
      cwd,
      encoding: "utf8",
      env: cleanEnv,
    });
    assert.equal(result.status, 2, `args ${JSON.stringify(args)}`);
    assert.equal(result.stdout, "");
  }
});

test("unknown base fails open: run everything", (t) => {
  const { cwd } = repo(t, (dir) => write(dir, "docs/a.md"));
  for (const base of ["", "0".repeat(40), "f".repeat(40)]) {
    const result = run(cwd, "ci", base);
    assert.equal(result.status, 0, `base ${JSON.stringify(base)}`);
    assert.equal(result.stdout.trim(), "docs_only=false");
  }
});

test("git diff failure after cat-file succeeds fails the step", (t) => {
  const { cwd, base } = repo(t, (dir) => write(dir, "docs/a.md"));
  const realGit = spawnSync("bash", ["-c", "command -v git"], {
    encoding: "utf8",
    env: cleanEnv,
  }).stdout.trim();
  const bin = mkdtempSync(join(tmpdir(), "docs-only-scope-bin-"));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  const wrapper = join(bin, "git");
  writeFileSync(
    wrapper,
    `#!/usr/bin/env bash\nif [ "$1" = diff ]; then exit 1; fi\nexec ${JSON.stringify(realGit)} "$@"\n`,
  );
  chmodSync(wrapper, 0o755);
  const result = run(cwd, "ci", base, {
    ...cleanEnv,
    PATH: `${bin}:${cleanEnv.PATH}`,
  });
  assert.notEqual(result.status, 0);
  assert.doesNotMatch(result.stdout, /docs_only=true/);
});
