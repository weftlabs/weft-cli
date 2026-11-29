#!/usr/bin/env bash
# scripts/docs-only-scope.sh <ci|e2e> <base-sha>
# Prints docs_only=true|false. Fails (non-zero) if git fails.
#
# ci mode keeps load-bearing markdown non-inert: README.md and docs/contract.md
# are read by tests/docs-contract.test.ts and ship in the npm package; skills/**
# is read by the same test. e2e mode treats them as inert: the staging smoke
# exercises the CLI binary only.
set -euo pipefail
mode="${1:?mode}"
base="${2-}"
case "$mode" in ci | e2e) ;; *)
  echo "mode must be ci or e2e" >&2
  exit 2
  ;;
esac

# Unknown or zero base (new branch push, shallow history): fail open, run everything.
if [ -z "$base" ] || ! git cat-file -e "${base}^{commit}" 2>/dev/null; then
  echo "docs_only=false"
  exit 0
fi

list="$(mktemp)"
trap 'rm -f "$list"' EXIT
# --no-renames: a rename lists the old and the new path. -z: any file name.
git diff --no-renames --name-only -z "$base" HEAD >"$list" # failure exits here

docs_only=true
while IFS= read -r -d '' path; do
  if [ "$mode" = ci ]; then
    case "$path" in
      README.md | docs/contract.md | skills/*)
        docs_only=false
        break
        ;;
    esac
  fi
  case "$path" in
    *.md | docs/* | .opencode/*) ;;
    *)
      docs_only=false
      break
      ;;
  esac
done <"$list"
echo "docs_only=$docs_only"
