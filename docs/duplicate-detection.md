# Duplicate Detection (AID-73)

How AidLedger flags possible duplicate households (PRD R2, TDD API-01 and API-04).
Migration: `supabase/migrations/20261128000200_duplicate_detection.sql`.
Tests: `supabase/tests/002_duplicate_detection.test.sql` (27 checks),
`supabase/tests/003_duplicate_benchmark.test.sql` (500 records) and
`supabase/tests/004_validation_and_review_states.test.sql` (44 checks: invalid
input and inactive / duplicate households).

## Principles

- A possible match **never blocks** registration. The household is saved and a
  pending review is created.
- Nothing is merged or deleted automatically. Only a coordinator decides.
- Every match explains itself with a score and reasons.

## Normalization (stored on `beneficiaries` as generated columns)

| Field           | Rule                                                                                                                                                                                                                    | Examples                                                                                                         |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `name_key`      | Lowercase, remove accents and punctuation; drop "family", "household"; drop articles al / el / il; Abou / Abo / Abu → abu; ch → sh; q → k; ou, oo → u; ee → i; final y / ie → i; double letters → single; remove spaces | "El-Khoury Family", "Khouri" → `khuri`; "Abou Khalil", "Abukhalil" → `abukhalil`; "Haddad", "Al Hadad" → `hadad` |
| `name_skeleton` | First letter + consonants of `name_key`                                                                                                                                                                                 | "Daher", "Dahir" → `dhr`                                                                                         |
| `phone_key`     | Digits only; drop 00, 961 and leading 0                                                                                                                                                                                 | "+961 3 123 456", "03-123456" → `3123456`                                                                        |
| `area_key`      | Lowercase, remove accents, punctuation and al / el, remove spaces                                                                                                                                                       | "El Mina", "Mina" → `mina`                                                                                       |

## Matching

| Reason code    | Condition                                               | Points |
| -------------- | ------------------------------------------------------- | ------ |
| `same_phone`   | Equal `phone_key`                                       | 0.5    |
| `same_name`    | Equal `name_key`                                        | 0.4    |
| `similar_name` | Trigram similarity ≥ 0.5, or same skeleton (3+ letters) | 0.3    |
| `same_area`    | Equal `area_key`, or similarity ≥ 0.6                   | 0.2    |

A household is flagged when it has **the same phone**, or **the same or a similar
name in the same area**. Score = sum of points (max 1). Up to 5 matches per
registration, best first. Households already marked `duplicate` aren't compared again.

The reason codes match the prototype's labels: "Same phone", "Same area", "Name spelling".

### Expected false alarms

- Relatives sharing one phone number are flagged (`same_phone`); the coordinator dismisses.
- Different families with the same common surname in the same area are flagged.
- The same name in a different area, without a shared phone, is **not** flagged.

## Benchmark (PRD target: ≥ 90%)

500 synthetic records: 400 distinct households (50 names × 8 areas, unique phones)
plus 100 known duplicates with one of 10 variations (article added, "Family" added,
ou/u and y/i, double letter dropped, capitals, one vowel changed, phone reformatted,
last letter missing, spaces removed, hyphenated article).

Result: **100 / 100 detected, 0 / 400 false alarms.** The variations are
rule-based, so real field data will be messier. The test fails if detection drops
below 90% or false alarms exceed 5%.

## API

**Registration RPC (used by API-01)** — `public.register_beneficiary_atomic(p_family_name, p_phone, p_area, p_registered_by)`,
called by `supabase/functions/register-beneficiary`. Saves the household and its
pending reviews in one transaction. Registrations sharing a name or phone are
serialized with advisory locks, so two simultaneous entries still flag each other.

The JSON below is the database RPC result. The merged registration Edge Function
returns `id`, `family_name`, `status`, `qr_token` and a minimal warning list containing
only `beneficiary_id` and `review_status`. Rich warning fields such as `review_id`,
names, score and reasons are not part of that public API-01 receipt. Use the
authorized review view for the coordinator queue. `PossibleDuplicate` now derives
from the shared API-01 receipt type rather than requiring those RPC-only fields.

```json
{
  "id": "…",
  "family_name": "Hadad",
  "status": "active",
  "qr_token": "…",
  "possible_duplicates": [
    {
      "review_id": "…",
      "beneficiary_id": "…",
      "family_name": "Haddad",
      "area": "Saida",
      "score": 1.0,
      "reasons": ["same_phone", "same_name", "same_area"],
      "review_status": "pending"
    }
  ]
}
```

### Input validation (enforced in the database)

The Edge Function validates the request first. The RPC then checks its own
input rules before saving. It returns `AL400` for invalid input and `AL403` if
the staff check fails. The Edge Function maps these to HTTP 400 and 403.

| Field         | Rule                                                                                                                              |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Family name   | 2 to 150 Unicode characters excluding whitespace; must contain letters; no control characters after tidying spaces                |
| Area          | 1 to 100 characters; must contain a letter or digit; no control characters                                                        |
| Phone         | Optional. International format: `+` then 2 to 15 digits, no spaces (e.g. `+96170123456`), the same rule as `register-beneficiary` |
| Raw input     | Anything over 500 characters (50 for phone) is refused before processing                                                          |
| Registered by | Must be a staff member (`AL403` otherwise)                                                                                        |

The AID-84 forward migration `20261128000300_align_registration_family_name.sql`
uses the same whitespace set as the form and Edge Function for counting family
names. Storage allows up to 500 total characters, so the 150-character limit can
exclude internal spaces. The table enforces the non-whitespace length range as
well. The migration rebuilds the dependent name keys and indexes and the review
view with their existing definitions and access model.

Other validation decisions remain open. SQL requires a letter in family names,
a letter or digit in areas, and rejects remaining control characters. The form
and Edge Function currently check length and presence for those fields. SQL
also counts area length after collapsing spaces. The form keeps its Lebanese
phone normalization and omits a blank phone, while the API accepts normalized
international inputs and expects an omitted field for no phone.

Table constraints also refuse a blank area, and `duplicate_reviews` refuses
unknown match reasons and scores outside 0 to 1.
The matcher still accepts older phone formats (e.g. `03 123 456`), so households
saved before this rule are still compared correctly.

**Coordinator queue (for AID-75)** — read `public.duplicate_review_details` with the
browser client. RLS returns rows to coordinators only.

```ts
supabase
  .from("duplicate_review_details")
  .select("*")
  .eq("review_status", "pending")
  .order("flagged_at", { ascending: false });
```

Columns: `review_id`, `review_status`, `match_score`, `match_reasons`, `flagged_at`,
`reviewed_at`, `reviewed_by_name`, the new household (`beneficiary_id`, `family_name`,
`phone`, `area`, `beneficiary_status`, `registered_at`, `registered_by_name`) and the
existing one (`matched_beneficiary_id`, `matched_family_name`, `matched_phone`,
`matched_area`, `matched_status`, `matched_registered_at`).

**Decision (API-04)** — `POST /functions/v1/review-duplicate` with
`{ "review_id": "uuid", "decision": "confirmed" | "dismissed" }`.

```ts
supabase.functions.invoke("review-duplicate", { body: { review_id, decision: "confirmed" } });
```

| Status | When                                                                                                                                          |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 200    | `{ review_id, status, reviewed_at, beneficiary_id, beneficiary_status, previous_beneficiary_status, matched_beneficiary_id, matched_status }` |
| 204    | CORS preflight (`OPTIONS`)                                                                                                                    |
| 400    | Bad review id or decision                                                                                                                     |
| 401    | Not signed in                                                                                                                                 |
| 403    | Not a coordinator                                                                                                                             |
| 404    | Review not found                                                                                                                              |
| 405    | Any method other than `POST` or `OPTIONS`                                                                                                     |
| 409    | Already resolved (also when two coordinators decide at the same time), or the matched household is itself a confirmed duplicate (`AL410`)     |
| 500    | Unexpected database or handler failure; the HTTP handler does not retry the operation                                                          |

Every response carries CORS headers. Any origin is allowed by default, because
calls are authorized by the user's token. To restrict it, set the function
secret `ALLOWED_ORIGINS` to a comma-separated list of origins.

#### What confirming does to each household

| Newer household (`beneficiary_id`) | Existing household (`matched_beneficiary_id`) | Result of **confirm**                                                                                                                 |
| ---------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| active                             | active or inactive                            | newer becomes `duplicate`                                                                                                             |
| inactive                           | active or inactive                            | newer becomes `duplicate` (the same family must never come back as a separate household)                                              |
| duplicate                          | active or inactive                            | no change (already confirmed in another review)                                                                                       |
| any                                | duplicate                                     | **refused** with 409 (`AL410`), so a family is never left with only duplicate records; confirm against the original household instead |

The existing household is never changed by a decision. If it is inactive, the
response says so in `matched_status` so the screen can show it. **Dismissing**
never changes either household. Both households are locked during the decision,
so their statuses can't change halfway.

## AID-114 integration verification

Reviewed on 29 November 2026 (Asia/Beirut), continuing
`feature/AID-112-navigation-integration` at `70a09ae` for PR #15.
Remote `main` remains `dad6601`. Read
[PRD R2/R3](https://docs.google.com/document/d/13SIh461mhE1AHKHxK-8pHVjm0IhF2i9i/edit),
[TDD API-04 and permission matrix](https://docs.google.com/document/d/1p0gSfMz8F2x2-M1uJ3vW_ndL6HKT27GV/edit),
the current Edge Function, migrations and SQL tests, and the existing
[distribution contract](distribution-backend-contract.md) and
[distribution verification](distribution-verification.md).

### Implementation availability

Checked all current remote branches: `beneficiary-registration`,
`feature/AID-20-main-layout`, `feature/AID-70-google-authentication`,
`feature/AID-71-beneficiary-registration-api`,
`feature/AID-72-73-permissions-duplicates`,
`feature/AID-110-distribution-ui-states`,
`feature/AID-111-distribution-tests-contract`,
`feature/AID-112-navigation-integration`, `feature/teal-sidebar`, and `main`.
Also checked every local head and remote-tracking ref, including older auth,
database-schema and AID-76 refs. All available Duplicate Reviews pages still render
`ModulePlaceholder`; `src/features/duplicates/` contains only `.gitkeep`.
No AID-75 interface, query or client mutation implementation is available here.
This records code availability, not whether the teammate has completed work elsewhere.

AID-72/73's permissions, matching and review backend are present. AID-76's routed
distribution prototype and subsequent AID-110/111 changes are present, along with
AID-112 navigation and AID-113 registration integration. No replacement review UI
was built and no prototype records were connected to the live database.

### Contracts and business rules

The existing API-04 accepts UUID `review_id` and exact `confirmed`/`dismissed`
decisions, verifies the Auth user and supplies that verified ID as `p_reviewer`.
The service-only SQL function rechecks coordinator authorization independently of
sidebar visibility. It locks the review, requires `pending`, locks both households
in ID order, and updates the review and newer household in the same transaction.
It neither merges nor deletes household, assignment or pickup records. These are
source-verified SQL properties; transaction/concurrency behavior was not rerun here.

`ReviewDuplicateResult` matches the implemented eight-field SQL result, which
extends the TDD's three-field example. `review_id` maps to the review row's `id`;
`status` and `reviewed_at` describe that review. The household IDs are review FKs;
`beneficiary_status` and `matched_status` are household projections, and
`previous_beneficiary_status` is a pre-decision snapshot, not a table column.
`DuplicateReviewDetails` describes the coordinator-only view, not an API-04
response. `ReviewDuplicateResponse` now types the actual success/error envelope.
The backend response shape, function and security policies were not changed.

The prototype's existing eligibility logic agrees with the backend state rules:
active households, including those with pending reviews, may be assigned;
inactive and confirmed-duplicate households may not. Dismissal changes neither
household status, including when a household is inactive; it does not reactivate
one. Confirmation marks only the newer household duplicate. Completed/cancelled
rounds reject additions. Existing assignment/pickup history is retained rather
than recalculated from current eligibility. Existing assignment, query, session
and workspace tests already cover these rules, so no parallel test suite was added.

### Distribution navigation and permissions

All four routes (`/distributions`, `/distributions/new`,
`/distributions/[roundId]`, `/distributions/[roundId]/assign`) retain server page
guards and proxy enforcement. Both Distributions and Duplicate Reviews are visible
to coordinators and absent from volunteer navigation; direct volunteer/guest visits
are rejected independently of those links. Existing auth/proxy tests exercise
nested routes and missing sessions. Existing breadcrumb tests cover static creation,
dynamic details and assignment parent links without record IDs as labels.

The existing browser regression now visits Duplicate Reviews before returning to
Distributions, verifying that the sidebar returns to the list, confirmed assignments
and completed pickup counts survive, and unfinished creation drafts remain resumable.
Existing cases cover discard/cancel and browser history. The coordinator-only
`DistributionSessionProvider` remains in the shared dashboard layout, keyed by staff
identity. No route, layout, navigation, proxy or provider code was changed.

### Verification limits and AID-115 follow-up

The new `duplicate-review.test.ts` executes the unchanged Deno handler by transpiling
its entry point with the already installed TypeScript compiler and replacing only
the Deno host and Supabase import. It checks HTTP validation, both decisions, trusted
reviewer attribution, success/error envelopes, SQL error mappings including volunteer
denial and both conflict cases, safe failures and CORS. Auth and RPC are mocked:
these tests do not prove deployed coordinator authorization, SQL commits or row locks.

No disposable local Supabase/PostgreSQL environment is available: Docker and `psql`
are absent, configuration points to a hosted project with public credentials only,
and no synthetic staff login credentials are configured. SQL suites
`001_permissions.test.sql`, `002_duplicate_detection.test.sql`,
`003_duplicate_benchmark.test.sql` and `004_validation_and_review_states.test.sql`
were inspected but not executed. Historical results above are not new AID-114 runs.
No hosted household records were read or modified.

AID-114 remains partially verified. During AID-115, once AID-75's source and a
confirmed disposable development database are available:

- Verify authorized pending-queue reads, both household displays, real confirm/dismiss
  calls, refreshed review state, 409 recovery, error-state preservation and volunteer
  denial against the actual interface. None of those UI-to-backend scenarios could
  be executed without the interface.
- Run the existing SQL suites and verify atomic decisions, concurrent conflicts,
  unchanged originals and preserved assignment/pickup history using synthetic records.
- For future distribution persistence, refetch authoritative `beneficiaries.status`
  after decisions and recompute pending-review projections from all remaining pending
  reviews. Do not infer status from a warning or clear all warnings when one case is
  resolved. Revalidate eligibility and round state inside the eventual assignment
  transaction; refresh queries and totals while retaining historical memberships.
  The existing prototype remains synthetic and has no real-time synchronization
  with the review backend. This is handoff guidance, not AID-115 implementation.

### Actual automated verification

Final AID-114 runs on 29 November 2026 (Asia/Beirut):

| Command | Actual exit code | Result |
| --- | --- | --- |
| `npm run lint` | 0 | Passed |
| `npm run typecheck` | 0 | Passed |
| `npm test -- --maxWorkers=2` | 0 | 327 tests passed across 23 files, including the 29 new review-handler cases |
| `npm run build` | 0 | Production build, TypeScript and page generation passed |
| `npx playwright test --config playwright.distributions.config.ts` | 0 | All 9 browser tests passed, including the extended cross-module regression |

The focused review-handler run also passed all 29 cases (exit 0). Browser tests
use the real Next.js routes/guards with loopback Auth/PostgREST fixtures and
synthetic distribution data; no live review UI/API integration is implied.
Existing Vite configuration and Node color warnings did not fail verification.
Process permissions were used for Vitest, Next.js and Chrome. SQL suites were
not executed. No commit, push, merge or AID-115 implementation is part of this work.
