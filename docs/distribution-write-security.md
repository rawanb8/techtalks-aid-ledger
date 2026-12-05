# Distribution writes: security decisions (AID-139)

**Status:** proposal from the database/security side, answering the open questions
in [distribution-backend-contract.md](distribution-backend-contract.md) (AID-111).
It needs Rawan's approval (AID-127) before S3-01 is built. Nothing here is
deployed. A tested reference sketch is in [`reference/`](reference/).

## Decisions at a glance

| # | Question in AID-111 | Decision |
| --- | --- | --- |
| 1 | API-05: direct `POST /rest/v1/distribution_rounds` or a protected write? | **Protected write.** `POST /functions/v1/create-distribution` (your preferred proposal) → `public.create_distribution_round(...)`. Browser grants stay read-only. |
| 2 | Atomic create-with-assignments? | **Yes.** Round and households are saved in one transaction. An empty selection is allowed. |
| 3 | API-08 assign | `POST /functions/v1/manage-round-assignment` with `action: "assign"` → `public.assign_round_households(...)`. Removal comes later and follows the same pattern. |
| 4 | Ineligible households in a batch: reject all or partial? | **Reject all**, with a list of every rejected ID and its reason. Nothing is written. |
| 5 | Already-assigned households? | **Safe no-op**, reported as `already_assigned_count`. |
| 6 | Batch limit | **1000** IDs per request, deduplicated on the server. The frontend's 500-household case fits. |
| 7 | Idempotency | **Required for create:** an `Idempotency-Key` (UUID) per logical creation. Same key and input replays the stored result. Same key with different input returns 409. Assign doesn't need a key, because it is already idempotent (decision 5). |
| 8 | Selection snapshot tokens | **Not in the MVP.** Explicit IDs up to 1000 cover the agreed cases. Revisit if NGOs need larger rounds. |
| 9 | Picker read projection | A **security invoker** RPC or view, so RLS still applies. It needs no service role, because coordinators can already read these tables. Yours to shape. |
| 10 | API-07 status edits, API-09 items | Same rule: **no direct browser `PATCH`/`POST`**. Protected functions when they are built (see "Later"). |

## Write path

```
Browser (coordinator session)
  → Edge Function: verifies the session token, takes the user ID from it
  → SQL function: SECURITY DEFINER, executable by service_role only, re-checks the coordinator role
  → tables (the browser's grants stay SELECT-only)
```

This is the AID-72 pattern already used by `review-duplicate` and
`register-beneficiary`. The client never sends `created_by`, a role, eligibility
flags or totals. The server derives all of them.

### No grant or RLS changes

- `authenticated` keeps **SELECT only** on `distribution_rounds`, `round_items`,
  `round_beneficiaries` and `pickups`. Tested: direct inserts are refused (42501).
- The new functions are `REVOKE`d from `PUBLIC`, `anon` and `authenticated`, and
  granted to `service_role` only. Tested: calling them from the browser role is
  refused.
- The idempotency table lives in `private` with no grants. Tested: unreadable from
  the browser role.

## Rules enforced inside the transaction

**Create** (`create_distribution_round(name, date, beneficiary_ids, actor, idempotency_key)`):
1. The caller is a coordinator (AL403).
2. Name has 2 to 150 non-whitespace characters and no control characters, and
   spaces are tidied. Date is required (AL400). The key is required (AL400).
3. The idempotency key is claimed **first** (see below).
4. The round is inserted as `planned`, with `created_by` set to the verified caller.
5. Households are validated and added as for assign. Any failure rolls back the
   round too.

**Assign** (`assign_round_households(round_id, beneficiary_ids, actor)`):
1. The caller is a coordinator (AL403). The round exists (AL404).
2. The **round is locked** (`FOR UPDATE`) and must be `planned` or `active`
   (AL409 `round_not_assignable`).
3. IDs are deduplicated, at most 1000 (AL400).
4. **Households are locked** (`FOR SHARE`, in ID order). Each must exist and be
   `active`, otherwise AL409 `households_not_eligible` with a list like
   `[{beneficiary_id, reason: "not_found" | "household_inactive" | "household_duplicate"}]`.
   Pending duplicate reviews do **not** block assignment (TDD 7.1).
5. `INSERT … ON CONFLICT (round_id, beneficiary_id) DO NOTHING`. Existing members
   are counted, never duplicated.
6. The response includes fresh `stats` (`assigned`, `completed`, `pending`) computed
   from stored rows. Completed pickups of households that later became inactive
   still count.

### Lock order (no deadlocks)

Every write locks **round → households (by ID) → assignment**. `verify_pickup`
(QR contract) uses the same order, and `review_duplicate` locks households by ID.
So a status change, a duplicate confirmation, an assign and a pickup can run at
the same time. Each waits for the other and then sees the committed state.

### Idempotency design

`private.request_keys (actor, idempotency_key, payload_hash, response, created_at)`,
primary key `(actor, idempotency_key)`.

- The function inserts the key before doing anything else. A concurrent retry with
  the same key **waits** on the primary key, then reads the stored response and
  returns it with `"replayed": true`.
- `payload_hash` covers the normalized name, the date and the sorted unique IDs. The
  same key with a different payload returns AL409 `idempotency_key_reused`.
- The frontend creates one key per logical creation and keeps it across retries
  and uncertain timeouts (AID-111, step 5). It makes a new key only for a
  deliberately new round.
- **Open:** how long to keep keys. Proposal: 7 days, with a cleanup job later.

## Error mapping (Edge Function)

| SQL code | HTTP | `error.code` |
| --- | --- | --- |
| AL400 | 400 | `INVALID_INPUT` |
| AL403 | 403 | `FORBIDDEN` |
| AL404 | 404 | `ROUND_NOT_FOUND` |
| AL409 + `round_not_assignable` | 409 | `ROUND_NOT_ASSIGNABLE` |
| AL409 + `households_not_eligible` | 409 | `HOUSEHOLDS_NOT_ELIGIBLE`, with `details.rejected` |
| AL409 + `idempotency_key_reused` | 409 | `IDEMPOTENCY_KEY_REUSED` |
| anything else | 500 | `INTERNAL` (no SQL details) |

The 409 reason travels in the exception's `DETAIL` as JSON. The envelope is the one
proposed in AID-111: `{"success": false, "error": {"code", "message", "details"}}`.

## Evidence

The reference sketch was run on Postgres 16 with all current migrations
(`reference/distribution-writes.sql`, `reference/005_distribution_writes.test.sql`):

- **25 pgTAP checks pass:** access (volunteer and browser role refused, grants
  unchanged), validation, create with and without households, all-or-nothing
  rejection, idempotent replay and reuse, assign outcomes, completed rounds,
  unknown households, and preserved pickup totals.
- **4 two-session races** behave correctly. The second session waited for the first
  each time:

| Race | Result |
| --- | --- |
| Round completed while assigning | Assign refused: `round_not_assignable` |
| Household confirmed duplicate while assigning | Assign refused, household not added |
| Two coordinators assign the same households | One adds 2, the other reports `already_assigned_count: 2`. 2 rows total. |
| The same create request sent twice at once | Both return the same round ID (second `replayed: true`). 1 round. |

## Handoff for S3-01

1. Turn `reference/distribution-writes.sql` into a migration (it already has the
   grants), and move the test file into `supabase/tests/`. It then runs with the
   other suites in the SQL Editor runner (`docs/test-environment.md`).
2. Write the two Edge Functions. Copy `review-duplicate` for the token check, CORS,
   UUID validation and AL-code mapping.
3. I'll review the migration and write the remaining permission and concurrency
   tests (AID-140, AID-141) against it.

## Later (not S3-01)

- **API-07 status changes:** a protected function. Allowed: `planned → active →
  completed`, and `planned`/`active → cancelled` only without pickups. Never back
  to `active` (TDD 7.2).
- **API-09 items and assignment removal:** protected functions. Removal only
  without a pickup (TDD 4.1).
- **Key cleanup job** for `private.request_keys`.

## Questions for Rawan

1. OK with all-or-nothing (decision 4) and the 1000 limit (decision 6)?
2. OK with idempotency for create only (decision 7), and 7 days of retention?
3. OK to defer selection tokens (decision 8)?
4. Should a past `distribution_date` be refused for new rounds? The TDD only says
   "a valid date". The sketch allows any date.
