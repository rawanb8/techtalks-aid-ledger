# Backend Permissions (AID-72)

Current typed contracts and team responsibilities are indexed in
[AID-150](AID-150-contracts-and-ownership.md). Google authentication is owned by
Aya (AID-66/70/78/79/81); provider sign-in retains the trusted staff-profile checks.
AID-179 adds the coordinator-only `distribution_round_stats` read RPC, with
explicit authorization before round lookup. Its changed pending semantics still
require team agreement and fresh database verification; see
[AID-179](AID-179-pending-totals.md).

AID-128 adds service-role-only `public.create_distribution_round` and private
receipt storage without changing browser table grants or RLS policies. The RPC
rechecks trusted coordinator authorization. See [creation security and deployment
verification](AID-128-creation.md). This is implemented code, not hosted verification.

How AidLedger enforces the TDD 6.2 permission matrix in the database.

AID-129 adds service-role-only `assign_round_households` and the coordinator-guarded
SECURITY INVOKER read projection `distribution_assignment_candidates`. Browser
table writes remain denied. See [assignment security and verification](AID-129-assignment.md).
Migration: `supabase/migrations/20261128000100_backend_permissions.sql`.
Tests: `supabase/tests/001_permissions.test.sql` (30 checks).

## Model

| Path | Who | What it can do |
| --- | --- | --- |
| Browser with the public key | Signed-in staff | `SELECT` only, filtered by RLS |
| Browser with the public key | Guests (`anon`) | Nothing |
| Edge Function (service role) | After verifying the session | Calls a `SECURITY DEFINER` SQL function, which re-checks the caller's role |

All writes go through Edge Functions. The SQL functions that write
(`register_beneficiary_atomic`, `review_duplicate`) can only be executed by the
service role, so the browser can't call them directly and skip the Edge Function.

## Current read grants and agreed release requirements

| Table / view | Volunteer | Coordinator |
| --- | --- | --- |
| `users` | Own profile | All staff profiles |
| `beneficiaries` | All rows, directory columns only; no QR token or matching fields (AID-226) | All rows, directory columns only; no QR token or matching fields (AID-226) |
| `duplicate_reviews`, `duplicate_review_details` | None | All |
| `distribution_rounds` | Active rounds | All |
| `round_items` | None | All |
| `round_beneficiaries` | Assignments in active rounds | All |
| `pickups` | None (decided with R4, Sprint 5) | All |

AID-218 agrees synthetic-only release requirements. Ordinary volunteer reads expose household ID, family name, area and status; coordinators may additionally read operational phone numbers. Both roles receive the QR of a newly registered household. Ordinary reads exclude internal normalized fields and stored QR tokens for both roles. Existing QR retrieval is coordinator-only and deliberate for one household; bulk token access/export is prohibited. Enforcement and controlled retrieval remain tracked under AID-226/AID-229/AID-222. NGO approval of real-data access, consent and retention is required before future real-data use.

Accounts that exist in Supabase Auth but have no row in `public.users` see nothing.
Nobody can change roles through the API.

## Audit of Sprint 1 policies (AID-87)

| Finding | Risk | Change |
| --- | --- | --- |
| `authenticated` kept `TRUNCATE`, `TRIGGER`, `REFERENCES` on every table | `TRUNCATE` ignores RLS. Not reachable through the REST API, but a gap in depth | `REVOKE ALL`, then `GRANT SELECT` |
| Supabase's default privileges grant everything on new tables and functions in `public` to `anon` and `authenticated` | Every table or function added later would be open by default | `ALTER DEFAULT PRIVILEGES ... REVOKE`; each migration now grants explicitly |
| Policies queried `public.users` inside each policy, per row | Slow and fragile (policy calls nested in policies) | Helpers `private.is_staff()` / `private.is_coordinator()`, wrapped in `(SELECT ...)` so they run once per query |
| Coordinators could not read staff names | The review screen can't show who registered a household | Policy "Coordinators read staff profiles" |
| Volunteers lack raw pickup visibility | Hidden rows must be treated as unavailable | Use protected individual verification and status reconciliation; additional paginated projection deferred under AID-218 |

The rules otherwise match Sprint 1. Helpers live in the `private` schema, which
the Supabase API does not expose.

## Error codes from SQL functions

| Code | Meaning | HTTP |
| --- | --- | --- |
| `AL400` | Invalid input | 400 |
| `AL403` | Caller's role not allowed | 403 |
| `AL404` | Record not found | 404 |
| `AL409` | Already resolved / conflict | 409 |

## Adding a table or function later

1. Enable RLS and add policies with `private.is_staff()` / `private.is_coordinator()`.
2. `GRANT SELECT` to `authenticated` only if staff should read it.
3. For writes: a `SECURITY DEFINER` function with `SET search_path = ''` that checks
   `private.staff_role_of(p_user_id)`, executable by `service_role` only, called
   from an Edge Function.
4. Add a case to `supabase/tests/001_permissions.test.sql`.
