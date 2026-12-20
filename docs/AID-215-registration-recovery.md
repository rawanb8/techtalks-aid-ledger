# AID-215 registration recovery contract (AID-236 / AID-233)

## Deployment and compatibility

Apply the forward migration 20261220000100_registration_recovery.sql after all earlier migrations, then deploy register-beneficiary. The existing four-argument atomic RPC and unkeyed POST remain available for the current registration form. Unkeyed requests retain their previous behavior and cannot guarantee recovery. AID-220 introduces stable keys and reload persistence, after which a separate coordinated change can require keys. No frontend changes are necessary for this backend rollout.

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

Before closing database verification, provision an isolated synthetic-only PostgreSQL/Supabase environment with pgTAP, apply all 18 ordered migrations, and execute both targeted files with the concurrency opt-in enabled. Hosted migration and Edge Function deployment remain AID-227. Legacy keyless requests and UI reload recovery remain limitations until AID-220. No historical receipts can be reconstructed reliably by matching household fields.
