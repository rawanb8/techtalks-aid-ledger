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

## AID-113 registration / directory integration audit

Reviewed on 29 November 2026 (Asia/Beirut), on
`feature/AID-112-navigation-integration` at `fd50484`, after merged PR #12.
References: [PRD R1/R2](https://docs.google.com/document/d/13SIh461mhE1AHKHxK-8pHVjm0IhF2i9i/edit),
[TDD API-01/API-02, schema and permission matrix](https://docs.google.com/document/d/1p0gSfMz8F2x2-M1uJ3vW_ndL6HKT27GV/edit),
all nine checked-in migrations, and [backend permissions](../../docs/permissions.md).

### Available implementations and blocker

Registration UI is available from `beneficiary-registration`; its API integration
is on `feature/AID-71-beneficiary-registration-api` and merged into main by PR #12.
Permissions, atomic registration and duplicate detection are available from
`feature/AID-72-73-permissions-duplicates` and are included in this checkout.
Google authentication is on `feature/AID-70-google-authentication`.

Inspected all ten current remote branch trees and their Beneficiaries pages:
the branches above, `feature/AID-20-main-layout`, `feature/teal-sidebar`,
`feature/AID-110-distribution-ui-states`, `feature/AID-111-distribution-tests-contract`,
`feature/AID-112-navigation-integration`, and `main`. Also inspected every local
head and remote-tracking ref, including older auth, database-schema and AID-76 refs.
Every available Beneficiaries listing page still renders `ModulePlaceholder`;
there are no directory components, data model, queries or directory integration
tests. No AID-74 branch is available in this repository. This is a source
availability blocker, independent of Jira status; no replacement directory was built.

### Contract comparison with the actual schema

| Field | Registration request / response | Database and directory handoff |
| --- | --- | --- |
| `id` | Not an input; returned as a UUID | Generated beneficiary PK; use the returned ID to retrieve the saved row. No synthetic household-code column. |
| `family_name` | Required input; receipt uses the returned canonical name | Latest migration stores `varchar(500)` with a 2–150 non-whitespace character constraint. The RPC normalizes repeated whitespace. The TDD's older `varchar(150)` storage description predates this migration. |
| `area` | Required input, up to 100 characters; not in API-01 response | Stored normalized text. Read the saved row rather than inventing an area from receipt fields. |
| `phone` | Optional normalized input; omitted when blank; not in response | SQL `NULL` when omitted. The existing form accepts Lebanese formats; the backend accepts normalized international numbers. Do not add a required phone field. |
| `status` | Server response is `active` | Database allows `active`, `inactive`, `duplicate`. A directory must retain all three statuses; a pending review is not a beneficiary status. |
| `created_at` | Neither input nor API-01 response field | Database-generated timestamp; obtain it from an authorized read. Do not fabricate a client registration time. |
| `registered_by` | Not a trusted input and not returned in the receipt | Verified staff ID supplied by the Edge Function; FK to `users`. Request it in directory reads only when needed by the design. |
| `qr_token` | Opaque, server-generated UUID returned for the receipt | Unique stored token, independent of the beneficiary ID. Omit it from routine directory projections unless the workflow needs it. |
| `possible_duplicates` | Response-only pending-warning list | Derived from committed `duplicate_reviews` rows; not a beneficiary column. Pending warnings do not mark the new household as a confirmed duplicate. |

`src/types/beneficiary-registration.ts` re-exports the shared Edge Function types.
API-01 is a receipt, not a complete beneficiary row. No competing directory type
or second beneficiary dataset was introduced. The frontend's new `outcome`
(`rejected`/`unknown`) describes submission certainty only; it is not sent to the
backend or stored in the database.

Both staff roles can register and read beneficiaries under current RLS. Guests
cannot. Browser writes and direct RPC execution remain denied. Volunteers cannot
read `duplicate_reviews`; any future directory review indicator must respect that
boundary rather than weakening RLS or joining restricted records in the browser.

### Independent fixes and verification boundaries

The receipt now links to Beneficiaries. Network failures, HTTP 500 and unverifiable
responses retain the details and lock resubmission in the current form, with a
link to check beneficiaries. Definite 400/401/403 rejections allow correction.
No automatic retry, idempotency claim or backend change was added. Reloading or
opening another form can still create another request; persisted idempotency and
reconciliation require a backend contract if safe retries are added later.

`registration-contract.test.ts` runs frontend validation through the real Supabase
SDK, client adapter and Edge handler with a **mocked RPC** for both roles. It also
simulates a response lost after the mocked write. Existing handler tests cover
invalid input, unauthorized callers, safe errors, verified attribution and warnings.
These tests do not prove database persistence or deployed RLS behavior.

Run the existing registration browser suite for both roles with:

```sh
npx playwright test --config playwright.registration.config.ts
```

This uses the existing loopback auth fixture and explicitly mocked registration
responses. It covers the original responsive/Back/reset checks, actual receipt
fields and pending warnings, links to/from Beneficiaries, invalid input, definite
rejection, ambiguous API/network failures and guest redirects. It does not simulate
a working directory or claim saved-record visibility/search. The default Playwright
configuration still supports the existing synthetic staff credential login path.

No live database checks were performed: local configuration points to a hosted
Supabase project with public credentials only; no synthetic staff credentials,
Docker runtime or disposable local PostgreSQL connection are available. No hosted
beneficiary records were read or written. DB-01 through DB-06 remain live checks.

Once AID-74's source is available, integrate its real authorized read model with
API-01, refresh/requery on entry after registration (including retained App Router
pages), and verify saved-record visibility and name/UUID search. Verify nullable
phones, all statuses, loading/empty/error recovery and both roles against a
confirmed disposable development database. The current placeholder prevents those
checks; the new receipt link alone does not complete the database-connected journey.

### Automated verification results

Final runs on 29 November 2026 (Asia/Beirut):

| Command | Actual exit code | Result |
| --- | --- | --- |
| `npm run lint` | 0 | Passed |
| `npm run typecheck` | 0 | Passed |
| `npm test -- --maxWorkers=2` | 0 | 298 tests passed across 22 files, including existing distribution/navigation/auth tests |
| `npm run build` | 0 | Production build, TypeScript and page generation passed |
| `npx playwright test --config playwright.registration.config.ts` | 0 | 22 tests passed: coordinator and volunteer, mocked registration responses/local auth |

The four-file focused registration run also passed all 83 tests, and the final
form-only rerun passed all 15 tests. The first browser run had six test-locator
failures because an unscoped alert locator also matched Next.js's route announcer;
the assertion now targets the registration region and the full 22-test rerun passed.
Reviewed the mobile receipt screenshot: the new navigation action, opaque references
and pending warning fit without horizontal overflow. Browser artifacts are ignored
under `build/`. Process permissions were used for Vitest, Next.js and Chrome.
