# AID-131: protected distribution write regression tests

Base: `940e981` (main, fetched from origin on 2026-12-06). Branch:
`feature/AID-131-distribution-backend-tests`.

## Coverage

Extend the existing suites; do not apply reference SQL or create parallel mock
implementations of database transactions.

| Requirement                                                                                                                                | Existing executable coverage and AID-131 extensions                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authorized planned creation, persisted initial assignments, replay and different-payload conflict                                          | `006_create_distribution.test.sql`; `create-distribution-handler.test.ts`; `distribution-write-api.test.ts`                                                                                                                                                                                                     |
| Required name/date/key, malformed request fields, guests and volunteers                                                                    | Existing creation/assignment handler matrices now assert stable error envelopes and absence of RPC calls; SQL suites check service-only grants and actor guards                                                                                                                                                 |
| Planned/active assignment, inactive/duplicate/missing rejection, pending reviews, terminal rounds, repeated IDs and all-or-nothing batches | `007_round_assignment.test.sql`; `manage-round-assignment-handler.test.ts`                                                                                                                                                                                                                                      |
| Unauthorized assignment leaves stored rows unchanged                                                                                       | Extended `007` targets a real writable round and compares every assignment column before/after                                                                                                                                                                                                                  |
| Runtime transaction failure after insertion                                                                                                | Extended `006`/`007` use temporary test trigger functions and transaction-scoped triggers to raise `P0131` after insertion. Creation compares rounds, assignments, key claims/receipts and pickups, then retries the original key after removing the trigger. Assignment compares all stored assignment columns |
| Assignment/pickup history remains unchanged                                                                                                | Extended `007` compares entire assignment rows, including IDs and timestamps; existing pickup comparison retained. Concurrency scenarios now contain historical assignments and pickups and compare all columns after each race                                                                                 |
| Concurrent writes, rollback, state/eligibility races                                                                                       | Existing Deno independent-session tests observe lock waits and committed counts. Assignment adds cancelled-round race, receipt pickup totals, committed identity preservation and aborted identity rejection. Both concurrency suites verify the intended first-transaction exception actually occurred         |
| Unknown outcomes keep original key, account changes, mismatched responses                                                                  | Existing protected creation, write API and live assignment suites; pending-marker regression now tests missing, conflicting UUID and malformed markers without retry, key regeneration or overwriting the marker                                                                                                |

No application changes or relaxed constraints are needed by the added tests.

## Isolated database execution

Use a disposable Supabase project containing **only synthetic data**, with all
ordered migrations applied. Do not run the trigger tests on a shared or production
project. SQL suites roll back all fixtures and DDL. Deno concurrency suites commit
synthetic fixtures for inspection; dispose of the isolated project after use.

Run pgTAP with the existing infrastructure:

```powershell
npx supabase test db
# Alternatively generate the existing SQL Editor bundle and run ONLY on the isolated project:
node scripts/sql-editor-tests.mjs --out "$env:TEMP\aid131-db-tests.sql"
```

For independent sessions, set `AID128_DATABASE_TARGET` and
`AID129_DATABASE_TARGET` to `isolated-synthetic-only`, and set their respective
`AID128_TEST_DATABASE_URL` / `AID129_TEST_DATABASE_URL` to that project's direct
PostgreSQL connection strings. Keep credentials outside the repository.

```powershell
deno test --node-modules-dir=none --allow-env --allow-net supabase/tests/create_distribution_concurrency.ts supabase/tests/assign_round_concurrency.ts
```

The opt-in environment variables are mandatory. Ignored Deno tests are not
successful database verification.

## Verification in this checkout

- `npm run typecheck`: passed.
- `deno check --node-modules-dir=none` for both concurrency suites: passed.
- Existing SQL Editor bundle generation: passed, including the extended suites.
- `npm run lint`: passed.
- Changed-file Prettier and Git diff checks: passed.
- Final focused creation-handler rerun: 54 tests passed.
- `npm test -- --maxWorkers=2 --reporter=dot`: 588 tests passed across 36 files.
  The sandbox blocked worker creation (`spawn EPERM`); the successful run used
  the approved execution outside the sandbox. The final creation fixture change
  was also verified by the focused rerun above.
- pgTAP and independent-session database execution: **not run**. This machine has
  no PostgreSQL/Supabase CLI, Docker, or configured isolated database URL. Type
  checks and bundle generation do not establish SQL/RLS/transaction runtime passes.
