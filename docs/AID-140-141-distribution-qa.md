# AID-140 / AID-141 | Distribution write security and concurrency QA

Independent QA of S3-01 (AID-128 to AID-130): migrations `20261205000100`,
`20261206000100` and `20261206000200`. Recorded on **6 December 2026** against
main, on Postgres 16 with all 12 migrations. All data is synthetic.

## Summary

| Area | Result |
| --- | --- |
| All database suites (001 to 008) | **278 / 278 pass** |
| New `008_distribution_security_qa` (AID-140) | **41 / 41 pass** |
| Two-session race scenarios (AID-141) | **11 / 11 behave as specified**, 0 deadlocks |
| Contract match | Function names, parameters, grants, error codes and lock order match `distribution-write-security.md` |
| Findings | 1 design follow-up (below). No security issue found. |

Removal (`action: "remove"`) is not built in S3-01, so the four removal races in
`reference/distribution-verification-plan.md` (5b, 8, 9, 10) are deferred with it.

## AID-140: permissions, eligibility and invalid state changes

`supabase/tests/008_distribution_security_qa.test.sql` adds what 006 and 007 don't
cover:

| Group | Checks |
| --- | --- |
| Direct browser changes | Even a signed-in coordinator cannot update or delete rounds, move or delete assignments, insert, rewrite or delete pickups, add round items, or touch idempotency receipts (all `42501`). |
| Visibility | Guests cannot read rounds or assignments, or call the picker. An account without a staff profile sees no rounds. A volunteer sees only active rounds, no planned-round assignments, no raw pickups and no receipts, and cannot use the picker (`AL403`). |
| Picker input | `%` and `.*` are literal text, not wildcards. Quotes and SQL in search are plain text. Oversized page size and unknown sort values are refused. Items expose no phone, QR token or registrar. Nothing is eligible for a completed round. |
| Eligibility across features | A pending duplicate review doesn't block assignment. After `review_duplicate` confirms the household, it cannot join another round or a new round, and the whole batch is rejected with no orphan round. Its earlier assignment is kept, and re-assigning it to its own round is a no-op. |
| Invalid state changes | A completed round gains no households, and its status never changes through assignment. A volunteer cannot reuse a coordinator's idempotency key. Pickup history is unchanged throughout. |

## AID-141: concurrent assignments and transaction integrity

Two independent sessions: A opens a transaction and holds it for 2 seconds,
and B starts while A is holding.

| # | Scenario | Result |
| --- | --- | --- |
| 1 | Same create key and payload (network retry) | B waited, got the same round ID with `replayed: true`. **1 round.** |
| 2 | Same key, different payload | B refused: `idempotency_key_reused`. No extra round. |
| 3 | First create rolls back | B proceeded as a fresh create. **1 round.** |
| 4 | Two coordinators assign the same households | A added 2, B reported `already_assigned_count: 2`. **No duplicate rows.** |
| 5 | Round completed during assignment | B refused: `round_not_assignable`. Nothing added. |
| 6 | Household made inactive during assignment | Whole batch refused (`household_inactive`). No partial rows. |
| 7 | Existing member with a pickup made inactive | No-op. **Pickup kept.** |
| 8 | Duplicate confirmed by the real `review_duplicate` during assignment | B refused (`household_duplicate`). Not assigned. |
| 9 | Assignment first, duplicate confirmed after | Review waited for the assignment, then confirmed. Membership kept (see finding). |
| 10 | Two creates, different keys, same households | No blocking needed. 2 rounds, each with both households. |
| 11 | Overlapping batches in reverse order on one round | Serialized, 4 members, no duplicates, **no deadlock**. |

## Finding (follow-up, not a blocker)

Implementation follow-up: [AID-179](AID-179-pending-totals.md) corrects pending statistics while preserving history. The QA evidence below describes the pre-fix migrations and is not verification of AID-179.

**A household confirmed as a duplicate after assignment stays "pending" forever.**
Race 9 shows the intended behavior: the existing membership is kept, and the QR
check refuses its pickup (`ineligible`). But `round_stats` counts it as
`pending`, so the round's pending total can never reach zero. That will skew R5
reports and the "6 completed / 4 pending" acceptance check if it happens during
the demo. Options for Rawan: count only active households (or members with a
pickup) in `pending`, or handle it with the removal follow-up.

## How to reproduce

- **Suites:** run `scripts/sql-editor-tests.mjs` in the SQL Editor of a project that
  has all 12 migrations (see [test-environment.md](test-environment.md)).
- **Races:** they need two connections at the same time. Two SQL Editor tabs work:
  in tab A, run the first statement followed by `SELECT pg_sleep(10);` in the same
  query, then run the second statement in tab B within 10 seconds.
