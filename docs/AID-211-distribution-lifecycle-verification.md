# AID-211: distribution lifecycle, aid items and history verification

Audit started 13 December 2026 on `feature/aid-211-distribution-lifecycle` at
`82c5f1619398414ed87cc0d5d4238eff3c5f1f4a`, with a clean working tree.
Objective: verify R3 gaps blocking AID-152 and fix only missing MVP behavior.
No approval, deployment or full integrated acceptance is implied.

## Audit before implementation

Read the migrations, grants/RLS, create/assign handlers and shared parsers,
distribution read adapter, existing SQL/unit tests and AID-128/129/131,
AID-140/141, AID-150, AID-179, AID-188 and AID-189 records. The historical
AID-111 sections are not the current write contract. API-05/08 approval recorded
in AID-127 does not approve new API-07/09 transport or any release.

Repository evidence: [creation](AID-128-creation.md),
[assignment](AID-129-assignment.md), [transaction tests](AID-131-backend-tests.md),
[independent distribution QA](AID-140-141-distribution-qa.md),
[shared contracts](AID-150-contracts-and-ownership.md),
[pending semantics](AID-179-pending-totals.md),
[reporting contract](AID-188-reporting-contract.md),
[reporting backend](AID-189-reporting-backend.md),
[write security](distribution-write-security.md) and
[read/backend contract](distribution-backend-contract.md).

Connected source documents were inspected read-only:
[PRD R3](https://app.notion.com/p/503428346cb6826b9b74812b65c703e3) and
[TDD](https://app.notion.com/p/0f4428346cb682a59652818b865452d4), especially
sections 4.1 round_items, 5.1 API-07/09 and 7.2 state transitions. The TDD lists
planned-to-active, planned-to-cancelled and active-to-completed, and coordinator
planned-only item edits/removal with positive integer quantities. Its REST write
routes conflict with existing SELECT-only browser grants, as already noted in
the distribution contract. The pages retain historical Draft/template wording;
this task's explicit implementation request authorizes the narrow fixes, not
a claim that all team/document approvals have been obtained.

Recent main was inspected at `74e8316fb20ad7458157bcb587ee35e5764cd746`,
[PR #36](https://github.com/rawanb8/techtalks-aid-ledger/pull/36), from the
available `origin/main` ref and GitHub PR metadata. It adds ten R4 files after
this branch's base, including `20261213000200_qr_pickup_verification.sql`.
Pickup locks round FOR SHARE, then household FOR SHARE, then assignment
FOR UPDATE. No lifecycle or item-management operation is added there. Those
teammate changes are not copied, merged, modified or claimed as locally tested.
Joint R4 execution on an updated integration branch remains a handoff gate.

| Requirement                               | Existing implementation / coverage                                                                                                     | Gap found before changes                                                                   | Minimal fix / verification required                                                                                                                                               |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Four round states and allowed transitions | Schema CHECK enumerates states; API-05 always creates planned. Suite 007 changes statuses as owner fixtures.                           | FAIL: enum alone does not enforce allowed edges; no protected user lifecycle path.         | Add protected transition operation with row lock and exactly the three TDD edges; test invalid/terminal/repeated transitions and preservation.                                    |
| Planned-only item creation/update/delete  | round_items FK, INTEGER >0 and exact `(round_id,item_name)` unique constraint. Suite 008 denies browser item insertion.                | FAIL: no authorized item-management operation or planned-state recheck.                    | Add protected single-item operation, round lock, positive int32 validation, unique/FK preservation and planned-only writes.                                                       |
| Coordinator-only mutations                | Existing Edge verifies Auth/profile, derives actor server-side; privileged SQL rechecks profile. Browser table grants are SELECT-only. | PASS in source for existing create/assign; new operations need same enforcement.           | Reuse existing pattern, no actor/role request fields, service-only RPC grants; test guest/volunteer/profile and direct-write denial.                                              |
| Nine planned assignments, tenth in active | Existing create/assign functions and suite 007 plus browser assignment fixture.                                                        | Existing assignment logic passes source audit; activation currently uses direct SQL setup. | Leave assignment unchanged; new SQL journey must activate through the protected transition operation and assert 10/0/10.                                                          |
| Invalid/repeated assignments              | API-08 validators, unique membership, atomic batch rejection, retained-member no-op; suites 006/007/008 and handler tests.             | No implementation gap found.                                                               | Reuse regressions, exercise failures alongside new lifecycle/item operations. No new duplicate-membership error.                                                                  |
| Completed pickup/history retention        | Restrictive FKs, unique pickup FK, SELECT-only browser grants, immutable create receipt replay; suites 006/007/008/009/010.            | No existing history bug found; new operations must not touch it.                           | Synthetic pickup fixtures, exact identity/timestamp/table comparisons after status changes and failed writes; no R4 reimplementation.                                             |
| Reporting semantics                       | AID-179 helper and AID-189 read RPC; shared RoundStats and parsers.                                                                    | No change required.                                                                        | Preserve historical assigned/completed and active-uncollected pending; exercise the ineligible gap without changing API-12.                                                       |
| Activation versus edits/assignment/pickup | Assignment uses round FOR UPDATE; main R4 uses round FOR SHARE first.                                                                  | New lifecycle/item path must serialize against them.                                       | Lock round FOR UPDATE before status checks/item writes; author two-session activation/edit and completion/assignment tests. SQL/concurrency execution needs an isolated database. |

No existing create/assign, duplicate review, pickup or reporting logic requires
replacement. Only the two missing lifecycle/item mutation boundaries will be
implemented. No requirement for nonempty items/assignments before activation,
automatic completion, active-to-cancelled, reopening, quantity inventory or
new household-removal workflow will be invented.

## Minimal fixes

Forward migration `20261213000300_distribution_lifecycle_items.sql` adds only
`transition_distribution_round(uuid,text,uuid)` and
`manage_round_item(uuid,text,uuid,text,numeric,uuid)`. Historical migrations,
table schemas, RLS, table grants, assignment functions, receipt storage and
reporting functions are unchanged. The version follows main's R4 `00200` and
does not reuse the previously conflicting `00100` or the corrected reporting
`00150` version.

Both functions are SECURITY DEFINER with an empty search path, qualified table
and private-helper references, explicit coordinator checks and service-role-only
EXECUTE. As in approved API-05/08, the Edge verifies the access token with
Supabase Auth, reads the trusted user profile, and derives the actor exclusively
from the verified session. SQL rechecks `private.staff_role_of(actor)` before
validating the operation or looking up a round. Client actor/role fields are
rejected. A service-role call with a volunteer or missing-profile actor still
fails; service credentials are not authorization in place of those checks.
Browser callers cannot invoke these privileged RPCs or write tables directly.

The transition function locks the round FOR UPDATE and then enforces exactly:

| Current state | Allowed next state  |
| ------------- | ------------------- |
| planned       | active or cancelled |
| active        | completed           |
| completed     | none                |
| cancelled     | none                |

All other edges, including self transitions, return a conflict. A known target
`planned` is well-formed input but has no allowed incoming edge. Unknown status
values are invalid input. This does not add round name/date editing or deletion.
No requirement for all pickups to be completed before closing a round is added.

The item function locks the associated round FOR UPDATE **before** checking
planned status. It creates, updates or deletes one explicitly selected item in
one transaction. Updates/deletes scope the item ID to the requested round;
items cannot move between rounds. Once active, completed or cancelled, all
three operations reject without changing item history. The original FK and
exact `(round_id,item_name)` unique constraint remain authoritative. Names
must be nonblank, contain no controls and have at most 100 Unicode code points;
ASCII edge spaces are trimmed. Name case is preserved, not case-folded.

Quantities are numbers representing whole integers from 1 to 2147483647, matching
the existing PostgreSQL INTEGER column. The RPC deliberately accepts NUMERIC
and validates positivity, integrality and the int32 ceiling before casting;
otherwise a fractional SQL argument could be rounded before the guard. The
HTTP parser rejects strings, null, booleans, fractions, zero, negative values
and overflow. No inventory, stock or new item categories are introduced. The
upper bound follows PostgreSQL's documented [INTEGER range](https://www.postgresql.org/docs/current/datatype-numeric.html).

The same first round lock serializes edits with activation, assignment with
completion, and lifecycle changes with main's R4 pickup round lock. If editing
wins, activation sees its committed item values. If activation wins, editing
rechecks active status and fails. If either rolls back, the waiter evaluates the
restored state under normal READ COMMITTED isolation; higher isolation can
instead report a serialization failure, mapped to a safe unavailable response.
New mutations never lock households or rewrite assignments or
pickups, so they introduce no reverse household-to-round lock order. The authored
two-session test observes real `pg_stat_activity` lock waits instead of treating
a delayed JavaScript promise as proof. It has not been executed here. The lock
design follows PostgreSQL's documented [row-lock conflicts and rechecks](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS).

These protections govern supported application operations. They do not prevent
a database owner from deliberately changing tables through administrative SQL.
No global trigger is added that would break existing privileged synthetic
fixture setup or alter other tasks' behavior.

## API-07/09 protected transport and coordination

There is no existing handler/RPC to extend for these operations. The minimal
transport is one new endpoint, `POST /functions/v1/manage-distribution-round`,
with strict JSON action variants. This resolves the TDD REST-write/grant mismatch
without broadening browser writes. Aya must review this new transport before
frontend integration; it is not represented as an already approved TDD update.
Existing API-05/08 and API-12 contracts remain unchanged.

Required headers: `Authorization: Bearer <staff access token>`, the gateway's
public project `apikey`, and `Content-Type: application/json`. No URL query
parameters are accepted. UUID syntax/normalization, metadata validation, body
size/UTF-8 handling and common distribution SQL error mapping reuse existing
helpers. Body size is capped at 64 KiB, including streamed bodies.

| Action        | Exact JSON fields in addition to action                                          |
| ------------- | -------------------------------------------------------------------------------- |
| `transition`  | `round_id`, `status` (one of the four known states; SQL checks the allowed edge) |
| `create_item` | `round_id`, `item_name`, `quantity_per_family`                                   |
| `update_item` | `round_id`, `item_id`, `item_name`, `quantity_per_family`                        |
| `delete_item` | `round_id`, `item_id`                                                            |

Examples using synthetic IDs:

```json
{ "action": "transition", "round_id": "a2112000-0000-4000-8000-000000000001", "status": "active" }
```

```json
{
  "action": "create_item",
  "round_id": "a2112000-0000-4000-8000-000000000001",
  "item_name": "Rice",
  "quantity_per_family": 2
}
```

Success is HTTP 200 with `{success:true,data:{round}}`,
`{success:true,data:{round,item}}`, or
`{success:true,data:{round,removed_item_id}}` respectively. `round` reuses the
existing id/name/distribution_date/status projection. `item` contains only
id/round_id/item_name/quantity_per_family. Returned identities, state and item
values must match the request; malformed results are withheld. Extra database
fields are not forwarded. No beneficiary PII, pickup verifier, counts or immutable
creation receipt fields are returned.

Errors use the existing distribution convention
`{success:false,error:{code,message}}`, with safe fixed messages:

| HTTP | Codes / meaning                                                                                            |
| ---- | ---------------------------------------------------------------------------------------------------------- |
| 400  | `INVALID_INPUT`, including malformed UUIDs/status/JSON, unknown fields and invalid quantity/name.          |
| 401  | `SIGN_IN_REQUIRED`, missing/invalid/expired bearer session.                                                |
| 403  | `FORBIDDEN`, disallowed origin or non-coordinator/missing staff profile.                                   |
| 404  | `ROUND_NOT_FOUND` or `ITEM_NOT_FOUND`, only after coordinator authorization.                               |
| 405  | `METHOD_NOT_ALLOWED`; `Allow: POST, OPTIONS`.                                                              |
| 409  | `ROUND_TRANSITION_NOT_ALLOWED`, `ROUND_ITEMS_LOCKED`, `ITEM_ALREADY_EXISTS`.                               |
| 413  | `PAYLOAD_TOO_LARGE`, body above 64 KiB.                                                                    |
| 429  | `RATE_LIMITED`, only when a configured shared limiter rejects; positive integer Retry-After.               |
| 500  | `INTERNAL`, malformed receipts or unrecognized SQL failure; no partial success.                            |
| 503  | `SERVICE_UNAVAILABLE`, unavailable/thrown Auth/profile/mutation dependency or known transient SQL failure. |

The handler checks origin/method, Auth and coordinator profile before parsing
input or invoking a mutation. Allowed-origin OPTIONS returns 204 without Auth
or business calls. CORS follows existing ALLOWED_ORIGINS conventions and every
response is no-store. It logs neither requests nor raw errors. The entrypoint
uses the existing server-only service-key pattern; the browser never sees it.
The existing optional shared distribution limiter dependency is supported;
no new rate or process-local limiter is selected, and the R4 pickup limiter is
not repurposed for distribution writes.

These new commands have no new idempotency-key protocol. After an uncertain
outcome, read the stored round/items before deciding on an explicit retry. A
repeated status transition conflicts, repeated deletion is not-found, and
duplicate item creation conflicts. Existing assignment no-op/deduplication and
creation replay semantics remain intact. Aya should refetch current round,
items and authorized statistics after confirmed changes; mutation receipts must
not overwrite current report data. No lifecycle/item frontend is added here.

## Synthetic evidence and limits

`tests/unit/round-management.test.ts` executes the handler/contract against
synthetic dependencies. Its loopback test sends four real HTTP POST requests
to an ephemeral 127.0.0.1 server wrapping the handler: valid transition (200),
zero quantity (400), guest (401) and volunteer (403). Auth and database RPCs
are mocks. These are actual local API calls, not deployed Edge or PostgreSQL
verification. The other tests cover exact payloads, actor derivation, invalid
values, quantity boundaries, CORS, safe errors, malformed receipts, no automatic
retries and configured throttling. Native Deno tests check stream cancellation
before mutation and dependency-free preflight handling.

`013_distribution_lifecycle_items.test.sql` is rollback-only authored coverage:

- All three allowed lifecycle edges, all thirteen forbidden/self edges, invalid
  inputs, missing round, narrow grants and exact state preservation on failure.
- Planned item create/update/delete; zero/negative/fractional/overflow/nonfinite
  quantities, malformed typed SQL input, blank/control/overlong names, duplicate
  create/rename, wrong-round item IDs, missing rounds, and all three blocked
  operations in each non-planned state. Failed rename preserves quantity.
- API-05 creates nine assignments, **the new protected operation activates the
  round**, and unchanged API-08 adds the tenth despite a pending duplicate
  review. Assert exactly ten stored memberships and authoritative 10/0/10.
- Existing invalid/inactive/duplicate assignment rejection and repeated-member
  no-op semantics are exercised; broader batch/rollback tests remain in 006/007/008.
- Six direct synthetic pickup fixtures produce 10/6/4. Collected inactive and
  duplicate households stay completed; two uncollected ineligible households
  produce 10/6/2. Completion preserves those statistics. Exact assignment,
  pickup, receipt and item rows are compared after lifecycle changes, failed
  operations, direct-write denials and creation receipt replay. Restrictive FK
  rejects deleting a collected assignment.

The pickups are database fixtures, not scans or R4 end-to-end evidence. The new
suite does not require R4 functions absent from this branch. Existing 009/010
retain the remaining statistics/report regressions without changing their APIs.

`distribution_lifecycle_concurrency.ts` adds six opt-in two-session scenarios:
edit first, activation first, either first transaction rolling back, completion
before assignment and assignment before completion. Each checks blocking and
persisted state; the completion scenarios also compare full pickup history.
It reuses the existing pinned postgres test-client dependency and does not change
package files. It intentionally retains its own synthetic fixtures, matching
the existing concurrency runners; use a disposable database and dispose of it
through the environment owner's normal process.

## Result matrix

PASS below is qualified by evidence type. SQL/runtime assertions remain NOT
EXECUTED until run on an isolated database; source inspection is not a SQL pass.

| Requirement                                             | Source result after fixes                                                                            | Executed handler/API evidence                                                           | Database / integrated result                                                   |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Lifecycle transitions and terminal-state preservation   | PASS: guarded RPC with three allowed edges and locked current-state check.                           | PASS: request/status/result validation and error mapping.                               | NOT EXECUTED: SQL edge matrix and state comparisons.                           |
| Planned-only item create/update/delete                  | PASS: state checked under round lock; historical items frozen.                                       | PASS: action payloads, identities and safe conflict responses.                          | NOT EXECUTED: actual item transactions and activation/edit races.              |
| Positive whole INTEGER quantities, names, uniqueness/FK | PASS: original constraints retained; new guards before integer cast.                                 | PASS: boundaries and invalid quantities/names; zero rejected over HTTP.                 | NOT EXECUTED: constraints/rollback and direct SQL negative cases.              |
| Coordinator access and direct-write denial              | PASS: existing Auth/profile/service-only pattern, SQL recheck, grants unchanged.                     | PASS: derived actor, guest/volunteer/profile denial, no raw errors; HTTP 401/403.       | NOT EXECUTED: RLS/grants/privileged RPC assertions in new and existing suites. |
| Planned nine -> protected activation -> active tenth    | PASS in source: existing assign logic reused.                                                        | Existing API-08 unit regressions included in full run; new transport tested separately. | NOT EXECUTED: full persisted 10/0/10 journey.                                  |
| Repeated/invalid/ineligible assignments                 | PASS in unchanged implementation.                                                                    | Existing API-08 regressions included in full run.                                       | NOT EXECUTED: suites 006/007/008 plus scoped new assertions.                   |
| Pickup/assignment/item/receipt history                  | PASS in source: no new writes to assignments/pickups/receipts; terminal items immutable through API. | PASS: validated minimal receipts and failed/unauthorized requests withheld.             | NOT EXECUTED: actual persisted history/FK/receipt comparisons.                 |
| AID-179/189 statistics semantics                        | PASS in unchanged helper/read contract.                                                              | Existing count/report unit regressions included in full run.                            | NOT EXECUTED: 10/6/4 -> 10/6/2 preservation through completion.                |
| Concurrent operations and merged R4 integration         | PASS in source lock-order compatibility only.                                                        | NOT EXECUTED: no hosted/combined R4 requests.                                           | NOT EXECUTED: six new races, existing races and joint R4 tests.                |

## Validation commands and results

Node `v24.13.0`, npm `11.21.3`, Deno `2.9.8`; existing installed dependencies.
No PostgreSQL/psql, Supabase CLI or Docker was available on PATH. No isolated
database was provisioned and no hosted/shared migration or test was executed.
SQL tests and concurrency scripts were inspected, not run. Generating the SQL
Editor bundle does not execute or validate SQL against PostgreSQL.

| Exact command                                                                                                                                                                                                   | Actual result                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck`                                                                                                                                                                                             | Exit 0.                                                                                                                      |
| `npm run lint`                                                                                                                                                                                                  | Exit 0.                                                                                                                      |
| `npm run build` (approved outside sandbox, worker access)                                                                                                                                                       | Exit 0; compiled, TypeScript checked and 15/15 pages generated.                                                              |
| `npm test -- --maxWorkers=1 --reporter=dot tests/unit/round-management.test.ts` (sandbox)                                                                                                                       | Exit 1; worker spawn EPERM, no tests executed.                                                                               |
| `npm test -- --maxWorkers=1 --reporter=dot tests/unit/round-management.test.ts` (approved retry)                                                                                                                | Exit 0; 71 tests passed, including four loopback HTTP requests with mocked Auth/RPC.                                         |
| `npm test -- --maxWorkers=1 --reporter=dot` (approved outside sandbox)                                                                                                                                          | Exit 0; 815 tests passed across 41 files. Default timeouts/configuration unchanged.                                          |
| `deno check --config supabase/functions/deno.json supabase/functions/_shared/round-management.ts supabase/functions/manage-distribution-round/handler.ts supabase/functions/manage-distribution-round/index.ts` | Exit 0.                                                                                                                      |
| `deno check --config supabase/functions/deno.json supabase/functions/manage-distribution-round/index.ts supabase/functions/manage-distribution-round/handler_test.ts`                                           | Exit 0.                                                                                                                      |
| `deno check --node-modules-dir=none supabase/tests/distribution_lifecycle_concurrency.ts`                                                                                                                       | Exit 0; type checking only. A generated root lockfile was removed; no dependency/lockfile changes retained.                  |
| `deno test --config supabase/functions/deno.json supabase/functions/manage-distribution-round/handler_test.ts` (sandbox)                                                                                        | Exit 1 before tests: Windows Deno named-pipe access failure/panic.                                                           |
| `deno test --config supabase/functions/deno.json supabase/functions/manage-distribution-round/handler_test.ts` (approved retry)                                                                                 | Exit 0; 2 native Deno tests passed.                                                                                          |
| `node scripts/sql-editor-tests.mjs --out "$env:TEMP\aid211-db-tests.sql"`                                                                                                                                       | Exit 0; generated synthetic bundle, not SQL execution.                                                                       |
| Targeted Prettier and `git diff --check`                                                                                                                                                                        | Exit 0; new TypeScript/Markdown files formatted and checked, tracked diff check passed. Exact formatting commands are below. |

Exact formatting commands (SQL keeps the repository's existing manual style):

```powershell
npx --no-install prettier --write docs/AID-211-distribution-lifecycle-verification.md supabase/functions/_shared/round-management.ts supabase/functions/manage-distribution-round/handler.ts supabase/functions/manage-distribution-round/index.ts supabase/functions/manage-distribution-round/handler_test.ts tests/unit/round-management.test.ts supabase/tests/distribution_lifecycle_concurrency.ts
npx --no-install prettier --check docs/AID-211-distribution-lifecycle-verification.md supabase/functions/_shared/round-management.ts supabase/functions/manage-distribution-round/handler.ts supabase/functions/manage-distribution-round/index.ts supabase/functions/manage-distribution-round/handler_test.ts tests/unit/round-management.test.ts supabase/tests/distribution_lifecycle_concurrency.ts
git diff --check
```

Each added file is also checked using
`git -c core.autocrlf=false diff --no-index --check -- /dev/null <file>`:
no whitespace errors; exit 1 only indicates added content. All 17 SQL migration
versions from the inspected main plus the new migration are unique (ignoring
the `.gitkeep` file). Local Markdown links resolve. The full unit run emitted
existing Vite config, React act, synthetic Supabase client and intentional Auth
failure-path diagnostics; none failed the serial run. No test configuration or
assertions were weakened. No packages, dependency files or generated schema
types were changed.

## Changed files and reasons

All additions are uncommitted and **not part of the tested base revision**
`82c5f1619398414ed87cc0d5d4238eff3c5f1f4a`. No commits, pushes, merges,
deployments, Jira/Notion changes or teammate approvals were performed.

| Added file                                                            | Reason                                                                                                 |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `supabase/migrations/20261213000300_distribution_lifecycle_items.sql` | Small protected lifecycle/item RPCs with transaction-time round locks; no table/schema-policy changes. |
| `supabase/functions/_shared/round-management.ts`                      | Minimal typed action/request/result/error boundary, reusing existing UUID and metadata parsers.        |
| `supabase/functions/manage-distribution-round/handler.ts`             | Protected JSON operation pipeline, SQL dispatch, safe validation/errors/CORS.                          |
| `supabase/functions/manage-distribution-round/index.ts`               | Existing verified-session/server-only service-role wiring.                                             |
| `supabase/functions/manage-distribution-round/handler_test.ts`        | Native Deno stream-cap and preflight regressions.                                                      |
| `tests/unit/round-management.test.ts`                                 | Focused contract/handler regressions and synthetic loopback HTTP checks.                               |
| `supabase/tests/013_distribution_lifecycle_items.test.sql`            | Rollback-only SQL matrix, protected activation/tenth assignment and retained-history checks.           |
| `supabase/tests/distribution_lifecycle_concurrency.ts`                | Six opt-in independent-session scenarios, lock-wait observation and history assertions.                |
| `docs/AID-211-distribution-lifecycle-verification.md`                 | Audit before implementation, contract, evidence matrix and AID-152 handoff.                            |

## AID-152 readiness and remaining verification

### Shared dev and runner follow-up

A teammate reports that R4 is on dev/main with passing tests, but dev has not
applied `20261213000150_round_report.sql`. That environment state and its test
results have not been independently verified here. A missing reporting RPC is
a migration rollout dependency, not evidence that reporting SQL should be
rewritten or its test skipped. Before applying the renamed migration, the
environment owner must inspect applied history and actual function existence,
including any application under the former colliding `00100` version.

[PR #39](https://github.com/rawanb8/techtalks-aid-ledger/pull/39) was inspected
read-only: head `73ab6e070bffcc0597c102b7a5867616c0845ed2`, merged as
`433c078f147c8f4261cf16a80841b4a274d26429`. Its four-line runner change clears
`private.beneficiary_status_events`, if present, before fixture household/staff
deletion, inside the existing rolled-back suite block. This fixes the audit-table
FK dependency during fixture reset; it does not install reporting functions.
It is absent from this feature branch's base. Use the reviewed updated main
runner, R4 code and correctly ordered migrations for combined database evidence.
No teammate code was copied, no merge or history repair was performed, and no
shared-dev migration/test was run in response to this follow-up. The earlier
815-unit-test result remains local evidence on the recorded base plus additions.

### Remaining acceptance gates

The missing backend paths are implemented and reviewable. **AID-152 integrated
acceptance is not ready to claim PASS**: isolated SQL/concurrency execution,
joint execution with the newer main/R4 code, approved transport/UI integration,
and actual authenticated staging evidence remain required. Existing source
coverage and synthetic HTTP mocks cannot establish those outcomes.

For the environment owner/Yasmine: synchronize this feature branch with reviewed
main through the normal team process, inspect migration ordering/history, apply
all migrations only to a verified disposable synthetic database, and execute
the complete database suites including main's 011/012 and the new 013. Run the
six new races plus existing assignment/pickup races. Preserve the original
pickup/assignment/item identities in readback evidence. Prior AID-140/141 or
Yasmine R4 results are historical evidence, not passes for this new migration.

```powershell
# Only after an isolated stack is configured and verified:
supabase test db
# Or execute the generated bundle only on that isolated synthetic project.

# Existing opt-in pattern; do not set these to a shared/production database:
$env:AID211_DATABASE_TARGET = 'isolated-synthetic-only'
$env:AID211_TEST_DATABASE_URL = '<verified disposable database connection string>'
deno test --no-lock --node-modules-dir=none --allow-env --allow-net supabase/tests/distribution_lifecycle_concurrency.ts
```

For Aya: agree API-07/09 transport naming and types, then wire only the approved
lifecycle/item controls in the relevant frontend task. Use stored-state readback
after uncertainty and existing active-round assignment transport; never enable
direct REST writes or let mutation receipts replace live reporting totals.
For AID-152: capture the real create-nine -> planned items -> activation ->
active tenth journey, negative cases and completed history from the same tested
revision/environment. Full registration/QR/report end-to-end acceptance and
new screens are outside this task.

No Playwright/device or hosted Auth/Edge/database calls were performed here.
There is no checked-in Supabase project config or CI workflow providing an
isolated DB job in this base. Team approval and independent review remain pending.

## Suggested commit and PR

Commit: `feat(AID-211): protect distribution lifecycle and planned aid items`

PR title: `AID-211: enforce round transitions and planned-only aid items`

> Audit found that round states and item quantity/uniqueness constraints existed,
> but there were no protected lifecycle or item-management operations. Add two
> small coordinator-checked service-only RPCs and one typed Edge endpoint with
> row locking, exact TDD transitions and planned-only int32 item edits.
>
> Preserve existing creation/assignment, immutable receipts, pickups, RLS/table
> grants and AID-179/189 reporting semantics. Add focused handler/HTTP/Deno
> tests, rollback-only SQL for protected activation and the active tenth
> assignment, and opt-in concurrency scenarios. See the AID-211 evidence matrix
> for actual results, unexecuted database checks and the exact tested base.
>
> API-07/09 transport agreement with Aya, fresh isolated database/security QA,
> and combined main/R4 verification remain pending before AID-152 acceptance.
> No frontend changes, deployment or teammate approval are included.
