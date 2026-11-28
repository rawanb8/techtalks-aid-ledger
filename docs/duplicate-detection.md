# Duplicate Detection (AID-73)

How AidLedger flags possible duplicate households (PRD R2, TDD API-01 and API-04).
Migration: `supabase/migrations/20261128000200_duplicate_detection.sql`.
Tests: `supabase/tests/002_duplicate_detection.test.sql` (27 checks) and
`supabase/tests/003_duplicate_benchmark.test.sql` (500 records).

## Principles

- A possible match **never blocks** registration. The household is saved and a
  pending review is created.
- Nothing is merged or deleted automatically. Only a coordinator decides.
- Every match explains itself with a score and reasons.

## Normalization (stored on `beneficiaries` as generated columns)

| Field | Rule | Examples |
| --- | --- | --- |
| `name_key` | Lowercase, remove accents and punctuation; drop "family", "household"; drop articles al / el / il; Abou / Abo / Abu → abu; ch → sh; q → k; ou, oo → u; ee → i; final y / ie → i; double letters → single; remove spaces | "El-Khoury Family", "Khouri" → `khuri`; "Abou Khalil", "Abukhalil" → `abukhalil`; "Haddad", "Al Hadad" → `hadad` |
| `name_skeleton` | First letter + consonants of `name_key` | "Daher", "Dahir" → `dhr` |
| `phone_key` | Digits only; drop 00, 961 and leading 0 | "+961 3 123 456", "03-123456" → `3123456` |
| `area_key` | Lowercase, remove accents, punctuation and al / el, remove spaces | "El Mina", "Mina" → `mina` |

## Matching

| Reason code | Condition | Points |
| --- | --- | --- |
| `same_phone` | Equal `phone_key` | 0.5 |
| `same_name` | Equal `name_key` | 0.4 |
| `similar_name` | Trigram similarity ≥ 0.5, or same skeleton (3+ letters) | 0.3 |
| `same_area` | Equal `area_key`, or similarity ≥ 0.6 | 0.2 |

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
  "id": "…", "family_name": "Hadad", "status": "active", "qr_token": "…",
  "possible_duplicates": [{
    "review_id": "…", "beneficiary_id": "…", "family_name": "Haddad", "area": "Saida",
    "score": 1.0, "reasons": ["same_phone", "same_name", "same_area"], "review_status": "pending"
  }]
}
```

**Coordinator queue (for AID-75)** — read `public.duplicate_review_details` with the
browser client. RLS returns rows to coordinators only.

```ts
supabase.from("duplicate_review_details").select("*")
  .eq("review_status", "pending").order("flagged_at", { ascending: false });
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

| Status | When |
| --- | --- |
| 200 | `{ review_id, status, reviewed_at, beneficiary_id, beneficiary_status }` |
| 400 | Bad review id or decision |
| 401 | Not signed in |
| 403 | Not a coordinator |
| 404 | Review not found |
| 409 | Already resolved (also when two coordinators decide at the same time) |

Confirming marks the **newer** household (`beneficiary_id`) as `duplicate`, which
keeps it out of new rounds. Dismissing changes nothing on the households.
