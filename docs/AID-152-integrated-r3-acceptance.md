# AID-152: integrated R3 acceptance and demonstration

**Current AID-117 status (20 December 2026):** The frontend integration gaps in the historical 13 December review below are resolved in merged code. Hosted acceptance and deployment parity remain pending. See the [current AID-117 review and manual walkthrough](#aid-117-current-acceptance-review-20-december-2026) at the end of this document.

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

## AID-117 current acceptance review (20 December 2026)

**Disposition: implementation ready for an authorized synthetic hosted acceptance run. AID-117 remains open pending actual persisted evidence.** No blocking application defect was demonstrated. This is a review of clean local `main` at `2b5b32304d031454ccd363d9b6a24f2e86481a5e`, matching the locally recorded `origin/main`. PR #41 has since merged (`a38b328`), and the three Sprint 5 distribution PRs are also merged. The earlier open-PR, unavailable report, and missing lifecycle/item UI findings in this document describe the historical 13 December trees. They no longer describe this checkout.

### Current requirements and dependencies

Read the [PRD v1.1](https://app.notion.com/p/503428346cb6826b9b74812b65c703e3) R3 refinement and R5 pending rules and [TDD v1.2](https://app.notion.com/p/0f4428346cb682a59652818b865452d4) API-05/07/08/09, membership schema, reporting, authorization and R3 test scenario. Both record AID-218 agreement for synthetic-only release and retain unrelated review items. The approved workflow creates an empty planned round, reads the committed ID, and assigns eligible households separately. The tenth can be added while active. The duplicate assignment requirement is satisfied by refusing duplicate membership creation: API-08 deliberately returns a successful no-op for an existing membership, and deduplicates repeated input IDs. An HTTP conflict for a repeated existing membership is not required by the current API contract. Inactive/confirmed-duplicate new households and unauthorized writes must fail. Pending duplicate review alone does not exclude an active household. Completed is persisted pickups, while pending is active assigned households without a pickup.

| Dependency | Jira status at review | Merged implementation and reusable evidence | Hosted gap |
| --- | --- | --- | --- |
| [AID-216](https://rawanb248-1795022062951.atlassian.net/browse/AID-216) | To Do | [PR #46](https://github.com/rawanb8/techtalks-aid-ledger/pull/46), merge `f1a8cd1d37bd75692b6f376eac9096ef8cd04d18`. PR reports 159 relevant tests passed, including confirmed transitions, recovery and history UI; build/typecheck/lint passed. | Actual status transition and preserved stored history on target. |
| [AID-217](https://rawanb248-1795022062951.atlassian.net/browse/AID-217) | To Do | [PR #47](https://github.com/rawanb8/techtalks-aid-ledger/pull/47), merge `5d4a165a0a019464a91ec94352ab073d5b229da2`. PR reports 56 focused item tests and 173 relevant existing/extended tests passed; build/typecheck/lint passed. | Planned item write/read and active read-only behavior on target. |
| [AID-219](https://rawanb248-1795022062951.atlassian.net/browse/AID-219) | To Do | [PR #50](https://github.com/rawanb8/techtalks-aid-ledger/pull/50), merge `612682e5ff0a68e10794699c8990b6161b8ecbfb`. PR reports 32 focused creation tests and five affected responsive browser cases passed, including revised navigation; 18 other distribution browser cases passed; typecheck/lint passed. | Create, authoritative receipt/readback and navigation to real assignment on target. |
| [AID-196](https://rawanb248-1795022062951.atlassian.net/browse/AID-196) | To Do | Existing R3/R4/R5 fixture coverage is reusable. No live R1–R5 test output attached in Jira. | Full live acceptance, six pickups, 10/6/4, repeated/invalid pickup denial. Reuse the R3 journey below as its R3 portion if the same target/revision is used. |
| [AID-227](https://rawanb248-1795022062951.atlassian.net/browse/AID-227) | In Progress | Jira comment on 20 December reports registration recovery migration and registration function deployment only. | Exact hosted release revision, migration inventory, required functions, RLS/grants, OAuth/CORS, synthetic environment classification and persisted readback remain pending. Distribution deployment parity is unconfirmed. |

[AID-117](https://rawanb248-1795022062951.atlassian.net/browse/AID-117) is To Do. Its 19 December reconciliation comment explicitly carries it as an acceptance story with merged implementation and passing fixture coverage. The Jira statuses above are current tracker observations; they neither undo the merged implementation nor establish deployment. PR validation counts are author-reported historical results, not runs performed in this review.

### Acceptance evidence and remaining checks

Reviewed the actual creation/assignment Edge handlers, `20261205000100_create_distribution.sql`, `20261206000100_assign_round_households.sql`, `20261206000200_assignment_eligibility_lock.sql`, `20261206000300_collectible_pending_totals.sql`, `20261213000300_distribution_lifecycle_items.sql`, pickup verification migration `20261213000200_qr_pickup_verification.sql`, and frontend creation, live assignment, stored detail, lifecycle and item components. The latest pending migration supersedes the older subtraction-based picker stats. Both protected mutation handlers derive staff identity from Auth; the assignment RPC locks round and eligible households and inserts only missing memberships. The lifecycle RPC updates only the round status. Pickup verification uses assignment-level uniqueness and a compatible round lock. No assignment-removal operation exists in this release.

| Required journey | Reusable executed evidence | Remaining hosted evidence |
| --- | --- | --- |
| Create planned round | Earlier protected creation browser capture and unit/handler checks, plus #50 focused verification. | One stored round with the same UUID and planned status, authoritative 0/0/0. |
| Assign nine | Earlier assignment browser/handler coverage, SQL 013 contains integrated planned-nine assertion. | Nine distinct persisted memberships on the newly created round, 9/0/9. |
| Activate | PR #41 activation fixture tests and #46 lifecycle tests. | Real active status and identical membership/item/pickup fingerprints after transition. |
| Assign tenth while active | Earlier browser capture [active tenth](evidence/AID-152/active-tenth-fixture.png), with pre-seeded active round and nine memberships; SQL 013 contains tenth assertion. | Same stored round UUID, one additional membership, unchanged original nine records. |
| Persisted membership and authoritative totals | AID-179 rules, previous ineligible-history fixture coverage and AID-190 reporting evidence. | SQL readback and coordinator UI agree after reload and list/detail/report navigation. |
| Duplicate, ineligible and unauthorized denial | Previous handler and UI fixture tests; SQL 013 has retry/no-op, invalid eligibility and role assertions. | Authenticated API-08 duplicate no-op, ineligible conflict, mixed-batch atomic rejection and volunteer denial, with unchanged membership. |
| Existing pickup history preserved | SQL 013 includes six direct synthetic pickup fixtures, history equality and terminal restrictions; historical owner confirmation and #46/#47 UI coverage. | Nonempty pickup fingerprint before and after tenth assignment and negative requests, plus preserved completed count. An empty fingerprint alone cannot establish this case. |

Earlier M evidence in this document includes 35/35 distribution browser checks, six Deno handler checks and 861 unit tests on that historical revision. The exact full live journey was absent in those fixtures. Historical local database or owner-confirmed SQL evidence in the earlier sections remains scoped to its recorded environment/revision. No suite, targeted test or hosted HTTP request was executed in this review. The Windows shell has no configured database URL, no authorized synthetic coordinator/volunteer session available to this process, and `.env.local` contains only the public Supabase URL and anonymous key settings. Public settings do not grant mutation authority. The approved hosted deployment revision and target classification were not established. No hosted data was read or changed.

### Exact remaining manual walkthrough

Use a single owner-approved synthetic-only staging project and its matching deployed frontend. Confirm the release revision with the AID-227 owner first. Record date, frontend revision, target label, migration inventory/required distribution function deployment evidence and coordinator/volunteer role labels. Use existing approved synthetic staff accounts; keep credentials, QR codes, authorization headers and personal data out of screenshots and reports. All steps below are awaiting execution.

1. **Database teammate: seed only these run-specific household fixtures.** Open the approved Supabase project, SQL Editor, New query. Choose the actual UUID of the existing synthetic coordinator from the staff setup (substitute it for `REPLACE_WITH_SYNTHETIC_COORDINATOR_UUID`). Use this batch as written for the first run. If the label already exists, choose a fresh run label consistently in setup, frontend name, readback and cleanup. A conflict stops the batch without modifying old fixtures. This directly seeds synthetic households for R3, with no registration or QR issuance acceptance claim.

   ```sql
   DO $$
   DECLARE actor uuid := 'REPLACE_WITH_SYNTHETIC_COORDINATOR_UUID';
   BEGIN
     IF NOT EXISTS (SELECT 1 FROM public.users WHERE id=actor AND role='coordinator') THEN
       RAISE EXCEPTION 'Synthetic coordinator required';
     END IF;
     IF EXISTS (SELECT 1 FROM public.beneficiaries WHERE area='AID117 R3 2026-12-20 run 01')
       OR EXISTS (SELECT 1 FROM public.distribution_rounds WHERE name='AID117 R3 2026-12-20 run 01') THEN
       RAISE EXCEPTION 'Choose a fresh run label';
     END IF;
     INSERT INTO public.beneficiaries(family_name,area,status,registered_by)
     SELECT 'AID117 Synthetic Household ' || lpad(n::text,2,'0'),
       'AID117 R3 2026-12-20 run 01',
       CASE n WHEN 12 THEN 'inactive' WHEN 13 THEN 'duplicate' ELSE 'active' END,
       actor FROM generate_series(1,13) n;
   END $$;
   SELECT id,family_name,status FROM public.beneficiaries
   WHERE area='AID117 R3 2026-12-20 run 01' ORDER BY family_name;
   ```

   Expect 13 synthetic IDs: 01–10 active for the journey, 11 active and reserved for the mixed-batch and authorization checks, 12 inactive and 13 confirmed duplicate. Retain the returned IDs privately for exact requests and cleanup. No household has a membership in the new round yet. No phone or QR value is returned.

2. **Coordinator: create planned round.** Sign in to the approved staging app, open **Distributions → Create distribution round** (`/distributions/new`). Enter round name `AID117 R3 2026-12-20 run 01` and distribution date `2026-12-20` (or an agreed current demo date). Click **Review distribution → Create empty round** once. Wait for **Distribution round created** and current round details, then record the round reference UUID, Planned status and 0 assigned/0 completed/0 pending. Click **View stored round** to check the list/detail persisted state. Use **Continue to assignment** on the receipt or **Assign beneficiaries** in detail. If creation outcome is unknown, use same-attempt recovery and read the original round before proceeding.

3. **Coordinator: add a planned item for the dependency handoff.** Open the same round details, **Aid items → Add aid item**. Enter `Rice`, quantity per household `1`, click **Save aid item**. Edit Rice to `2` and save. Reload; expect one stored Rice item, quantity 2, 0/0/0. This checks the incorporated #47 path during the acceptance run. Keep the item for activation comparison.

4. **Coordinator: assign nine.** Open **Assign beneficiaries**, enter `AID117 R3 2026-12-20 run 01` in **Search households**. Select only household 01 through 09 individually, checking exactly nine selected. Click **Review assignments → Confirm assignments**. Expect nine added, zero already assigned, zero rejected and 9/0/9. Use **Back to round**. The database teammate runs the readback described below now and after each checkpoint. Record nine distinct membership IDs/fingerprint and item/pickup fingerprint.

5. **Coordinator: activate.** On the stored detail, click **Activate round → Confirm activation**. Expect Active and the same nine memberships, Rice item and 9/0/9. Readback must show the same membership/item/pickup fingerprints as step 4. Aid items are now read-only. If outcome is uncertain, click **Reload round status** and reconcile before trying again.

6. **Establish nonempty history before adding the tenth.** To test preservation meaningfully, use one existing pickup in this same active round. Preferred: use an authorized synthetic volunteer or coordinator, open **QR verification** (`/verify`), select this active round, click **Start scanner**, scan synthetic household 01 locally, and click **Confirm pickup** after checking eligibility. Keep the QR and tokens private. If a scan is unavailable, the database teammate may insert a single direct synthetic history fixture (below). This fallback establishes a stored historical row for R3 preservation and is explicitly not a verified R4 pickup request. Use exactly one of these approaches.

   ```sql
   DO $$
   DECLARE target uuid := 'REPLACE_WITH_STORED_ROUND_UUID';
           verifier uuid := 'REPLACE_WITH_SYNTHETIC_VOLUNTEER_UUID';
           membership uuid;
   BEGIN
     IF NOT EXISTS (SELECT 1 FROM public.users WHERE id=verifier AND role='volunteer') THEN
       RAISE EXCEPTION 'Synthetic volunteer required';
     END IF;
     SELECT rb.id INTO STRICT membership FROM public.round_beneficiaries rb
       JOIN public.distribution_rounds r ON r.id=rb.round_id
       JOIN public.beneficiaries b ON b.id=rb.beneficiary_id
       WHERE r.id=target AND r.name='AID117 R3 2026-12-20 run 01' AND r.status='active'
         AND b.area='AID117 R3 2026-12-20 run 01' AND b.family_name='AID117 Synthetic Household 01';
     INSERT INTO public.pickups(round_beneficiary_id,verified_by) VALUES (membership,verifier);
   END $$;
   ```

   Expected 9 assigned, 1 completed, 8 pending. Record the nonempty pickup fingerprint from the readback. This intentional extra checkpoint establishes that the tenth assignment preserves already-recorded pickup history. Without the pickup, 10/0/10 would be the expected tenth checkpoint; with this pickup, it must be 10/1/9.

7. **Coordinator: assign tenth while active.** Open **Assign beneficiaries**, search the same run label, select only household 10, click **Review assignments → Confirm assignments**, then **Back to round**. Expect one added, zero already assigned, zero rejected, Active, 10/1/9. Reload and navigate Distributions → the same round, then Reports for the same round where available. The database teammate checks ten unique memberships and unchanged pickup fingerprint from step 6, unchanged item fingerprint and unchanged original nine membership rows. The report and detail counts must agree with the database. Save redacted UI/response evidence.

8. **Coordinator: negative API-08 cases.** The picker disables existing/ineligible rows; show that UI behavior and verify actual backend denial/no-op independently. In Firefox DevTools Network, locate the successful `POST .../functions/v1/manage-round-assignment` request from step 7. Right-click **Edit and Resend**. Keep the current coordinator session's existing authorization, apikey, and JSON content-type headers locally; never export or show them. Change only the JSON body using the stored round UUID and synthetic IDs from step 1. Send each case separately. If the browser lacks Edit and Resend, use the team's authenticated HTTP client with the same endpoint and staff session. Avoid service-role requests for this acceptance.

   ```json
   {"action":"assign","round_id":"ROUND_UUID","beneficiary_ids":["HOUSEHOLD_10_UUID"]}
   ```

   Expected HTTP 200, `added_count=0`, `already_assigned_count=1`, `rejected_count=0`, no new assignment rows, stats 10/1/9. This is the approved duplicate no-op. Also repeat household 01 (the collected membership) and verify the same no-op and pickup fingerprint. For a duplicate ID in one request, send household 10 twice; expect one deduplicated already-assigned count.

   ```json
   {"action":"assign","round_id":"ROUND_UUID","beneficiary_ids":["HOUSEHOLD_12_UUID"]}
   ```

   Expected HTTP 409 `HOUSEHOLDS_NOT_ELIGIBLE`, reason `household_inactive`. Repeat with household 13, expecting reason `household_duplicate`. Send a mixed batch of active spare 11 plus inactive 12; expect the same 409 and no membership for 11. The teammate runs readback after each case, or after each individually recorded response before continuing. Counts and all fingerprints must remain unchanged from step 7.

9. **Volunteer: unauthorized assignment.** Open a separate private browser profile, sign in as approved synthetic volunteer, and try `/distributions/ROUND_UUID/assign`. Expect restricted access or redirect. For actual API denial, use the volunteer's own authenticated network request (for example, loading active rounds in QR verification) in Firefox DevTools **Edit and Resend**, change method to POST and destination to the same `/functions/v1/manage-round-assignment` URL, set Content-Type to `application/json`, retaining the volunteer's own apikey and Authorization header. Send the following body. If the request editing option is unavailable, the teammate uses an authenticated HTTP client with the volunteer's session. Do not reuse the coordinator token or elevate the volunteer.

   ```json
   {"action":"assign","round_id":"ROUND_UUID","beneficiary_ids":["HOUSEHOLD_11_UUID"]}
   ```

   Expected HTTP 403 `FORBIDDEN`. Record only status/error code and role label. The teammate confirms unchanged 10/1/9, membership, item and pickup fingerprints, and zero memberships for 11–13. A role page redirect alone is insufficient for backend denial evidence.

10. **Database teammate: final readback.** Open SQL Editor and run the existing [AID-152-readback.sql](reference/AID-152-readback.sql) as one batch at each checkpoint, replacing both occurrences of `AID152 Synthetic R3 2026-12-13` with `AID117 R3 2026-12-20 run 01`. No persistent SQL Editor transaction across runs is needed. `demo_round_matches=1`, `membership_unique=true`, `count_invariant=true` throughout. Supplement the script with the following query (substitute the round UUID) after steps 4, 5, 6, 7, 8 and 9 to compare the original nine membership records individually. Only fixture IDs, status and aggregate fingerprints are returned.

    ```sql
    SELECT b.family_name, rb.id AS membership_id,
      md5(to_jsonb(rb)::text) AS membership_fingerprint,
      EXISTS (SELECT 1 FROM public.pickups p WHERE p.round_beneficiary_id=rb.id) AS collected
    FROM public.round_beneficiaries rb JOIN public.beneficiaries b ON b.id=rb.beneficiary_id
    WHERE rb.round_id='ROUND_UUID' AND b.area='AID117 R3 2026-12-20 run 01'
    ORDER BY b.family_name;
    ```

    | Checkpoint | Status | Assigned/completed/pending | Expected retained evidence |
    | --- | --- | --- | --- |
    | Created | planned | 0/0/0 | One exact round UUID |
    | Nine assigned | planned | 9/0/9 | 01–09 distinct membership IDs, Rice quantity 2 |
    | Activated | active | 9/0/9 | All fingerprints unchanged |
    | Existing pickup established | active | 9/1/8 | Nonempty pickup fingerprint, same nine memberships |
    | Tenth assigned | active | 10/1/9 | Same nine memberships, new 10, same nonempty pickup fingerprint |
    | Negative cases and reload | active | 10/1/9 | Same ten membership IDs and all three fingerprints unchanged; no 11–13 |

    Record the date and target label/revision, same round UUID, checkpoint counts, safe API statuses/error codes, redacted screenshots and SQL output. Never attach network headers, raw QR or actual credentials. If the same live run is continued into AID-196, reuse this evidence, count the one real pickup if verified through the protected endpoint, and coordinate the separate six-pickup requirement before cleanup. A direct SQL pickup fixture does not count as an endpoint-verified pickup for AID-196.

11. **Database teammate: cleanup only this run.** Once evidence is captured and any agreed shared AID-196 run is finished, use this single SQL Editor batch. Substitute the original coordinator UUID and stored round UUID. It checks the exact run label, actor and count of uniquely seeded households and refuses cleanup if another round uses them or the target includes any unrelated household. The receipt cleanup is restricted to this round's creation receipt. Existing staff and other rounds are retained. Do not use the broad shared seed cleanup script.

    ```sql
    DO $$
    DECLARE target uuid := 'REPLACE_WITH_STORED_ROUND_UUID';
            fixture_actor uuid := 'REPLACE_WITH_SYNTHETIC_COORDINATOR_UUID';
            fixture_ids uuid[];
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM public.distribution_rounds WHERE id=target
          AND created_by=fixture_actor AND name='AID117 R3 2026-12-20 run 01') THEN
        RAISE EXCEPTION 'Target round does not match this run';
      END IF;
      SELECT array_agg(id) INTO fixture_ids FROM public.beneficiaries WHERE registered_by=fixture_actor
        AND area='AID117 R3 2026-12-20 run 01'
        AND family_name IN (SELECT 'AID117 Synthetic Household ' || lpad(n::text,2,'0') FROM generate_series(1,13) n);
      IF coalesce(cardinality(fixture_ids),0)<>13 THEN RAISE EXCEPTION 'Fixture count mismatch'; END IF;
      IF EXISTS (SELECT 1 FROM public.round_beneficiaries WHERE round_id=target AND NOT (beneficiary_id=ANY(fixture_ids)))
        OR EXISTS (SELECT 1 FROM public.round_beneficiaries WHERE beneficiary_id=ANY(fixture_ids) AND round_id<>target) THEN
        RAISE EXCEPTION 'Unexpected external membership; inspect before cleanup';
      END IF;
      DELETE FROM public.pickups WHERE round_beneficiary_id IN (SELECT id FROM public.round_beneficiaries WHERE round_id=target);
      DELETE FROM public.round_beneficiaries WHERE round_id=target;
      DELETE FROM public.round_items WHERE round_id=target;
      DELETE FROM private.request_keys WHERE private.request_keys.actor=fixture_actor
        AND response->'round'->>'id'=target::text;
      DELETE FROM public.distribution_rounds WHERE id=target;
      DELETE FROM public.beneficiaries WHERE id=ANY(fixture_ids);
      RAISE NOTICE 'AID117 run fixtures removed';
    END $$;
    ```

    If setup succeeded but round creation failed, have the teammate remove only the 13 returned fixture UUIDs after verifying they have no assignments or other references. If cleanup fails due to an unexpected reference, the whole block rolls back; inspect fixture-specific dependencies before attempting any additional delete. Record cleanup completion.

### Closure decision and next action

AID-117 cannot close on current evidence. No specific blocking defect was found in the merged implementation. The unresolved gate is authorized, same-target execution with actual readback for all seven journey cases, including nonempty pickup history, plus confirmation that the target is running the reviewed release. AID-216/217/219 have merged implementations and reusable focused results; they still need their own acceptance/review reconciliation. AID-196 remains the broader R1–R5 live acceptance and AID-227 remains deployment parity. Ask the AID-227 owner to confirm the synthetic staging target and deployed revision and supply a teammate with database readback/fixture access. Run steps 1–11, attach actual sanitized results and reassess closure. No application code changes, test reruns, deployment, commit, push or Jira mutation were performed for this review.