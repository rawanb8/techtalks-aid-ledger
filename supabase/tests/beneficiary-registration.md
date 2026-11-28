# AID-86 beneficiary registration database integration cases

The merged AID-73 migration `20261128000200_duplicate_detection.sql` defines `register_beneficiary_atomic`. It inserts the household and its pending duplicate reviews in one transaction. The Edge Function calls it using the verified staff ID. Vitest exercises this boundary with a mocked RPC. Run the cases below separately to verify real HTTP behavior and committed database state.

## Local setup

1. Use the Supabase CLI and a running Docker-compatible container runtime with a disposable local checkout. Initialize the local project if needed, start the local stack with the reviewed migrations, and serve the complete function bundle from the repository root with `npx supabase functions serve register-beneficiary --import-map supabase/functions/deno.json`. Verify that both the API and PostgreSQL connection point to the local stack before sending requests or writing fixtures. Use only local credentials.
2. Provision a synthetic volunteer, coordinator, and authenticated account without a `public.users` profile. Use their actual local Auth access tokens for HTTP requests. Use a local database test connection for fixtures and read-back assertions.
3. Use a unique run marker in synthetic household names. Prepare one unmatched household and one deterministic match using the approved AID-73 fixture. Record the matching household ID and the initial row counts for the fixtures.
4. Send each request to `POST /functions/v1/register-beneficiary`. Read back state from a separate database connection after the request completes. Remove the run's fixtures and any fault-injection objects at teardown or discard the local stack.

## Cases

### DB-01 — Persist valid registrations for both staff roles

1. Register an unmatched synthetic household as the volunteer with a normalized phone number. Register a second unmatched household as the coordinator with the phone omitted.
2. Expect HTTP `201` and one API-01 result object per request. Expect `status` to be `active` and `possible_duplicates` to be `[]` for each.
3. Query `public.beneficiaries` by each returned ID. Expect exactly one committed row per request with the expected name and area. Verify that the supplied phone was persisted and that the omitted phone is SQL `NULL`.
4. With the AID-84 forward migration installed locally, register a separate fixture with 150 non-whitespace family-name characters and an internal space. Expect HTTP `201` and verify the saved name retains the space. Append one more letter and expect HTTP `400` with no additional household or review.

### DB-02 — Generate unique opaque QR tokens

1. Use the two committed rows from DB-01. Check that the returned tokens parse as UUIDs, match the corresponding `qr_token` values in PostgreSQL, and differ from each other and from their household IDs.
2. In a separate local test transaction, attempt to give one of the two rows the other row's QR token. Expect PostgreSQL to reject the collision with `23505`. Roll back the test transaction and verify that both original tokens are intact.

### DB-03 — Attribute a registration to the verified caller

1. Submit a valid synthetic request with the volunteer's bearer token and a forged `registered_by` value equal to the coordinator's local Auth ID.
2. Expect HTTP `201`. Read the new row by its returned ID and verify that `registered_by` equals the volunteer's Auth ID.

### DB-04 — Commit the household and pending duplicate review together

1. Submit the deterministic match with a permitted staff token.
2. Expect HTTP `201` and a warning with the existing household's ID and `review_status` of `pending`.
3. After the request completes, verify that the new household and its review both exist. The `duplicate_reviews` row should reference the new household and its matched existing household, have status `pending`, and have empty `reviewed_by` and `reviewed_at` fields.
4. Verify that each warning corresponds to a persisted review and that the existing household's ID and status are unchanged.

### DB-05 — Roll back the household when a review write fails

1. Prepare a deterministic match for a fresh synthetic household. In the disposable database, install a test-only `BEFORE INSERT` trigger on `public.duplicate_reviews`. Scope it to that fixture. Have it confirm that the new household is visible in the current transaction, then raise a test-specific exception to fail the review write.
2. Submit the matching registration. Expect HTTP `500` with a generic registration error. Check the local server or database log for the test-specific exception to confirm the request reached the intended failure point.
3. From a separate connection, verify that the new household does not exist, that no pending review was added, and that the existing match is unchanged. Remove the trigger and its function during teardown, even if an assertion fails.

### DB-06 — Keep database state unchanged after rejected requests

1. Record the household and duplicate-review counts for the synthetic fixtures. Submit a blank-name request with a valid staff token, a valid request with a missing or expired token, and a valid request as the account without a staff profile.
2. Expect HTTP `400`, `401`, and `403`, respectively. Verify that both sets of rows are unchanged after every request.
3. With the AID-72 grants in place, try the RPC directly using the local anonymous and authenticated API roles. Expect execution to be denied and verify that both tables are unchanged. The authorized Edge Function should still be able to call the RPC using its local service role.
4. While the current SQL text rules apply, submit a digits-only family name such as `12345` as a valid staff user. The Edge validator accepts its length, but the RPC raises `AL400`. Expect HTTP `400` with a generic validation message and verify both tables are unchanged.
