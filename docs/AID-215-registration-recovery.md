# AID-215 registration recovery contract (AID-236 / AID-233)

## Deployment and compatibility

Apply the forward migration 20261220000100_registration_recovery.sql after all earlier migrations, then deploy register-beneficiary. The existing four-argument atomic RPC and unkeyed POST remain available for legacy callers. Unkeyed requests retain their previous behavior and cannot guarantee recovery. The AID-220 Sprint 5 UI diff integrates stable actor-scoped keys, durable markers, GET lookup and unchanged-payload replay. A separate coordinated backend change can require keys for every caller. See the [current frontend handoff](sprint5-implementation.md#aid-220--aid-245--aid-247) and [unperformed manual acceptance checklist](sprint5-manual-acceptance.md). This frontend integration adds no new backend rollout or execution evidence.

## AID-220 cancellation extension

The forward cancellation migration and changed registration handler add authenticated DELETE reconciliation, permanent actor/key tombstones, and a GET terminal cancellation result. Use the [cancellation contract and exact deployment order](AID-220-registration-cancellation.md). A 404 remains indeterminate. The original registration receipt and error envelopes below remain valid, extended by the documented cancellation outcome. Current execution evidence is in [Sprint 5 final verification](sprint5-final-verification.md). This follow-up run performed no deployment.

## AID-220 integration

Use the authenticated staff session (volunteer or coordinator), Authorization: Bearer <access token>, and Idempotency-Key: <UUID>. Generate a random UUID once per logical registration before sending the first request. Persist the key with the submitting actor and unresolved attempt before sending. Retain it through timeouts, reload, session refresh and retries. Never send an actor ID as authority. The Edge Function derives the actor from getUser and verifies staff role before invoking a service-only RPC.

POST register-beneficiary with Content-Type: application/json and the existing body: family_name, area, optional phone (normalized E.164). Omit absent phone. The Edge trims field boundaries, and the database collapses whitespace in family name and area using its existing regexp normalization and trims phone (empty or NULL maps to NULL in the RPC). Case and punctuation remain significant, including meaningful differences from duplicate-detection normalization. Equivalent normalized valid input and the same actor/key recover the original receipt; different valid input for that key conflicts. A different key follows normal duplicate detection, even for identical household data.

POST returns 201 for a new registration and 200 for committed replay. Both return the existing envelope {"success":true,"data":{"id":"UUID","family_name":"...","status":"active","qr_token":"UUID","possible_duplicates":[{"beneficiary_id":"UUID","review_status":"pending"}]}}. The snapshot reflects registration time, including original warnings and QR token for both roles. AID-220 must accept both success statuses.

GET register-beneficiary with the same authentication and Idempotency-Key header performs read-only reconciliation without needing the original payload. 200 returns the same receipt. 404 means no committed receipt is visible for this actor/key at lookup time. It is indeterminate, including when the original request is still running, and must never unlock a fresh registration automatically. Retry lookup or replay POST with the original key and payload. A replay can create the household if the first attempt did not commit. Never generate a new key for an unresolved attempt. An actor switch must keep the prior attempt isolated; reauthenticate as the original actor to recover it.

Errors retain {"success":false,"error":"message"}: 400 invalid input or key; 401 missing/invalid session; 403 nonstaff; 409 key reused with different input; 404 GET receipt not visible; 405 unsupported method; 500 unexpected or unverifiable outcome. Treat conflict as requiring reconciliation of the original key, and transport/5xx as unknown. A rejection of a retry does not establish that an earlier attempt failed. OPTIONS supports GET/POST and the idempotency header. Responses are no-store.

## Database and ownership

The new private registration receipt table is separate from distribution keys. Its composite primary key serializes same-actor retries; claim, existing atomic registration, review writes and receipt update commit together. Browser roles cannot read or write receipts or execute the privileged RPCs. The service role is trusted to pass the verified actor. The stored receipt contains only the original response fields and minimal warnings; the normalized payload is private. No expiry is introduced, as deleting keys silently would permit duplicate creation. Retention and broader abuse protections require coordinated decisions.

Yasmine's duplicate detection and permission work (AID-73, 20261128000100 through 20261128000300), QR issuance and registration-handler/security changes share these boundaries. Coordinate any normalization, role, QR or warning changes with this wrapper and its tests. Existing applied migrations and the existing RPC are untouched. The new migration version must be checked against concurrent branches before integration. No external task ownership or deployment status was changed.

## Verification

Verification status (2026-12-20), merged revision `4dbfb4257e5e1fdc813a048799ec3f172189766a`.

- Existing PR #45 CI run [50616881599](https://github.com/rawanb8/techtalks-aid-ledger/actions/runs/50616881599) passed 887 unit tests, including registration handler coverage, at the PR merge-test revision `23c7b047476c24e23064e10fbe43051a682319b3` (PR head `af33aae046a0b0908238043e444cc2b8bb903e61`). The final PR head and merged main have identical source trees.
- Targeted local verification on `feature/aid233` at `2ab5c7e4fe45ab890d9cbeaed8e53a5db3e20a08`: `npm test -- --pool=threads tests/unit/beneficiaries/register-beneficiary-handler.test.ts tests/unit/beneficiaries/registration-contract.test.ts` passed both files (51 tests). The default fork pool failed to start with sandbox `spawn EPERM`; the thread pool completed successfully. These tests cover handler authorization, replay status and response shape, changed-input conflict mapping and actor-derived recovery arguments with mocked RPCs. They do not establish transaction or concurrency behavior in PostgreSQL.
- `supabase/tests/014_registration_recovery.test.sql`: **not executed**. Normalized replay, changed-payload conflicts, actor isolation, permissions and rollback remain unverified against a database.
- `supabase/tests/registration_recovery_concurrency.ts`: **not executed**. Independent-session commit, conflict and rollback scenarios remain unverified. No ignored test was counted as a pass.
- Environment: Windows local checkout with Deno 2.9.8 available. No disposable PostgreSQL/Supabase database, PostgreSQL client/server tools, Docker, WSL installation or configured isolated AID-215 database target was available. Ordered migrations could not be applied. No shared or hosted database was contacted.


### Remaining acceptance verification (2026-12-20)

PR #45 is merged. The project owner reports that the migration was applied, basic SQL checks passed, and `register-beneficiary` was deployed. Individual basic SQL assertions and deployment logs were not supplied. Existing CI and focused handler results above remain usable evidence. The four database acceptance cases below still await execution.

| Acceptance case | Existing evidence | Outstanding database evidence |
| --- | --- | --- |
| Concurrent same actor/key/payload | Mocked handler returns the original response on HTTP 200 replay. | Independent sessions actually contend, both results match including QR and warnings, and exactly one household and receipt exist. |
| Changed payload | Mocked handler maps AL409 to HTTP 409. | Real AL409 after concurrent conflicting input, with original receipt and household preserved and no extra rows. |
| Failed transaction | Focused SQL contains an invalid-input and missing-receipt assertion. | Force rollback after registration writes, check zero rows before retry, then verify retry creates one household and receipt. |
| Lost response | Mocked handler checks verified-actor GET lookup, HTTP 404 and HTTP 200. Focused SQL contains a same-transaction receipt comparison. | Another connection recovers the committed snapshot, including original household and QR. |

The revised `supabase/tests/registration_recovery_concurrency.ts` implements these checks, with independent PostgreSQL writer, retry and observer connections, explicit lock observation, JSONB equality and automatic fixture cleanup. Its Deno type check passed on Windows. Database execution remains pending because no database connection URL was available. The existing `014_registration_recovery.test.sql` is a single-transaction pgTAP test and does not establish independent-session behavior. It is not required for this remaining acceptance run. Reuse the completed basic SQL and handler evidence without rerunning those tests.

#### Run the focused checks on Windows with Supabase

1. Open PowerShell in the migrated project's checkout. Confirm Deno is available.

   ```powershell
   Set-Location 'C:\Users\hp\aid-ledger\techtalks-aid-ledger'
   deno --version
   ```

   If Deno is missing, install it with `winget install --id DenoLand.Deno --exact`, open a new PowerShell window and repeat the commands. Deno 2.9.8 was available during preparation. No PostgreSQL CLI, Docker, pgTAP installation or SQL Editor session setup is needed for this runner.

2. Open the Supabase Dashboard for the migrated synthetic-only test database. Select **Connect**, then **Session pooler**, and copy the PostgreSQL connection URI template (port `5432`, with `[YOUR-PASSWORD]` or `[YOUR-DATABASE-PASSWORD]` in place of the password). Session pooling supports Windows IPv4 connections and keeps each runner connection attached to a PostgreSQL session. The runner holds three connections concurrently. Use the database owner connection details shown in the dashboard, which permit fixture creation, RPC execution, receipt inspection and cleanup. The database password is the password chosen when the project was created. Obtain it from your secure password store or project maintainer. See [Supabase connection instructions](https://supabase.com/docs/guides/database/connecting-to-postgres). If the target is unavailable or lacks the applied migrations, arrange a migrated synthetic test database before proceeding.

3. Set the connection variables for this PowerShell process using a hidden password prompt. Paste only the URI template at the first prompt. The password is URI-encoded automatically and kept in a process environment variable for Deno. Do not save it in project files or include it in terminal commands, screenshots, or reports.

   ```powershell
   $aid215Template = Read-Host 'Paste the session pooler URI template (password placeholder only)'
   if ($aid215Template -notmatch '\[YOUR-(DATABASE-)?PASSWORD\]' -or $aid215Template -notmatch ':5432/') {
       throw 'Use the session pooler URI template from Connect, with its password placeholder'
   }
   $aid215Secret = Read-Host 'Database password' -AsSecureString
   $aid215Ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($aid215Secret)
   try {
       $aid215Encoded = [Uri]::EscapeDataString([Runtime.InteropServices.Marshal]::PtrToStringBSTR($aid215Ptr))
       $env:AID215_TEST_DATABASE_URL = $aid215Template -replace '\[YOUR-(DATABASE-)?PASSWORD\]', $aid215Encoded
       $env:AID215_DATABASE_TARGET = 'isolated-synthetic-only'
   } finally {
       [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($aid215Ptr)
       Remove-Variable aid215Secret,aid215Ptr,aid215Encoded,aid215Template -ErrorAction SilentlyContinue
   }
   ```

4. Run only the focused registration recovery runner. `--node-modules-dir=none` lets Deno use its own dependency cache, avoiding npm installation into the Next.js workspace. `--no-lock` prevents creating a repository lockfile. The PostgreSQL driver reads its standard connection environment variables, so Deno needs `--allow-env`. Deno may download the pinned `postgres@3.4.7` dependency on first use.

   ```powershell
   try {
       deno test --node-modules-dir=none --no-lock --allow-net --allow-env supabase/tests/registration_recovery_concurrency.ts
       $aid215Exit = $LASTEXITCODE
   } finally {
       Remove-Item Env:AID215_TEST_DATABASE_URL,Env:AID215_DATABASE_TARGET -ErrorAction SilentlyContinue
   }
   if ($aid215Exit -ne 0) { throw 'Registration verification failed; inspect the test output' }
   ```

   The test uses its own database connections and retains the first response only in memory as a test oracle, so no QR values are printed. No transaction is held across SQL Editor executions.

5. Record results. Expected output includes the generated synthetic actor UUID (for cleanup identification only), all five pass messages below, and Deno reporting `1 passed`, `0 failed`, `0 ignored` with exit code zero.

   ```text
   PASS: concurrent identical requests, one household and receipt, full replay and independent committed recovery
   PASS: changed input rejected with AL409, counts and original receipt preserved
   PASS: rollback left zero households and receipts before retry
   PASS: retry after rollback created exactly one new household and receipt
   PASS: synthetic fixtures removed
   ```

   Any missing message, nonzero exit, ignored test, connection failure, missing lock contention, mismatched receipt, unexpected count, wrong SQLSTATE or cleanup failure means verification is incomplete. Record the failure stage and safe diagnostic message. The runner must complete all assertions to establish acceptance. Connection or permission problems are environment blockers, not evidence of a backend defect. Correct them and rerun only this file after confirming cleanup. For a further run, repeat steps 3 and 4 because credentials are cleared after the test.

6. Cleanup is automatic in the runner's `finally` block, including after a failed assertion. It deletes only records tied to the randomly generated actor created by this invocation, in foreign-key order. If the process was interrupted or cleanup failed, copy the synthetic actor UUID printed by this invocation and run the following single SQL Editor batch against the same database. Replace `REPLACE_WITH_RUN_ACTOR_UUID` with that UUID. The guard verifies the synthetic email before deletion, and the whole block succeeds or rolls back together. If the actor is already gone, no rows need deleting. Do not use an actor from another run or a real staff account.

   ```sql
   DO $$
   DECLARE fixture_actor uuid := 'REPLACE_WITH_RUN_ACTOR_UUID';
   BEGIN
     IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = fixture_actor) THEN
       RAISE NOTICE 'Synthetic actor already absent';
       RETURN;
     END IF;
     IF NOT EXISTS (SELECT 1 FROM auth.users
       WHERE id = fixture_actor AND email = 'aid215-' || fixture_actor::text || '@example.test') THEN
       RAISE EXCEPTION 'Actor is not the synthetic fixture';
     END IF;
     DELETE FROM public.duplicate_reviews WHERE beneficiary_id IN
       (SELECT id FROM public.beneficiaries WHERE registered_by = fixture_actor);
     DELETE FROM private.registration_request_keys WHERE actor = fixture_actor;
     DELETE FROM public.beneficiaries WHERE registered_by = fixture_actor;
     DELETE FROM public.users WHERE id = fixture_actor;
     DELETE FROM auth.users WHERE id = fixture_actor;
     RAISE NOTICE 'Synthetic fixtures removed';
   END $$;
   ```

   If the block reports a foreign-key error, retain the fixture UUID and inspect only dependencies of that fixture. Do not delete unrelated records. The pass message or successful fallback cleanup is needed to confirm fixture removal. The credential environment variables were cleared in step 4. If you stop before running step 4, clear them with `Remove-Item Env:AID215_TEST_DATABASE_URL,Env:AID215_DATABASE_TARGET -ErrorAction SilentlyContinue`.

### Closure status

- **AID-233:** Backend implementation is merged and deployed per the project owner. Close backend recovery acceptance once the focused run demonstrates that a separate connection in a new transaction retrieves the full committed snapshot and original persisted household/QR, after an in-flight lookup saw no committed receipt. Existing handler evidence covers the HTTP contract. Record the date, tested revision, sanitized target description, result and cleanup status in this document.
- **AID-215:** Backend implementation is complete. Close backend acceptance after the same focused run additionally confirms genuine same-key contention, one committed household and receipt with identical replay, AL409 conflict without extra rows, and rollback with zero partial rows before retry. Record the actual results, including successful fixture cleanup. Until the run succeeds, both backend acceptance statuses remain pending.
- **AID-220:** Frontend stable-key persistence, reload recovery, actor switching and user-facing acceptance remain separate. Legacy unkeyed registrations cannot guarantee recovery.
- **AID-227:** Release/deployment parity remains separate. The migration application and Edge Function deployment are reported complete, with release parity evidence tracked under AID-227.
