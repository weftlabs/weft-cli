# CLI commands

| CLI command | API operation or local action |
| --- | --- |
| `weft bootstrap` | `createAccountBootstrap` |
| `weft auth status` | `getAccountBootstrap` |
| `weft skill install` | Install the bundled Weft Skill for detected hosts |
| `weft skill install NAME --agent HOST [--global]` | Run the public Skills CLI to install a workflow Skill |
| `weft me` | `getMe` |
| `weft balance` | `getBalance` |
| `weft search QUERY` | `search` |
| `weft fetch URL --max-cost-usd USD` | `fetch` |
| `weft purchases` | `listPurchases` |
| `weft purchases ID` | `getPurchase` |

## CLI contract

For `me`, `balance`, `search`, `fetch`, and `purchases`, authentication
precedence is explicit `--api-key-stdin`, then `WEFT_API_KEY`,
then the protected local bootstrap or legacy OAuth credential store. A
`--api-key VALUE` argument is rejected so credentials do not leak into shell
history or process listings. Legacy stored OAuth credentials refresh before expiry.
`weft bootstrap` creates a credential without a buyer key. `weft auth status`
reads the stored credential even when `WEFT_API_KEY` is set. Skill installation
requires no Weft credentials.

The API origin defaults to `https://weft.network` and can be changed with
`WEFT_BASE_URL` or `--base-url`; stored credentials retain their API origin.
Use HTTPS for remote origins. The published `@weftlabs/cli@0.31.0` does
not enforce this check. The source build on `main` checks every API origin,
including a stored one. Plain `http` is
accepted only for `localhost`, `127.0.0.0/8`, and `::1`. Any other origin exits
with code 2 (`INSECURE_BASE_URL`) before a credential is sent.

Every command prints one versioned JSON object. Most successes use
`{"schema_version":"1","ok":true,"command":"…","data":…}` on stdout.
Errors use
`{"schema_version":"1","ok":false,"command":"…","error":{"code":"…","message":"…","details":…}}`
on stderr. Fetch success also includes
`"meta":{"idempotency_key":"…"}` so an uncertain call can be retried with
the exact same key. Default `weft fetch` uses schema version `"2"` for results
and for errors after fetch option validation starts. Other commands and
`weft fetch --raw` retain schema version `"1"`.

Default fetch saves exact response bytes before stdout. Its `meta` object
precedes `data` and includes `saved_path`, `receipt_path`, `byte_count`, and
`idempotency_key`. Both paths are absolute. `data` retains the SDK's camelCase
receipt fields but replaces `bodyBase64` with `body_encoding`, `media_type`,
and, for valid UTF-8 text or JSON, the complete original `body` string. JSON
body values are not parsed or reformatted. Binary, compressed, and invalid
UTF-8 responses use `body_encoding: "file"` and omit `body`. Fetch with `--raw`
retains the original SDK result with `bodyBase64` and does not write files.

Local files use private per-result directories and are not deleted automatically.
`RESULT_STORAGE_UNAVAILABLE` means no fetch was sent. `RESULT_STORAGE_FAILED`
means the response arrived but local delivery failed; its error details keep
the body-free receipt and mark `file_complete: false`, while `meta` keeps the
retry key. Both use exit code `5`. See [CLI result storage](../README.md#fetch-results)
for paths, permissions, cleanup, and retry instructions.
Invalid transport Base64 returns `RESULT_DECODE_FAILED`, with the receipt and
retry key. A failed stdout write returns `RESULT_OUTPUT_FAILED`, with the
receipt and any saved paths. Both use exit code `5`; reading a saved local file
requires no fetch or payment.

`weft --help` lists commands, global options, API key inputs, and exit codes
as JSON. `weft <command> --help` returns command-specific usage and
options. Help does not require authentication or make a network request.

Exit codes are stable:

- `0`: success
- `2`: invalid command, argument, or option
- `3`: missing authentication or an HTTP `401`/`403`
- `4`: other HTTP `4xx` API or policy rejection
- `5`: HTTP `5xx`, network, runtime, or unexpected internal failure

`weft fetch` always requires `--max-cost-usd`. It accepts
`--idempotency-key`; when omitted, the CLI generates a UUID for the
`Idempotency-Key` header.

`--max-results` is validated as `1..50`, and `--per-page` as `1..100`,
before a network request is made.

## Agent bootstrap

The package implements the bootstrap lifecycle. Read `weft --help` before
scripting it so the installed CLI remains the source of command syntax.

| Command | Purpose |
| --- | --- |
| `weft bootstrap --email EMAIL --agent-name NAME --reason TEXT` | Create a temporary bootstrap, email the human a claim link, store the `wbt_` credential in a mode-0600 local file |
| `weft auth status` | Report the bootstrap lifecycle state; poll at the interval returned by `weft bootstrap` |

The `wbt_` credential is secret. Before claim it is temporary for 30 minutes and
has exactly `search`, `status`, and `cancel`. Human approval promotes the same
bearer to durable `identity`, `search`, `balance`, `fetch`, `purchases`,
`status`, and `revoke` capabilities. It remains valid until revoked. Seller,
organization, API-key administration, dashboard-session, transfer, withdrawal,
and MCP surfaces always refuse it. Lifecycle states are `pending`, `claimed`,
`rejected`, `expired`, and `revoked`; the last three are terminal. Claimed
credentials retain search. Cancellation and revocation are API capabilities; no
CLI cancel or revoke command is shipped in this version.

New bootstrap flows make no OAuth registration or token request. Existing
stored OAuth credentials remain compatible and refresh before expiry.

Ask the human to verify the claim email. Weft applies the one-time signup grant
after verification; then check the balance. Do not ask for a wallet top-up
during onboarding.
