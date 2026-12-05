# AID-177 | Duplicate benchmark and persistence evidence (S3-10)

Evidence for S3-10 (AID-125): AID-173 to AID-176, recorded on **5 December 2026**
against **aidledger - dev**. All data is synthetic.

## Environment

| Item | State |
| --- | --- |
| Tested commit | `05e5957` (main after PR #18) |
| Database | aidledger - dev, with all 9 migrations in `supabase_migrations.schema_migrations` (`20261120000100` to `20261128000300`) |
| Also brought up to date | aidledger (main project): the 3 Sprint 2 migrations were added the same day, and existing staff and households were kept |
| Edge Function | `review-duplicate` deployed to both projects |
| Test accounts | `test.coordinator@example.org`, `test.volunteer@example.org` from `supabase/seed/synthetic-test-data.sql` |
| How to rerun | [test-environment.md](test-environment.md) (no password, SQL Editor only) |

Before this run, dev was missing AID-84's `20261128000300` and the main project
was missing all Sprint 2 migrations. Both were applied from the SQL Editor as
single all-or-nothing scripts with checks before and after, and recorded in the
migration history.

## AID-173: all database suites

Run with `scripts/sql-editor-tests.mjs` in the SQL Editor. Every suite runs in a
rolled-back transaction, so nothing is saved.

| Suite | Result |
| --- | --- |
| 001_permissions | 30 / 30 |
| 002_duplicate_detection | 27 / 27 |
| 003_duplicate_benchmark | 3 / 3 |
| 004_validation_and_review_states | 44 / 44 |
| 005_review_integration | 12 / 12 |
| **Total** | **116 / 116 passed** |

## AID-174: 500-record duplicate benchmark

| Measure | Result | PRD target |
| --- | --- | --- |
| Known duplicates detected (recall) | **100 of 100 (100%)** | at least 90% (R2) |
| False alarms on distinct households | **0 of 400 (0%)** | report it |
| Missed duplicates | none | |

The dataset is 500 synthetic households: 400 distinct, plus 100 known duplicates
(every 4th household re-entered with one of 10 variations): `Al` added, an extra
word ("Family"), `ou`→`u` and `y`→`i`, a double letter dropped, all capitals, one
vowel changed, the same phone written in local format, the last letter missing,
spaces removed, and a hyphenated `El-` (see `003_duplicate_benchmark.test.sql` and
[duplicate-detection.md](duplicate-detection.md)). This measures the matching
rules on synthetic data, not real-world accuracy.

## AID-175: registration and review creation are saved together

Committed on dev and read back in a separate query
(`supabase/tests/evidence/aid-175-176-run1.sql`, then `run2.sql`).

| Step (as Test Volunteer) | Result |
| --- | --- |
| Register "Evidence Barakat" | Saved, no possible duplicates |
| Register "Evidence Barrakat" (other spelling, same area) | Saved, flagged Barakat (`same_name, same_area`) |
| Register "Evidence Zein" (same phone) | Saved, flagged Barakat (`same_phone, same_area`) |
| Register with an invalid phone | Refused (400). The household count was unchanged (18 / 18), with no row and no review. |

Read back: 3 households, 3 distinct system-generated QR tokens, `registered_by`
set to the signed-in volunteer, 2 reviews saved with their registrations, and
nothing left behind by the invalid attempt.

## AID-176: confirm and dismiss are saved, history is kept

| Step | Result |
| --- | --- |
| Volunteer tries to confirm | Refused (403) |
| Coordinator confirms Barrakat vs Barakat | Confirmed. Barrakat `active → duplicate`, Barakat stays `active`. |
| Coordinator dismisses Zein vs Barakat | Dismissed. Both stay `active`. |
| Coordinator tries to change the confirmed review | Refused (409) |

Read back: both reviews store the reviewer (Test Coordinator) and time. The
**original household is unchanged**, the dismissed one is unchanged, and all three
records still exist. Nothing is merged or deleted automatically.

**Result: 10 / 10 read-back checks passed.**

## Notes

- The evidence households ("Evidence …") stay on dev as synthetic records. The
  clean-up block at the end of `supabase/seed/synthetic-test-data.sql` removes
  them together with the other test data.
- `aid-175-176-run1.sql` stops without saving if the evidence households already
  exist, so it can't create duplicates by accident. Run the clean-up block first
  to repeat it.
- Never run these scripts on the main project. They are for dev only.
