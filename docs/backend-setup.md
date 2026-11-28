# Applying backend changes without Docker

For AID-72 (permissions) and AID-73 (duplicate detection). **One person does
this once** in the shared Supabase project, from the browser. After that,
everyone else just uses the project with their normal `.env.local`.

Who: whoever has admin access to the team's Supabase project.
Time: about 10 minutes.

## 0. Check the Sprint 1 tables exist

Dashboard → **SQL Editor** → New query, run:

```sql
select to_regclass('public.beneficiaries') as beneficiaries,
       to_regclass('public.duplicate_reviews') as duplicate_reviews;
```

Both columns must show a name. If either is empty, first run Rama's
migrations `20261120000100` to `20261120000600`, in order, the same way as step 1.

## 1. Apply the two migrations, in order

In the SQL Editor, for each file: open it in VS Code, copy everything, paste into
a new query, click **Run**, and wait for "Success".

1. `supabase/migrations/20261128000100_backend_permissions.sql`
2. `supabase/migrations/20261128000200_duplicate_detection.sql`

Run each one only once. If a file fails halfway, nothing from that file is kept;
fix the error and run it again.

## 2. Deploy the review endpoint

Dashboard → **Edge Functions** → **Deploy a new function** → **Via Editor**:

- Name: `review-duplicate` (exactly)
- Code: paste `supabase/functions/review-duplicate/index.ts`
- Click **Deploy**

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided automatically to
hosted functions. Don't paste keys anywhere.

The registration endpoint (`register-beneficiary`, AID-71) is deployed the same way.
It needs the function from step 1 (`register_beneficiary_atomic`).

## 3. Verify

SQL Editor → new query → paste `supabase/tests/verify-in-sql-editor.sql` → **Run**.

You get a table of 18 checks (permissions, duplicate matching, review decisions,
and the 500-record benchmark) and a last row that should say **✅ all good**.
The script removes all its test data and only checks its own test records, so
it's safe to run on the shared project (with or without existing households) as
often as you like.

If it shows "Script stopped: function ... does not exist", a migration from
step 1 was not applied.

## 4. Tell the team

- **AID-71 (registration API):** `register_beneficiary_atomic` is live; the
  Edge Function can call it.
- **AID-75 (duplicate-review screen):** read `duplicate_review_details`, call
  `review-duplicate`. Types are in `src/types/duplicate-review.ts`, examples in
  `docs/duplicate-detection.md`.

## For whoever has Docker later

The full test suites (`supabase/tests/00*.test.sql`, 60 checks) run with
`npx supabase start` and then `npx supabase test db`. They're meant for CI.
