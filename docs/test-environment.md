# Database test environment (AID-137)

The team has no Docker, and the Supabase Free Plan allows only two projects.
So the database tests run against **aidledger - dev** in the **SQL Editor**,
inside transactions that are **always rolled back**. You only need dashboard
access to the project: no database password, no installs. Every run uses the
real dev schema, and nothing a test writes is saved.

## Run the tests

1. From the repo root, build the script and copy it to the clipboard. It goes
   through a temporary file outside the repo, because piping straight into
   `Set-Clipboard` garbles accented characters in Windows PowerShell:

   ```powershell
   node scripts/sql-editor-tests.mjs --out "$env:TEMP\aidledger-db-tests.sql"
   Get-Content -Raw -Encoding UTF8 "$env:TEMP\aidledger-db-tests.sql" | Set-Clipboard
   ```

2. In Supabase, open **aidledger - dev → SQL Editor → New query**, paste, and click
   **Run**. Supabase may warn about a destructive operation, because the script
   contains `DELETE`. That's expected (see below), so confirm.

3. The result is one table: a row per suite with `PASS` or `FAIL` and its
   counts, the duplicate benchmark result, any failing checks, and a `TOTAL` row
   with the tested commit. Download it as CSV or take a screenshot, and attach it
   to Jira as evidence.

The script is generated from `supabase/tests/*.test.sql`, so it always matches
the suites in your checkout. Re-run step 1 after pulling.

`supabase/tests/verify-in-sql-editor.sql` is a shorter companion check (23 checks)
that runs beside existing data. Paste it the same way.

## Test accounts and sample data (AID-138)

For clicking through the app on dev, use the shared synthetic accounts and
households from `supabase/seed/synthetic-test-data.sql`. Everything is fake.

1. In **Authentication → Users → Add user → Create new user**, create
   `test.coordinator@example.org` and `test.volunteer@example.org` with **Auto
   Confirm User** ticked. Share the passwords privately, never in Git or a PR.
2. Paste the seed file into the SQL Editor and click **Run**.

You get a coordinator and a volunteer profile, 8 households in Saida, Tyre and
Beirut (one inactive), 2 pending duplicate reviews (a name spelled two ways, and
a shared phone number), and a planned round "Test round: winter kits" with two
items and three households. Running it again changes nothing. The clean-up
block at the end of the file removes all of it.

The test suites don't need this data: they create their own inside the rolled-back
transaction, and still pass when it is present.

## How it keeps dev data safe

- **Always rolled back.** Each suite runs in a subtransaction that ends with a
  deliberate rollback, also when a test fails. Only the result lines are kept, in
  a temporary table that disappears when the session ends.
- **Empty tables only inside the test.** The suites expect empty tables, so
  existing rows are deleted inside the subtransaction. Other sessions keep seeing
  them, and the rollback restores them.
- **pgTAP leaves no trace.** It is installed inside each subtransaction and
  removed by the rollback.
- **No early commit.** The generator refuses a suite that contains transaction
  control (`COMMIT`, `SAVEPOINT`, `DO` and so on) at the top level.
- **Short locks.** While a suite runs (a few seconds), edits to existing rows in
  these tables wait for it. Reads are never blocked. `lock_timeout` is 5 seconds,
  so a suite fails instead of waiting behind someone else's write. Don't run it
  during a live demo.

## Reproducing on a clean database

The suites are standard pgTAP files. On a machine with Docker, run them with
`npx supabase test db`. On any Postgres 15+ with the nine migrations applied in
order (see [backend-setup.md](backend-setup.md)), you can also run the generated
script with `psql -f`.

## Adding a suite

Add `supabase/tests/NNN_name.test.sql` that starts with `BEGIN;`, ends with
`ROLLBACK;`, and assumes empty tables. Use only plain statements at the top level
(`SELECT`, `INSERT`, `UPDATE`, `CREATE`, `SET LOCAL ROLE`, `RESET ROLE`), and put
any procedural logic in a function. Create your own synthetic staff and
households, never real people's data. The generator picks the suite up
automatically.
