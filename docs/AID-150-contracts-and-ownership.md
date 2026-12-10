# AID-150: typed contracts and ownership

Reviewed 6 December 2026 against this checkout and Jira AID-150, AID-127,
AID-132, AID-119/122, AID-128/129, AID-140/141, AID-179 and AID-66/70/78/79/81.
This records implementation and existing agreement; it does not grant new approval.

## Agreement and source of truth

[AID-127 comment 10047](https://rawanb248-1795022062951.atlassian.net/browse/AID-127?focusedCommentId=10047)
records team leader confirmation and merged PR #20. The original API-05/08
contract is approved. AID-179 is In Review: its comment 10065 explicitly requires
team agreement and Yasmine's new synthetic database verification before merge
and coordinated rollout. Existing approval does not cover that semantic change.

| Boundary                   | Current schema and implementation                                                                                                                        | Contract / access                                                                                                                                                                                   |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API-01 registration        | `supabase/functions/_shared/beneficiary-registration.ts`; `src/types/beneficiary-registration.ts` re-exports it; handler and browser validate at runtime | POST `register-beneficiary`; family_name, area, optional phone; `{success:true,data}` or `{success:false,error:string}`; both staff roles                                                           |
| API-04 duplicate review    | `src/types/duplicate-review.ts`, `review-api.ts`, Edge `review-duplicate/index.ts`, SQL `review_duplicate`                                               | POST review_id + decision confirmed/dismissed; typed result or string error; coordinator only; conflicts are 409, not success                                                                       |
| API-05 creation            | `_shared/distribution-creation.ts` exports request, receipt, error union and parsers; `create-distribution.ts` consumes the same module                  | POST name, distribution_date, optional explicit beneficiary_ids; required UUID Idempotency-Key; new receipt 201, replay 200; coordinator only                                                       |
| API-08 assignment          | `_shared/round-assignment.ts` exports request, receipt, error union and parsers; `round-assignment.ts` is the live transport                             | POST action=assign, round_id, beneficiary_ids; 200 receipt; all-or-nothing, 1–1,000 IDs, duplicate IDs deduplicated; coordinator only                                                               |
| Compatibility write client | `distribution-write-api.ts` consumes `docs/reference/distribution-contract.types.ts`                                                                     | Retained AID-132 interface, not a second backend implementation. Reference types also describe removal, which is not implemented by the Edge handler. Do not expose removal from these types alone. |
| API-06 / API-11 reads      | `distribution-read.ts` owns minimal round/membership projections and page interfaces                                                                     | Native PostgREST arrays and exact count become adapter pages; no invented success envelope. Backend RLS controls visibility; current distribution routes are coordinator guarded.                   |
| Existing-round picker      | `assignment-candidates.ts` parses `distribution_assignment_candidates` RPC response                                                                      | Minimal candidates, server eligibility, whole-round stats, full filtered total/eligibleTotal, stable paging; coordinator only                                                                       |
| Whole-round stats          | `distribution_round_stats` RPC and shared `RoundStats`                                                                                                   | Authenticated trusted coordinator only; unauthorized/malformed/mismatched totals are withheld; no page arithmetic fallback                                                                          |
| QR / reporting             | `qr-pickup-contract.md`, `qr-pickup-tdd-amendment.md`, `AID-171-qr-api-contract.md`                                                                      | Design/handoff, not implemented pickup/report endpoints. Outstanding acknowledgments remain in those documents.                                                                                     |

UUID/date/count types do not validate untrusted JSON by themselves. Existing
runtime parsers remain in place. Browser/server Supabase factories are not
parameterized with a generated Database type: current reads use explicit
projections, overrideTypes and selected runtime validation. Do not describe that
as a generated shared database client or claim complete runtime validation of
all PostgREST round rows. Agree generated-type delivery/adoption with Aya and
Rama; no speculative full-schema type was added.

## Errors, retries and authorization

Distribution writes use `{success:false,error:{code,message,details?}}`.
The clients validate status/code agreement, receipt identities, counts and
submitted IDs. Codes map to 400 invalid input, 401 sign-in required, 403 forbidden,
404 missing round, 405 method, 409 conflict/ineligibility/key reuse, 413 size,
429 throttling, 500 internal and 503 unavailable. Removal-only pickup-history
errors in reference types do not imply a deployed removal operation.
Malformed responses, transport failures and uncertain server outcomes must not
be shown as confirmed or as definite rollback. Creation reconciles with the
original key and payload; assignment refreshes stored state before user retry.
Read failures use safe local messages. API-01/04 retain their existing string
error envelopes; replacing them with the distribution error object would be a
separate versioned contract decision, not a consistency fix.

Google authentication belongs to **Aya Hajjaoui** (AID-66, AID-70, AID-78/79/81,
all assigned to Aya and Done in Jira). `login-form.tsx` starts Google OAuth;
`app/auth/callback/route.ts` exchanges the code and checks `readStaffSession`.
Only a verified identity plus matching trusted `public.users` staff profile
admits the session. OAuth metadata does not grant a role. Denied/failed callbacks
use fixed login statuses and clear staged session cookies. This review checks
code and local tests, not provider-console configuration or a fresh live login.

Server page guards, Edge bearer verification, SQL actor-role checks and RLS are
separate boundaries. Browser role state is presentation, not authority. Public
clients retain SELECT-only table grants; privileged write RPCs are service-role
only and derive caller identity server-side. Volunteers can register and read
RLS-authorized active-round memberships, but cannot create/assign/review or read
pickup history/totals. Hidden pickup data is unknown, not evidence of no pickup.
See [permissions](permissions.md) for the full table matrix.

## AID-179 consumer review

Proposed current totals: assigned = all retained memberships; completed = all
recorded pickups regardless of household status; pending = active members with
no pickup. Pending duplicate reviews do not exclude an active household.
Inactive/confirmed-duplicate uncollected memberships explain the gap:
`completed + pending <= assigned`. Reinstatement can increase pending again.
No membership/pickup deletion, new excluded field or denominator change is implied.

| Consumer                                                    | Review outcome                                                                                                                                                                                                           |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SQL `private.round_stats`, create/assign transactions       | AID-179 migration changes the common helper; creation replay remains the original receipt, never recomputed                                                                                                              |
| Edge creation and assignment receipt parsers                | Already accept the gap and reject invalid counts; use common RoundStats type after this review                                                                                                                           |
| AID-132 browser `distribution-write-api.ts`                 | Already accepts the gap; reference RoundStats now re-exports the common type                                                                                                                                             |
| Live creation / assignment transports                       | Already validate shared receipts; do not overwrite current read totals with an old replay                                                                                                                                |
| Picker `assignment-candidates.ts` and live assignment views | Already parse shared stats and pass backend pending through                                                                                                                                                              |
| Detail adapter and read hooks                               | RPC totals checked against whole membership total and coordinator role; absent totals remain withheld                                                                                                                    |
| Shared list/detail components                               | Explicit pending, including zero, takes precedence. Subtraction remains only for legacy synthetic preview models; production read/picker paths supply authoritative counts or omit stats                                 |
| Progress displays                                           | completed/assigned remains historical collection ratio; do not relabel as eligibility-adjusted completion                                                                                                                |
| Future API-12/R5 reports, exports and older browser bundles | No implemented report consumer found in this checkout. Owners must adopt the same helper semantics, avoid equality/subtraction assumptions, distinguish current workload from receipt snapshots, and refresh old bundles |

Implementation and rollout detail remains in [AID-179](AID-179-pending-totals.md).
Deploy compatible validators before the migration/read integration or coordinate
one release. Older equality validators reject valid new receipts. Missing read
RPC safely withholds totals; it is not a reason to restore subtraction.

## Responsibilities and outstanding dependencies

| Owner                                                 | Verified responsibility                                                                        | Evidence / remaining coordination                                                                                                                                                      |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rawan Al Basha                                        | Contract reconciliation, protected creation/assignment backend, AID-179 follow-up              | AID-150/127/128/129/179 assignees; coordinate semantic decision and rollout; shared TDD update must be recorded                                                                        |
| Aya Hajjaoui                                          | Google authentication; typed distribution API client and creation/assignment route integration | AID-66/70/78/79/81 and AID-132; AID-119 remains In Progress. Coordinate generated Database types and live UI acceptance; QR generator format acknowledgment remains separately tracked |
| Rama Marwan Mohammad                                  | Distribution read hooks, filters/paging, responsive feedback and QR scanner/UI contract        | AID-122 assignee and repository AID-163–172 evidence; coordinate adapter typing and new pending/progress semantics with Aya                                                            |
| Yasmine El Hariri                                     | Independent SQL/permissions/concurrency QA and QR backend contract review                      | AID-73/140/141 assignees and QA documentation; AID-179 needs fresh isolated pgTAP evidence, not the earlier 278 passes                                                                 |
| Team leader + affected frontend/read/reporting owners | Approve changed statistical invariant and coordinated release; resolve TDD and QR decisions    | Reporting owner and rollout executor are not verified here; team must name them. This document assigns neither by assumption                                                           |

Still requiring agreement/evidence: AID-179 semantic acceptance; new-migration
pgTAP/concurrency verification; actual deployed distribution integration and R3
acceptance; generated client delivery/adoption; shared throttling and deployment
configuration; separate API-07 activation/removal scope; QR/TDD acknowledgments.
Existing completed work is retained; no duplicate tickets or replacement clients
were created. AID-150 cannot truthfully claim all teams agreed until the new
semantics and the remaining coordination are acknowledged.

## Changes and verification

This reconciliation extracts one credential-free `RoundStats` interface under
`supabase/functions/_shared/round-stats.ts` and reuses it in both Edge receipts,
the browser reference contract and read totals. The compatibility contract also
re-exports creation request/receipt and assignment receipt types from the Edge
modules instead of repeating them. Validators and wire schemas are unchanged.
It marks old AID-111 text as historical and corrects the stale
approval-pending status of the original API-05/08 contract.

| Check executed for this reconciliation                                                                          | Result                                                                           |
| --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `npm test -- --maxWorkers=2 --reporter=dot`                                                                     | 622 tests passed across 36 files; exit 0                                         |
| `npm run typecheck`                                                                                             | Passed after final type re-exports                                               |
| `npm run lint`                                                                                                  | Passed after final code changes                                                  |
| `deno check supabase/functions/_shared/distribution-creation.ts supabase/functions/_shared/round-assignment.ts` | Passed, including the new shared type dependency                                 |
| Targeted Prettier / `git diff --check`                                                                          | New reconciliation and changed runtime modules formatted; diff check passed      |
| New database migration / pgTAP                                                                                  | Not executed: no disposable database or PostgreSQL/Supabase CLI/Docker available |

The first sandboxed Vitest attempt could not spawn workers (`EPERM`) and ran no
tests. The authorized retry outside that sandbox completed successfully. The
passing run includes statistics gaps/malformed responses, creation/replay,
assignment, authorized reads, registration, duplicate review, Google callback,
staff roles and session handling. Existing Vite, React act and synthetic Auth
test warnings did not fail the run. This was a type-only code change with no
runtime schema changes; production build, browser/device, provider-console and
hosted integration checks were not repeated. Prior AID-179 browser/build results
remain attributed to its own evidence, not claimed as rerun here.

No hosted data, provider configuration, deployment, Jira status or team approval
was changed. Attach this review and reproducible commit/PR evidence to AID-150
before Done; retain the pending agreement/dependency list in that handoff.
