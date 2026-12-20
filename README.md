# AidLedger

AidLedger helps NGOs register households, review possible duplicates, and manage
aid distribution rounds. Coordinators manage rounds and duplicate reviews.
Volunteers register households and verify pickups in enabled environments.
Guests have no access to operational records.

| Requirement | Current application |
| --- | --- |
| R1 | Protected household registration, actor-scoped durable recovery, and directory with search and status filters. |
| R2 | Possible matches at registration and a coordinator-only review queue with confirm and dismiss actions. |
| R3 | Protected creation, assignment, planned aid-item management, lifecycle controls and round details with whole-round counts. Hosted round-management function parity remains a release prerequisite. |
| R4 | Registration QR cards, gated active-round scanning, eligibility preview, explicit confirmation, and coordinator closed-round status reconciliation. Existing-household QR retrieval awaits AID-226/AID-229. Earlier Dev pickup evidence belongs to its recorded revision. Sprint 5 runtime, hosted recovery and physical-device acceptance remain pending. |
| R5 | Coordinator-only round totals are available on distribution details. The dedicated reporting implementation is merged; hosted deployment and R5 acceptance remain pending. |

## Run locally

Use Node.js 24, npm, and Git. Install the lockfile dependencies.

```sh
git clone https://github.com/rawanb8/techtalks-aid-ledger.git
cd techtalks-aid-ledger
npm ci
```

Create an untracked `.env.local` with the variable names below. Obtain values
and synthetic staff access from the team for an approved development project.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public browser client key. Use the staff session and RLS for data access. |
| `AIDLEDGER_QR_PICKUP_ENABLED` | Optional server setting. Set to `1` only in an environment with verified `verify-pickup` and `pickup-status` endpoints. The browser fixture config enables it only for the loopback test. |

Start Next.js with `npm run dev` and open [localhost:3000](http://localhost:3000).
Use the configured Supabase login. The signed-in identity must have a matching
`public.users` profile with the coordinator or volunteer role. The App Router
lives in `app/`. Feature UI and adapters are in `src/features/`.

## Database and Edge Functions

Apply the files in `supabase/migrations/` in timestamp order in a clean local
or approved development database. For an existing environment, inspect its
migration history and review the pending set before applying it. The
[backend setup notes](docs/backend-setup.md) describe the Sprint 2 baseline,
backup, grants and hosted setup. They cover the original nine migrations.
The checked-in migration directory includes subsequent Sprint 3 and Sprint 4 changes.
Sprint 5 registration recovery also requires
`20261220000100_registration_recovery.sql` and the matching `register-beneficiary`
GET/POST implementation. See the [recovery contract](docs/AID-215-registration-recovery.md).

Use the [test environment guide](docs/test-environment.md) for SQL tests and
[synthetic fixtures](supabase/seed/synthetic-test-data.sql). The fixture script
requires synthetic Auth accounts. Never use production household records in
development, browser tests, screenshots or demos.

The Edge Functions in `supabase/functions/` run on Supabase's Deno runtime.
Deploy the checked-in registration, duplicate-review and distribution
functions against the matching migrations. Their server configuration uses
`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Keep service credentials and all
environment files out of source control. For local Edge serving, use the
Supabase CLI in a disposable project or local Supabase stack.

## Current protected operations

| Operation | Responsibility |
| --- | --- |
| `register-beneficiary` POST / GET / DELETE | New registration/keyed replay, read-only recovery, and atomic cancellation with committed-receipt reconciliation. New receipts return 201, resolved lookups/cancellations 200. |
| `review-duplicate` | Coordinator confirm/dismiss of a pending pair. |
| `change-beneficiary-status` | Coordinator deactivate/reactivate with preserved history. |
| `create-distribution` | Coordinator planned-round creation and idempotent receipt. |
| `manage-round-assignment` | Coordinator addition of eligible assignments. |
| `manage-distribution-round` | Coordinator planned→active/cancelled, active→completed, and planned aid-item changes. |
| `verify-pickup` | Active-round read-only preview or explicit confirmation, with required boolean `confirm`. |
| `pickup-status` | Individual protected status/time reconciliation. Closed-round access is coordinator-only. |
| `round-report` | Coordinator authoritative whole-round assigned/completed/pending counts. |

API-06/API-11 membership reads use authorized PostgREST projections. AID-218
defers an additional paginated pickup-status endpoint. See the
[QR contract](docs/qr-pickup-contract.md) and [report contract](docs/AID-188-reporting-contract.md).

## Registration and historical recovery

Beneficiaries → Register beneficiary generates one actor-scoped request key
before submission. The browser retains its key and a key-salted payload digest
across navigation/reload. Household fields and QR remain transient. An interrupted
attempt shows **Check registration status**. A missing receipt preserves the
attempt. Re-enter the original details to replay with the same key. A verified success clears pending state immediately. **View last registration receipt** uses a separate completed-request reference. **Get recovery help** provides the request reference when details are forgotten. A 404 preserves the unresolved key. **Cancel interrupted registration** resolves it atomically through the server, returning any committed receipt or permanently blocking the key. Follow the [database, Edge and frontend deployment order](docs/AID-220-registration-cancellation.md#deploy-in-order). Use current secure-context
browser APIs, enabled site storage and Web Locks for coordinated tabs. Keep the
original browser profile and site data until reconciliation is complete.

Coordinator → Distributions → completed/cancelled round → **Check pickup status**
opens a read-only scan/typed-code workflow. It returns stored status/time through
`pickup-status` and offers explicit retries. QR input stays out of URLs and
storage. Live verification keeps the separate active-round preview/confirm flow.

Both staff roles receive the original registration QR. Coordinator directory
cards identify that existing-card retrieval is unavailable and link to recovery
of the actor's latest saved receipt. The receipt-recovery entry is available to both staff roles from the directory header. Arbitrary existing-card retrieval awaits
the protected single-household service in AID-226/AID-229. The existing consent
checkbox remains a required staff attestation in the form. Server consent
evidence and real-data notice/retention await the agreed policy and API. The
current release/demo scope uses fictional data.

## Checks

```sh
npm run lint
npm exec -- next typegen
npm run typecheck
npm run test
npm run build
npm exec -- playwright test --config playwright.registration.config.ts
npm exec -- playwright test --config playwright.distributions.config.ts
npm exec -- playwright test --config playwright.website-audit.config.ts
```

The Playwright configurations run the application with loopback fixtures.
They require Chrome on Windows by default. Set `PLAYWRIGHT_CHANNEL` to a
supported installed browser channel, or install bundled Chromium with
`npm exec -- playwright install chromium` for environments using the bundled
browser. Run the configurations in sequence because they use the same
loopback ports. The website-audit configuration enables an opt-in synthetic
upstream for login, role navigation, responsive layouts, logout and aid-item
regressions. Stop any earlier audit fixture before using a different configuration.
Browser fixture results and database results are separate.

For pgTAP, use `supabase test db` with a configured disposable Supabase stack
or generate the rollback-only SQL Editor bundle from the project root.

```sh
node -e "require('node:fs').mkdirSync('build', { recursive: true })"
node scripts/sql-editor-tests.mjs --out build/aidledger-db-tests.sql
```

## Deployment and troubleshooting

- Configure the public Supabase environment variables in the deployment and
  the authorized OAuth callback at `/auth/callback`. Confirm Auth redirect URLs
  match the preview or production domain.
- Approve the exact Git revision, database migrations and Edge Functions
  together. Verify the deployed app on synthetic staff accounts before enabling
  R4. Record the deployed revision and rollback target. [Sprint 4 release record](docs/sprint4-release.md)
- If a protected page returns to login, verify the Auth identity and its
  trusted staff profile. If typecheck reports missing Next.js route types,
  run type generation or the production build first.
- For the camera, use HTTPS or same-device localhost and grant site camera
  access. If confirmation disconnects, use the stored pickup status before a
  new attempt. [QR contract](docs/qr-pickup-contract.md)
- Pickup and round-management functions read the exact frontend origins from
  server-side `ALLOWED_ORIGINS`. Preserve the keyed registration handler's
  `Idempotency-Key` header and GET CORS support when deploying that function.
  `BENEFICIARY_LIFECYCLE_ORIGINS` can override lifecycle origins as documented
  by its entrypoint. Service credentials belong only in Edge configuration.
- The earlier missing `manage-distribution-round` report is historical. Current Dev inspection and hosted API acceptance verified activation/completion. Review the target environment's migration/function parity before deployment. [Current evidence](docs/sprint5-final-verification.md)
- Follow the [Sprint 5 manual acceptance checklist](docs/sprint5-manual-acceptance.md)
  for registration, recovery, roles, R5 fixtures and physical mobile/demo work.
  Focused browser/unit checks, local SQL concurrency and hosted synthetic API results are recorded in [Sprint 5 final verification](docs/sprint5-final-verification.md). Physical mobile, final hosted frontend revision and the demo recording remain outstanding.
  The [final website audit](docs/final-website-audit.md) records page-by-page
  interactions, UI repairs, changed controls and remaining verification limits.

## Project records

The current shared [PRD v1.1](https://app.notion.com/p/503428346cb6826b9b74812b65c703e3)
and [TDD v1.2](https://app.notion.com/p/0f4428346cb682a59652818b865452d4) are
coordinated by Rawan. AID-218 records her selected synthetic-release scope and
pending formal team review. See the [Sprint 5 implementation handoff](docs/sprint5-implementation.md)
for the base revision, UI inventory, remaining dependencies and evidence limits,
and the [Jira project](https://rawanb248-1795022062951.atlassian.net/browse/AID)
for task ownership.
