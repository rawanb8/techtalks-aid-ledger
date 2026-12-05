# AID-129 — Eligible beneficiary assignment

Branch: `feature/AID-129-eligible-beneficiary-assignment`, based on AID-128 commit
`e1d3b2d`. The working tree was clean before this task. Historical migrations and
the AID-128 creation/idempotency contract are preserved. Nothing is deployed,
pushed, merged or marked Done by this implementation.

## Scope and removal decision

The merged [distribution write contract](distribution-write-security.md) and
[`reference/distribution-writes.sql`](reference/distribution-writes.sql) govern
API-08. The [AID-129 task](https://rawanb248-1795022062951.atlassian.net/browse/AID-129)
describes eligible assignment, with no removal acceptance criterion. The contract
explicitly leaves removal promotion to a separately agreed scope. This change
implements **`action: "assign"` only**. `remove` is rejected with INVALID_INPUT;
no removal RPC, membership deletion or pickup mutation is added. Track protected
removal, its explicit confirmation UI and pickup/removal races as a separate
follow-up. The reference describes that future behavior, not a deployed operation.

The older Jira wording about rejecting duplicates does not override the merged
contract: repeated IDs are deduplicated, and existing memberships are counted as
no-ops, including households that later became inactive or confirmed duplicates.
Database uniqueness prevents a second membership and preserves its original ID.

## API and integrity

`POST /functions/v1/manage-round-assignment`, with a verified bearer session and
`Content-Type: application/json`:

```json
{
  "action": "assign",
  "round_id": "10000000-0000-4000-8000-000000000001",
  "beneficiary_ids": ["20000000-0000-4000-8000-000000000001"]
}
```

All three fields are required and no other fields are accepted. Validate nonempty
UUID arrays, reject null/nested/malformed entries and reject more than 1,000 raw
submitted IDs before deduplication. Creation idempotency keys are not used here.

The HTTP handler verifies `auth.getUser(token)`, reads a trusted coordinator
profile and derives the actor solely from that session. It calls
`public.assign_round_households` exactly once through a server-only service client.
The RPC rechecks `private.staff_role_of`, locks the round FOR UPDATE, accepts only
planned/active status, and reuses AID-128's `private.distribution_ids`,
`private.add_round_assignments` and `private.round_stats`. Household locks are
acquired in UUID order. Missing, inactive and duplicate **new** members reject
the whole batch; pending duplicate reviews do not block active households.
Existing memberships remain untouched. No pickup row is updated or deleted.

HTTP 200 returns the approved `{success:true,data:{round,added_count,
already_assigned_count,rejected_count:0,assignments,stats}}` envelope with no
`replayed` field. `assignments` contains only inserted row identities; global
assigned/completed/pending totals come from stored memberships and pickups.
Receipt parsers validate round, counts, requested IDs and assignment identities
at both boundaries. Counts are a transaction-time snapshot; the UI refetches
authoritative records after success.

Errors use stable codes, safe messages and allowlisted requested-ID/reason
details only. AL400/403/404 map to INVALID_INPUT/FORBIDDEN/ROUND_NOT_FOUND. AL409
must identify ROUND_NOT_ASSIGNABLE or HOUSEHOLDS_NOT_ELIGIBLE. Unknown or malformed
detail fails closed as INTERNAL. Lock/serialization/connection failures map to
SERVICE_UNAVAILABLE. No raw SQL, stack traces, request bodies or credentials are
logged or returned. Actual and advertised body size are bounded at 64 KiB; the
streaming reader is shared with creation. CORS requires an explicit
`ALLOWED_ORIGINS` allowlist and every response/preflight is `Cache-Control: no-store`.

The new migration is `supabase/migrations/20261206000100_assign_round_households.sql`.
The write RPC is SECURITY DEFINER with empty search_path and service_role-only
EXECUTE. PUBLIC, anon and authenticated cannot execute it. Existing SELECT-only
browser grants, RLS, unique membership and pickup constraints remain unchanged.

## Live picker integration

The existing assignment route still pointed to demo state at the start of AID-129.
The promised live picker adapter was absent. This task adds the narrowly scoped
`public.distribution_assignment_candidates(uuid,jsonb)` read RPC, rather than
fetching all beneficiaries into the browser or substituting synthetic records.
It is STABLE **SECURITY INVOKER**, requires a coordinator, and uses existing
SELECT grants/RLS. It is executable by authenticated only; volunteers and missing
profiles fail its coordinator guard. Existing team-owned API-06/API-11 adapters
and their native PostgREST arrays remain unchanged.

Query fields mirror `BeneficiaryQuery`, plus `page`, `pageSize` (25/50/100) and
`selected_ids` (at most 1,000 explicit UUIDs). The response is a read projection:
`round`, `stats`, `items`, `total`, `eligibleTotal`, `page`, `pageSize`, `pageCount`,
and independent `areas`. Each item contains only ID, family name, area, status,
creation date, pendingDuplicateReview, assignedToRound and eligible. No phone,
QR token or registrar is projected. Pending reviews inspect either pair member.
Counts are independent of result pages. Missing rounds fail; page numbers clamp
after result shrinkage. Query types/enums/fields are validated in SQL.

Search uses all case-insensitive whitespace-delimited tokens against combined
name, UUID text and area. Name/area ordering uses PostgreSQL lower-case text with
C collation and UUID tie-breaking; area sorts use family name as a secondary key.
This is deterministic server ordering, rather than the old demo's locale/numeric
JavaScript collator. Newest/oldest use actual registration timestamps.

The live screen composes the existing `BeneficiaryAssignment`, filters, review,
selected-household list and pagination. It retains explicit selections across
server pages and caps the combined selection at 1,000. All-matching reads are
bounded to ten 100-row pages, disabled above the cap and never silently truncate.
Read failures retain existing selection without synthetic fallback. These reads
express selection intent, not a durable snapshot token; concurrent changes are
always checked in the atomic mutation.

This resolves the picker needed for **existing-round assignment**. It does not
expand AID-128 into an unsaved-round picker; its optional initial-selection UI
dependency remains separate. API-07 activation/status changes and live QR pickup
verification remain outside this task.

## Uncertain outcomes

Submissions are disabled synchronously while pending. HTTP validation/permission/
eligibility failures retain selection. Rate limiting offers an explicit retry.
A lost response, invalid receipt or 5xx result means **unknown outcome**, not proof
of rollback. The client performs no automatic replay. The existing submission
lock blocks confirmation and selection edits until reconciliation or return to
the authoritative round view.

"Check stored assignments" issues read-only selected-ID queries, refreshes round
state and totals, removes already-stored memberships from the remaining selection,
and returns to selection. Failed reconciliation keeps submission blocked. A
remaining addition requires a new explicit review and confirmation; reconciliation
never sends a write. This avoids undoing another coordinator's intervening work.
Success records real added/already-assigned counts, invalidates existing read hooks
and navigates to the stored round detail. It never increments demo counters or
clears pickup history.

## Tests and safe hosted verification

Use synthetic records exclusively. No database was contacted and no Supabase
local stack was started for this task. The opt-in database tests require an
explicitly authorized disposable hosted project, PostgreSQL client tools and
Supabase CLI (the latter two are unavailable on PATH in this workspace).

```powershell
npm run lint
npm run typecheck
npm test -- --maxWorkers=2 --testTimeout=30000
npm run build
npx --no-install playwright test --config=playwright.distributions.config.ts
deno check --config supabase/functions/deno.json supabase/functions/manage-round-assignment/index.ts supabase/functions/create-distribution/index.ts supabase/tests/assign_round_concurrency.ts
deno test --config supabase/functions/deno.json supabase/functions/manage-round-assignment/handler_test.ts supabase/functions/create-distribution/handler_test.ts
```

Browser checks use loopback-only synthetic Auth/PostgREST and the actual creation
and assignment HTTP handlers backed by a synthetic persistence fixture. They do
not prove deployed SQL, RLS or concurrency. pgTAP tests adapt only creation/
assignment reference assertions, never undeployed removal functions.

After separately verifying the approved isolated target and migration history,
set `AID129_TEST_DATABASE_URL` securely without printing it. AID-128 must precede
the new migration. Review all pending migrations before applying:

```powershell
supabase db push --db-url "$env:AID129_TEST_DATABASE_URL" --dry-run
# Only after target authorization and review:
supabase db push --db-url "$env:AID129_TEST_DATABASE_URL"
psql "$env:AID129_TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/007_round_assignment.test.sql
# Also run existing 001–006 suites in the same isolated project and inspect TAP results.
$env:AID129_DATABASE_TARGET = 'isolated-synthetic-only'
deno test --allow-env=AID129_DATABASE_TARGET,AID129_TEST_DATABASE_URL --allow-net --config supabase/functions/deno.json supabase/tests/assign_round_concurrency.ts
Remove-Item Env:AID129_DATABASE_TARGET
```

Inspect TAP `not ok`, plan and finish, not just psql's exit status. The independent
session test observes PostgreSQL Lock wait events for competing assignments,
round completion, inactive/duplicate decisions and an aborted competing write.
It leaves fresh synthetic committed fixtures for inspection in the disposable
project. Record environment name, commit, migrations and full results without
credentials. Then verify real deployed coordinator/guest/expired/volunteer/
no-profile requests, direct-browser RPC denial, eligibility rollback and readback.

No shared durable rate limiter exists in this checkout. Both handlers expose
a tested limiter dependency/429 Retry-After contract; the entry points cannot
wire one until the shared infrastructure is supplied. This remains a production
readiness dependency. No process-local limiter is presented as shared protection.

Deployment, only after review and explicit authorization:

```powershell
supabase secrets set --project-ref <approved-project-ref> --env-file <ignored-approved-secrets-file>
supabase functions deploy manage-round-assignment --project-ref <approved-project-ref> --import-map supabase/functions/deno.json
```

The secret file must contain approved `ALLOWED_ORIGINS` and any agreed shared
limiter settings. Platform service credentials remain server-side. The creation
handler now imports the shared bounded reader: deploy its reviewed bundle too
if publishing that source revision. Do not weaken session verification.

Suggested commit: `feat(distributions): implement eligible household assignment (AID-129)`.

## File map and review

Verification on 6 December 2026:

| Check                                                                          | Result                                                                                                                                         |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test -- --maxWorkers=2 --testTimeout=30000 --reporter=dot`                | Exit 0; **519 passed across 33 files**, 83.94 seconds.                                                                                         |
| `npm run lint`                                                                 | Exit 0; zero errors and one pre-existing `no-unused-expressions` warning in `tests/unit/assignment-submission.test.tsx:121`.                   |
| `npm run typecheck`                                                            | Exit 0.                                                                                                                                        |
| `npm run build`                                                                | Exit 0; production compilation, TypeScript and 15/15 generated pages succeeded.                                                                |
| `npx --no-install playwright test --config=playwright.distributions.config.ts` | Exit 0; **16 passed**, 2.4 minutes, including creation regressions and all six assignment browser scenarios. Loopback synthetic services only. |
| Deno checks for both write entry points and `assign_round_concurrency.ts`      | Exit 0.                                                                                                                                        |
| Native Deno creation/assignment handler tests                                  | Exit 0; **4 passed, 0 failed**.                                                                                                                |
| `git -c core.autocrlf=false diff --check`                                      | Exit 0.                                                                                                                                        |
| pgTAP, independent-session SQL races, deployed Supabase verification           | **NOT RUN**: no authorized isolated hosted database target or deployment; PostgreSQL/Supabase CLI unavailable on PATH.                         |

Initial test attempts exposed and resolved an accessible checkbox-label mismatch,
two test-only TypeScript mistakes, an overloaded one-second readiness wait, and a
browser assertion that also matched Next.js's route announcer. These earlier
failures are not counted as passing verification. The full unit rerun above ran
after fixes with build/browser jobs stopped. No SQL syntax, RLS or concurrency
runtime pass is inferred from mocks, browser fixtures or static checks.

- `supabase/migrations/20261206000100_assign_round_households.sql`: service-only
  assignment RPC and coordinator-guarded invoker read projection.
- `supabase/functions/manage-round-assignment/{index,handler,handler_test}.ts`:
  server wiring, protected API-08 HTTP handler and native Deno checks.
- `supabase/functions/_shared/round-assignment.ts`: request/receipt/error types and
  defensive validation shared with the frontend.
- `supabase/functions/_shared/distribution-http.ts` and
  `supabase/functions/create-distribution/handler.ts`: share the bounded streaming
  reader between API-05 and API-08; creation behavior remains covered by regressions.
- `supabase/tests/007_round_assignment.test.sql`: 50 creation/assignment/read/RLS
  assertions, adapted to implemented-source scope. **NOT RUN** here.
- `supabase/tests/assign_round_concurrency.ts`: opt-in independent PostgreSQL
  sessions and observed lock waits. Type-checked; **NOT RUN** against a database.
- `src/features/distributions/round-assignment.ts`: authenticated mutation
  transport, validated receipts, allowlisted errors and no automatic replay.
- `src/features/distributions/assignment-candidates.ts` and
  `use-assignment-candidates.ts`: minimal paginated read adapter and hook.
- `src/features/distributions/use-distribution-reads.ts`: export the existing
  authenticated/invalidation-aware read lifecycle for the candidate hook.
- `src/features/distributions/components/LiveBeneficiaryAssignment.tsx`,
  `LiveHouseholdPicker.tsx`, and `StoredDistributionDetails.tsx`: connect real
  assignment navigation, server pagination, cross-page selection and reconciliation.
- `src/features/distributions/components/BeneficiaryAssignment.tsx` and
  `AssignmentReview.tsx`: retain the established interface while adding an
  injectable live picker, explicit reconciliation and ineligible-selection guards.
- `src/features/distributions/assignment-submission.ts`: preserve counts from
  confirmed receipts and release uncertain submission locks only after reads.
- `src/features/distributions/distribution-session.tsx`: announce actual
  added/already-assigned counts without incrementing synthetic data.
- `app/(dashboard)/distributions/[roundId]/{page,assign/page}.tsx`: retain server
  coordinator guards and render live detail/assignment compositions.
- `tests/unit/manage-round-assignment-handler.test.ts` and
  `tests/unit/live-round-assignment.test.tsx`: HTTP security/contract and browser
  transport/picker/reconciliation coverage.
- `tests/e2e/round-assignment.spec.ts`,
  `tests/e2e/support/distribution-server.mjs`, and
  `playwright.distributions.config.ts`: actual HTTP handler with synthetic service
  fixtures, active-round addition, eligibility drift, history and lost-response checks.
- `docs/distribution-write-security.md`, `distribution-backend-contract.md`,
  `permissions.md`, and this document: record current implementation and scope.

Suggested PR title: `AID-129: Implement protected eligible beneficiary assignment`.

Suggested description:

> Connect existing-round beneficiary assignment to a coordinator-protected API-08
> function and one atomic service-only SQL transaction. Preserve existing membership
> and pickup identities, return stored totals, and add an RLS-bound paginated picker
> using the existing interface. Unknown write outcomes require read reconciliation
> and a new explicit confirmation of remaining additions.
>
> Assignment removal remains a separate follow-up. Shared durable throttling and
> hosted SQL/RLS/concurrency verification remain required before production readiness.
