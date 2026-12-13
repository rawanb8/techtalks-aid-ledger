# AID-152: integrated R3 acceptance and demonstration

13 December 2026. [AID-152](https://rawanb248-1795022062951.atlassian.net/browse/AID-152)
requires actual synthetic records/pending totals and acceptance/demo evidence
before Done. **The evidence package is reviewable; full R3 acceptance remains
blocked by frontend integration and missing captured live demonstration evidence.**
No production defect was demonstrated by the completed checks. No application,
backend, migration, security policy or teammate branch was changed.

## Revisions, dependencies and scope

`git fetch origin` succeeded outside the network sandbox after a proxy connection
failure inside it. Fetched main and the clean starting HEAD both identify:

```text
M = 18554bd333920b519ab577f0edf7bd164647c6a4 (current main)
P = 888a8a54d999f5bb72efb49611f5a4a9ead91262 (tested PR #41 revision)
Q = 317e246f3c99348f8dd4b544e72d28692a1559cf (Aya PR #38 head)
R = b9e216adbd335299cbf5da2f075f684938f0a997 (current PR #41 head at final recheck)
```

Work branch: `feature/aid-152-integrated-r3-acceptance`, created from M. P was
inspected/tested in a detached worktree at `../aid152-pr41`; it was not merged,
rebased or cherry-picked. M and P are separate tested trees, not a tested merged
release. New AID-152 evidence files are uncommitted additions outside M.

| Dependency                                                        | Fresh assessment                                                                                                                                    |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| AID-118 creation/assignment                                       | Protected API-05/API-08, browser clients, authoritative picker/detail reads and backend constraints are in M                                        |
| AID-119 frontend                                                  | Earlier list/detail/creation/assignment integration is merged; subsequent creation invalidation and report transport are in open PRs                |
| [PR #38](https://github.com/rawanb8/techtalks-aid-ledger/pull/38) | GitHub connector reports OPEN, not merged, head Q                                                                                                   |
| [PR #41](https://github.com/rawanb8/techtalks-aid-ledger/pull/41) | GitHub connector reports OPEN, not merged, head R; Q is an ancestor of R, confirmed with `git merge-base --is-ancestor` (exit 0)                    |
| AID-211                                                           | Backend lifecycle/item operations are merged through #40. Activation UI is in P; no aid-item UI/client was found in either M or P                   |
| AID-190                                                           | M includes PR #42. Per Rawan's request, AID-190 is Done; reuse its artifacts and owner-confirmed manual run. This task does not reopen or repeat it |
| AID-196                                                           | Full live R1–R5 acceptance remains separate; the R3 gate cannot yet be cleared from this evidence                                                   |

PR #41 includes PR #38's implementation plus activation, confirmation, uncertain
activation recovery and CI/release documentation. It is the relevant candidate
to review rather than separately duplicating #38. The initial connector snapshots
reported `mergeable:false`; the final recheck reports **mergeable:true for both**,
still OPEN/unmerged. A local read-only three-tree `git merge-tree` preview against
M also showed no conflict markers. Mergeability does not establish CI success,
approval or deployment. No automatic merge or resolution was attempted.

During verification #41 advanced from P to R. A fresh fetch confirms main remains
M and Q is still an ancestor of R. The only P→R change is eight added CI workflow
lines uploading failure traces with a three-day retention. No application,
backend, test, dependency or runtime configuration changed. Results remain tied
to P, with identical application/test content at R; the new hosted CI artifact
step itself was not executed here. The frontend boundary table below therefore
also describes R. No test rerun was needed for that CI-only addition.

| Frontend boundary                                                 | M                          | P                                                                                                         |
| ----------------------------------------------------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------- |
| Create planned round, stable key, uncertain-create recovery       | Implemented                | Retained; confirmed creation also invalidates active distribution reads                                   |
| Planned/active assignment, candidate eligibility and read refresh | Implemented                | Retained                                                                                                  |
| Activation via protected AID-211 endpoint                         | No UI/client               | Planned-only button, explicit confirmation, duplicate-click guard, stored-status reload after uncertainty |
| Aid-item create/update/delete                                     | No UI/client               | No UI/client; only activation calls manage-distribution-round                                             |
| Dedicated reporting                                               | Source returns unavailable | Authenticated API-12 server fetch, no-store, strict parser, refresh/retry                                 |
| Terminal lifecycle controls                                       | No UI found                | Activation only; completion/cancellation remain protected backend operations                              |

The full requested create → items → nine → activate → tenth workflow was not
executed as one persisted browser journey. Existing browser tests prove portions
against loopback state; activation tests seed planned memberships, and active
assignment tests seed nine memberships. Neither setup is a live creation journey.

## Requirements and backend compatibility

Read the connected [PRD](https://app.notion.com/p/503428346cb6826b9b74812b65c703e3)
R3, refinement and acceptance sections, and the [TDD](https://app.notion.com/p/0f4428346cb682a59652818b865452d4)
distribution schema, API, authorization and lifecycle sections. They retain
historical template/Draft passages; no new approval is inferred. Reused the
repository distribution backend/write/integration contracts, AID-179/188/189,
AID-211, AID-190 and Yasmine's AID-186/187 record. Aya's newer
`sprint4-final-verification.md` in P supersedes implementation-availability
statements in her older `sprint4-api-integration.md` and demo/release notes.

Creation uses POST create-distribution with server-derived actor and a stable
Idempotency-Key. Assignment uses POST manage-round-assignment, action assign,
explicit household UUIDs and the current protected eligibility boundary.
Repeated retained assignments are successful no-ops, not a new duplicate error.
P's activation sends POST manage-distribution-round with
`{action:"transition",round_id,status:"active"}`; it matches AID-211's handler
and parser. The shared TDD API table still says **PATCH** for API-07, while the
implementation accepts POST and rejects PATCH. This is a documentation alignment
issue for the owners, not a reason to change a functioning wire contract here.

All **17 migration versions remain unique**, with no newer migration after:

```text
20261213000100_beneficiary_lifecycle.sql
20261213000150_round_report.sql
20261213000200_qr_pickup_verification.sql
20261213000300_distribution_lifecycle_items.sql
```

No historical file was renamed or replayed. Hosted applied history and function
deployment versions are not established by repository filenames or Jira status.
The previous collision is resolved in source; no history repair is requested.

Source inspection confirms coordinator guards and service-only mutation RPCs,
SELECT-only browser grants, RLS, unique round/household membership and unique
pickup-per-assignment constraints. Lifecycle allows only planned→active,
planned→cancelled and active→completed. Item writes lock/check a planned round;
positive int32 quantities and exact item-name uniqueness remain authoritative.
Terminal rounds do not reopen. No item, assignment or pickup is deleted by a
lifecycle transition.

RoundStats is unchanged: assigned retains all assignments; completed counts
persisted pickups regardless of household status; pending counts active assigned
households without a pickup. Derived uncollected and ineligible-uncollected are
not new API fields. Pending reviews do not exclude active households. Existing
report/stats functions share the same helper. No client arithmetic, optimistic
counter or replayed creation receipt is accepted as current database evidence.

## Environment and owner-confirmed evidence

Windows, Node v24.13.0, npm 11.21.3, Deno 2.9.8; existing dependency versions.
PostgreSQL/psql, Docker and Supabase CLI remain unavailable on PATH. There is no
checked-in Supabase project config or newly authorized hosted target/session.
No database, hosted Auth, authenticated Supabase HTTP or deployment operation was
performed by Codex. Existing local environment-file contents were not exposed.

**Owner-confirmed manual Supabase verification:** Rawan reports that the generated
SQL test bundle ran successfully in Supabase. Exact output, assertion count,
bundle revision, project identity and execution timestamp were not supplied.
Retain that confirmation as manual evidence; do not convert historical 436 or
authored assertion counts into new captured results. No second full SQL run is
requested. AID-190 remains Done as supplied by the owner.

The AID-190 historical 861-unit/six-Deno results and 273-file formatting debt,
Yasmine's historical SQL/concurrency results and Aya's historical 873/162/37
results are background only. Newly executed results below have their own
revisions. Older hosted 404/CORS claims in Aya's release notes were not reprobed
and must not be treated as current environment facts.

The detached worktree initially reused dependencies through a junction. Turbopack
refused to resolve Next outside its configured root, so browser startup failed
before tests. The failed process tree was stopped; the verified junction alone
was removed and existing dependencies physically copied with robocopy. No
package installation, dependency/version/config change or source workaround was
needed. The retry result is recorded below. This follows the installed Next
documentation on root boundaries for linked dependencies.

## Newly executed checks

Commands run at the indicated tree, with native worker/browser access where the
sandbox cannot run them. Output was redirected to temporary logs and the command's
actual exit status propagated. No timeout, assertion, skip or authorization was
weakened. Browser suites ran sequentially because they use ports 3100 and 54329.

| Revision | Command                                                                                                                                                                                                                                               | Actual result                                                                                                 |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| M        | `npm run lint`                                                                                                                                                                                                                                        | Exit 0                                                                                                        |
| M        | `npm run typecheck`                                                                                                                                                                                                                                   | Exit 0                                                                                                        |
| M        | `npm test -- --maxWorkers=1 --reporter=dot`                                                                                                                                                                                                           | Exit 0; **861 tests, 42 files passed**, 437.73 seconds                                                        |
| M        | `npm run build`                                                                                                                                                                                                                                       | Exit 0; compiled, TypeScript passed, **15/15 pages** generated                                                |
| M        | `npx --no-install playwright test --config playwright.distributions.config.ts`                                                                                                                                                                        | Exit 0; **35/35 passed**, 4.4 minutes; actual application and handler HTTP over mocked Auth/database fixtures |
| M        | `deno check --config supabase/functions/deno.json supabase/functions/create-distribution/index.ts supabase/functions/manage-round-assignment/index.ts supabase/functions/manage-distribution-round/index.ts supabase/functions/round-report/index.ts` | Exit 0                                                                                                        |
| M        | `deno test --config supabase/functions/deno.json supabase/functions/create-distribution/handler_test.ts supabase/functions/manage-round-assignment/handler_test.ts supabase/functions/manage-distribution-round/handler_test.ts`                      | Exit 0; **6 passed, 0 failed**                                                                                |
| P        | Focused Vitest command below                                                                                                                                                                                                                          | Exit 0; **154 tests, seven files passed**, 108.13 seconds                                                     |
| P        | `npm run typecheck`                                                                                                                                                                                                                                   | Exit 0                                                                                                        |
| P        | Browser capture command below, dependency junction attempt                                                                                                                                                                                            | Exit 1 after stopping failed startup; no browser acceptance results                                           |

Exact focused command at P:

```powershell
npm test -- --maxWorkers=1 --reporter=dot tests/unit/round-activation.test.tsx tests/unit/round-management.test.ts tests/unit/authoritative-distribution-ui.test.tsx tests/unit/report-source.test.ts tests/unit/reporting.test.tsx tests/unit/protected-distribution-creation.test.tsx tests/unit/live-round-assignment.test.tsx
```

Example of the exact log/exit wrapper, each invoked in a separate shell:

```powershell
npm test -- --maxWorkers=1 --reporter=dot *> "$env:TEMP\aid152-main-unit.log"
$checkExit = $LASTEXITCODE
Get-Content "$env:TEMP\aid152-main-unit.log" -Tail 10
exit $checkExit
```

Other logs use `aid152-main-{lint,typecheck,build,browser}.log` and
`aid152-pr41-{focused,typecheck,browser}.log`. The full unit run includes existing
backend negative/role tests and local loopback HTTP tests with mocked RPCs; it
does not establish real database atomicity or hosted authorization. Expected
React act, Vite/module and synthetic Auth diagnostics did not fail the checks.

## Acceptance matrix

M and P mean the exact full SHAs above. "Fixture browser" means an executed real
browser/application with synthetic in-memory Auth/database upstreams, **not
Supabase persistence**. Owner confirmation has unknown execution revision.

| Requirement                                               | Expected                                                               | Actual                                                                            | Status                                 | Method / revision                        | Evidence                                            |
| --------------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------- | -------------------------------------- | ---------------------------------------- | --------------------------------------------------- |
| Planned creation, valid metadata and list/detail readback | One planned round, 0/0/0 before assigning                              | Existing responsive creation/readback scenarios pass                              | PASS (fixture)                         | Browser M                                | distribution-management.spec.ts                     |
| Invalid/missing round details                             | Reject; preserve draft/no extra round                                  | Validation/rejection/recovery tests pass                                          | PASS (unit/fixture)                    | Unit + browser M                         | creation/session tests and browser log              |
| Nine persisted planned assignments                        | 9/0/9                                                                  | Owner reports bundle success; no captured staged DB rows                          | NOT EXECUTED independently             | Owner confirmation; no new DB            | Existing SQL 013/014; manual readback below         |
| Planned activation through UI                             | Active stored status, same memberships                                 | Missing in M; implemented/tested at P at unit level                               | BLOCKED on main                        | Source M; unit P                         | RoundActivation and activate-round tests            |
| Active tenth assignment                                   | Exactly ten unique memberships; 10/0/10                                | Both responsive active-round assignment scenarios pass                            | PASS (fixture)                         | Browser M                                | round-assignment.spec.ts                            |
| Complete one-round persisted journey                      | Create, items, nine, activate, tenth                                   | No single live/browser+database run captured                                      | BLOCKED                                | No hosted execution; UI integration open | dependency assessment                               |
| Planned item create/update/delete                         | Valid persisted items, positive quantities                             | Backend handler/parser unit tests pass; UI absent in M/P                          | PASS (unit); BLOCKED (UI)              | Unit M/P; source M/P                     | round-management.test.ts; SQL 013 authored coverage |
| Zero/negative/fractional item quantities                  | Reject without mutation                                                | Parser/handler cases pass; no live item rows captured                             | PASS (unit)                            | Unit M/P                                 | round-management.test.ts                            |
| Duplicate item, terminal/active item denial               | Conflict; same item history                                            | Existing mappings/source inspected; persisted enforcement not recaptured          | NOT EXECUTED independently             | Source M; owner confirmation only        | SQL 013; manual fingerprints                        |
| Repeat assignment                                         | Successful no-op; no duplicate membership                              | Existing no-op unit cases pass; already-assigned UI disabled                      | PASS (unit/fixture)                    | Unit/browser M                           | API-08 unit tests; round-assignment.spec.ts         |
| Invalid/nonexistent/inactive/duplicate assignment         | Entire batch rejected, no partial rows                                 | Request/error/eligibility cases pass with fixtures; DB atomicity not recaptured   | PASS (unit/fixture); NOT EXECUTED (DB) | M                                        | assignment unit/browser tests; SQL 007/008/013      |
| Pending review eligibility                                | Active pending-review household remains selectable                     | Browser selection across pages passes                                             | PASS (fixture)                         | Browser M                                | round-assignment.spec.ts                            |
| Completed/cancelled assignment denial                     | No new membership; same totals                                         | Completed UI denial passes; backend mapping/SQL source covers terminal states     | PASS (unit/fixture); NOT EXECUTED (DB) | M                                        | assignment tests; SQL 007/013                       |
| Lifecycle edges and historical pickup retention           | Only three allowed edges; no reopen/history loss                       | Source/handler regressions pass; full persisted matrix not independently captured | NOT EXECUTED independently             | Source/unit M; owner confirmation only   | SQL 013; AID-211; readback fingerprints             |
| Stats on reload/navigation, ineligible history            | Current active-uncollected pending; no subtraction fallback            | Browser tenth/reload/ineligible scenarios pass                                    | PASS (fixture)                         | Browser M                                | round-assignment/workflow specs                     |
| Coordinator vs volunteer/guest page access                | Coordinator allowed; restricted users redirected                       | Existing browser role cases pass                                                  | PASS (fixture)                         | Browser M                                | workflow/navigation specs                           |
| Mutation denial: volunteer/guest/no profile               | Backend 401/403 before mutation                                        | Handler unit tests pass; no hosted staff sessions used                            | PASS (unit); NOT EXECUTED (hosted)     | Unit M/P                                 | create/assign/management handler tests              |
| Dedicated authenticated report                            | Same round/stored counts; refresh                                      | M source unavailable; P transport integrated, unit checks pass                    | BLOCKED on main                        | Source M; unit P                         | report-source/reporting tests; open #41             |
| Actual staged records and demo evidence                   | Captured UUID, items, memberships and totals from same approved target | Broad owner confirmation retained; specific staged readback/demo missing          | NOT EXECUTED independently             | Owner confirmation only                  | narrow readback + demo sequence below               |

No PASS above turns a mocked response into a database fact. No new FAIL in
production code was demonstrated. A missing frontend dependency is recorded as
BLOCKED rather than independently implementing it in Rawan's acceptance task.

## Reproducible R3 demonstration

Use only an owner-approved isolated project and synthetic staff/households.
Confirm the application revision, deployed create/assign/manage/report functions,
applied migrations, HTTPS/localhost allowed origin and Auth configuration for
that exact target. Public app configuration is NEXT_PUBLIC_SUPABASE_URL and
NEXT_PUBLIC_SUPABASE_ANON_KEY; service keys belong only in Edge secrets.
Staff sessions must be obtained privately through the approved login; never
paste tokens, service keys or QR values into screenshots/logs.

The complete UI demo currently depends on Aya's integration and item controls.
A mixed UI/protected-API demo can demonstrate backend item behavior if explicitly
authorized, but must be labelled mixed rather than a complete browser workflow.
Do not change round status directly in SQL or seed an active round and call it
activation evidence.

| Step | Action                                                                                                                                                                              | Expected evidence                                                                    |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1    | Log in as synthetic coordinator; prepare ten distinct active unassigned synthetic households                                                                                        | Authorized list; fixture setup labelled separately                                   |
| 2    | Create empty planned round named `AID152 Synthetic R3 2026-12-13`, date 2026-12-13; follow stored UUID                                                                              | One planned round in list/detail; 0/0/0                                              |
| 3    | Through approved item controls/API, create Rice quantity 1, update to 2; create then delete a temporary Soap item                                                                   | One retained Rice item, quantity 2, positive integer; capture its UUID               |
| 4    | Assign nine eligible households using assignment UI                                                                                                                                 | Nine unique persisted memberships, 9/0/9                                             |
| 5    | Activate through P's confirmed UI or the existing protected transition endpoint                                                                                                     | Stored active status, same nine memberships/items and 9/0/9                          |
| 6    | Assign the tenth while active                                                                                                                                                       | Ten unique memberships, 10/0/10                                                      |
| 7    | Reload detail, navigate list→detail and retrieve current authorized report                                                                                                          | Same UUID/status and 10/0/10 in DB/detail/report                                     |
| 8    | Deliberately repeat the tenth through API-08; try one nonexistent/inactive/duplicate household and an invalid mixed batch                                                           | Existing membership is no-op; invalid batch rejects; no extra or partial memberships |
| 9    | Try zero/negative quantity before activation on a separate planned negative fixture; try item edits after activation; try forbidden transition/reopen on separate terminal fixtures | Rejected outcomes preserve item/membership/pickup fingerprints                       |
| 10   | Refresh/read back again; show volunteer/guest denial separately                                                                                                                     | Unchanged 10/0/10, no privilege escalation                                           |

Example **request shapes only, not executed HTTP evidence**, for the existing
POST `/functions/v1/manage-distribution-round` endpoint:

```json
{"action":"create_item","round_id":"<stored-round-uuid>","item_name":"Rice","quantity_per_family":1}
{"action":"update_item","round_id":"<stored-round-uuid>","item_id":"<stored-item-uuid>","item_name":"Rice","quantity_per_family":2}
{"action":"delete_item","round_id":"<stored-round-uuid>","item_id":"<temporary-soap-item-uuid>"}
{"action":"transition","round_id":"<stored-round-uuid>","status":"active"}
```

Send each JSON object as a separate authenticated request with the public project
apikey and Content-Type application/json. Actor/role/count fields are forbidden.
Success is 200 with validated stored identities. Item writes after activation
return 409 ROUND_ITEMS_LOCKED; forbidden transitions return 409
ROUND_TRANSITION_NOT_ALLOWED. Duplicate item names return 409 ITEM_ALREADY_EXISTS;
zero/negative quantities return 400 INVALID_INPUT. After uncertain writes,
read current stored state before deciding on any explicit retry.

The six-pickup 10/6/4 demonstration belongs to AID-196/existing R5 evidence.
This R3 demo needs no new pickup workflow or repeat of Yasmine's R4 QA.

## Only additional manual Supabase check needed

Run [AID-152-readback.sql](reference/AID-152-readback.sql) in the already approved
synthetic project's SQL Editor at the demo checkpoints. It is **read-only**,
creates no fixtures and invokes no privileged write or impersonated report RPC.
The exact demo name above is already in the file; change only that literal if a
different unique name was used. `demo_round_matches` must equal 1; zero or multiple
matches means stop and resolve the target before interpreting results.

| Checkpoint                                 | Status  | assigned/completed/pending | Additional expectation                                        |
| ------------------------------------------ | ------- | -------------------------- | ------------------------------------------------------------- |
| After creation, before assigning           | planned | 0/0/0                      | Same stored round UUID as UI                                  |
| After valid items                          | planned | 0/0/0                      | Rice quantity 2; no temporary Soap                            |
| After nine assignments                     | planned | 9/0/9                      | unique_households=9                                           |
| After protected activation                 | active  | 9/0/9                      | Same membership/item/pickup fingerprints as before activation |
| After tenth                                | active  | 10/0/10                    | unique_households=10                                          |
| After repeat, rejection, reload/navigation | active  | 10/0/10                    | All fingerprints unchanged from after tenth                   |

Capture the query outputs alongside the redacted actual HTTP responses and demo
screenshots with the **same round UUID**, project identity and tested revision.
The script independently derives pending from active households without pickups;
it does not subtract completed from assigned. It returns only synthetic round/item
metadata and history fingerprints, not household names, phones or QR tokens.
Fingerprints summarize exact sorted stored rows for comparison, not cryptographic
security. Its final catalog query establishes function existence/signatures only,
not hosted deployment, privileges or authenticated request success.

This narrow per-demo readback fills the missing AID-152 evidence; it is not a
request to rerun the completed AID-190/full SQL bundle. The existing
`scripts/sql-editor-tests.mjs`, suites 013/014 and HTTP probe remain untouched.

## Review, blockers and proposed commit

Current blockers are open frontend integration, absent item controls, and missing
captured same-target staged R3 records/HTTP/demo. No installations, full SQL rerun
or deployment are required merely to review this package. Confirm environment
readiness privately with its owner; do not infer it from older hosted probes.

AID-152 is ready for evidence/dependency review, **not Done or final live sign-off**.
Aya can continue preparing AID-196; this package does not clear its R3 acceptance
gate or perform AID-192 sign-off. Preserve AID-190's supplied Done status.

Changes are limited to this report, the short read-only readback SQL and any
actually captured synthetic fixture screenshots linked below. No product fix was
justified; no duplicated frontend/backend or new dependency was introduced.

Suggested commit: `docs(AID-152): record R3 integration acceptance and demo handoff`

Suggested PR title: `AID-152: capture R3 acceptance evidence and remaining integration gates`

> Audit current main and Aya's exact open PR #41 revision for R3 creation,
> assignment, activation, items and statistics. Reuse existing unit/browser/Deno
> coverage and owner-confirmed SQL verification. Record source/fixture/live
> evidence separately, with a focused read-only per-demo DB readback and
> reproducible nine→activation→tenth demonstration.
>
> Frontend integration and item controls plus captured same-target live evidence
> remain acceptance gates. Production code, migrations and security are unchanged;
> AID-190 is not reopened and no deployment or final sign-off is included.

## Browser captures and final checks

| Revision           | Check                                                                                                                                                                                                            | Result                                                                                                                   |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| P                  | `npm run lint`                                                                                                                                                                                                   | Exit 0                                                                                                                   |
| P                  | `npx --no-install playwright test --config build/aid152-capture.config.ts` after physical dependency copy                                                                                                        | Exit 1; webServer readiness timed out at the existing 120000ms limit during Google Font downloads; **no tests executed** |
| M                  | `npx --no-install playwright test --config build/aid152-capture.config.ts --grep 'protected empty creation and authoritative readback at 1440px\|assigns tenth eligible household to an active round at 1440px'` | Exit 0; **2/2 passed**, 39.0 seconds; successful screenshots captured                                                    |
| Evidence additions | `npx --no-install prettier --check docs/AID-152-integrated-r3-acceptance.md`                                                                                                                                     | Exit 0 after targeted formatting                                                                                         |
| Evidence additions | `git diff --check` and per-added-text-file `git -c core.autocrlf=false diff --no-index --check -- /dev/null <file>`                                                                                              | No whitespace diagnostics; normal diff exit 0, no-index exit 1 denotes added content                                     |
| Evidence additions | Relative Markdown link check                                                                                                                                                                                     | All referenced local files resolve                                                                                       |

The failed P font fetches do not establish an application defect: a separate
PowerShell HTTPS HEAD probe to one public font asset returned 200, while Next's
development fetches timed out. M's already available font/cache environment ran
successfully. No fonts, application configuration, assertions or timeouts were
changed to force a P pass. P's 37-test browser result in Aya's documentation
remains historical, not newly reproduced by this task. Its 154 focused unit
tests, TypeScript and lint are newly passing evidence.

The ignored local `build/aid152-capture.config.ts` in each checkout imports its
existing configuration and changes only screenshot retention and absolute test,
artifact and server-working-directory paths. Workers, fixtures, test matching,
assertions and timeouts remain the originals. Its exact contents, for
reproduction from the intended checkout root, are:

```typescript
import { resolve } from "node:path";
import base from "../playwright.distributions.config";

export default {
  ...base,
  testDir: resolve(process.cwd(), "tests/e2e"),
  outputDir: resolve(process.cwd(), "build/aid152-browser-results"),
  use: { ...base.use, screenshot: "on" },
  webServer: { ...base.webServer, cwd: process.cwd() },
};
```

Screenshots were copied byte-for-byte from the two passing M test artifacts and
visually inspected. They contain synthetic data and no credentials or scannable
QRs. Neither screenshot is from hosted Supabase or the live demonstration round.

- [Planned creation and list readback](evidence/AID-152/planned-creation-fixture.png):
  shows the created `Winter synthetic 1440` round as Planned; the existing test
  deliberately uses the valid past calendar date 29 February 2024.
- [Active tenth assignment, 10/0/10](evidence/AID-152/active-tenth-fixture.png):
  shows the Active badge, confirmed assignment feedback and explicit 10 assigned,
  0 completed, 10 pending. The active round and first nine memberships were
  seeded by the fixture; the tenth was assigned through the UI and real handler
  using the fixture RPC dependency. This is not evidence of activation or ten
  database-persisted memberships.

Final intended changed files are this Markdown report, the read-only
`docs/reference/AID-152-readback.sql`, and the two PNGs linked above. The main
worktree has no tracked application edits. The detached P checkout remains
available for review, with no tracked-source changes and ignored local test
outputs/dependencies. No commit, push, merge, Jira/Notion update or deployment
was performed.
