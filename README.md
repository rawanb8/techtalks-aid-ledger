# AidLedger

AidLedger helps NGOs register households, review possible duplicates, and manage
aid distribution rounds. Coordinators manage rounds and duplicate reviews.
Volunteers register households and verify pickups in enabled environments.
Guests have no access to operational records.

| Requirement | Current application |
| --- | --- |
| R1 | Protected household registration and directory with search and status filters. |
| R2 | Possible matches at registration and a coordinator-only review queue with confirm and dismiss actions. |
| R3 | Protected distribution creation, assignment and round details, including authorized whole-round counts. |
| R4 | QR card generation and an environment-gated scanner, eligibility preview, explicit confirmation and outcome lookup. The secure AID-186 backend is merged and deployed on AidLedger-Dev; Live successful pickup, duplicate rejection and ineligible household rejection were verified on AidLedger-Dev. Physical mobile HTTPS and live recovery verification remain pending. |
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

## Checks

```sh
npm run lint
npm exec -- next typegen
npm run typecheck
npm run test
npm run build
npm exec -- playwright test --config playwright.registration.config.ts
npm exec -- playwright test --config playwright.distributions.config.ts
```

The Playwright configurations run the application with loopback fixtures.
They require Chrome on Windows by default. Set `PLAYWRIGHT_CHANNEL` to a
supported installed browser channel, or install bundled Chromium with
`npm exec -- playwright install chromium` for environments using the bundled
browser. Run the two configurations in sequence because they use the same
loopback ports. Browser fixture results and database results are separate.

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

## Project records

The team maintains a [PRD](https://drive.google.com/open?id=13SIh461mhE1AHKHxK-8pHVjm0IhF2i9i), [TDD](https://drive.google.com/open?id=1p0gSfMz8F2x2-M1uJ3vW_ndL6HKT27GV), and [Jira project](https://rawanb248-1795022062951.atlassian.net/browse/AID). Use reviewed requirements and the team approval process for release decisions.
