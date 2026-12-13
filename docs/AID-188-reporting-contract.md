# AID-188: reporting contract and count invariants

Reviewed 13 December 2026 on `feature/aid-188-reporting-contract`, based on
`48f720f3a383193a0b438c244376b90ddef11c8c`. **Ready for team review; agreement
pending.** This is the API-12 handoff for AID-189 (backend) and AID-193 (frontend),
under AID-180. It does not implement or deploy either feature, amend the shared
TDD, or establish Aya's approval or Yasmine's database verification.

[AID-188](https://rawanb248-1795022062951.atlassian.net/browse/AID-188) requires
agreement with Aya on the counts and ineligible breakdown.
[AID-180](https://rawanb248-1795022062951.atlassian.net/browse/AID-180) requires
persisted data, coordinator access, 10/6/4, zero pickups, refreshed totals and
Yasmine's review. The API behavior below is the proposed contract to freeze upon
that agreement. Existing implementation findings are identified separately.

## Repository audit and sources

| Source                                                                                                                                                                                                                                                                                                                                                  | Verified in the audited revision                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`_shared/round-stats.ts`](../supabase/functions/_shared/round-stats.ts)                                                                                                                                                                                                                                                                                | Single `RoundStats` interface: `assigned`, `completed`, `pending`, all TypeScript numbers. Semantic approval is explicitly pending.                                                                                                                                  |
| [`20261206000300_collectible_pending_totals.sql`](../supabase/migrations/20261206000300_collectible_pending_totals.sql)                                                                                                                                                                                                                                 | Latest `private.round_stats(uuid)` counts retained assignments, all pickups and active uncollected households. Coordinator-only `public.distribution_round_stats(p_round_id uuid)` checks role before round existence; picker delegates to it.                       |
| [`20261120000400_create_assignments_pickups.sql`](../supabase/migrations/20261120000400_create_assignments_pickups.sql)                                                                                                                                                                                                                                 | Unique round/beneficiary membership; unique pickup assignment FK; non-null beneficiary FK and restrictive deletes. These prevent join multiplication and loss of referenced history.                                                                                 |
| [`20261205000100_create_distribution.sql`](../supabase/migrations/20261205000100_create_distribution.sql), [`20261206000100_assign_round_households.sql`](../supabase/migrations/20261206000100_assign_round_households.sql), [`20261206000200_assignment_eligibility_lock.sql`](../supabase/migrations/20261206000200_assignment_eligibility_lock.sql) | Creation/assignment use the shared helper; retained memberships are no-ops. Creation replay returns the immutable original receipt. Eligibility locking is existing work, unchanged here.                                                                            |
| [`distribution-creation.ts`](../supabase/functions/_shared/distribution-creation.ts), [`round-assignment.ts`](../supabase/functions/_shared/round-assignment.ts), [`manage-round-assignment/handler.ts`](../supabase/functions/manage-round-assignment/handler.ts)                                                                                      | Shared receipt types, UUID/count parsers, structured distribution error envelopes, trusted authentication/profile checks and HTTP conventions. `parseStats` permits the AID-179 gap.                                                                                 |
| [`distribution-read.ts`](../src/features/distributions/distribution-read.ts), [`assignment-candidates.ts`](../src/features/distributions/assignment-candidates.ts), [`reference/distribution-contract.types.ts`](reference/distribution-contract.types.ts)                                                                                              | Existing consumers reuse shared stats. Detail checks whole-round totals against membership count and withholds unauthorized, malformed or mismatched totals. Picker totals are independent of filtering/pagination. Native PostgREST reads have no success envelope. |
| [`AID-179`](AID-179-pending-totals.md), [`AID-150`](AID-150-contracts-and-ownership.md), [`distribution-backend-contract.md`](distribution-backend-contract.md), [`distribution-write-security.md`](distribution-write-security.md)                                                                                                                     | Current count semantics, receipt/live-read distinction and API conventions. Earlier AID-111 sections are historical proposals; later implementation notes and migrations take precedence.                                                                            |
| [`009_collectible_pending_totals.test.sql`](../supabase/tests/009_collectible_pending_totals.test.sql), [`007_round_assignment.test.sql`](../supabase/tests/007_round_assignment.test.sql)                                                                                                                                                              | Existing SQL assertions cover preserved history, duplicate/inactive transitions, restoration, pending reviews, zero counts, replay, picker totals and authorization. Assertions are source evidence, not proof of execution in this task.                            |
| [`distribution-read.test.ts`](../tests/unit/distribution-read.test.ts), [`distribution-write-api.test.ts`](../tests/unit/distribution-write-api.test.ts), [`manage-round-assignment-handler.test.ts`](../tests/unit/manage-round-assignment-handler.test.ts)                                                                                            | Existing synthetic tests exercise shared receipt validation, count gaps and withheld bad totals. No API-12 handler tests exist because no handler exists.                                                                                                            |

No generated Supabase `Database` type or generated database client was found in
the repository. Current factories use explicit projections, `overrideTypes` and
selected runtime validation, as AID-150 records. No generated types are added.
There is no `round-report` Edge Function, report SQL query or live reporting
consumer in this revision. R4 pickup documents describe a separate proposed
implementation; report reads do not establish that pickup endpoints are deployed.

Reviewed GitHub PR metadata/diffs and local merge history:

- [PR #31](https://github.com/rawanb8/techtalks-aid-ledger/pull/31), AID-179:
  head `a8f7164f717ce5448311e40d35bd17e428106376`, merged as
  `5477bd77a99d36a129b96d785c4968b1662af996`. Introduced collectible pending
  semantics, current stats RPC and consumer/validator changes.
- [PR #32](https://github.com/rawanb8/techtalks-aid-ledger/pull/32), AID-150:
  head `96e172c10ef5f0db8ba58d841a8c653c1d1bdf18`, merged as the audited revision.
  Extracted shared `RoundStats` and reused types without changing wire schemas.
  Its available review comment explicitly does not establish teammate approval
  or live validation. Merge status alone does not resolve documented agreements.

## API-12 request and authorization

`GET /functions/v1/round-report?round_id={id}`

- Exactly one `round_id` query parameter is required. Use the existing `isUuid`
  syntax: case-insensitive `8-4-4-4-12` hexadecimal UUID, normalized to lowercase.
  No new UUID version restriction. Missing, empty, repeated, whitespace-padded,
  malformed IDs and unknown query parameters produce `400 INVALID_INPUT` after
  authorization. Encode the query with `URLSearchParams`.
- No request body, client counts, actor, role, pagination, household filter or
  idempotency key. A body or unsupported input is invalid, never authoritative.
  Whole-round totals must not depend on the currently visible page or filters.
- Send `Authorization: Bearer <Supabase access token>` and the project's public
  `apikey` as required by the Supabase gateway. GET needs no JSON Content-Type.
  Public API keys do not authenticate a staff member.
- Verify the token with Supabase Auth, then resolve the trusted `public.users`
  profile for that verified identity. Require `role = coordinator`; ignore
  client role claims/metadata. A volunteer or authenticated identity without a
  coordinator profile receives 403. Missing/invalid/expired tokens receive 401.
- After origin/method handling, authenticate and authorize before input validation
  and round lookup. Unauthorized callers must not learn whether a round exists.
  Do not expose service credentials or call the private helper from the browser.
  The existing stats RPC requires authenticated user context; do not assume a
  service-role call satisfies its `auth.uid()` coordinator guard. AID-189 must
  preserve that trusted boundary when obtaining report data.

Follow existing distribution handler CORS conventions: allowed origins only,
`Vary: Origin`, allow `GET, OPTIONS` and request headers `authorization, apikey,
content-type, x-client-info`. A disallowed supplied Origin receives 403 without
an allow-origin header; allowed preflight returns 204 without report data.
Other methods receive 405 with `Allow: GET, OPTIONS`. All report responses use
`Cache-Control: no-store`; JSON responses use `application/json`.

## Typed success and errors

Use the existing Edge distribution `success/data` convention for this new Edge
endpoint. This does not change native PostgREST array/RPC responses or the older
registration/duplicate-review string error envelopes.

The following is a documentation-only type specification, not a second runtime
`RoundStats` definition. When implementing AID-189, import the existing type;
introduce a small credential-free shared report module only when it has consumers.

```typescript
import type { RoundStats } from "../supabase/functions/_shared/round-stats.ts";
import type { AssignReceipt } from "../supabase/functions/_shared/round-assignment.ts";

type RoundReportRequest = { round_id: string }; // URL query, not a JSON body
type RoundReportResponse =
  | {
      success: true;
      data: { round: AssignReceipt["round"]; stats: RoundStats };
    }
  | {
      success: false;
      error: { code: RoundReportErrorCode; message: string };
    };
type RoundReportErrorCode =
  | "INVALID_INPUT"
  | "SIGN_IN_REQUIRED"
  | "FORBIDDEN"
  | "ROUND_NOT_FOUND"
  | "METHOD_NOT_ALLOWED"
  | "RATE_LIMITED"
  | "INTERNAL"
  | "SERVICE_UNAVAILABLE";
```

`round` contains only `id`, `name`, `distribution_date` (calendar `YYYY-MM-DD`)
and `status` (`planned | active | completed | cancelled`). All four statuses
are reportable to coordinators. Unlike assignment receipts, the report must
accept completed/cancelled rounds. Return the requested round ID and current
stored metadata, not fabricated preview IDs or client names. No household PII,
QR tokens, pickup verifier IDs, assignment rows or mutation receipt fields.

Normal all-eligible example (synthetic):

```json
{
  "success": true,
  "data": {
    "round": {
      "id": "f1880000-0000-4000-8000-000000000001",
      "name": "Synthetic reporting round",
      "distribution_date": "2026-12-13",
      "status": "active"
    },
    "stats": { "assigned": 10, "completed": 6, "pending": 4 }
  }
}
```

| HTTP status | Code / behavior                                                                                                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 200         | Valid current report, including an existing empty round with all three counts zero.                                                                                                         |
| 204         | Allowed OPTIONS preflight; no JSON/report body.                                                                                                                                             |
| 400         | `INVALID_INPUT`: invalid or unsupported request as above.                                                                                                                                   |
| 401         | `SIGN_IN_REQUIRED`: missing, invalid or expired authentication.                                                                                                                             |
| 403         | `FORBIDDEN`: non-coordinator, missing staff profile, or disallowed origin.                                                                                                                  |
| 404         | `ROUND_NOT_FOUND`: valid authorized request, round absent. Never return an all-zero success for an unknown round.                                                                           |
| 405         | `METHOD_NOT_ALLOWED`: use GET; include Allow header.                                                                                                                                        |
| 429         | `RATE_LIMITED`: if configured throttling rejects the request, include positive integer `Retry-After` seconds and expose that header through CORS. No new rate or limiter is specified here. |
| 500         | `INTERNAL`: unexpected database error or invalid/inconsistent report data; withhold totals.                                                                                                 |
| 503         | `SERVICE_UNAVAILABLE`: Auth/profile/data dependency unavailable or transport failure. Do not disguise a dependency failure as 401/403/404 or an empty report.                               |

Error example: `{"success":false,"error":{"code":"ROUND_NOT_FOUND","message":"This distribution round no longer exists."}}`.
Messages are safe, operation-specific human text; clients branch on validated
status/code, not exact prose. Do not reuse assignment retry messages for reports,
return raw SQL/internal details, or include partial stats in failures. Existing
SQL `AL400`, `AL403`, `AL404` map to the corresponding public codes above.
No write conflict, ineligible-household error, receipt replay or 201 response
applies to this read. Gateway failures may have a different envelope: clients
must treat nonmatching/malformed responses as read failures, never as zero counts.

## Count invariants and authoritative data

Persisted `round_beneficiaries`, their referenced `beneficiaries.status` and
`pickups.round_beneficiary_id` are authoritative. Reuse the AID-179 stats
RPC/helper semantics. Never trust submitted totals, synthetic preview counts,
visible-page lengths, cached mutation receipts or missing RLS-hidden pickup rows.
Reports must not write, remove or rewrite historical assignments or pickups.

| Existing wire field | Exact meaning                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `assigned`          | Every retained assignment in the round, including inactive/duplicate households and completed pickups.                                            |
| `completed`         | Assignments with a persisted pickup, regardless of the household's current status or the round's lifecycle status.                                |
| `pending`           | Assignments without a pickup whose household's current status is `active`. A pending duplicate review alone does not exclude an active household. |

For explanatory breakdowns only, define these values from the same validated
authoritative snapshot; they are **not additional API fields**:

```text
uncollected = assigned - completed
eligible pending = pending
ineligible uncollected = assigned - completed - pending

assigned = completed + uncollected
uncollected = eligible pending + ineligible uncollected
completed + pending <= assigned
```

All counts, including derived values, must be nonnegative safe integers
(`Number.isSafeInteger`, at most `Number.MAX_SAFE_INTEGER`). Reject missing,
null, fractional, negative, string, overflow or over-counted totals. Validate
identities/round metadata and status/code agreement as well as counts. Never
clamp, silently repair or infer pending by `assigned - completed`.

Each assignment belongs to exactly one of three disjoint classes: pickup exists
(completed); no pickup and active household (pending); no pickup and
inactive/duplicate household (ineligible uncollected). Check pickup existence
first. The schema's unique membership and unique pickup assignment reference
ensure each assignment is counted once by the helper's join. Avoid joining
duplicate-review pairs/items in ways that multiply rows. The confirmed duplicate
classification follows the household's stored status, not every household
mentioned in a confirmed review pair.

Here, "eligible pending" is AID-179's household-status workload classification,
not a promise that pickup is currently allowed. Assignment eligibility also
considers existing membership and planned/active round status. R4 verification
has its own active-round and protected pickup checks. Changing round status
does not zero pending, erase completion or make all uncollected households
ineligible for reporting. Reporting does not introduce a round transition API,
expiry rule, date restriction or automatic cleanup.

## Refresh, snapshots and failures

Every successful GET must reflect one consistent current database snapshot of
round metadata and whole-round counts. AID-189 must preserve helper semantics
and avoid mixing independently timed reads; the query/transaction mechanism is
its implementation responsibility. A concurrent commit may appear on the next
refresh. This document does not promise a realtime subscription.

On opening/changing a round, explicit refresh, and after a confirmed persisted
pickup or relevant assignment/household-status change, AID-193 must refetch the
authorized report. A pickup moves one assignment from pending (if active) to
completed; it never increments assigned. A preview or failed pickup does not
increment completed. After an uncertain write, reconcile through authorized
persisted reads; do not guess the result or replay writes through reporting.

Creation idempotency receipts are immutable transaction-time snapshots, even
on replay; never let them overwrite current report totals. Derive any breakdown
only from validated stats belonging to the same report response. Discard late
responses for a previous round/session. On read failure, withhold current totals
or clearly identify a prior result as stale; do not show a fabricated zero or
partial success. Clear privileged report data on sign-out or loss of authorization.

## Synthetic acceptance examples and evidence limits

These are required API-12 acceptance cases for AID-189/AID-193, **not executed
API-12 tests**. Counts below are `assigned / completed / pending`; U and I are
conceptual uncollected and ineligible-uncollected values, not new wire fields.
"Source" means verified by code inspection; SQL assertions still require fresh
execution on an isolated synthetic database.

| Scenario                                                                                    | Expected stats; U; I                                | Existing source / future verification                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Normal PRD case, all remaining households active                                            | `10 / 6 / 4`; U=4; I=0                              | AID-180 acceptance and helper semantics; future API-12 assertion.                                                                                                                                                             |
| Zero pickups, ten active assigned households                                                | `10 / 0 / 10`; U=10; I=0                            | Helper and existing SQL zero-pickup fixture semantics; future API-12 assertion.                                                                                                                                               |
| Existing empty round                                                                        | `0 / 0 / 0`; U=0; I=0, HTTP 200                     | Helper returns zeros; public RPC checks existence first. Suite 009's random-ID private-helper zero assertion alone does not prove public empty-round behavior. Add explicit existing-empty-round API/SQL coverage in AID-189. |
| All ten collected                                                                           | `10 / 10 / 0`; U=0; I=0                             | Helper/uniqueness source; future API-12 assertion. No divide-by-zero progress percentage for an empty round is specified.                                                                                                     |
| From 10/6/4, one uncollected household becomes duplicate OR inactive                        | `10 / 6 / 3`; U=4; I=1                              | Suite 009 covers both transitions, retained IDs/history; browser duplicate fixture exists. Future endpoint verification.                                                                                                      |
| From 10/6/4, one previously collected household becomes duplicate OR inactive               | `10 / 6 / 4`; U=4; I=0                              | Helper counts pickup first regardless of status; suite 009 covers duplicate after collection. Future API case must cover both statuses.                                                                                       |
| An ineligible uncollected household returns to active, from 10/6/3/I=1                      | `10 / 6 / 4`; U=4; I=0                              | Suite 009 restores an inactive household; hypothetical restored eligibility does not define a new duplicate-reversal workflow.                                                                                                |
| Active household acquires a pending duplicate review only                                   | Counts unchanged                                    | Suite 009; review status is not beneficiary status.                                                                                                                                                                           |
| Round status changes among planned/active/completed/cancelled, data otherwise unchanged     | Counts unchanged; return stored round status        | Helper contains no lifecycle filter. Future API tests must cover all statuses; no new transition operation implied.                                                                                                           |
| All four uncollected households become ineligible                                           | `10 / 6 / 0`; U=4; I=4                              | Suite 009 covers zero pending with retained assignments. Zero pending does not mean all assignments completed.                                                                                                                |
| Refresh after one persisted pickup from 10/6/4                                              | `10 / 7 / 3`; U=3; I=0                              | Derivable from persisted helper source; future endpoint and frontend refresh tests required. No optimistic counter as evidence.                                                                                               |
| Replay old creation receipt after eligibility changes                                       | Report remains current; replay receipt unchanged    | Suite 009 explicitly compares immutable receipts/history. Future report integration must refetch rather than reuse receipt stats.                                                                                             |
| Unknown well-formed round, coordinator                                                      | HTTP 404 `ROUND_NOT_FOUND`, no stats                | RPC `AL404` and suite 009; future Edge mapping assertion.                                                                                                                                                                     |
| Volunteer / authenticated user without staff profile, existing or unknown round             | HTTP 403 `FORBIDDEN`, no stats/existence disclosure | RPC guard and suite 009; future Edge checks and ordering assertions.                                                                                                                                                          |
| Guest or invalid/expired token                                                              | HTTP 401 `SIGN_IN_REQUIRED`, no stats               | Guest RPC grant denied in suite 009; HTTP behavior is future API-12, not the RPC error envelope.                                                                                                                              |
| Malformed, repeated or unsupported query; coordinator                                       | HTTP 400 `INVALID_INPUT`                            | Future API-12 parser tests; UUID syntax reused from shared parser.                                                                                                                                                            |
| Negative/fractional/unsafe/missing counts, completed+pending > assigned, dependency failure | No successful/partial report; appropriate 500/503   | Existing stats parsers/read tests reject bad totals; future API-12 transport and same-snapshot verification required.                                                                                                         |

## Discrepancies, agreement and follow-ups

- The conceptual equality is `assigned = completed + uncollected`, **not**
  `assigned = completed + pending`. Treating pending as all uncollected would
  undo AID-179. The three existing fields express both required partitions;
  there is no existing `uncollected`, `excluded` or `ineligible` wire field.
- AID-179 and AID-150 still record semantic agreement and fresh database QA as
  pending even though PRs #31/#32 are merged. Existing original API-05/08 approval
  does not establish agreement on these reporting semantics or API-12.
- Earlier distribution design sections predate implemented creation/assignment;
  do not use their "not implemented" statements to redo AID-150/AID-179.
  Some synthetic UI models retain subtraction fallback; reporting must consume
  explicit backend pending and cannot inherit that preview convention.
- Aya must agree to the minimal `round + stats` response, household-workload
  meaning of pending across lifecycle states, derived breakdown/labels without
  new wire fields, refresh behavior and structured error/status contract.
  If explicit breakdown fields are required, agree their names and versioning
  before AID-189/AID-193; do not silently extend `RoundStats`.
- Yasmine must review the partitions, history preservation, snapshot consistency,
  authorization/no-existence-leak cases and fresh isolated SQL evidence including
  suite 009 and regressions. Earlier pre-AID-179 passes do not validate it.
- Team agreement must record any shared TDD update, rollout compatibility and
  reporting throttling/configuration ownership. No arbitrary rate is selected.
  Generated Database type delivery/adoption remains AID-150 coordination work.

Only this document is introduced: it records the audited contract, required
examples and handoff gates. Existing shared types/parsers/tests suffice for this
documentation change; no duplicate types, new runtime validators, migrations,
generated schema, RLS, pickup behavior or frontend changes are needed. New
report-specific runtime types, parsing and endpoint tests belong to AID-189;
report refresh/UI tests belong to AID-193. Team approval remains pending.

## Validation and reproducibility

Executed from the project root on 13 December 2026 with Node `v24.13.0` and
npm `11.21.3`, using the installed dependencies. Tested base revision:
`48f720f3a383193a0b438c244376b90ddef11c8c` on
`feature/aid-188-reporting-contract`. The new document is an uncommitted,
untracked working-tree addition and is **not part of that revision**. No
commit/push/merge, deployment, Jira status change or approval was performed.
Historical results in AID-150/AID-179 are not rerun evidence for AID-188.

| Exact command / check                                                                                           | Actual result                                                                                             |
| --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `npm run lint`                                                                                                  | Exit 0.                                                                                                   |
| `npm run typecheck`                                                                                             | Exit 0.                                                                                                   |
| `npm test -- --maxWorkers=2 --reporter=dot` (sandbox)                                                           | Exit 1; worker spawn `EPERM`, 36 worker errors, no tests executed.                                        |
| `npm test -- --maxWorkers=2 --reporter=dot` (approved retry outside sandbox)                                    | Exit 0; 622 tests passed across 36 files.                                                                 |
| `npm run build` (sandbox)                                                                                       | Exit 1; network requests for Caveat, Fraunces, Geist Mono and Plus Jakarta Sans from Google Fonts failed. |
| `npm run build` (approved retry with network access)                                                            | Exit 0; compilation, TypeScript and 15/15 generated pages succeeded. No source/configuration workaround.  |
| `deno check supabase/functions/_shared/distribution-creation.ts supabase/functions/_shared/round-assignment.ts` | Exit 0; existing shared modules and RoundStats dependency checked.                                        |
| `npx --no-install prettier --write docs/AID-188-reporting-contract.md`                                          | Exit 0; document formatted.                                                                               |
| `npx --no-install prettier --check docs/AID-188-reporting-contract.md`                                          | Exit 0 after final formatting.                                                                            |
| `git diff --check`                                                                                              | Exit 0; tracked working-tree check. New untracked document is checked by targeted Prettier.               |

The passing unit run emitted Vite configuration, React `act`, multiple synthetic
Supabase client and intentional failure-path Auth/registration diagnostics; none
failed the suite. All 21 local Markdown links were checked to resolve using
PowerShell. An initial ad hoc Node link-check attempt failed to parse because
of shell quoting and checked no links; the PowerShell check replaced it.

All unit fixtures are synthetic. No live database, hosted Auth, RLS, SQL/pgTAP,
pickup integration or API-12 endpoint was validated. PostgreSQL/Supabase CLI
and Docker were not available on PATH; no isolated database was provisioned.
SQL suites were inspected, not executed. Playwright/browser/device tests were
not executed for this documentation-only change. Fresh API-12 and database
coverage remains AID-189/Yasmine's follow-up, including the acceptance matrix.
No dependencies were installed or changed.

## Suggested commit and PR

Commit: `docs(AID-188): define reporting contract and count invariants`

PR title: `AID-188: define API-12 reporting contract and count invariants`

Suggested PR description:

> R5 needs a shared reporting contract before backend/frontend implementation.
> Document API-12 request, coordinator authorization, typed success/error shapes,
> refresh behavior and synthetic acceptance cases against the merged AID-179/150
> implementation. Preserve RoundStats: assigned retains history, completed counts
> every persisted pickup, and pending counts active uncollected households.
> Define uncollected and ineligible-uncollected as derived conceptual partitions.
>
> Documentation only; API-12 implementation remains AID-189 and UI remains
> AID-193. See the validation table for commands, actual results and tested base
> revision. Aya's contract agreement and Yasmine's review/fresh isolated database
> verification remain pending; merging this document does not establish them.
