# AID-128 — protected round creation

Implementation uses the merged `distribution-write-security.md` contract. Older
REST-write, selection-token and two-transaction proposals in AID-111 do not apply
to creation. Nothing in this change has been deployed, pushed or merged.

## Flow and API

The coordinator's existing three-step form calls the established browser Supabase
client's `functions.invoke("create-distribution")`. Required headers are a Supabase
bearer session, `Content-Type: application/json`, and a UUID `Idempotency-Key`.

```json
{ "name": "Winter aid", "distribution_date": "2026-12-10", "beneficiary_ids": [] }
```

Only these fields are accepted. Name and date are required; omitted selection
becomes `[]`, explicit null fails. The server rejects malformed UUIDs, nested/null
selections, over 1,000 **raw** IDs, raw C0/C1 controls and names over 1,000 raw
Unicode code points. Whitespace collapses to ASCII spaces; the normalized name
requires two non-space code points and at most 150 total code points. Dates must
be genuine ISO calendar dates from 0001-01-01 through 9999-12-31, including leap
day validation. Past dates are accepted with a non-blocking Beirut-date warning.

The Edge Function verifies the session with `auth.getUser(token)`, looks up the
trusted staff profile and requires coordinator. It derives `p_actor` exclusively
from that session. One service-role RPC call creates a planned round, its initial
assignments and a receipt in the same transaction. A successful response is:

```json
{
  "success": true,
  "data": {
    "round": {
      "id": "10000000-0000-4000-8000-000000000001",
      "name": "Winter aid",
      "distribution_date": "2026-12-10",
      "status": "planned"
    },
    "added_count": 0,
    "already_assigned_count": 0,
    "rejected_count": 0,
    "assignments": [],
    "stats": { "assigned": 0, "completed": 0, "pending": 0 },
    "replayed": false
  }
}
```

HTTP 201 means initial creation; HTTP 200 with `replayed:true` means the immutable
original receipt was replayed. Assignment identities include database ID, round
ID, beneficiary ID and assigned timestamp. They contain only inserted rows.
Receipts are runtime-validated at the server and browser boundaries.

Failures use `{success:false,error:{code,message,details?}}`. Supported creation
codes are INVALID_INPUT (400), SIGN_IN_REQUIRED (401), FORBIDDEN (403),
METHOD_NOT_ALLOWED (405), HOUSEHOLDS_NOT_ELIGIBLE / IDEMPOTENCY_KEY_REUSED (409),
PAYLOAD_TOO_LARGE (413), RATE_LIMITED (429), INTERNAL (500), and
SERVICE_UNAVAILABLE (503). SQL AL400/AL403 are mapped explicitly; AL409 detail
must match an approved reason. Only requested UUIDs and the reasons `not_found`,
`household_inactive`, `household_duplicate` may leave the rejection parser.
Malformed details become INTERNAL. Transient lock/serialization/connection codes
become SERVICE_UNAVAILABLE. Arbitrary SQL text, personal details and credentials
are never returned or logged by this function. The browser uses local messages.

## Security and integrity

- Migration: `supabase/migrations/20261205000100_create_distribution.sql`.
- HTTP entry point: `supabase/functions/create-distribution/index.ts`; injectable
  HTTP handler in the same directory; pure shared contract/validation in
  `supabase/functions/_shared/distribution-creation.ts`.
- `public.create_distribution_round` rechecks `private.staff_role_of(actor)`.
  Only this public RPC is SECURITY DEFINER, with `search_path = ''`, and only
  service_role has EXECUTE. Private helpers are invoker functions with restricted
  search paths and browser execution revoked. Existing RLS/write grants are unchanged.
- `private.request_keys` uses `(actor,idempotency_key)` as its primary key, stores
  canonical JSON rather than a hash, has RLS enabled and no browser privileges.
  Concurrent insert claims serialize on the primary key. A rollback also rolls
  back the claim. A changed canonical payload conflicts. No receipt purge is added.
- Household rows lock in sorted UUID order before eligibility validation. New
  assignments require active households. Pending duplicate reviews alone do not
  block them. Existing uniqueness and pickup foreign keys remain unchanged.
- Assigned/completed/pending counts come from stored memberships/pickups, never
  client counters. Creation/replay does not update or delete pickup history.
- The body is capped at 64 KiB while streaming, even without Content-Length.
  All responses, including preflight, are no-store. `ALLOWED_ORIGINS` is an
  explicit comma-separated allowlist: missing configuration grants no browser
  origin. Idempotency-Key is allowed in preflight. No service key enters the UI.

Unlike the reference, SQL name normalization explicitly translates the same
Unicode whitespace set as JavaScript instead of depending on PostgreSQL locale
classification. C1 controls are explicitly rejected at both boundaries. The
receipt table additionally enables RLS. No AID-129 assignment/removal RPC is promoted.

The migration deliberately uses plain CREATE TABLE: an existing experimental
`private.request_keys` causes a safe failure, not replacement or silent acceptance.
No such earlier migration exists in this checkout. Remote schema compatibility
has **not** been inspected. If a table exists, inspect its columns/constraints,
preserve every receipt/key, and review an explicit forward migration (including
how old hash-only records remain protected against reuse) before applying this
migration. Do not drop the table or hide incompatibility with IF NOT EXISTS.

## Retry and reconciliation

AID-214 (including AID-230 and AID-232) extends the coordinator layout's
`DistributionCreationProvider` to restore an uncertain attempt after a same-tab
reload. Before dispatch, it writes a versioned envelope under
`sessionStorage["aidledger:distribution-create:pending:<coordinator UUID>"]`.
The envelope contains the actor UUID, random request UUID and canonical empty-round
payload (name, date and empty beneficiary ID array). No credentials, session or QR
tokens, or household records are stored. The provider validates the version,
owner, key and canonical payload before restoring it. Legacy key-only, malformed
or incompatible entries block fresh creation pending manual reconciliation.
Storage read/write failure blocks dispatch and offers a storage recheck.

Recovery is explicit: the coordinator chooses **Retry same creation**. The browser
checks the current session identity and pins its access token for API-05. The Edge
handler verifies that token and coordinator role and supplies the verified actor
to the service-only RPC. The private receipt table is inaccessible to browser
roles. The existing `(actor, idempotency_key)` uniqueness and transaction serialize
concurrent matching requests. A committed attempt returns its original receipt
(200); an uncommitted attempt may complete using the original key (201). A different
payload with the same actor/key conflicts. No new endpoint or SQL migration is needed.
API-05 still accepts optional atomic initial assignments; the protected creation UI
continues to create an empty round before assignment.

A definitive first-attempt rejection clears the envelope and permits correction.
A retry rejection, invalid response, timeout or server failure after uncertainty
keeps the original attempt unresolved. Absence of a receipt is not evidence of
rollback. No fresh key is generated automatically. Success clears the envelope and
invalidates existing reads; recovered confirmation reads current metadata and
membership totals using authorized adapters, then offers assignment for an eligible
round. Assignment failure never resubmits creation. Sign-out clears pending envelopes
in the current tab when storage is available. Storage cleanup failure blocks another
creation until reconciliation. Closed tabs, clearing browser storage, other devices,
and legacy key-only entries cannot be automatically recovered by this design.
Broader assignment recovery and UX remain AID-219.

## Integration dependencies

1. No shared durable rate limiter exists in this checkout. The handler accepts a
   shared-limiter dependency and has tested 429/Retry-After behavior, but the deployed
   entry point cannot wire one yet. Establish shared per-staff throttling (suggested
   initial policy 30 mutations/minute) with the backend owner before production
   readiness. No misleading process-local limiter is provided.
2. The approved paginated live household picker projection/adapter is absent.
   Coordinate that boundary with the AID-119/122 and Aya/Rama owners. The production
   UI explains the gap and permits empty creation. Optional initial UUID selections
   are fully supported by the typed API, handler and transaction, but the live UI
   does not expose synthetic candidates or invent a picker read endpoint. Existing
   team-owned list/detail/membership adapters are reused without changing their
   query contracts. No live standalone assignment action is advertised.
3. Live database/RLS/concurrency and real deployed auth tests require an explicitly
   authorized disposable synthetic-only Supabase project. The local application
   configuration is not authorization to mutate its hosted project. No database
   connection, migration or database test was executed for this implementation.

## Safe verification without Docker

Run from the repository root. Node dependencies and Deno are available here;
the hosted steps additionally require PostgreSQL client tools, Supabase CLI,
approved project credentials and explicit target authorization.

```powershell
npm run lint
npm run typecheck
npm test -- --maxWorkers=2 --testTimeout=30000
npm run build
npx --no-install playwright test --config=playwright.distributions.config.ts
deno check --config supabase/functions/deno.json supabase/functions/create-distribution/index.ts
deno test --config supabase/functions/deno.json supabase/functions/create-distribution/handler_test.ts
deno check --config supabase/functions/deno.json supabase/tests/create_distribution_concurrency.ts
```

Playwright runs Chrome against a loopback-only synthetic Auth/PostgREST fixture
and the actual creation HTTP handler with synthetic in-memory persistence. It
does **not** prove Supabase deployment, SQL atomicity or production RLS. Legacy
synthetic assignment/picker regressions remain in Vitest; browser assertions now
exercise protected creation, same-key recovery and authoritative readback.

For an **authorized, disposable, synthetic-only hosted project**, set
`AID128_TEST_DATABASE_URL` securely in the shell without printing it. First verify
the target/environment and migration history out of band. Inspect schema only:

```powershell
psql "$env:AID128_TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 -c "select to_regclass('private.request_keys');"
psql "$env:AID128_TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 -c "select column_name,data_type from information_schema.columns where table_schema='private' and table_name='request_keys' order by ordinal_position;"
supabase db push --db-url "$env:AID128_TEST_DATABASE_URL" --dry-run
# After reviewing every pending migration and confirming there is no incompatible table:
supabase db push --db-url "$env:AID128_TEST_DATABASE_URL"
# pgTAP must already be enabled by the isolated project's authorized test setup.
Get-ChildItem supabase/tests -Filter '*.test.sql' | Sort-Object Name | ForEach-Object {
  psql "$env:AID128_TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f $_.FullName
  if ($LASTEXITCODE -ne 0) { throw 'Database suite failed' }
}
```

Inspect all TAP output for `not ok`, failed plans and errors; psql exit status alone
does not validate TAP assertions. The creation suite is
`supabase/tests/006_create_distribution.test.sql`; it wraps its synthetic fixtures
in BEGIN/ROLLBACK and calls only implemented creation functions. Existing suites
remain applicable. Never execute the entire reference suite as deployed coverage.

The independent-session test deliberately commits fresh synthetic fixture rows
to exercise real lock waiting and leaves them for inspection in the disposable
project. It checks same-key commit/replay, different-input conflict, abort/recovery,
exactly one committed round and one membership per scenario. It is not run here:

```powershell
$env:AID128_DATABASE_TARGET = 'isolated-synthetic-only'
deno test --allow-env=AID128_DATABASE_TARGET,AID128_TEST_DATABASE_URL --allow-net --config supabase/functions/deno.json supabase/tests/create_distribution_concurrency.ts
Remove-Item Env:AID128_DATABASE_TARGET
```

Record environment name (no credentials), commit, ordered migration list, TAP
plan/finish and both-session results. Then verify real HTTP guest, expired-session,
volunteer, missing-profile, coordinator, replay/conflict and browser-denied RPC
requests against the isolated project using synthetic households only.

## Deployment after review and authorization

Resolve shared throttling and the picker handoff, obtain independent migration /
permission review, run the isolated database verification above, and confirm CORS
origins. Apply reviewed pending migrations before publishing the function. Set
`ALLOWED_ORIGINS` in a local ignored secret file (plus any approved limiter config);
SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are platform-provided server secrets.

```powershell
supabase secrets set --project-ref <approved-project-ref> --env-file <ignored-approved-secrets-file>
supabase functions deploy create-distribution --project-ref <approved-project-ref> --import-map supabase/functions/deno.json
```

Do not disable bearer/session verification; the handler always performs server
verification even when the platform gateway also verifies JWTs. Publish the frontend
only after the function and migration are verified. No deployment, push, merge or
Jira status command was executed. AID-128 is implemented subject to the explicit
picker/limiter dependencies; live acceptance remains unverified.

## Change inventory

Final local verification on 5 December 2026:

| Check | Exact result |
| --- | --- |
| `npm run lint` | Exit 0; 0 errors, 1 existing warning in `tests/unit/assignment-submission.test.tsx:121` (`no-unused-expressions`). |
| `npm run typecheck` | Exit 0. |
| `npm test -- --maxWorkers=2 --testTimeout=30000 --reporter=dot` | Exit 0; 31 files passed, 455 tests passed; 162.36 seconds during concurrent build/check activity. |
| `npm run build` | Exit 0; optimized production build succeeded, 15/15 static pages generated. |
| `npx --no-install playwright test --config=playwright.distributions.config.ts` | Exit 0; 10/10 Chrome tests passed against loopback synthetic services. |
| `deno check --config supabase/functions/deno.json supabase/functions/create-distribution/index.ts supabase/tests/create_distribution_concurrency.ts` | Exit 0; Edge entry point and opt-in database test type-check. |
| `deno test --config supabase/functions/deno.json supabase/functions/create-distribution/handler_test.ts` | Exit 0; 2 passed, 0 failed. |
| `git -c core.autocrlf=false diff --check` | Exit 0; no whitespace errors. |
| Creation pgTAP and existing SQL suites | **NOT RUN**: no authorized isolated hosted database URL/project; `psql` and Supabase CLI are also unavailable on PATH. No local Supabase stack was started. |
| Independent-session concurrency scenarios | **NOT RUN**: require the same authorized synthetic-only database. Type-checking is not runtime evidence. |
| Deployed Supabase HTTP/RLS verification | **NOT RUN**: no deployment or authorization to mutate a hosted project. |

Earlier attempts are not counted as passes: sandboxed Vitest could not spawn
workers, and sandboxed Deno hit a named-pipe failure. Both ran successfully with
the necessary process permissions. The first unrestricted unit run had 448 passes
and three failures: one superseded newline-name assertion and two default-timeout
failures; contract correction and the documented two-worker/30-second configuration
resolved them. Browser checks caught a refresh/replace navigation race and missing
PostgREST CORS headers in the loopback fixture; fixes were followed by the full
passing rerun. No passing local result represents a hosted database test.

| File | Purpose |
| --- | --- |
| `supabase/migrations/20261205000100_create_distribution.sql` | Creation transaction, private helpers, actor-scoped receipt table and explicit grants. |
| `supabase/functions/_shared/distribution-creation.ts` | API-05 types, Unicode/date/selection checks and receipt parser, shared with the browser. |
| `supabase/functions/create-distribution/index.ts` | Server-only Supabase wiring and approved-origin configuration. |
| `supabase/functions/create-distribution/handler.ts` | Authentication, trusted coordinator check, bounded transport, stable errors and single RPC invocation. |
| `supabase/functions/create-distribution/handler_test.ts` | Native Deno streaming and preflight tests. |
| `supabase/functions/deno.lock` | Reproducible Edge SDK and opt-in concurrency driver resolution. |
| `supabase/tests/006_create_distribution.test.sql` | 57 creation-specific pgTAP assertions, adapted from the reference; NOT RUN. |
| `supabase/tests/create_distribution_concurrency.ts` | Opt-in independent-session commit, conflict and rollback scenarios; type-checked, NOT RUN. |
| `src/features/distributions/create-distribution.ts` | Authenticated transport, safe messages and creation attempt lifecycle/recovery. |
| `src/features/distributions/distribution-invalidation.ts` | Invalidate authoritative reads after creation/replay. |
| `src/features/distributions/distribution-session.tsx` | Layout-scoped controller, real confirmation notice and production mode without synthetic records. |
| `src/features/distributions/distribution-validation.ts` | Reuse shared approved name/date validation. |
| `src/features/distributions/use-distribution-reads.ts` | Subscribe existing read hooks to write invalidation. |
| `src/features/distributions/components/DistributionCreation.tsx` | Protected submit, pending/recovery states, real-ID navigation and explicit picker dependency. |
| `src/features/distributions/components/DistributionForm.tsx` | Non-blocking past-date warning. |
| `src/features/distributions/components/DistributionFrame.tsx` | Restrict the demo label to demo mode. |
| `src/features/distributions/components/DistributionHome.tsx` | Compose authoritative list, draft actions and confirmation notice. |
| `src/features/distributions/components/CreationNotice.tsx` | Accessible success/replay announcement with dismissal. |
| `app/(dashboard)/layout.tsx` | Enable live distribution mode for coordinators. |
| `app/(dashboard)/distributions/page.tsx` | Render the authoritative list composition. |
| `app/(dashboard)/distributions/[roundId]/page.tsx` | Render authoritative metadata/membership and creation confirmation. |
| `tests/unit/create-distribution-handler.test.ts` | HTTP contract, security, validation, sanitization and response tests. |
| `tests/unit/create-distribution.test.tsx` | Browser transport, attempt identity, storage, recovery, pending UI, replay and refresh/navigation tests. |
| `tests/unit/distribution-validation.test.ts` | Align older assertions with control-character rejection and Unicode whitespace handling. |
| `tests/helpers/DemoDistributionCreation.tsx` | Explicit test-only legacy synthetic creation fixture. |
| `tests/helpers/distribution-test-app.tsx` | Keep existing synthetic regression harness isolated from protected creation. |
| `tests/unit/distribution-ui-states.test.tsx` | Retain legacy picker/draft/error-boundary regression checks using that fixture. |
| `tests/e2e/distribution-management.spec.ts` | Protected browser creation/replay/recovery and existing navigation/auth regression checks. |
| `tests/e2e/support/distribution-server.mjs` | Loopback synthetic persistence, actual Edge HTTP handler and readback/preflight support. |
| `tsconfig.json` | Exclude Deno database tooling from Next.js checking; checked separately with Deno. |
| `docs/distribution-write-security.md` | Link actual implementation scope and remaining dependencies. |
| `docs/distribution-backend-contract.md` | Identify superseded creation proposals and link implementation. |
| `docs/permissions.md` | Record the added service-only RPC and private receipts. |
| `docs/AID-128-creation.md` | API, integrity/retry decisions, verification, deployment, dependencies and delivery inventory. |

Suggested commit: `feat(distributions): implement protected round creation (AID-128)`.

Suggested PR title: `AID-128: Implement protected, idempotent distribution creation`.

Suggested PR description:

> Replace synthetic round creation with a coordinator-protected Edge Function and
> one service-only SQL transaction for planned rounds, optional initial assignments
> and actor-scoped immutable receipts. Validate exact input at both boundaries,
> preserve the original creation key/input through uncertain outcomes, and refetch
> existing authoritative reads before showing current records.
>
> AID-128 includes contract, browser and database test sources. Hosted SQL/RLS and
> concurrency checks remain unrun pending an authorized isolated synthetic project.
> Shared throttling and the live picker adapter remain explicit integration
> dependencies; no AID-129 operations or deployment are included.
