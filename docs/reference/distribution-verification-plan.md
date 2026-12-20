# AID-127 / AID-139 verification plan

Status: proposed tests for the revised reference. No PostgreSQL server or Supabase dev connection was available in this review environment. The new 63 pgTAP assertions and concurrency scenarios have **not** been executed. Original PR #20 reports 25/25 pgTAP and four two-session races at its original commit; preserve those results as historical evidence only.

## Database setup and regression

Use a disposable synthetic-only Supabase environment with all migrations applied, a verified clean schema and pgTAP enabled using the team's test runner. Do not apply both the original and replacement reference. Inspect `private.request_keys` first if the original sketch was ever installed; the revised table stores canonical JSON instead of a hash. Use a reviewed forward migration for any existing table. Check current `duplicate_reviews` required columns/defaults and fixture compatibility before running. Run the original existing 001–004 suites as well as the new 005 suite. The reference test file uses transaction rollback, fixed synthetic UUIDs and unique fixture email addresses. Ensure they do not collide with existing seeds. Test-only direct inserts/updates intentionally create active round and pickup history fixtures; they are not application behavior.

Record exact migration list, environment name (never credentials), commit SHA, command, pgTAP output including plan/finish, and any failing test. Fix failures; do not count syntax/compile errors as passes. Verify `service_role` calls work through a real Edge Function and the browser cannot execute any private or privileged write function. Exercise guest, volunteer, coordinator, no-profile and expired-session requests.

## Two-session tests (AID-141)

Use two genuinely independent database sessions in a disposable database with committed synthetic fixtures, not the single rolled-back pgTAP runner. Give every scenario fresh fixture round/household/request IDs. For each, start session A with `BEGIN`, acquire the stated lock or call RPC, leave transaction open, start session B, verify it blocks, commit A, observe B, then verify committed rows and counts. Use a bounded statement/lock timeout to avoid indefinite waits and reset/rollback failed transactions before inspecting results. Record both SQL transcripts and final row counts. Keep fixture setup and cleanup under trusted developer authority; never remove actual pickup history.

| Race | Session A | Session B | Expected |
|---|---|---|---|
| Same create key and payload | Execute create; hold transaction | Same create, same actor/key/payload | B waits then replays same receipt, exactly one round and membership set |
| Same create key, different payload | Create, hold transaction | Same actor/key, different canonical payload | B waits then AL409 IDEMPOTENCY_KEY_REUSED; no extra round |
| First create aborts | Create, hold then roll back | Same key and payload | B proceeds after rollback; exactly one committed round |
| Competing assignment | Assign households A/B, hold | Assign same IDs | B waits; added_count=0, already_assigned_count=2, exactly two memberships |
| Round state changes first | Lock round and set completed using test fixture authority, hold | Assign or remove | B waits; AL409, no changes |
| Duplicate/inactive decision first | Lock household, change status, hold | Assign new membership | B waits; AL409 whole batch, no partial rows |
| Existing member becomes inactive | Change active member status, hold | Assign existing member | B waits; existing member no-op; historical pickup remains |
| Pickup wins removal race | Lock round FOR SHARE, household FOR SHARE, assignment FOR UPDATE, insert synthetic pickup, hold | Remove same member plus another pending member | B waits; AL409, both assignments preserved |
| Removal wins pickup race | Remove pending assignment, hold | Lock round/household/assignment using QR design, attempt pickup | B waits then sees no assignment; no pickup. Live QR test belongs to R4; lock simulation is not a deployed API-10 test. |
| Removal vs re-add | Remove pending membership, hold | Assign same household | Serialized final state; no automatic replay from a stale client; never claim original receipt is current state |

Inspect deadlock/serialization/lock timeout handling separately. Do not advertise a guarantee of no deadlocks. In future, API-07 activation/completion, API-10 and other mutators must acquire compatible round and household locks and revalidate status inside the same transaction.

## Edge Function / client contract tests (AID-131, AID-119, AID-122)

- Verify 201 first create and 200 identical replay, same round ID and historical receipt. Same key/different payload -> 409. Check actor isolation (another coordinator may use same key for a separate operation).
- Reject malformed JSON, non-POST, unknown fields, null array, null element, nested array, >1000 raw IDs including duplicates, invalid UUIDs, impossible date, missing key, too-long normalized name and control chars. Reject oversized body before parsing. Validate leap dates and past date acceptance. Verify no partial round or assignment rows after failures.
- Test valid/invalid/auth failures against actual HTTP endpoints, including no-profile staff, spoofed actor/creator/role fields, 413, 429 with Retry-After, 500/503 sanitization. No raw SQL error or privileged credential in client responses/logs. Test AL409 rejected-list mapping for each allowlisted reason and unknown/malformed details fail closed.
- Match all success envelopes to `distribution-contract.types.ts`; check exact assignment identities and all counts. Assignment returns only newly added rows, not the whole list. Removal has distinct receipt type. Use runtime validators as well as TypeScript types; TypeScript alone does not validate incoming JSON.
- Lost create response: keep actor/key and identical input, retry only with same key, then refetch detail and membership. Replay after another assignment or status change returns historical receipt; refetch shows current data. Same-tab refresh restores a versioned actor-scoped key and canonical empty-round name/date. No household records, credentials or tokens persisted. Malformed, foreign-owner and legacy key-only entries block creation pending manual reconciliation. New logical create only after explicit review.
- Lost assign/remove response: do not automatically replay mutation; query current membership and show actual result, require explicit confirmation for remaining work. Simulate intervening coordinator changes. Disable double-click while pending, preserve form and selections on errors; clear only confirmed successful selections. Do not use synthetic fallback on live read failure.
- Verify coordinator-only distribution screens and RLS scoped reads, read-only projection contains no phone/QR token; pending duplicate review derives from either pair member, confirmed duplicate status wins. Counts independent of paging. Test explicit selections across pages, bound 1000, no token path.
- Main R3 scenario: seed nine eligible households in active round using authorized test setup; add tenth through protected API; assert ten stored assignments and pending=10. Exercise planned and active round reads, incomplete details, duplicate/no-op, invalid household and volunteer attempt. To demonstrate end-to-end user activation, implement separately approved API-07; direct SQL fixture update is not live user activation.

## Handoff / acceptance

Attach reviewed migration PR and reproducible commit evidence to AID-128/129/130/131. Yasmine independently reviews permissions and concurrency in AID-140/141. If any test fails, leave implementation tickets open and report exact failure. Scope of this package is contract approval and reference corrections, not deployed implementation or completed sprint.
