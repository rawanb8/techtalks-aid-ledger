# Sprint 4 API integration

For current backend availability and release evidence, see
[the final verification handoff](sprint4-final-verification.md). The findings
below record the earlier b2f1a24 inspection.

Based on fetched main `b2f1a24`, inspected 13 December 2026.

## Implemented boundaries

| API    | Implemented code                                                                                                                                                              | Frontend integration                                                                                                                                                                                                                       |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| API-12 | `supabase/functions/round-report/{index,handler}.ts`, shared `round-report.ts`, migration `20261213000100_round_report.sql`                                                   | Reports now calls GET `/functions/v1/round-report?round_id=...` from the server with the verified coordinator's session token and public key. Every refresh uses no-store.                                                                 |
| API-05 | `supabase/functions/create-distribution/{index,handler}.ts`, migration `20261205000100_create_distribution.sql`                                                               | Existing protected creation screen uses the real API, a pinned session, stable idempotency key, and explicit uncertain-outcome recovery. Confirmed creation now invalidates active distribution reads.                                     |
| API-08 | `supabase/functions/manage-round-assignment/{index,handler}.ts`, migrations `20261206000100_assign_round_households.sql` and `20261206000200_assignment_eligibility_lock.sql` | Existing live assignment screen uses authoritative picker RPC eligibility, membership and stats, validated receipts, server eligibility rejections, explicit membership reconciliation after uncertain writes, and refreshed detail reads. |

Reused the merged API-12 parser and types. Invalid or mismatched snapshots withhold
totals. Backend 401/403 responses redirect through existing routes. The server
checks route authorization before obtaining credentials and rejects a switched
session. Tokens remain on the server. Missing rounds, unavailable services and
retryable errors have separate UI states. The unavailable state now supports
retry. Reporting uses explicit pending and derives ineligible uncollected from
the same validated snapshot. AID-183's active-round QR shortcut is preserved.

Backend code and database migrations are unchanged by this integration.

## Verification scope

Focused Vitest command uses `npm test -- --maxWorkers=2 --reporter=dot` with
`report-source.test.ts`, `reporting.test.tsx`, `round-report.test.ts`,
`protected-distribution-creation.test.tsx`, `distribution-write-api.test.ts`,
`live-round-assignment.test.tsx`, `auth-server.test.tsx`, and
`authoritative-distribution-ui.test.tsx`. All 252 tests passed across 8 files.

`npm run typecheck` and `npm run lint` passed. `npm run build` passed and
generated 15/15 pages. Existing Vite/module-loading and React act warnings were
emitted. No full unit suite was rerun.

Browser command is
`node node_modules/@playwright/test/cli.js test --config playwright.distributions.config.ts`.
It exercises the real application and merged Edge handlers against isolated
in-memory Auth/database fixtures. The added report scenario verifies navigation
from stored round details, 10/6/4 totals, then refreshed 10/6/3 plus one ineligible
uncollected household after a fixture eligibility change.

The browser run passed 35 of 36 checks and failed the new report assertion
because its selector also matched a hidden cached round-details page. After
scoping metrics to visible lists, rerunning only the report check with
`workflow-integration.spec.ts --grep 'report reads'` passed 1/1. All 36
scenarios have passing evidence across these runs. Focused ESLint on the
corrected test also passed. Supabase emitted its getSession user warning during
the browser report test. The implementation independently verifies the user
and coordinator profile through requireRouteAccess before obtaining the session
token, and the Edge handler verifies that token again.

## Deployment dependencies

Confirm the target Supabase project has the reviewed creation, assignment,
eligibility, pending-count and reporting migrations applied, with
`distribution_round_report` deployed and the `round-report`,
`create-distribution` and `manage-round-assignment` Edge functions deployed.
Verify their JWT settings, staff profiles, RLS and origin allowlists.

Both `20261213000100_beneficiary_lifecycle.sql` and
`20261213000100_round_report.sql` use migration version `20261213000100`.
Backend owners must reconcile these versions with the target migration history
before CLI rollout. This frontend integration preserves both files.

The repository still has no `verify-pickup` or `pickup-status` implementation.
AID-186 remains required for real six-pickup acceptance. Enable
`AIDLEDGER_QR_PICKUP_ENABLED=1` only after those services pass target-environment
checks. Reporting's backend has no configured durable rate limiter.

Vercel project settings, approved domain, public Supabase environment variables,
Supabase Auth/Google redirect configuration, synthetic staff access, backend
deployment status and release approval require owner verification. Follow
`AID-183-workflow-deployment.md` for the deployment handoff, updating its older
API-12 availability statement using the implemented code above.

No hosted Auth, database, SQL/pgTAP, deployed Edge function or Vercel deployment
was verified or changed during this task. Live 10/6/4, zero-pickup and role-denial
acceptance on the approved staging deployment remains required.
