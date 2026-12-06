# AID-179: collectible pending distribution totals

Based on `origin/main` at `20d5373`, including Yasmine's
[AID-140/141 finding](AID-140-141-distribution-qa.md). Branch:
`feature/AID-179-pending-distribution-totals`.

## Counting rules

| Field       | Current meaning                                                                       |
| ----------- | ------------------------------------------------------------------------------------- |
| `assigned`  | All retained round memberships, including inactive and confirmed-duplicate households |
| `completed` | All recorded pickups, regardless of current household status                          |
| `pending`   | Memberships with an active household and no pickup                                    |

A pending duplicate review alone does not exclude an active household. A confirmed
duplicate or inactive household without a pickup contributes to assigned only.
If eligibility is restored, its retained, uncollected membership becomes pending
again. Round lifecycle status does not change these historical/workload counts;
QR eligibility still separately checks round status and all protected pickup rules.

For example, five historical assignments, one completed pickup, one uncollected
duplicate and one uncollected inactive household produce **5 assigned, 1 completed,
2 pending**. If every remaining uncollected household is ineligible, pending reaches
zero without deleting assignments. Progress based on completed/all assigned is
still a historical collection ratio, not an eligibility-adjusted completion rate.

## Implementation and history preservation

Migration `20261206000300_collectible_pending_totals.sql` replaces
`private.round_stats` with the filtered calculation. Creation/assignment transactions
continue using that helper. The existing security-invoker picker now delegates its
stats to the same source through `public.distribution_round_stats(uuid)`.

The new read RPC returns the existing three-field statistics object. It has a
fixed empty search path and a SECURITY DEFINER boundary solely to access the
private helper and complete pickup history. It checks the trusted coordinator
profile using the authenticated identity before checking round existence. Guests
cannot execute it; volunteers and sessions without staff profiles are rejected.
It accepts no actor/role input. Direct table grants, RLS, assignment eligibility,
write function grants and private helper permissions are unchanged.

The detail adapter uses this coordinator-only RPC instead of subtracting a pickup
count from membership count. It validates totals, compares the whole-round assigned
count with the page response's total and rechecks the caller role. Inconsistent,
missing or unauthorized totals are withheld rather than guessed from a page.
Rows without pickups display `Ineligible for pickup` when the known household is
inactive/duplicate; hidden household or pickup data is never treated as pending.

Live assignment passes backend pending counts through its existing view model.
The shared detail/list components prefer explicit pending, including zero. The
legacy subtraction fallback is limited to synthetic preview models without a
pending field; production detail/picker data always uses backend totals.

The migration contains no assignment, pickup or request-key updates/deletes.
Creation idempotency receipts remain immutable transaction-time snapshots. A replay
can therefore contain original pending counts after a duplicate decision. Those
receipts must not overwrite live dashboard/report counts: refetch the authorized
current read RPC. No historical receipt is backfilled or rewritten.

## Contract agreement and rollout

**Team agreement is required for the semantic invariant change:**
`completed + pending <= assigned` replaces equality. The difference is retained,
ineligible, uncollected membership; it must not be called pending or completed.
No field is removed, renamed, made required or added to the existing API envelopes;
assigned and completed retain their historical meanings. An explicit `excluded`
field, denominator changes or a versioned reporting schema are separate decisions.

Frontend and Edge validators accept the revised relationship while rejecting
negative, non-integer, overflowing or over-counted totals. Old receipts continue
to validate. Older deployed clients that still require equality will reject
corrected assignment receipts as uncertain, so coordinate browser and Edge releases
with the migration. Deploy compatible validators first, then the migration and
read integration, or use one coordinated release. The new read adapter safely
withholds totals if deployed before the read RPC exists; it does not fall back to
incorrect arithmetic. Ensure older open browser bundles refresh during rollout.

Future authorized reports must use the same RPC/helper definition and distinguish
current workload from immutable request receipts. This change does not implement
reports, pickup writes, automatic removals or new round-status transitions.

## Regression coverage and verification

- `009_collectible_pending_totals.test.sql`: real duplicate-review decisions before
  and after pickup, inactive/active transitions, pending reviews, zero pending,
  exact assignment/pickup/request-key preservation, immutable create replay,
  assignment no-op totals, empty/filtered picker totals, read RPC and denied access.
- Existing `007_round_assignment.test.sql`: historical duplicate membership remains
  a no-op and no longer adds to pending; historical pickup stays completed.
- Vitest: shared response validation, API-08 and browser transport accept the gap;
  detail/picker reads use current totals, preserve history, withhold malformed or
  mismatched snapshots and distinguish ineligible rows from pending pickups.
- Browser: synthetic duplicate-after-assignment readback plus the existing active
  assignment, pending-review, pagination/history and navigation scenarios.

Verified in this checkout:

| Check                                                          | Result                                                                                                                          |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `npm test -- --maxWorkers=2 --reporter=dot`                    | 622 passed across 36 files                                                                                                      |
| Focused five-file Vitest run                                   | 114 passed before the final four malformed-read cases; all included in the full run above                                       |
| Affected Playwright distribution scenarios                     | 5 passed, including duplicate-after-assignment, both active-round viewport checks, pending-review history and stored navigation |
| `npm run typecheck` / `npm run lint`                           | Passed                                                                                                                          |
| `npm run build`                                                | Passed; all 15 pages generated                                                                                                  |
| Deno checks for both shared contract modules                   | Passed                                                                                                                          |
| SQL Editor bundle generation / fixture syntax / Git diff check | Passed                                                                                                                          |
| pgTAP against the new migration                                | Not executed; isolated database unavailable                                                                                     |

Browser command:

```powershell
npx --no-install playwright test --config playwright.distributions.config.ts --grep "duplicate confirmed after assignment|pending review stays eligible|assigns tenth|stored detail navigation"
```

Browser tests use loopback synthetic HTTP/service fixtures; they do not establish
PostgreSQL/RLS behavior. SQL bundle generation is not SQL execution. The new
rollback-only suite adds 18 assertions and calls the real SQL review function
when executed in the database. No hosted data or deployed functions were changed.

No disposable Supabase/PostgreSQL database is configured on this machine and
PostgreSQL/Supabase CLI and Docker are unavailable. The new pgTAP suite and all
existing database suites must run against an isolated synthetic environment with
all migrations before deployment. Yasmine's earlier 278 passes are evidence for
the pre-AID-179 schema, not this migration.

```powershell
node scripts/sql-editor-tests.mjs --out "$env:TEMP\aid179-db-tests.sql"
# Execute that generated bundle ONLY on the disposable synthetic Supabase project.
# With a configured local Supabase stack, use: npx supabase test db
```
