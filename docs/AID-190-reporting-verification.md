# AID-190: reporting backend verification

13 December 2026. Jira: [AID-190](https://rawanb248-1795022062951.atlassian.net/browse/AID-190),
under AID-180 / R5. **Ready for review of the verification artifacts; database and
live API acceptance remain NOT EXECUTED. AID-190 is not fully verified.**

The acceptance criteria are persisted 10 assigned / 6 completed / 4 pending,
zero pickups, refreshed totals, ineligible households, role denial, and SQL/API
evidence tied to a revision. No defect in the reporting implementation was
demonstrated by the executed checks. Production code and migrations are unchanged.

## Revision and environment

Integrated revision: `e7e89bd7bac861841f2cb1fd9e33d8a66f215485`.
Branch: `feature/aid-190-reporting-verification`. The initial tree was clean.
An actual `git fetch origin main` succeeded outside the network sandbox after
the sandbox attempt failed to connect to its proxy. Fetched `origin/main`, local
`main`, and HEAD all identify this revision. It includes PRs #33, #37, #36,
#39 and #40. The new files below are uncommitted additions **outside that SHA**.

| Environment fact               | Established result                                                                                                                   |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Host                           | Windows PowerShell; existing installed dependencies                                                                                  |
| Versions                       | Node v24.13.0, npm 11.21.3, Deno 2.9.8                                                                                               |
| Local database tooling         | `psql`, `pg_ctl`, `initdb`, Docker and Supabase CLI unavailable on PATH; no PostgreSQL/Docker service or standard installation found |
| WSL                            | `wsl --list --quiet` reports WSL is not installed                                                                                    |
| Supabase project config        | No checked-in `supabase/config.toml`; no isolated stack provisioned                                                                  |
| Hosted project                 | No authorized test target, applied history, deployed function versions or synthetic staff sessions established in this run           |
| Credentials                    | No environment-file contents, tokens, passwords or service keys printed or attached                                                  |
| Actual PostgreSQL execution    | None; no SQL results or persisted acceptance counts obtained                                                                         |
| Actual Supabase HTTP execution | None; no Supabase Auth, REST, gateway or Edge requests made                                                                          |

The environment question does not authorize hosted writes by default. Existing
deployment claims or local environment-file presence are not authorization.
No hosted migration, function deployment, reset, fixture write, Jira/Notion
update, commit, push or merge was performed.

## Migration ordering and integrated audit

All **17 migration versions are unique**. The latest four are, in order:

```text
20261213000100_beneficiary_lifecycle.sql
20261213000150_round_report.sql
20261213000200_qr_pickup_verification.sql
20261213000300_distribution_lifecycle_items.sql
```

The earlier reporting version collision is already corrected in this checkout.
No migration was renamed or edited. Compatibility with a fresh isolated stack
is supported by source ordering, not an executed migration run. Existing hosted
history remains unknown. Before using any existing project, the owner must
inspect `supabase_migrations.schema_migrations` and the actual report function;
reporting may previously have run under the colliding `00100` version. Do not
replay or repair that history without establishing its state and approval.

Read the eight requested contract/release documents and inspected the report,
stats, pickup/status and distribution handlers/entrypoints, SQL RPCs, lifecycle
operations, grants, existing SQL suites, reporting unit tests, package scripts,
and the SQL Editor runner. Historical "not implemented" passages in earlier
contracts describe their original revisions; current migrations take precedence.

Source findings:

- `distribution_round_report(uuid)` is `STABLE SECURITY DEFINER`, has an empty
  search path, checks authenticated identity and the trusted coordinator profile,
  then validates null input and round existence. Only `authenticated` receives
  EXECUTE; the SQL guard still denies volunteers/no-profile identities.
- One SELECT constructs persisted metadata and calls the STABLE
  `private.round_stats`. That helper counts retained assignments, persisted
  pickups, and active households without pickups. Unique membership and pickup
  constraints prevent join multiplication. No item/review joins or cached
  receipts participate. Metadata and counts use the calling statement snapshot.
- The report and helper perform no business writes or new locks. This is a
  source finding, not an observed two-session snapshot result.
- The Edge client is request-scoped, uses the public key and caller bearer token,
  and verifies Auth then `users.role`. It accepts no actor/role/count fields.
  Authorization precedes query parsing and round lookup after origin/method
  handling. SQL UUID argument casts occur before function entry; application
  authorization-before-input behavior is tested at the Edge handler boundary.
- Only `round: {id,name,distribution_date,status}` and
  `stats: {assigned,completed,pending}` are copied to successes. Safe-integer
  validation and `completed + pending <= assigned` are reused. No personal,
  QR, verifier, credential, raw error or individual pickup fields are forwarded.
- CORS is based on `ALLOWED_ORIGINS`; responses are `no-store`. No limiter is
  configured by the report entrypoint. The optional handler limiter is tested
  without introducing a production limiter. Gateway JWT/CORS configuration
  and deployed function versions cannot be inferred from this source tree.
- R4 locks round, household and assignment, revalidates, and preserves unique
  pickups. AID-211 locks the round before lifecycle changes. These paths are
  reused; no concurrency or pickup implementation is replaced.

## Historical teammate evidence

[Yasmine's merged release record](AID-186-187-qr-pickup-release.md) reports
436/436 database checks across suites 001–012; 790 unit tests in 41 files;
real two-session pickup races with exactly one pickup and no observed deadlocks;
100/100 seeded duplicates detected and zero false positives among 400 distinct
synthetic households. These are **historical documented results**, not newly
executed AID-190 results. They predate AID-211 integration. Suite 012 primarily
tests `distribution_round_stats`, not the dedicated report RPC/Edge endpoint.

[AID-211](AID-211-distribution-lifecycle-verification.md) also records its own
815-test run and unexecuted SQL checks. Neither historical result substitutes
for current database/API evidence. Its earlier warning about the absent runner
fix is resolved in current source: the merged runner clears status audit rows
before fixture household/staff deletion inside the rollback block.

## Newly executed validation

All commands ran from the repository root at the integrated revision plus the
uncommitted verification additions. Tests use synthetic fixtures/mocked
dependencies. No application assertions, timeout configuration or grants were
weakened. Existing unit coverage was reused instead of adding duplicate mocks.

| Command                                                                                                                                                                                                                                                               | Exit                | Actual result / evidence                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------- |
| `git fetch origin main`                                                                                                                                                                                                                                               | 0 on approved retry | Confirms fetched main equals the SHA above; initial network-sandbox attempt exited 1                           |
| `npm run lint`                                                                                                                                                                                                                                                        | 0                   | Existing tree passed; added script also checked separately below                                               |
| `npm run typecheck`                                                                                                                                                                                                                                                   | 0                   | TypeScript passed                                                                                              |
| `npm test -- --maxWorkers=1 --reporter=dot` (sandbox)                                                                                                                                                                                                                 | 1                   | No tests executed; 42 worker errors, `spawn EPERM`                                                             |
| Same serial test command (approved retry)                                                                                                                                                                                                                             | 0                   | **861 passed across 42 files**, including reporting, R4 handler/client and AID-211 regressions; 136.79 seconds |
| `npm run build` (approved worker/network access)                                                                                                                                                                                                                      | 0                   | Compiled, TypeScript passed, **15/15 pages** generated                                                         |
| `deno check --config supabase/functions/deno.json supabase/functions/round-report/index.ts supabase/functions/verify-pickup/index.ts supabase/functions/pickup-status/index.ts supabase/functions/manage-distribution-round/index.ts`                                 | 0                   | Entrypoints and imported shared modules/handlers checked                                                       |
| `deno test --config supabase/functions/deno.json supabase/functions/create-distribution/handler_test.ts supabase/functions/manage-round-assignment/handler_test.ts supabase/functions/manage-distribution-round/handler_test.ts` (approved execution outside sandbox) | 0                   | **6 passed, 0 failed**, native stream-bound and preflight regression tests; not database tests                 |
| `node scripts/sql-editor-tests.mjs --out "$env:TEMP\aid190-db-tests.sql"`                                                                                                                                                                                             | 0                   | Generated bundle including new 014; **generation only**, no SQL execution                                      |
| `node --check scripts/aid190-report-http.mjs`                                                                                                                                                                                                                         | 0                   | Probe syntax checked; no network requests                                                                      |
| `npm run format:check`                                                                                                                                                                                                                                                | 1                   | Existing style debt: **273 files** reported; no unrelated bulk formatting applied                              |

The test and build output were captured in local temporary files. Exact wrappers
used to retain the process exit status:

```powershell
npm test -- --maxWorkers=1 --reporter=dot *> "$env:TEMP\aid190-vitest.log"
$testExit = $LASTEXITCODE
Get-Content "$env:TEMP\aid190-vitest.log" -Tail 12
exit $testExit
# Build used the same pattern with npm run build, aid190-build.log,
# $buildExit, and -Tail 30. format:check used aid190-format.log,
# $formatExit, and -Tail 14. Each wrapper ran in a separate shell invocation.
```

Sanitized excerpts actually observed:

```text
Test Files  42 passed (42)
Tests       861 passed (861)
ok | 6 passed | 0 failed
Generating static pages using 11 workers (15/15)
Migrations: 17; duplicate versions: 0
Code style issues found in 273 files.
```

The unit run emitted existing Vite configuration, React act and synthetic
Auth/Supabase diagnostics; it passed without changing test configuration.
Existing loopback HTTP unit tests also ran with mocked Auth/RPC dependencies;
these do not establish actual Supabase HTTP/backend execution.
These are not new Next.js defects. Targeted formatting/lint and final diff
checks for the additions are recorded in the final checks below.

## Acceptance evidence matrix

Every row refers to the SHA above. `U` = newly executed local mocked unit tests
in the 861-test run; `S` = source inspection; `D` = authored rollback-only SQL
014 plus existing suites, **not executed**; `H` = actual Supabase HTTP,
**not executed**. PASS is limited to its stated verification method.

| Scenario                                             | Expected                                                     | Actual result                                            | Status                              | Method / environment      | Evidence                                                      |
| ---------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------- | ----------------------------------- | ------------------------- | ------------------------------------------------------------- |
| Persisted protected R3/R4 10/6/4                     | Ten retained assignments, six real pickups, four pending     | No DB run; U validates supplied totals only              | NOT EXECUTED                        | D/H unavailable           | 014 main journey; existing 010; U report contract             |
| Zero pickups                                         | 10/0/10; previews write no pickups                           | No DB run                                                | NOT EXECUTED                        | D/H unavailable           | 014 before confirmations                                      |
| Existing empty round                                 | 0/0/0, HTTP 200                                              | U accepts valid response; persistence untested           | NOT EXECUTED                        | D/H unavailable           | 014 empty planned/cancelled; 010                              |
| All completed                                        | 10/10/0                                                      | No DB run                                                | NOT EXECUTED                        | D/H unavailable           | 014 scenario 9; 010                                           |
| Refresh after seventh pickup                         | 10/7/3; seven pickup rows                                    | U makes fresh RPC calls; no real pickup/GET              | NOT EXECUTED                        | D/H unavailable           | 014 scenario 8; U refresh test                                |
| Repeat, failed pickup, lost-response recovery        | No count inflation; unchanged existing pickup identities     | No DB/API run                                            | NOT EXECUTED                        | D/H unavailable           | 014 repeat/status/failure; existing 011/R4 units              |
| A: ordinary eligible baseline                        | 10/6/4                                                       | No DB run                                                | NOT EXECUTED                        | D unavailable             | 014 scenarios 1–9 before changes                              |
| B: uncollected inactive                              | 10/6/3; derived ineligible=1                                 | No DB run                                                | NOT EXECUTED                        | D unavailable             | 014 scenario 2 protected lifecycle                            |
| C: uncollected confirmed duplicate                   | 10/6/3; derived ineligible=1                                 | No DB run                                                | NOT EXECUTED                        | D unavailable             | 014 scenario 3 real duplicate review                          |
| D: previously collected inactive/duplicate           | Completed stays six; exact pickup history preserved          | No DB run                                                | NOT EXECUTED                        | D unavailable             | 014 scenario 4 and pickup-row comparison                      |
| E: active pending duplicate review                   | 10/6/4                                                       | No DB run                                                | NOT EXECUTED                        | D unavailable             | 014 scenario 5                                                |
| F: all four uncollected ineligible                   | 10/6/0; derived ineligible=4                                 | No DB run                                                | NOT EXECUTED                        | D unavailable             | 014 scenario 6                                                |
| G: legitimate inactive restoration                   | 10/6/3 → 10/6/4, same membership                             | No DB run; no duplicate reversal invented                | NOT EXECUTED                        | D unavailable             | 014 scenario 7 protected lifecycle                            |
| Lifecycle reporting                                  | All four stored statuses accessible; counts/history retained | U all statuses pass; SQL unexecuted                      | PASS (unit); NOT EXECUTED (DB/HTTP) | U local / D/H unavailable | report units; 010/013/014                                     |
| Coordinator access                                   | Existing round report allowed                                | U verified Auth/profile/RPC order                        | PASS (unit); NOT EXECUTED (DB/HTTP) | U local / D/H unavailable | U authorization; 010/014                                      |
| Volunteer denial                                     | 403; no lookup or existence disclosure                       | U denies existing, missing and malformed queries         | PASS (unit); NOT EXECUTED (DB/HTTP) | U local / D/H unavailable | U authorization; 014 forged claims                            |
| Guest, invalid/expired token                         | 401; no profile/report lookup                                | U passes; actual gateway unknown                         | PASS (unit); NOT EXECUTED (HTTP)    | U local / H unavailable   | U authorization; HTTP probe                                   |
| No-profile identity                                  | 403 before input/existence                                   | U passes; SQL/HTTP unexecuted                            | PASS (unit); NOT EXECUTED (DB/HTTP) | U local / D/H unavailable | U authorization; 010/014                                      |
| Unknown round                                        | SQL AL404; HTTP 404 ROUND_NOT_FOUND, no totals               | U mapping passes; real round lookup unexecuted           | PASS (unit); NOT EXECUTED (DB/HTTP) | U local / D/H unavailable | U errors; 010/014                                             |
| Read-only history preservation                       | No business/audit record changes from reads or denials       | S finds no writes; no stored comparisons executed        | NOT EXECUTED                        | S only; D unavailable     | 014 full row snapshots; 010/013                               |
| Grants, private helper, direct writes, no escalation | Restrictive grants, no browser mutation path                 | S consistent; SQL security assertions not rerun          | NOT EXECUTED                        | S only; D unavailable     | Existing 001/008/010/011/012/013; new 014 dedicated RPC guard |
| One consistent read snapshot                         | Metadata/totals reflect one snapshot before or after commit  | STABLE single-query design inspected; no two-session run | NOT EXECUTED                        | S only                    | reporting migration + shared helper                           |
| Integrated application regressions                   | Relevant current unit/native/build checks pass               | 861 unit + 6 Deno, lint/typecheck/build pass             | PASS                                | U/native/static local     | command table                                                 |
| Integrated SQL regressions                           | All current suites pass, including AID-211 and 014           | Bundle generated only                                    | NOT EXECUTED                        | D unavailable             | SQL Editor runner                                             |

## Negative handler cases actually executed

Reused [round-report unit tests](../tests/unit/round-report.test.ts) with mocked
Auth/profile/RPC dependencies. These are **unit-level**, not HTTP or live
infrastructure fault injection:

| Cases                                                                                               | Verified handler outcome                                                              |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Missing/empty/malformed/padded/repeated round_id, unknown query, actor/role/count/pagination inputs | 400 INVALID_INPUT after coordinator authorization                                     |
| GET body, Content-Length and Transfer-Encoding framing                                              | 400 INVALID_INPUT before RPC; supplied Request/body fixtures, not a gateway body test |
| Unsupported methods                                                                                 | 405 METHOD_NOT_ALLOWED, Allow header                                                  |
| Disallowed origin; allowed preflight                                                                | 403 without allow-origin; 204 no-body, no dependencies invoked                        |
| Invalid/expired/missing bearer; volunteer/no profile                                                | 401/403; no existence/input disclosure                                                |
| Malformed/mismatched metadata, unsafe/negative/fractional/string/missing/inconsistent totals        | 500 INTERNAL, no partial report                                                       |
| Auth/profile/thrown RPC outage; transient RPC/connection failures                                   | 503 SERVICE_UNAVAILABLE with safe messages                                            |
| RPC auth rejection; AL400/403/404; unexpected SQL error                                             | 401/400/403/404/500 respectively; raw diagnostics withheld                            |
| Optional configured limiter rejection                                                               | 429 RATE_LIMITED with integer Retry-After; no limiter added to entrypoint             |
| Extra sensitive backend fields                                                                      | Exact allowlisted projection; sensitive fields removed                                |

No newly executed Supabase HTTP request/response or SQL output exists to attach. The
following runbook provides reproducible future verification, **not observed
results**. A failed gateway response may use a different envelope and omit the
application's no-store/CORS headers; record that separately from handler defects.

## Database execution handoff

Use an owner-approved disposable Supabase stack containing synthetic data only.
Provision it outside this task if tooling is absent. Apply the complete ordered
17-file chain with the normal Supabase migration runner, not partial snippets;
record the actual applied history and revision. Do not initialize/reset a shared
or hosted project from these instructions.

```powershell
# Only after provisioning and verifying the isolated local stack:
supabase migration list --local
supabase test db

# Alternative, using the merged runner and the isolated project's SQL Editor:
node scripts/sql-editor-tests.mjs --out "$env:TEMP\aid190-db-tests.sql"
# Execute the generated file there and save the final summary AND failures.
# A saved/generated file alone is not an executed test result.
```

The [new suite 014](../supabase/tests/014_reporting_workflow.test.sql) uses nine
independent ten-household scenarios and one empty round. It creates nine planned
assignments, activates through AID-211, assigns the tenth while active, calls R4
check then explicit confirmation six times, and invokes the dedicated report as
`authenticated` with the synthetic coordinator identity. Privileged writes run
as `service_role` with fixture staff actors, matching the SQL boundary; this does
not test Auth or the Edge gateway. It never directly inserts a pickup.

It asserts exact pickup counts, current metadata, an independent persisted-row
count oracle, refresh/repeat/reconciliation/failure behavior, independent A–G
semantics through supported lifecycle/review operations, protected round closure,
forged metadata denial, and exact assignment/pickup/business/audit preservation.
All test fixtures and effects roll back. Run the complete applicable suites
001–014, including both separately named 010 suites: test-suite prefixes are
not migration versions. The current runner discovers filenames automatically.

Use existing suites for grants/escalation/direct-write denial rather than
duplicating Yasmine's matrix. Existing AID-211/assignment concurrency runners
remain opt-in and retain fixtures; do not run them against shared data. No
checked-in standalone AID-205 concurrency runner was found; obtain Yasmine's
original harness if a relevant R4 race regression appears.

For a focused snapshot check on an isolated DB with two sessions: retain a
synthetic active 10/6/4 fixture, start a REPEATABLE READ coordinator read
transaction in session A, read the dedicated report; in B confirm household 7
through `verify_pickup` and commit; A's second report must remain 10/6/4 with
unchanged metadata. Commit A and read again: 10/7/3. Also exercise a READ
COMMITTED report around B's commit; each individual report must be internally
consistent. Record isolation, commit order, actual reports and base-row counts.
This plan has not run; no new locks or SQL redesign are justified.

## Actual HTTP execution handoff

The [HTTP probe](../scripts/aid190-report-http.mjs) uses Node's fetch against
actual endpoints, with no mocks, no service key and **no fixture writes**. It
refuses to start without an isolated-target marker, exact expected host,
synthetic fixture configuration and required role sessions. It disables
redirects, uses request timeouts, returns nonzero on failed checks, and outputs
only sanitized status/header/envelope classifications and approved report counts.
It does not print raw responses, tokens, QR values or household information.

After the environment owner confirms authorization, migration history, deployed
versions and ALLOWED_ORIGINS/gateway settings, create separate synthetic HTTP
fixtures through existing protected operations. SQL suite 014 rolls back and
does **not** leave fixtures or usable Auth sessions for HTTP tests. Use an owner
approved fixture manifest for cleanup; preserve evidence first, then dispose of
the isolated environment normally. Never change the SQL test's rollback to
commit just to obtain hosted fixtures.

Set the following environment variables privately (not checked into files or
pasted into evidence):

```text
AID190_HTTP_TARGET=isolated-synthetic-only
AID190_SUPABASE_URL=<approved project URL ending in />
AID190_EXPECTED_HOST=<exact approved host[:port]>
AID190_PUBLIC_KEY=<public project key>
AID190_COORDINATOR_TOKEN=<synthetic coordinator session>
AID190_VOLUNTEER_TOKEN=<synthetic volunteer session>
AID190_NO_PROFILE_TOKEN=<synthetic authenticated identity without users row>
AID190_EXPIRED_TOKEN=<actually expired synthetic staff session>
AID190_ALLOWED_ORIGIN=<configured application origin>
AID190_REPORT_FIXTURES=<JSON object below, with actual isolated fixture IDs>
```

Each fixture must be named with prefix `AID190 Synthetic`. Example configuration
shape only; replace the placeholders and statuses with actual persisted values:

```json
{
  "normal": { "id": "<uuid>", "status": "active", "stats": [10, 6, 4] },
  "zero": { "id": "<uuid>", "status": "active", "stats": [10, 0, 10] },
  "empty": { "id": "<uuid>", "status": "planned", "stats": [0, 0, 0] },
  "allCompleted": { "id": "<uuid>", "status": "completed", "stats": [10, 10, 0] },
  "ineligible": { "id": "<uuid>", "status": "cancelled", "stats": [10, 6, 3] }
}
```

```powershell
node scripts/aid190-report-http.mjs > "$env:TEMP\aid190-http-evidence.jsonl"
# Retain the command's exit code and sanitized output, including failures.
```

The probe covers five persisted report shapes, repeated reads, unknown round,
malformed/unsupported input including client actor/role/counts, coordinator,
volunteer, guest, no-profile, invalid and expired sessions, unsupported methods,
allowed preflight and rejected origin. For gateway authentication failures it
records `gateway-or-other` rather than printing the raw body; strict application
envelope/header checks still fail. Review the recorded status and gateway layer
separately; do not change assertions to claim application success.

The probe does not mutate a fixture or automate a pickup refresh. Separately
capture the real protected HTTP journey with the same session/round:

1. API-05 create planned round with nine synthetic IDs; record actual round ID.
2. API-07 transition to active; API-08 assign the tenth synthetic ID.
3. GET report: expected 10/0/10. For six cards, POST verify-pickup with
   `confirm:false`, then explicit `confirm:true`; save only redacted outcomes.
4. GET report: expected 10/6/4; compare with actual SQL assignment/pickup rows.
5. Check and explicitly confirm seventh; GET report: expected 10/7/3.
6. POST pickup-status for that card to simulate lost-response recovery. Perform
   one deliberately explicit repeat confirmation: expected 409 ALREADY_COLLECTED,
   seven stored pickups and unchanged report. No automatic confirmation retry.
7. Try an invalid/ineligible card; repeated GETs and failed writes must preserve
   the seven pickup rows and original IDs/verifiers/timestamps.

Request shapes are already defined in [AID-188](AID-188-reporting-contract.md),
[QR contract](qr-pickup-contract.md), [distribution writes](distribution-write-security.md)
and [AID-211](AID-211-distribution-lifecycle-verification.md). JSON GET bodies
cannot be sent through Fetch; test framing at an isolated HTTP/gateway client if
needed. Safely injected malformed results and dependency failures remain unit
evidence; do not take a hosted dependency down for this check.

## Changes, readiness and suggested PR

| Added file                                       | Rationale                                                                                                                                       |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `supabase/tests/014_reporting_workflow.test.sql` | Covers the protected integrated R3/R4/R5 journey missing from the direct-pickup report fixtures; independent eligibility and history assertions |
| `scripts/aid190-report-http.mjs`                 | Reproducible guarded actual-endpoint read probes with sanitized evidence and no new dependencies                                                |
| `docs/AID-190-reporting-verification.md`         | Revision, audit, honest evidence matrix, commands, limitations and execution handoff                                                            |

No demonstrated product bug was found or fixed. The new SQL suite is authored
coverage awaiting execution, not a passing regression result. No backend,
frontend, wire contract, RLS, privilege or migration changes are needed based on
the executed evidence.

Aya can prepare and independently review AID-196 using these artifacts. **The
AID-190 gate for full live AID-196 acceptance is not cleared.** First obtain
approved isolated SQL and actual HTTP evidence on this revision plus the reviewed
verification additions; resolve any failures and attach exact tested commit and
working-tree state. Record migrations and deployed function versions, independent
review and any outstanding API/count-label agreements without inventing approval.

Suggested commit: `test(AID-190): add integrated reporting verification and handoff`

Suggested PR title: `AID-190: verify reporting contract and prepare integrated SQL/API checks`

Suggested PR description:

> Existing report SQL fixtures insert pickups directly, leaving the protected
> R3/R4/R5 journey without focused reporting coverage. Add rollback-only SQL
> through real create/assign/transition/pickup/report RPCs, independent eligibility
> cases and full history comparisons. Add guarded actual-HTTP read probes and a
> revision-specific evidence matrix without changing production behavior.
>
> Validation: 861 unit tests, six native Deno tests, lint, TypeScript, Deno checks
> and production build pass. Repository-wide formatting reports 273 existing
> files. SQL/database, concurrency and actual Supabase HTTP execution remain
> unverified because an authorized isolated environment was unavailable. This
> PR is ready for artifact review, not AID-190 completion or AID-196 live sign-off.

## Final checks on additions

| Command                                                                                                                     | Result                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `npx --no-install prettier --write docs/AID-190-reporting-verification.md scripts/aid190-report-http.mjs`                   | Formatted only the additions                                                                |
| `npx --no-install prettier --check docs/AID-190-reporting-verification.md scripts/aid190-report-http.mjs`                   | Exit 0; both matched files formatted                                                        |
| `npx --no-install eslint scripts/aid190-report-http.mjs`                                                                    | Exit 0; new probe linted                                                                    |
| `node --check scripts/aid190-report-http.mjs`                                                                               | Exit 0                                                                                      |
| `Remove-Item Env:AID190_HTTP_TARGET -ErrorAction SilentlyContinue; node scripts/aid190-report-http.mjs; exit $LASTEXITCODE` | Exit 1 as intended; sanitized configuration guard, no requests or acceptance result         |
| `node scripts/sql-editor-tests.mjs --out "$env:TEMP\aid190-db-tests.sql"`                                                   | Exit 0; regenerated after final SQL additions, includes 014; no SQL execution               |
| `git diff --check`                                                                                                          | Exit 0                                                                                      |
| `git -c core.autocrlf=false diff --no-index --check -- /dev/null <added-file>` for each of the three files                  | No whitespace diagnostics; exit 1 denotes added content                                     |
| `git status --short --branch`                                                                                               | Feature branch above; exactly the three listed untracked additions, no tracked-file changes |

SHA-256 of the two executable verification artifacts (outside the base revision):

```text
scripts/aid190-report-http.mjs
7B27B2B6F5C7E8ECC88CCEC4DD342836A3E62BC83BB82CD02F62D8402BC52D20
supabase/tests/014_reporting_workflow.test.sql
117BE2370D6FF149623E570C6C322489EAB63280B76C7E5FB0CE3D6C18DED942
```
