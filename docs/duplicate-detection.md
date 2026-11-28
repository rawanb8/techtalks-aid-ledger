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

**Registration (API-01)** — `public.register_beneficiary_atomic(p_family_name, p_phone, p_area, p_registered_by)`,
called by `supabase/functions/register-beneficiary`. Saves the household and its
pending reviews in one transaction. Registrations sharing a name or phone are
serialized with advisory locks, so two simultaneous entries still flag each other.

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
