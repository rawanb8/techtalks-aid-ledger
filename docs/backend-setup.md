# Applying Sprint 2 backend migrations without Docker

Use this procedure for AID-72 permissions, AID-73 duplicate detection, and AID-84
registration validation. One authorized operator runs it from a reviewed checkout
that contains all nine migration files.

## 1. Confirm the target and take a backup

Use the [Supabase CLI v3.4.0](https://github.com/supabase/cli/releases/tag/v3.4.0).
The PowerShell commands use Node.js 20 or later. Linking and pushing migrations
to a hosted project do not require Docker. Run `init` only if the deployment
checkout has no Supabase config.

```powershell
npx.cmd supabase@3.4.0 --version
# Only if neither supabase/config.jsonc nor supabase/config.toml exists
npx.cmd supabase@3.4.0 init
npx.cmd supabase@3.4.0 login
npx.cmd supabase@3.4.0 link "<approved-project-ref>"
npx.cmd supabase@3.4.0 migration list --remote
```

Confirm that the linked project is the intended target and that remote history
matches the six Sprint 1 migrations, `20261120000100` through `20261120000600`.
Compare the live schema and grants with Sprint 1. Investigate extra objects,
policies, grants, or Sprint 2 objects already present in the catalog. The
permissions migration changes grants across the `public` schema, so review any
out-of-band tables and views before continuing.

Pause writes before the final backup and keep them paused through verification.
For a Free Plan project, take a manual backup that includes application
schema and rows, `supabase_migrations` history, and the Auth records referenced by
staff profiles. Use native `pg_dump` over the direct connection or session pooler,
with certificate verification and a password prompt. Use a `pg_dump` major
version at least as new as the server. Check the archive inventory and checksum
and verify recovery on a disposable target. Store the archive in encrypted
storage outside the repository. Keep secrets in the team secret manager. Record
baseline household and duplicate-review counts.

[Supabase connection and TLS setup](https://supabase.com/docs/guides/database/psql) ·
[PostgreSQL backup options](https://www.postgresql.org/docs/current/app-pgdump.html) ·
[Supabase recovery and migration history](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)

## 2. Run the read-only pre-checks

Confirm PostgreSQL 15 or later, the `extensions` schema, and the Sprint 1
duplicate-pair index. `pg_trgm` and `unaccent` must be available. If either is
already installed, it must be in the `extensions` schema.

```sql
SELECT current_setting('server_version_num')::int AS postgres_version,
       to_regnamespace('extensions') AS extensions_schema,
       to_regclass('public.idx_unique_duplicate_pair') AS duplicate_pair_index;

SELECT a.name, a.default_version, e.extversion AS installed_version,
       n.nspname AS installed_schema
FROM pg_available_extensions a
LEFT JOIN pg_extension e ON e.extname = a.name
LEFT JOIN pg_namespace n ON n.oid = e.extnamespace
WHERE a.name IN ('pg_trgm', 'unaccent')
ORDER BY a.name;
```

The three invalid-row counts below must be zero. Investigate any incompatible
historical data with the team before proceeding.

```sql
SELECT count(*) AS households,
       count(*) FILTER (
         WHERE char_length(btrim(family_name)) < 2
            OR family_name ~ '[[:cntrl:]]'
       ) AS invalid_for_002_name,
       count(*) FILTER (
         WHERE btrim(area) = '' OR area ~ '[[:cntrl:]]'
       ) AS invalid_for_002_area,
       count(*) FILTER (
         WHERE char_length(regexp_replace(
           family_name COLLATE pg_catalog."C",
           U&'[\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]',
           '', 'g'
         )) NOT BETWEEN 2 AND 150
            OR family_name ~ '[[:cntrl:]]'
       ) AS invalid_for_003_name
FROM public.beneficiaries;

SELECT count(*) AS duplicate_reviews FROM public.duplicate_reviews;
```

## 3. Preview and apply the migrations

```powershell
npx.cmd supabase@3.4.0 db push --remote --dry-run --skip-vault
```

Confirm the target and exactly these three pending files in order.

1. `20261128000100_backend_permissions.sql`
2. `20261128000200_duplicate_detection.sql`
3. `20261128000300_align_registration_family_name.sql`

Stop if the history or dry-run list differs. After confirming the backup and
pre-check results, use the CLI to apply the files and record their versions.

```powershell
npx.cmd supabase@3.4.0 db push --remote --skip-vault
npx.cmd supabase@3.4.0 migration list --remote
```

The final forward migration rebuilds the dependent generated name keys, indexes,
and review view without rewriting family-name text. The CLI supplies the
transaction boundary. If the push fails, keep writes paused and compare the
catalog with migration history, since earlier files may have committed. Use
`migration repair` only to reconcile a verified history discrepancy. It does
not undo or apply schema changes. Use the backup for recovery if the affected
data cannot be recovered with a reviewed forward migration.

[Supabase migration workflow](https://supabase.com/docs/guides/local-development/cli-workflows)

## 4. Verify the shared database with read-only checks

Confirm that all nine versions appear in migration history and that the household
and review counts match the pre-deployment counts. Expect `family_name` to allow
500 stored characters while its constraint enforces the non-whitespace limit.
Confirm the view uses invoker security and only `service_role` among the API
roles can execute the write RPCs.

```sql
SELECT count(*) AS households FROM public.beneficiaries;
SELECT count(*) AS duplicate_reviews FROM public.duplicate_reviews;

SELECT character_maximum_length
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'beneficiaries'
  AND column_name = 'family_name';

SELECT reloptions
FROM pg_class
WHERE oid = 'public.duplicate_review_details'::regclass;

SELECT role_name,
       has_function_privilege(role_name,
         'public.register_beneficiary_atomic(text,text,text,uuid)', 'EXECUTE') AS can_register,
       has_function_privilege(role_name,
         'public.review_duplicate(uuid,text,uuid)', 'EXECUTE') AS can_review
FROM (VALUES ('anon'), ('authenticated'), ('service_role')) AS api_roles(role_name);
```

Verify that existing coordinator and volunteer accounts retain their expected
read access. Reopen writes after the schema, history, and access checks pass.

## 5. Deploy the Edge Functions separately

The registration bundle needs the RPC from step 3. Deploy it from the complete
checkout, including `register-beneficiary/index.ts`, `handler.ts`, shared modules,
and the import aliases in `supabase/functions/deno.json`. An approved operator
can deploy the complete bundle without Docker from the linked checkout.

```powershell
npx.cmd supabase@3.4.0 functions deploy register-beneficiary --use-api --import-map supabase/functions/deno.json
```

The standalone `review-duplicate` function can be deployed separately through
the Dashboard Edge Functions editor using
`supabase/functions/review-duplicate/index.ts`. For that function,
`ALLOWED_ORIGINS` can restrict browser origins. Review decisions still require
a signed-in coordinator.

Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to hosted
functions at runtime. The browser uses the public key and staff session.
[Supabase Edge Function deployment](https://supabase.com/docs/guides/functions/deploy)

## Disposable verification only

Run `supabase/tests/verify-in-sql-editor.sql`, the pgTAP suites, and the
[AID-86 registration cases](../supabase/tests/beneficiary-registration.md) only
against a disposable database. These checks insert or mutate fixtures, even
when they clean up or roll back afterward. The local pgTAP suites contain 104
assertions and can be run with `npx supabase test db` after starting a local stack.

For the mocked registration Playwright suite, provision a synthetic
`coordinator` on the disposable project and supply its credentials through
`PLAYWRIGHT_STAFF_EMAIL` and `PLAYWRIGHT_STAFF_PASSWORD`. The suite intercepts
registration, while its login uses the configured project's Auth service.
