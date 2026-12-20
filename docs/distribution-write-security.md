# Distribution writes — final contract proposed for approval (AID-127 / AID-139)

**AID-128 implementation:** Creation-specific SQL, Edge Function and browser retry
handling are now implemented in this checkout. See [AID-128 delivery notes](AID-128-creation.md)
for actual scope, verification and unresolved shared throttling / live picker
dependencies. Removal SQL below remains reference-only; no deployment
or completed runtime acceptance is implied by this update.

**Status (reconciled 6 December 2026):** AID-127 records approval of the API-05/08
contract from merged PR #20; the approval-pending wording in the original revision
is historical. Creation and assignment implementations are described below.
Removal remains reference-only. Contract approval does not establish deployment,
runtime acceptance, or a shared TDD update. AID-179's revised statistics semantics
require separate team agreement. See [AID-150](AID-150-contracts-and-ownership.md).

**AID-129 implementation:** API-08 assignment, its protected RPC and live existing-round
picker are now implemented. Assignment removal is deferred under AID-218.
See [assignment implementation and verification](AID-129-assignment.md); code in
this checkout is not evidence of a Supabase deployment or hosted verification.

**Sources:** [PR #20](https://github.com/rawanb8/techtalks-aid-ledger/pull/20) at `dabc24dfcd46aa2138aa317120a31629966bffde`, [AID-111 frontend contract](distribution-backend-contract.md), [AID-72 permissions](permissions.md), [AID-127](https://rawanb248-1795022062951.atlassian.net/browse/AID-127), [AID-139](https://rawanb248-1795022062951.atlassian.net/browse/AID-139), PRD R3/BR-01/02 and TDD §§4.1–4.3, 5.1, 6, 7 and 8. The original sketch reported 25 pgTAP passes and four concurrency experiments; those results do not verify this revision.

## 1. Decisions to ratify

| Question | Decision proposed for approval |
|---|---|
| Write route | API-05 `POST /functions/v1/create-distribution`; API-08 `POST /functions/v1/manage-round-assignment`. No direct browser writes. |
| Create and initial assignments | One transaction; optional explicit selection, empty array permitted. Always planned. Production UI creates an empty round and continues directly to assignment. |
| Batch semantics | All-or-nothing for new ineligible assignments or protected removals. Reject invalid input first. |
| Existing membership | No-op, even if the existing member has since become inactive/duplicate. Never create a second assignment or change pickup history. New assignments require active households. |
| Limit | 1,000 raw submitted IDs before deduplication. Reject null, malformed, nested or oversized arrays. |
| Create retry | Required UUID Idempotency-Key per actor/logical creation. Canonical JSON payload, one transaction for key, round, assignments and receipt. Replay immutable original receipt. |
| Retention | At least seven days; do not purge keys in Sprint 3. A future cleanup must not silently permit reuse of an expired creation key: retain a tombstone or introduce a safe server-issued expiry protocol first. |
| Assign/remove retry | No mandatory key in MVP. No automatic mutation replay after uncertain outcome; reconcile membership first and explicitly confirm any remaining change. |
| Selection tokens | Deferred; no token input, no 410 token expiry contract. Keep explicit selection IDs across pages, cap at 1,000. |
| Dates | Valid finite ISO calendar dates (0001–9999); past dates allowed with a UI warning, not a backend rejection. |
| Picker | Coordinator-guarded read-only security-invoker projection; minimal fields and existing RLS. |
| Removal | API-08 action `remove` defined below, including atomic protection of completed pickup history. Future reference only; assignment removal is deferred under AID-218. |
| API-07/09 | Protected transitions allow planned to active or cancelled, and active to completed; aid-item CRUD is planned-only. Preserve memberships and pickup history. Metadata editing is deferred. |

AID-127 is a contract approval gate. It is not approval to deploy, or evidence that R3 is complete. API-07 activation is a separate implementation dependency for an entirely user-driven active-round workflow; test R3 assignment to an already-active synthetic round without inventing an activation route. Track the protected activation operation before declaring the full R3 journey complete.

## 2. Authorization and transport

Both endpoints accept JSON POST only. Verify Supabase bearer session on the server, derive actor ID from that session, check a trusted `public.users` coordinator profile, and recheck `private.staff_role_of(actor)` inside each privileged SQL function. Guests/expired sessions receive 401; authenticated volunteers, missing staff profiles and other roles receive 403. Never accept actor, role, creator, status, counts, assignment timestamps or eligibility flags from the caller. Use service role only server-side. Maintain existing SELECT-only browser grants and RLS; revoke EXECUTE from PUBLIC/anon/authenticated for privileged SQL and private helpers; grant public write RPCs to service_role only. Keep private request receipts inaccessible to browsers. Use approved CORS origins, JSON and Cache-Control: no-store; cap body size at 64 KiB, apply shared per-staff throttling (initial suggested limit 30 mutations/minute, tune on dev, 429 with Retry-After). Redact request bodies, key/payload, personal data and credentials from logs. Preflight is not a business operation.

Validate exact JSON types and allowlisted keys before casting; reject unknown fields, null selection, invalid UUIDs, non-calendar dates, control characters, and malformed/oversized bodies. For a name, collapse whitespace and trim; require at least two non-whitespace characters, at most 150 total characters after normalization, and no raw control characters. Raw name capped at 1,000 characters to bound work. Count Unicode characters consistently with PostgreSQL `char_length`; no locale-specific normalization beyond the documented whitespace rule. The DB function repeats semantic checks, including the normalized column length, date range and ID bounds. PostgreSQL date parsing is not an excuse to accept non-ISO strings at HTTP boundary.

## 3. API-05 — create distribution

`POST /functions/v1/create-distribution`

Headers: `Authorization: Bearer <session>`, `Content-Type: application/json`, `Idempotency-Key: <uuid>` (required).

```json
{"name":"Winter aid","distribution_date":"2026-12-10","beneficiary_ids":["20000000-0000-4000-8000-000000000001"]}
```

`name` and `distribution_date` required. `beneficiary_ids` may be omitted (Edge maps omission to `[]`); explicit null is invalid. An empty array creates a round with zero assignments. The SQL argument always receives an array, never NULL. Server deduplicates and sorts. No `status` input; new round is `planned`.

HTTP 201 for first commit; HTTP 200 for a replay with the same actor, key and canonical payload. Both return this envelope (replay sets `replayed: true`):

```json
{
  "success": true,
  "data": {
    "round": {"id":"10000000-0000-4000-8000-000000000001","name":"Winter aid","distribution_date":"2026-12-10","status":"planned"},
    "added_count":1,"already_assigned_count":0,"rejected_count":0,
    "assignments":[{"id":"40000000-0000-4000-8000-000000000001","round_id":"10000000-0000-4000-8000-000000000001","beneficiary_id":"20000000-0000-4000-8000-000000000001","assigned_at":"2026-12-05T10:00:00Z"}],
    "stats":{"assigned":1,"completed":0,"pending":1},"replayed":false
  }
}
```

`assignments` contains only newly inserted assignments, not the entire membership list. `added_count` equals its length. `rejected_count` is zero on all success responses; errors report rejected IDs instead. `stats` counts all stored assignments and pickups, irrespective of current beneficiary status. It is a transaction-time snapshot, not a guarantee of future state. Return up to 1,000 assignment identities (bounded by request); no pagination or result token needed for this receipt. Do not use receipt rows as the complete membership list.

**Replay:** The immutable receipt may contain historical assignments, status or totals. Do not overwrite current UI state with replayed stats. Refetch authorized list/detail/membership reads after every successful write, particularly replay. Preserve the same key and canonical input across network uncertainty. Use the returned round ID to reconcile; names/dates are not unique. Same key with different canonical input returns 409. The SQL stores canonical JSON rather than MD5 to avoid hash collisions and inconsistent canonicalization. The key claim and result commit atomically; a failed create releases its key via rollback. No automatic key cleanup in S3. AID-214 persists a versioned coordinator-scoped envelope containing the request UUID and original normalized empty-round name/date with an empty beneficiary ID array in sessionStorage before dispatch. Reload validates the envelope and offers an explicit API-05 replay with the same key and payload. The handler derives the actor from the verified token, and SQL scopes the receipt and locks by actor/key. A 200 replay confirms the original commit; a 201 confirms completion of the same logical attempt. A rejection after uncertainty does not establish the original request failed. Restore failures (including legacy key-only markers) block creation; storage errors can be retried. Clear the envelope on definitive resolution or successful sign-out when storage is accessible. Refetch current round details and statistics and continue by the returned ID. Closed tabs, cleared storage and cross-device recovery remain outside scope. See [AID-128 creation and AID-214 recovery](AID-128-creation.md#retry-and-reconciliation).

## 4. API-08 — add assignments (removal reference deferred)

`POST /functions/v1/manage-round-assignment`

```json
{"action":"assign","round_id":"10000000-0000-4000-8000-000000000001","beneficiary_ids":["20000000-0000-4000-8000-000000000001"]}
```

Required exact fields: action (`assign` or `remove`), round_id UUID, nonempty UUID array. Planned and active rounds allow mutation; completed/cancelled reject. No token or `Idempotency-Key` required. Assignment success HTTP 200 uses the API-05 envelope, omitting `replayed`; `round` has the current stored summary, `assignments` contains only newly added rows. Existing membership is a no-op with `already_assigned_count`, even after household status changes. Unknown/inactive/duplicate IDs with no existing membership reject the whole batch. Pending duplicate warnings alone never block active households.

For removal, send the same shape with `action: "remove"`. A requested household without a membership in the round (including an unknown valid UUID) is explicitly counted as already unassigned; do not create any record. Existing membership can be removed even when the household is inactive/duplicate, but only if it has no pickup. If any requested assignment has a pickup, reject the entire batch. Never delete a pickup or a completed assignment. No historical rows modified as a side effect. HTTP 200 example:

```json
{
  "success":true,
  "data":{
    "round":{"id":"10000000-0000-4000-8000-000000000001","name":"Winter aid","distribution_date":"2026-12-10","status":"planned"},
    "removed_count":1,"already_unassigned_count":0,"rejected_count":0,
    "removed_beneficiary_ids":["20000000-0000-4000-8000-000000000001"],
    "stats":{"assigned":0,"completed":0,"pending":0}
  }
}
```

A removal is a deliberately authorized membership mutation, not a rollback of creation. Require explicit UI confirmation. Do not silently remove and re-add historical memberships. On a timeout, refetch membership and counts, show current state and confirm any outstanding additions/removals. Blind replay could undo a different coordinator's intervening removal/re-addition. A 409 is not partial success; retain user selection and show rejected reasons.

## 5. Stable errors

Every protected write failure uses `{ "success": false, "error": { "code": "...", "message": "...", "details": ... } }`. `details` omitted unless allowlisted. Never return raw SQL error/details/hint, stack trace, token or role internals. `details.rejected` is a bounded array of requested beneficiary IDs and stable reason values only. The frontend branches on code, not message.

| HTTP | Code | Meaning |
|---|---|---|
| 400 | INVALID_INPUT | Missing/wrong fields, invalid UUID/date/name/array or missing create key |
| 401 | SIGN_IN_REQUIRED | Missing or invalid staff session |
| 403 | FORBIDDEN | Not a coordinator |
| 404 | ROUND_NOT_FOUND | Target round does not exist (authorized coordinator only) |
| 405 | METHOD_NOT_ALLOWED | Non-POST business request |
| 409 | ROUND_NOT_ASSIGNABLE | Round not planned/active |
| 409 | HOUSEHOLDS_NOT_ELIGIBLE | New members missing/inactive/duplicate |
| 409 | PICKUP_HISTORY_PROTECTED | Requested removal includes completed pickup |
| 409 | IDEMPOTENCY_KEY_REUSED | Same key with different canonical create input |
| 413 | PAYLOAD_TOO_LARGE | Body exceeds transport cap |
| 429 | RATE_LIMITED | Shared throttle; Retry-After |
| 500 | INTERNAL | Unexpected failure; do not assume write failed |
| 503 | SERVICE_UNAVAILABLE | Known transient service failure; reconcile uncertain outcome |

```json
{"success":false,"error":{"code":"HOUSEHOLDS_NOT_ELIGIBLE","message":"Some households cannot be assigned.","details":{"rejected":[{"beneficiary_id":"20000000-0000-4000-8000-000000000001","reason":"household_duplicate"}]}}}
```

Reasons: `not_found`, `household_inactive`, `household_duplicate` (assign); `pickup_exists` (remove). SQL AL400/403/404 map to the stated errors. Parse AL409 DETAIL JSON defensively and allowlist reason and shape; malformed/unrecognized detail maps to INTERNAL. Never send arbitrary DETAIL text. Network failure is not an HTTP response; UI uses unknown outcome, not a fake success or generic failed transaction assertion.

## 6. Transaction and lock design

Use one RPC call per mutation. Creation claims the actor/key first, creates planned round and adds initial assignments within one transaction. Assignment/removal lock existing round `FOR UPDATE`, then households by sorted UUID `FOR SHARE`, then relevant assignments (removal uses `FOR UPDATE`). Recheck status and eligibility after locks. All writers, future activation/status changes and QR pickup must participate in compatible locking. The unique `(round_id, beneficiary_id)` constraint and unique pickup assignment FK remain. The lock order reduces deadlock risk; it does not prove deadlocks impossible. Test concurrent changes, handle transaction aborts without claiming success, and reconcile before retry. Stats are computed inside the transaction, not stored counters. AID-179 retains all assignments in `assigned` and all pickups in `completed`; `pending` counts only active households with no pickup. Thus `completed + pending <= assigned`. See [AID-179 rollout and contract agreement](AID-179-pending-totals.md). No direct write grants are expanded.

Reference code: [`reference/distribution-writes.sql`](reference/distribution-writes.sql). Do not apply it over a previous experimental `private.request_keys` table without a reviewed migration. If any developer already installed the original sketch, inspect the schema and write an explicit forward migration; do not blindly drop test data or use IF NOT EXISTS to hide incompatible columns.

## 7. Frontend read handoff and scope boundaries

Aya and Rama should use the existing AID-111 query model. API-06/API-11 authorized reads remain native PostgREST arrays where already used; the write envelope is not a new PostgREST response format. Define read-only coordinator projections in implementation, using security invoker and current RLS; do not bypass with service-role browser credentials. Return minimal round id/name/date/status plus authoritative assigned/completed/pending counts independently of pages. Picker projection: id, family_name, area, status, created_at, pendingDuplicateReview (pending pair on either side), assignedToRound, eligible. Eligibility = active, not assigned, and planned/active target; in unsaved creation context there is no target membership. Keep AID-111 search/filter/sort/pagination semantics (25/50/100 page size, stable ID tie-break, total and eligibleTotal across the full filtered result). No phone or QR token. Use explicit selected IDs across pages and cap selection at 1,000; disable all-matching beyond cap rather than silently truncating. Exact read routes and typed adapters are AID-119/122 integration decisions; this document does not falsely claim those routes are implemented.

## 8. Implementation and evidence

- AID-127/AID-139: ratify this revision together; resolve merge conflicts on PR #20 against current main, update relevant TDD routes and share the contract with Aya/Rama.
- AID-128: promote reviewed creation RPC and private receipt table to an ordered migration; implement protected Edge Function with typed validation/envelope.
- AID-129: promote assignment RPC; removal is deferred under AID-218. The removal reference is included to resolve API-08 semantics, not evidence of production implementation. No frontend removal UI assumed.
- AID-130: implement request-key retry behavior, consistent transaction lock ordering, safe failure handling and reconciliation.
- AID-131: run existing and revised pgTAP suites, Edge Function request/response tests, and dev readback tests, including a tenth eligible household added after activation. Record exact commit and environment.
- AID-140/141: Yasmine reviews final migration and independently exercises permission, eligibility and concurrent mutation/round/household/pickup races. Never run reference experiments against real beneficiary records.

Original evidence remains attributed to Yasmine's PR #20, not rerun here. The updated reference tests and concurrency plan must be executed in an isolated database before merging implementation. See [reference verification](reference/distribution-verification-plan.md).
