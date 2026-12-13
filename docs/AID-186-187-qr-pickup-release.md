# QR pickup backend and release QA (AID-186, AID-187)

Sprint 4 record for the protected QR pickup backend (R4) and its security,
release and rollback checks. Covers AID-203 to AID-210. All data used in the
checks below is synthetic.

## 1. Contract freeze (AID-203)

The backend implements [qr-pickup-contract.md](qr-pickup-contract.md) as
merged, with no changes to its request or response shapes:

- `POST /functions/v1/verify-pickup` with `{qr_token, round_id, confirm}`.
  `confirm: false` checks eligibility and writes nothing. `confirm: true`
  records the pickup once.
- `POST /functions/v1/pickup-status` with `{qr_token, round_id}` for
  reconciliation after a lost response.
- The SQL functions `verify_pickup` and `read_pickup_status` are copied
  byte for byte from Appendix A of the contract.

Rama's scanner client (`src/features/pickups/pickup-api.ts`) is the reference
consumer. Every response produced by the new handlers in the unit tests is
passed through her strict `parsePickupResponse` parser, so any drift between
the backend and the frontend fails a test.

## 2. What was added (AID-204)

| File                                                            | Purpose                                                                                                                                                                   |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `supabase/migrations/20261213000200_qr_pickup_verification.sql` | `verify_pickup`, `read_pickup_status`, and a per-staff rate limiter (`private.pickup_rate_limits`, `consume_pickup_rate_limit`). All are callable by `service_role` only. |
| `supabase/functions/_shared/pickup.ts`                          | Shared request pipeline: CORS, auth, staff role, JSON parsing, rate limit, error mapping.                                                                                 |
| `supabase/functions/verify-pickup/`                             | Check and confirm endpoint.                                                                                                                                               |
| `supabase/functions/pickup-status/`                             | Reconciliation endpoint.                                                                                                                                                  |
| `tests/unit/pickup-handlers.test.ts`                            | Handler tests (Vitest).                                                                                                                                                   |
| `supabase/tests/011_qr_pickup.test.sql`                         | Database tests for pickup outcomes and the limiter (54 checks).                                                                                                           |
| `supabase/tests/012_report_access_and_escalation.test.sql`      | Report access and direct-write denial (30 checks, AID-208).                                                                                                               |

Security model, unchanged from the rest of the project:

- The browser never writes. The Edge Function verifies the session, reads the
  caller's role from `public.users`, and passes the session user as
  `p_verifier`. The browser cannot choose who verified a pickup or when.
- Only `volunteer` and `coordinator` staff can call the endpoints. Coordinators
  get `not_assigned` for rounds they cannot scan, as in the contract.
- Rate limit per staff member: 60 requests and 20 confirmations per UTC
  minute. Refused calls return `429 RATE_LIMITED` with `Retry-After` and are
  not counted.
- Database errors are never passed to the browser. Unknown SQL errors become
  `500 REQUEST_FAILED`; auth or database outages become
  `503 SERVICE_UNAVAILABLE`.

## 3. Concurrency and failure tests (AID-205)

Run on a local PostgreSQL 16 database with all 16 migrations on main (including the beneficiary lifecycle and round report changes), using two real
sessions where session A holds its transaction open for 2 seconds and session
B starts 0.6 seconds later.

| Scenario                                                        | Result                                                                    |
| --------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Two staff confirm the same card                                 | First `completed`, second `already_collected`. One pickup row.            |
| Confirm while another device checks                             | `completed` and `already_collected`.                                      |
| Status lookup during a confirm                                  | Waits, then reports `completed`.                                          |
| Duplicate review confirmed during a pickup                      | Pickup kept, household marked duplicate afterwards.                       |
| Duplicate confirmed first                                       | Pickup refused as `ineligible`. No row.                                   |
| Round completed first                                           | Pickup refused as `not_found`. No row.                                    |
| Pickup first, round completed after                             | Both succeed; the pickup is kept.                                         |
| Coordinator deactivates a household, pickup confirmed during it | Pickup waits, then refused as `ineligible`. No row.                       |
| Pickup confirmed, household deactivated during it               | Both succeed; the pickup is kept and later scans say `already_collected`. |
| Household reactivated, pickup confirmed during it               | Pickup waits, then `completed`.                                           |
| Another household assigned during a pickup                      | Serialized, both succeed.                                                 |
| 2 sessions x 30 confirms against the limiter                    | Exactly 20 allowed in total.                                              |

No deadlocks in any run. Failure handling (outages, thrown errors, malformed
database results, mismatched rounds) is covered in the handler unit tests.

## 4. Benchmark and security regression (AID-206)

Database time per call, measured with `clock_timestamp()` around 500 random
households in an active round of 5,000 synthetic households:

| Call                     | p50     | p95     | max     |
| ------------------------ | ------- | ------- | ------- |
| Check (`confirm: false`) | 0.03 ms | 0.04 ms | 1.19 ms |
| Confirm                  | 0.04 ms | 0.07 ms | 0.47 ms |
| Repeat confirm           | 0.03 ms | 0.04 ms | 0.13 ms |
| Status                   | 0.03 ms | 0.04 ms | 0.28 ms |
| Rate limiter             | 0.03 ms | 0.05 ms | 0.70 ms |

These are database-only figures on a local machine. End-to-end time on a phone
is dominated by the network and the Edge Function cold start, which were not
measured here and should be checked during the hosted run.

Regression results (13 December 2026):

| Check                                                                   | Result                                                                                                       |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Duplicate benchmark rerun (suite 003, 500 synthetic inputs)             | 100 of 100 seeded duplicates detected, 0 of 400 distinct households flagged, same as Sprint 3                |
| All database suites (001 to 012) through `scripts/sql-editor-tests.mjs` | 436 of 436 passed                                                                                            |
| `npm run test`                                                          | 790 passed across 41 files                                                                                   |
| `npm run lint`                                                          | Passed                                                                                                       |
| `npm run typecheck`                                                     | Passed                                                                                                       |
| `deno check` and `deno lint` on both new functions                      | Passed                                                                                                       |
| `npm run build`                                                         | Compiles; the sandbox could not download Google Fonts, so a full build must be confirmed on a normal network |

## 5. Deploy and verify the release candidate (AID-207)

1. Run `apply-sprint4-qr-pickup.sql` (shared separately, not committed) once in
   the SQL Editor of AidLedger-Dev, then main. It is one transaction, applies
   Rawan's `20261206000300` first if a project does not have it, leaves her
   `20261213000100` migrations alone, and stops
   without changes if the history is unexpected or it was already applied.
2. Deploy the two functions to each project:

   ```powershell
   npx.cmd supabase@3.4.0 functions deploy verify-pickup --use-api --import-map supabase/functions/deno.json --remote=<project-ref>
   npx.cmd supabase@3.4.0 functions deploy pickup-status --use-api --import-map supabase/functions/deno.json --remote=<project-ref>
   ```

   They use the same `ALLOWED_ORIGINS` secret as the existing functions. Rawan's
   `change-beneficiary-status` function is deployed the same way, with her
   agreement.

3. Run the test runner on dev and expect `PASS: all suites passed` with 436
   checks.
4. Hosted check with synthetic staff: a preflight to each endpoint returns 204
   instead of the 404 recorded in [sprint4-release.md](sprint4-release.md).
5. Only then set `AIDLEDGER_QR_PICKUP_ENABLED=1` for the app.

## 6. Report access and direct-write denial (AID-208)

Suite `012` confirms:

- Round totals (`distribution_round_stats`) are readable by coordinators only.
  Volunteers and accounts without a staff profile get `AL403`; guests cannot
  call it at all.
- Forged JWT claims (`role`, `app_metadata.role`, `user_metadata.role` set to
  `coordinator`) change nothing. Roles come from `public.users` only.
- No browser role can insert, update or delete staff profiles, so nobody can
  promote themself, and the volunteer's role is unchanged after every attempt.
- The browser cannot insert pickups, remove assignments or change a household
  status directly.
- The browser cannot call `verify_pickup`, `read_pickup_status` or the rate
  limiter, and cannot read the limiter table.

The dedicated R5 report endpoint in
[AID-188-reporting-contract.md](AID-188-reporting-contract.md) does not exist
yet. When it is built, it should reuse these checks.

## 7. Rollback and safe logging (AID-209)

Rollback order, fastest first:

1. Turn the scanner off: unset `AIDLEDGER_QR_PICKUP_ENABLED`. Staff can no
   longer reach the pickup screen.
2. Delete the `verify-pickup` and `pickup-status` functions from the Edge
   Functions page of the Supabase dashboard.
3. If the database part must be undone, run `rollback-sprint4-qr-pickup.sql`
   (shared separately). It removes only the three functions and the limiter
   table, and keeps every recorded pickup. Tested locally: rollback, a second
   rollback stops safely, and the apply script works again afterwards with the
   500 test pickups still present.

Logging:

- The new functions contain no `console` calls. QR tokens, household names and
  areas are never logged.
- Error responses carry only the fixed codes and messages from the contract.
  Database error text is never returned.
- Every response has `Cache-Control: no-store`, so phones and proxies do not
  keep household details.

## 8. Privacy and field-readiness gates (AID-210)

| Gate                                                     | Status                                                 |
| -------------------------------------------------------- | ------------------------------------------------------ |
| QR token is an opaque random UUID with no personal data  | Met (existing `beneficiaries.qr_token`)                |
| Scanner shows only family name and area, nothing else    | Met (exact-key response)                               |
| Only signed-in staff with a role can scan                | Met (handler and SQL checks)                           |
| Verifier and time cannot be forged by the browser        | Met (session user, database clock)                     |
| One pickup per household per round, even with two phones | Met (race tests)                                       |
| Abuse limited                                            | Met (60 per minute, 20 confirms per minute, per staff) |
| No sensitive logging, no caching                         | Met                                                    |
| Test data synthetic only                                 | Met                                                    |
| Real phones over HTTPS with the camera on dev            | Open: needs a hosted run with synthetic staff accounts |
| Team heads-up before applying to main                    | Open: required before step 1 on main                   |
| Rawan's approval to enable R4 for live use               | Open                                                   |
