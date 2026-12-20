# Safe review logging and mutation limits (AID-225, AID-228)

Sprint 5 fixes for audit findings AUD-009 and AUD-010 in
`FINAL_CODEBASE_AUDIT.md` (main `a38b328`). All test data is synthetic.

## AID-225: duplicate-review logging (AUD-009)

**Before:** `review-duplicate/index.ts` passed raw database errors and
exception objects to `console.error`. Depending on the failure, SQL messages,
details or hints could reach the hosted logs. No actual leak was found.

**Now:**

- The function is split like the other Edge Functions: `handler.ts` holds the
  logic, and `index.ts` only connects Auth, the RPC and the quota.
- Failures are logged through `_shared/safe-log.ts` as one JSON line:
  `{"event":"review_duplicate","outcome":"rpc_failed","code":"XX000","ref":"<random uuid>"}`.
  - `event` and `outcome` are fixed names.
  - `code` is included only when it is a plain SQLSTATE (5 characters) or a
    PostgREST code (`PGRST123`). Anything else is dropped.
  - `ref` is a fresh random UUID, so separate failures can be told apart.
    It doesn't identify a person or a household.
  - The error object, its message, details and hint, the request and any
    household field are never logged.
- Known business errors (AL400, AL403, AL404, AL409, AL410) are not logged at
  all. They're expected outcomes.
- Responses to the browser are unchanged: fixed messages, no SQL details.

The registration function already logged fixed messages only, so it needed
no change for AID-225.

## AID-228: request size limits and quotas (AUD-010)

### Assessment of hosted mitigations

Nothing in the repository or the project setup configures a gateway or
per-user rate limit for Edge Functions, so none was assumed. The QR pickup
functions already had a durable per-staff limiter (AID-204). The distribution
handlers had an optional `rateLimit` hook that the production entrypoints never
connected, and registration and review parsed request bodies without a size
cap.

### AID-250: bounded request bodies

`_shared/distribution-http.ts` now exports `readBoundedJsonBody(req, cap)`. It
counts bytes before decoding and parsing, including chunked requests without
`Content-Length`, and cancels the upload as soon as the cap is passed.
`readDistributionBody` is unchanged in behaviour and now calls it with the same
64 KiB cap.

| Function                                 | Cap                | Over the cap            |
| ---------------------------------------- | ------------------ | ----------------------- |
| `register-beneficiary` (POST)            | 8 KiB              | 413, nothing registered |
| `review-duplicate`                       | 4 KiB              | 413, nothing reviewed   |
| Distribution, lifecycle and QR functions | 64 KiB (unchanged) | 413                     |

A real registration body is a few hundred bytes, so the caps leave ample room.

### AID-259: durable per-staff quotas

Migration `20261220000500_mutation_rate_limits.sql` adds
`public.consume_mutation_rate_limit(p_actor, p_operation)`. It uses the same
design as the QR pickup limiter:

- Fixed one-minute windows (UTC).
- One row per staff member per operation.
- Counted in its own call before the business RPC, so admitted attempts count
  even when the operation then fails.
- Refused calls are not counted.
- `SECURITY DEFINER`, empty `search_path`, callable by `service_role` only.

The counter table `private.mutation_rate_limits` stores only `staff_id`,
`operation`, `window_start` and `request_count`. No names, phones, areas, QR
tokens or request bodies.

| Operation          | Function                                                         | Limit per staff member per minute |
| ------------------ | ---------------------------------------------------------------- | --------------------------------- |
| `register`         | register-beneficiary (POST only; recovery reads are not counted) | 20                                |
| `review_duplicate` | review-duplicate                                                 | 60                                |
| `change_status`    | change-beneficiary-status                                        | 30                                |
| `create_round`     | create-distribution                                              | 10                                |
| `assign_round`     | manage-round-assignment                                          | 30                                |
| `manage_round`     | manage-distribution-round                                        | 30                                |

The limits are well above normal field use. Over the limit, the function answers
`429` with `Retry-After` (1 to 60 seconds) and does no work.

`_shared/mutation-rate-limit.ts` connects the limiter to the six entrypoints.
It **fails closed**: if the limiter can't be reached or returns anything
unexpected, the function answers 503 (500 for registration, which keeps its
existing error contract) and does no work. An account without a staff profile
gets 403.

### Deployment order (important)

Because the functions fail closed, **apply the migration before deploying the
updated functions** on each project. Deployed first, every registration, review,
status change and round change on that project would be refused as unavailable.

1. Run `apply-s5-rate-limits.sql` (shared separately, not committed) in the SQL
   Editor of dev, then main. It is one transaction, needs the history up to
   `20261213000200`, accepts Rawan's `20261213000100`, `20261213000150`,
   `20261213000300`, `20261220000100` and `20261220000200`
   (registration cancellation) whether applied or not, and stops without
   changes if the migration is already there or the history is unexpected.
2. Deploy the six functions listed above from main.

### Frontend notes

- The lifecycle screen shows the new 429 message through the shared
  `lifecycleErrors` table, with no frontend change.
- Registration treats a 429 like any other unexpected status: the outcome is
  shown as unknown and recovery by request key reports that nothing was saved.
  A friendlier "wait a minute" message could be added later (Rama, AID-222).
- Review shows its generic error for 413 or 429.

## Evidence (20 December 2026)

Local PostgreSQL 16 with all 17 migrations on main at the time:

| Check                                                            | Result                                                                                       |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| New suite `015_mutation_rate_limits`                             | 26 of 26 passed                                                                              |
| All database suites through `scripts/sql-editor-tests.mjs`       | 824 of 824 passed (798 before this change, plus 26)                                          |
| Two sessions × 15 `create_round` calls at the same moment        | exactly 10 allowed in total, no deadlocks                                                    |
| Apply script: up to QR, plus Rawan's 000300, plus both           | each ends at `20261220000500`; full suite passes afterwards                                  |
| Apply script: second run, missing history, unknown newer version | stops, nothing created                                                                       |
| `npm test`                                                       | 999 passed across 48 files (including 37 new checks in `tests/unit/mutation-limits.test.ts`) |
| `npm run lint`, `npm run typecheck`                              | passed                                                                                       |
| `deno check` on all 10 function entrypoints                      | passed                                                                                       |

The unit tests feed synthetic "sensitive" values (a family name, a phone, a QR
token, an area) into database errors and exceptions, and assert that none of
them appears in a log line or a response.

`tests/unit/duplicate-review.test.ts` (existing) now builds the review handler
directly with its mocks instead of loading the old single-file entrypoint. All
of its assertions are unchanged.
