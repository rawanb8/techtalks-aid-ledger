# AID-183 workflow and deployment readiness

Inspected main at `363e8d8` on 13 December 2026.

## Available components

Registration, duplicate review, protected round creation and assignment handlers,
RLS migrations, coordinator distribution reads and the collectible-pending stats
RPC are implemented. Local availability establishes source coverage. Hosted
deployment and authenticated staging behavior require separate verification.

QR generation, camera scanning, eligibility preview, explicit confirmation,
repeat rejection and uncertain-response reconciliation are implemented in the
frontend. Confirmed and reconciled pickups already invalidate distribution reads.
Active-round details now link to verification with that round selected from the
authorized active-round list. The server feature gate remains authoritative.

The repository has no `verify-pickup`, `pickup-status` or `round-report` handler.
Pickup services depend on Yasmine's AID-186. Reporting depends on Rawan's
AID-180/AID-189 and contract agreement under AID-188. AID-182 frontend work is
on `feature/AID-182-reporting-frontend` and requires review/merge.

## Isolated workflow fixtures

Run `node node_modules/@playwright/test/cli.js test --config playwright.distributions.config.ts workflow-integration.spec.ts`.
The existing fixture binds Auth/PostgREST to loopback port 54329 and Next.js to 3100. Each test receives a unique round and ten synthetic assignments with six
stored fixture pickups, or zero pickups. The fixture is in-memory and ends with
the test server. No hosted credentials or database writes are required.

Checks cover 10/6/4 after reload at 360 and 1440 pixels, round selection on the
scanner, 10/0/10, completed-round shortcut denial, guest login redirection and
volunteer denial for distribution totals and reports. Existing
`pickup-verification.spec.ts` covers camera, repeated pickup, lost response,
inactive/unassigned/ineligible rejection and rate limiting using HTTP fixtures.
`pickup-api.test.ts` checks malformed QR and response rejection.

These fixtures seed pickup history. Execution of six real pickups followed by
the dedicated report remains blocked on the missing services.

## Vercel configuration and missing requirements

No tracked `vercel.json`, local `.vercel/project.json` or installed Vercel CLI
was found. Remote project settings and deployment status are unverified.
The repository uses the standard `next build` script, server Auth cookies,
Proxy, Cache Components and partial prerendering. Vercel supports Next.js
framework deployment through its preset.
[Next.js on Vercel](https://vercel.com/docs/frameworks/full-stack/nextjs)

Before an approved deployment, the project owner must confirm the linked Git
repository, repository root directory, Next.js preset, lockfile install,
`npm run build`, supported Node version, preview/production branch policy,
approved domain and rollback revision. Confirm whether pushing feature branches
automatically creates previews in the remote Git integration.

Configure `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` for the
intended Preview/Production environment. Scope environment changes explicitly
and rebuild after changes. Keep service-role credentials in Supabase Edge
secrets. Keep `AIDLEDGER_QR_PICKUP_ENABLED` unset until the two protected pickup
services pass acceptance on the target environment.
[Vercel environment variables](https://vercel.com/docs/environment-variables)

Approve the HTTPS staging origin, Supabase Auth Site URL/redirect allowlist and
Google OAuth callback flow through `/auth/callback`. Configure the Edge
functions' origin allowlists for that exact origin. Apply reviewed migrations
and deploy teammate-owned Edge functions through their approved process.
Provide synthetic coordinator/volunteer accounts and isolated household data.
Verify mobile camera access over HTTPS, role denial, duplicate handover
prevention, lost-response recovery and refreshed 10/6/4 plus 10/0/10 on staging.
Record the deployed revision and approval before production promotion.

No deployment was initiated during this task.

## Verification

The workflow browser command above passed all 5 tests. Focused Vitest execution
with `--maxWorkers=2 --reporter=dot` passed 56 tests across
`pickup-api.test.ts`, `auth-server.test.tsx` and
`authoritative-distribution-ui.test.tsx`. TypeScript passed with
`npm run typecheck`, and `npm run lint` passed. Existing React act and module-loading warnings were emitted.
The full suite and production build were not rerun for this scoped integration.
