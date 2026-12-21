# QR access, origins and consent (AID-226, AID-229)

Sprint 5 fixes for audit findings AUD-004, AUD-012 and AUD-014 in
`FINAL_CODEBASE_AUDIT.md`, implementing Rawan's AID-218 decisions recorded in
[permissions.md](permissions.md). All test data is synthetic. No real household
data is authorized for this release.

## AID-226: no bulk QR reads (AUD-004)

### AID-253: access boundary

| Data                                                                            | Volunteer                        | Coordinator                                | How it is enforced                                                                        |
| ------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Household id, family name, area, status, registered by, created at              | Read                             | Read                                       | Column grant + existing RLS rows                                                          |
| Operational phone                                                               | Hidden in the app                | Read                                       | Column grant (both roles); the app shows it to coordinators only. See "Not changed" below |
| Stored QR token                                                                 | No                               | No (not in ordinary reads)                 | **Column grant removed**                                                                  |
| Internal matching fields (`name_key`, `phone_key`, `area_key`, `name_skeleton`) | No                               | No                                         | **Column grant removed**                                                                  |
| QR of a newly registered household                                              | Yes, in the registration receipt | Yes                                        | Registration Edge Function response (unchanged)                                           |
| QR of one existing household (reprint)                                          | No                               | Yes, one at a time, audited, 30 per minute | New `household-qr` Edge Function                                                          |
| Bulk QR export                                                                  | No                               | No                                         | No grant, no endpoint, quota on retrieval                                                 |

### AID-254: implementation

Migration `20261221000100_household_qr_access.sql`:

1. `authenticated` loses table-wide `SELECT` on `public.beneficiaries` and gets
   `SELECT (id, family_name, phone, area, status, registered_by, created_at)`
   instead. Selecting `qr_token`, `*`, or filtering by `qr_token` now fails with
   `42501` for every browser session. RLS row rules are unchanged.
   Registration, pickup verification, reports, the household picker and the
   duplicate-review screen keep working; all 824 earlier database checks pass
   unchanged.
2. `public.retrieve_household_qr(p_beneficiary_id, p_actor)`: `SECURITY DEFINER`,
   empty `search_path`, service role only. It checks the coordinator role first
   (so ids cannot be probed), returns one household and inserts a row into
   `private.qr_retrieval_events` (household, coordinator, time; never the token).
3. The shared limiter from AID-228 gains `qr_retrieval`: 30 per coordinator per
   minute.

### Contract for the "View QR card" button (Rama, AID-222)

`POST /functions/v1/household-qr`, Bearer session, `Content-Type: application/json`

```json
{ "beneficiary_id": "<uuid>" }
```

Success, `200`:

```json
{
  "success": true,
  "data": {
    "beneficiary_id": "<uuid>",
    "family_name": "Synthetic Haddad",
    "area": "Saida",
    "status": "active",
    "qr_token": "<uuid>"
  }
}
```

Errors are `{ "success": false, "error": { "code": "...", "message": "..." } }`:

| Code                  | Status | When                                                                      |
| --------------------- | ------ | ------------------------------------------------------------------------- |
| `INVALID_INPUT`       | 400    | Not exactly one valid household id, invalid JSON or not JSON              |
| `SIGN_IN_REQUIRED`    | 401    | Missing or invalid session                                                |
| `FORBIDDEN`           | 403    | Volunteer, no staff profile, or a browser origin not on `ALLOWED_ORIGINS` |
| `NOT_FOUND`           | 404    | No such household                                                         |
| `METHOD_NOT_ALLOWED`  | 405    | Anything but `POST` / `OPTIONS`                                           |
| `PAYLOAD_TOO_LARGE`   | 413    | Body over 1 KiB                                                           |
| `RATE_LIMITED`        | 429    | Over 30 per minute; `Retry-After` (1 to 60) is exposed to the browser     |
| `REQUEST_FAILED`      | 500    | Unexpected database result (logged as a fixed code only)                  |
| `SERVICE_UNAVAILABLE` | 503    | Auth, staff lookup or limiter unavailable                                 |

A ready client is in `src/features/beneficiaries/household-qr-api.ts`:

```ts
const outcome = await retrieveHouseholdQr(coordinatorId, household.id);
if (outcome.kind === "card") {
  const payload = pickupCardPayload(outcome.card.qrToken); // existing helper
  // render the existing QR card with outcome.card.familyName and payload
} else if (outcome.kind === "rejected") {
  // householdQrErrors[outcome.code][1] is the message; outcome.retryAfter for 429
} else {
  // "unknown": show a generic retry message
}
```

The parser is strict: anything unexpected (wrong household, extra fields,
mismatched status) becomes `unknown`, never a card. The unit tests feed every
handler response through it, so backend and client cannot drift.

Inactive and duplicate households can still be retrieved (for records); the
card includes `status` so the UI can warn.

## AID-229: origins, staff access and consent

### AID-256: one origin rule (AUD-014)

Before: registration allowed any origin (`*` from the SDK), review allowed any
origin when `ALLOWED_ORIGINS` was empty, and the other seven functions required
the list.

Now all ten browser-facing functions follow the same rule
(`_shared/origin-policy.ts`, already the behaviour of the distribution,
lifecycle, report and QR pickup functions):

- `Origin` on `ALLOWED_ORIGINS` (exact match): CORS headers for that origin.
- Any other `Origin`, including when the list is empty: `403` before
  authentication, no work done.
- No `Origin` (not a browser): no CORS grant; a valid Bearer session is still
  required.

**Deployment consequence:** registration and review now need the app's origin
in the `ALLOWED_ORIGINS` secret, like the other functions already do. Check the
secret on each project before deploying them (AID-227).

Staff access on the protected endpoints:

| Function                                                                | No session | No staff profile | Volunteer | Coordinator |
| ----------------------------------------------------------------------- | ---------- | ---------------- | --------- | ----------- |
| register-beneficiary                                                    | 401        | 403              | Yes       | Yes         |
| review-duplicate                                                        | 401        | 403              | 403       | Yes         |
| change-beneficiary-status                                               | 401        | 403              | 403       | Yes         |
| create-distribution, manage-round-assignment, manage-distribution-round | 401        | 403              | 403       | Yes         |
| round-report                                                            | 401        | 403              | 403       | Yes         |
| verify-pickup, pickup-status                                            | 401        | 403              | Yes       | Yes         |
| household-qr                                                            | 401        | 403              | 403       | Yes         |

In every case the role comes from `public.users`, never from the token.

### AID-258: consent decision (AUD-012)

Recorded decision, following AID-218: this release is synthetic-only, and NGO
notice, consent and retention approvals are still pending. So:

- No consent field is added to the registration API and no consent metadata is
  stored. The form's checkbox stays a staff attestation for the demo.
- Before any real household data is used, the NGO must approve the process.
  If it requires recorded consent, the protected registration API must reject
  requests without it and store only the agreed minimal evidence (policy
  version and time). That is a new task at that point, not part of this release.

## Not changed (and why)

- **Volunteer phone visibility in the database.** Both roles sign in as the same
  Postgres role, so a column grant cannot show phone to coordinators only. The
  app already hides it from volunteers. Enforcing it in the database needs a
  coordinator-only projection plus a directory change; suggested as a follow-up
  if the team wants it before any real data.
- The registration response still includes the new household's QR, as agreed.

## Other fixes in this change

- Registration validation messages contained garbled characters
  (`2ÔÇô150`); they now read "2 to 150" and "1 to 100".
- `tests/unit/beneficiaries/register-beneficiary-handler.test.ts` expected the
  old `*` origin and the allowed methods without `DELETE` (it was already
  failing on main); both assertions now match the code.
- `tests/unit/duplicate-review.test.ts`: allowed origin set explicitly, and an
  unlisted origin now expects 403.

## Deployment order

1. Apply `apply-s5-qr-access.sql` (shared separately, not committed) in the SQL
   Editor of dev, then main. It needs the rate-limit migration (`20261220000500`),
   accepts Rawan's migrations whether applied or not, and stops without changes
   if anything is unexpected.
2. Make sure `ALLOWED_ORIGINS` contains the app's exact origin on each project.
3. Deploy `household-qr` (new), `register-beneficiary` and `review-duplicate`.

Step 1 alone is safe: the app never reads `qr_token` directly.

## Evidence (21 December 2026)

Local PostgreSQL 16, all 19 migrations on main plus this one:

| Check                                                  | Result                                                                                                                                                          |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New suite `016_household_qr_access`                    | 32 of 32                                                                                                                                                        |
| All database suites                                    | 856 of 856 (824 before this change, plus 32)                                                                                                                    |
| Apply script on main's and dev's histories             | 16 and 21 migrations, ends at `20261221000100`; full suite passes afterwards                                                                                    |
| Apply script: second run, missing rate-limit migration | stops, nothing created                                                                                                                                          |
| New `tests/unit/household-qr.test.ts`                  | 37 of 37                                                                                                                                                        |
| Touched test files together                            | 158 of 158                                                                                                                                                      |
| `npm test`                                             | 1028 passed; 16 failures in layout, sidebar, sign-out, distribution loading and directory UI tests also fail on untouched main and are unrelated to this change |
| `npm run typecheck`, `npm run lint`                    | passed (2 lint warnings in an existing file)                                                                                                                    |
| `deno check` on all 10 function entrypoints            | passed                                                                                                                                                          |
