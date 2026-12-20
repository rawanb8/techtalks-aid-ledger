# Distribution backend integration contract (AID-111)

**Current contract index (6 December 2026):** See
[AID-150 reconciliation](AID-150-contracts-and-ownership.md) for implemented
schemas, ownership and pending decisions. The original assessment below is
historical: its absent-function, synthetic-only and proposed-write statements
describe the AID-111 checkout, not the current implementation. API-05 creation
and API-08 assignment now have protected Edge/SQL implementations. Removal and
reporting remain separate work. AID-179 statistics semantics await team agreement.

**AID-128 implementation update:** Creation now follows the merged
[distribution write contract](distribution-write-security.md), using protected
`POST /functions/v1/create-distribution` and one atomic creation RPC. The older
REST-write, two-step creation and selection-token proposals below are historical.
Production list/detail routes use existing authoritative read adapters; the live
picker and shared throttling remain explicit dependencies. See
[implementation, retry behavior and safe hosted verification](AID-128-creation.md).

Reviewed against the supplied PRD R3 (including the 28 November workflow refinement),
TDD sections 4.2-4.3, 5.1, 6.2 and 7, and all repository migrations on
29 November 2026. The documents are references; their template/release instructions
do not expand this testing/documentation task. See [frontend ownership and workflow](beneficiary-assignment.md)
and [coverage and verification](distribution-verification.md).

## Contract status and decisions needed

**AID-129 update:** Existing-round assignment now uses the merged protected API-08
contract. The new RLS-bound `distribution_assignment_candidates` RPC supplies its
live paginated picker; API-06/API-11 adapters retain their existing contracts.
Removal remains a separate follow-up. See [implementation and limitations](AID-129-assignment.md).

**Confirmed** below means specified in the TDD or enforced by checked-in SQL. It does
not mean a deployed distribution API has been verified. This frontend uses synthetic
records and performs no live distribution requests.

| Operation          | Confirmed reference                                    | Integration status / decision                                                                                                                                                   |
| ------------------ | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| List/detail rounds | API-06: `GET /rest/v1/distribution_rounds`             | Read access exists in SQL/RLS; projections, pagination and count examples below are integration proposals.                                                                      |
| Create round       | API-05: `POST /rest/v1/distribution_rounds`            | TDD route conflicts with current read-only browser grants. Agree on a protected write operation; do not enable direct writes in the frontend.                                   |
| Query households   | API-02: `GET /rest/v1/beneficiaries`                   | RLS read access exists. Joined eligibility, duplicate-review and assignment filters need an agreed server query contract.                                                       |
| Read assignments   | API-11: `GET /rest/v1/round_beneficiaries`             | RLS read access exists; response projection and pagination need agreement.                                                                                                      |
| Add assignments    | API-08: `POST /functions/v1/manage-round-assignment`   | Named in TDD overview, but no detailed payload/response there and no implementation in this checkout. Bulk semantics below are proposed. Removal is outside this frontend task. |
| Pickup totals      | API-12: `GET /functions/v1/round-report?round_id={id}` | TDD reporting operation; not implemented here. Reuse its semantics or agree on a distribution read projection without adding an R5 implementation.                              |

Current `supabase/functions/` contains registration and duplicate-review functions
only. No distribution write RPC or Edge Function is present. The existing permissions
model uses authenticated read-only clients and protected Edge Function writes, with
service-role-only database functions that recheck the verified caller's role.
Do not put service credentials in the browser. The backend owner must resolve API-05
against that model. API-07 status editing, API-09 items and API-10 pickup verification
are outside AID-111.

All response extensions, error envelopes, idempotency support and snapshot operations
below are **proposals requiring backend agreement**, not implemented contracts.
PostgREST reads retain their native array responses; do not wrap them in an invented
`success/data` envelope. URL query values must be encoded by the API client.

## Data models and projections

All columns below exist in migrations. Required means `NOT NULL`; defaulted values
can be omitted on insertion, but are present on stored records. UUIDs and timestamps
come from the database. Never send frontend `demo-round-*` or `HH-*` IDs to live APIs.

| Table                 | Required columns                                                                                                                                                                                                | Optional/nullable columns                                                                            |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `distribution_rounds` | `id` UUID (generated), `name` varchar(150), `distribution_date` DATE, `status` (default `planned`), `created_by` UUID FK users, `created_at` timestamptz (default now)                                          | None                                                                                                 |
| `beneficiaries`       | `id` UUID (generated), `family_name` varchar(150), `area` varchar(100), `qr_token` UUID (generated, unique), `status` (default `active`), `registered_by` UUID FK users, `created_at` timestamptz (default now) | `phone` varchar(20)                                                                                  |
| `round_beneficiaries` | `id` UUID (generated), `round_id` UUID FK rounds, `beneficiary_id` UUID FK beneficiaries, `assigned_at` timestamptz (default now)                                                                               | None                                                                                                 |
| `pickups`             | `id` UUID (generated), `round_beneficiary_id` UUID FK assignments (unique), `verified_by` UUID FK users, `picked_up_at` timestamptz (default now)                                                               | None                                                                                                 |
| `duplicate_reviews`   | `id`, `beneficiary_id`, `matched_beneficiary_id` UUIDs; `status` (default `pending`); `created_at`; `match_reasons` text[] (default empty)                                                                      | `reviewed_by`, `reviewed_at`, `match_score` numeric; resolved reviews require reviewer and timestamp |

Round statuses: `planned`, `active`, `completed`, `cancelled`. Beneficiary statuses:
`active`, `inactive`, `duplicate`. Duplicate-review statuses: `pending`, `dismissed`,
`confirmed`. A pending review is not a beneficiary status and does not disqualify an
otherwise active household. A confirmed duplicate is excluded by beneficiary status;
do not exclude the original matched household merely because it appears in a confirmed pair.

The later duplicate-detection migration also adds generated beneficiary columns
`name_key`, `name_skeleton`, `phone_key` and `area_key`. These database search/matching
helpers are not picker inputs and must not be supplied by clients. The table above
lists the domain fields relevant to this handoff, rather than prescribing a full-table
SELECT or exposing matching internals.

The picker requires `id`, `family_name`, `area`, `status`, and a server-derived
`pendingDuplicateReview` boolean. Derive that boolean from a pending review involving
the household on either side of the pair. `created_at` is optional in the current
`DemoBeneficiary` type; return it for registration-time sorting or omit those sort
options. Neither phone nor QR token is needed by this picker; request a minimal projection.

`DistributionRound` currently consumes only id/name/date/status. Creator and timestamp
are database fields, not current form inputs; obtain creator from the authenticated
session. The frontend's `DistributionRoundPreview` adds **derived** `assigned`,
`completed`, and optional `assignedBeneficiaryIds`; none is a round column.

Authoritative statistics for a round:

- `assigned`: count of its `round_beneficiaries` rows.
- `completed`: count of those assignments with a `pickups` row.
- `pending`: assigned households whose current status is `active` and which have no pickup (AID-179). Inactive and confirmed-duplicate memberships remain historical assignments, but are not pending.

`completed + pending <= assigned`. The difference is retained ineligible, uncollected membership. Completed pickups count regardless of current household status. Pending reviews alone never exclude an active household. Use `public.distribution_round_stats(round_id)` for coordinator-authorized current totals and future reports; never reconstruct pending by subtraction. Creation replays retain their original transaction-time statistics. See [AID-179 semantics and rollout](AID-179-pending-totals.md).

There is no assignment status or pending-pickup column. An API may expose
`pickup_status` or `eligible` as named projections only. Preserve completed pickups
when adding assignments, including if a previously assigned household later becomes
inactive/duplicate. Do not recompute historical totals from currently eligible households.
Avoid join multiplication when counting duplicate reviews and pickups.

For scale, return totals independently of membership pages. The demo's optional
`assignedBeneficiaryIds` array must become per-row assignment information plus
paginated membership reads; omission must never be interpreted as zero assigned.

## Shared operation requirements

Use the verified Supabase session for reads and protected writes. Distribution
management screens and all proposed management operations require coordinator access.
TDD API-02/API-06/API-11 and current RLS also allow volunteers some reads (households,
active rounds and their assignments); that supports other workflows and does not grant
volunteers access to distribution management routes. Current pickups RLS is coordinator
only; volunteer pickup-status access remains a separate R4 decision.

Validate UUIDs, allowlisted sort/filter values, bounded page sizes, and real ISO
calendar dates. Parameterize queries and safely encode PostgREST expressions rather
than concatenating raw search input. Reject unknown write fields. Reauthorize and
revalidate inside the mutation transaction; client checks only improve usability.

Proposed protected-write errors use
`{"success":false,"error":{"code":"ROUND_NOT_ASSIGNABLE","message":"This round no longer accepts assignments."}}`.
Agree exact codes and field-error details before integration. Expected classes are
400 invalid input, 401 unauthenticated, 403 forbidden, 404 missing/inaccessible target,
409 status/assignment/idempotency conflict, 410 expired selection token, and 500
unexpected failure. Reads use PostgREST's native error object (`code`, `message`,
`details`, `hint`); distinguish an empty successful result from a failed request.
Handle network failures too. Show safe actionable text, retain values/selections and
offer retry; do not expose SQL diagnostics. Reauthentication must not silently retry
a write with a newly generated request identity.

## API operations and examples

The UUIDs below are synthetic examples of valid wire values. GETs have no request body.
Authorization and common error handling above apply to every operation.

### List distributions (API-06)

Confirmed method/path: `GET /rest/v1/distribution_rounds`.
Example native PostgREST request:

```http
GET /rest/v1/distribution_rounds?select=id,name,distribution_date,status,created_by,created_at&status=eq.planned&name=ilike.*winter*&order=distribution_date.desc,id.asc&limit=15&offset=0
Prefer: count=exact
Authorization: Bearer <session-access-token>
```

```json
[
  {
    "id": "10000000-0000-4000-8000-000000000001",
    "name": "Winter aid",
    "distribution_date": "2026-12-10",
    "status": "planned",
    "created_by": "30000000-0000-4000-8000-000000000001",
    "created_at": "2026-11-29T10:00:00Z"
  }
]
```

Native response: 200/206 array and `Content-Range` carrying the filtered total when
requested. Accept name search, all/four-status filter, date asc/desc or name asc
sorting, stable ID tie-break, and 15-row pages. Reset page on search/filter/sort.
Out-of-range responses must clamp/refetch rather than imply there are no rounds.
Invalid filters/ranges can return 400/416; session/permission/server failures follow
the shared handling. Success renders rows or the correct empty/search-empty state.
Failure keeps the query and offers retry.

**Proposed read extension:** provide authoritative assigned/completed/pending totals
per visible round, plus unfiltered all/four-status summary counts. They cannot be
calculated from a single filtered page. Agree on an aggregate read view/RPC or protected
read operation (no new table columns). Suggested wire structure for that alternative:
`{rounds:[{...round,stats:{assigned:40,completed:26,pending:14}}],total:31,status_counts:{planned:16,active:5,completed:9,cancelled:1}}`.
This object is not the native API-06 response.

### Create a distribution (API-05; permission conflict unresolved)

TDD method/path: `POST /rest/v1/distribution_rounds`. Its illustrative PostgREST form:

```http
POST /rest/v1/distribution_rounds
Prefer: return=representation
Content-Type: application/json

{"name":"Winter aid","distribution_date":"2026-12-10","created_by":"30000000-0000-4000-8000-000000000001"}
```

Native success would be 201 with `[<stored round as above>]`, defaulting to planned.
**Do not call this with the browser session:** current grants reject direct writes.
The example describes the TDD shape, not a recommended workaround. The protected
replacement must derive `created_by` from the verified caller and accept only name/date
from the form, with planned as the initial status. Its route/envelope need agreement.

Normalize surrounding/repeated whitespace as the current validator does, then require
2-150 characters and a real `YYYY-MM-DD` date (years 0001-9999). Reused names and past
dates are allowed. SQL currently enforces varchar length/NOT NULL, a DATE type, status
check and FKs, but not the frontend's normalized minimum name length or authorization
to write. Enforce these in the agreed protected operation; do not claim existing SQL
already enforces all form rules. Expected errors: 400 validation, 401/403 access,
409 request-key conflict if agreed, 500/database or uncertain network failure.
Success clears the creation draft only after the entire chosen workflow succeeds and
refreshes the list/detail/totals. Failure retains fields and selections.

### Distribution detail and assignment information (API-06/API-11)

```http
GET /rest/v1/distribution_rounds?id=eq.10000000-0000-4000-8000-000000000001&select=id,name,distribution_date,status,created_by,created_at
GET /rest/v1/round_beneficiaries?round_id=eq.10000000-0000-4000-8000-000000000001&select=id,round_id,beneficiary_id,assigned_at,pickups(id,picked_up_at)&order=assigned_at.asc,id.asc&limit=25&offset=0
Prefer: count=exact
```

Round response: array containing one record or `[]` for absent/RLS-hidden records.
Assignment example (embedded pickups use a to-one relation because the FK is unique):

```json
[
  {
    "id": "40000000-0000-4000-8000-000000000001",
    "round_id": "10000000-0000-4000-8000-000000000001",
    "beneficiary_id": "20000000-0000-4000-8000-000000000001",
    "assigned_at": "2026-11-29T10:01:00Z",
    "pickups": null
  }
]
```

Embedded pickup is null before collection, otherwise contains its ID and timestamp.
Validate the round ID; paginate assignments with total count. Agree/test embedded
relation shape against the actual PostgREST schema before wiring the adapter. Retrieve
authoritative totals using the agreed read extension (API-12 has matching count
semantics, but is not implemented here). Never derive whole-round totals from this page.
Success shows statistics and assignment action only for planned/active rounds.
Missing round shows the unavailable state with list navigation. A query failure
shows retry, not an unavailable/empty round. Common errors plus 400/416 apply.

### Query beneficiaries (API-02 plus proposed scalable projection)

Confirmed base read, returning an array of database fields only:

```http
GET /rest/v1/beneficiaries?select=id,family_name,area,status,created_at&status=eq.active&area=eq.Meadow%20District&order=family_name.asc,id.asc&limit=25&offset=0
Prefer: count=exact
```

```json
[
  {
    "id": "20000000-0000-4000-8000-000000000001",
    "family_name": "Example family",
    "area": "Meadow District",
    "status": "active",
    "created_at": "2026-11-29T09:00:00Z"
  }
]
```

This simple request cannot supply all picker requirements. **Propose a protected read
operation/view/RPC**, route to be agreed, accepting the following query model:

```json
{
  "round_id": "10000000-0000-4000-8000-000000000001",
  "search": "example meadow",
  "area": "Meadow District",
  "eligibility": "eligible",
  "status": "active",
  "duplicateReview": "pending",
  "assignment": "unassigned",
  "sort": "name-asc",
  "page": 1,
  "pageSize": 25
}
```

For a new unsaved round omit `round_id`; there are no existing memberships, and the
planned creation context permits eligible active households. The proposed response is:

```json
{
  "items": [
    {
      "id": "20000000-0000-4000-8000-000000000001",
      "family_name": "Example family",
      "area": "Meadow District",
      "status": "active",
      "created_at": "2026-11-29T09:00:00Z",
      "pendingDuplicateReview": true,
      "assignedToRound": false,
      "eligible": true
    }
  ],
  "total": 101,
  "eligibleTotal": 101,
  "page": 1,
  "pageSize": 25
}
```

`assignedToRound`, `eligible`, and `pendingDuplicateReview` are response projections,
not database columns. `total` counts all matching records; `eligibleTotal` counts the
eligible subset across all pages. Validate query enums and round authorization. An
invalid query returns 400; missing target 404; common errors and range errors apply.
Success preserves cross-page selections and renders bounded results or empty state;
failure retains filters/selections and disables bulk actions relying on unknown totals.

Required server semantics mirror `beneficiary-query.ts`:

| Concern              | Requirement                                                                                                                                                                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Search               | Trim/collapse whitespace, case-insensitive tokens, every token matches the combined family name + record ID + area. UUID ID text is the real identifier; no new household-code column. Agree Unicode/collation behavior with the client. |
| Location/status      | Exact area filter, beneficiary status all/active/inactive/duplicate; other filters combine with AND. Return authorized location options independently of one results page.                                                               |
| Eligibility          | all/eligible/ineligible; active, not assigned, and round planned/active. Do not block active households with pending reviews.                                                                                                            |
| Duplicate review     | all/none/pending/confirmed, matching current confirmed-beneficiary-status precedence. Pending review can involve either pair member.                                                                                                     |
| Assignment           | all/assigned/unassigned for the target round. Do not apply another round's memberships.                                                                                                                                                  |
| Sort                 | name asc/desc, area asc/desc (then name), newest/oldest if timestamps supplied; stable ID tie-break.                                                                                                                                     |
| Pagination           | 25/50/100 page size, bounded server limit, total count for the full filtered result; clamp/refetch after shrinking results. Agree offset or cursor translation.                                                                          |
| Selected only/review | Query selected IDs/token on the server with bounded pages; retain selections across ordinary search/filter/page changes.                                                                                                                 |

### Additional assignments (API-08; proposed bulk details)

Confirmed TDD method/path: `POST /functions/v1/manage-round-assignment`.
Proposed request/response for additions only:

```json
{
  "action": "assign",
  "round_id": "10000000-0000-4000-8000-000000000001",
  "beneficiary_ids": ["20000000-0000-4000-8000-000000000001"]
}
```

```json
{
  "success": true,
  "data": {
    "round": {
      "id": "10000000-0000-4000-8000-000000000001",
      "name": "Winter aid",
      "distribution_date": "2026-12-10",
      "status": "planned"
    },
    "added_count": 1,
    "already_assigned_count": 0,
    "rejected_count": 0,
    "assignments": [
      {
        "id": "40000000-0000-4000-8000-000000000001",
        "round_id": "10000000-0000-4000-8000-000000000001",
        "beneficiary_id": "20000000-0000-4000-8000-000000000001",
        "assigned_at": "2026-11-29T10:01:00Z"
      }
    ],
    "stats": { "assigned": 1, "completed": 0, "pending": 1 }
  }
}
```

Propose 200 success with authoritative round, added/already-assigned/rejected outcomes,
actual assignment IDs, and fresh stats. For large batches paginate result identities
and rejection reasons using an agreed result reference; do not return unbounded arrays.
Require exactly one explicit-ID or token selection form, valid UUIDs and agreed batch
limits. Server deduplicates IDs and rechecks round existence/status and every household.
Agree whether ineligible IDs reject the entire transaction (recommended for the reviewed
plan) or produce explicit partial results. Never silently discard failures. Existing
members may be safe no-ops with separately reported outcomes; this also needs agreement.
Errors: 400 malformed/oversized batch, 401/403 access, 404 target, 409 changed eligibility,
round status or incompatible replay, 410 token expiry, 500/network failure.

On success, clear only confirmed selections, show actual additions, and invalidate
round details/list totals, membership pages and eligibility queries. For partial
success retain rejected selections/reasons for correction and refresh before retry.
For failures retain review/form/selection state. Do not simply increment stale counts
or reset selection before an awaited server response.

## Map continuous creation to backend operations

The local reducer currently commits creation and assignments in a single synchronous
update. API-05 followed by API-08 is two separate transactions and cannot provide that
atomicity. Avoid implying a rollback guarantee the TDD overview does not supply.

1. Keep details, selected IDs/token and the review locally until confirmation. Disable
   repeated submission while awaiting the result; validate again on the server.
2. With no selected households, call the agreed protected API-05 replacement once;
   authoritative round stats start at zero, and no API-08 call is needed.
3. With selected households, if using separate operations, create once and retain the
   returned round ID with the unfinished workflow. Then assign to that ID via API-08.
4. If assignment fails after creation, show that the round exists but assignment is
   unfinished. Preserve fields/selections and the created ID. Retry assignments only;
   do not submit API-05 again or silently delete the round. Refresh authoritative state
   because another coordinator may have changed assignments/status. Closing/discarding
   this local draft does not undo an already committed round; the integrated UI must
   explain this before discarding.
5. A timeout may occur after the server commits. Without server idempotency/reconciliation,
   do not automatically retry round creation. Names/dates are not unique, so searching
   them cannot reliably prove which round was created. Resolve the uncertain outcome
   before retrying; an in-memory submission lock does not solve network ambiguity.

**Preferred proposal requiring agreement:** a protected atomic create-with-assignments
operation, e.g. `POST /functions/v1/create-distribution` (new example route, not in TDD
or repository). Accept name/date plus an optional explicit selection or selection token.
Use one database transaction for round insertion and validated assignments. Return
201 with the same authoritative round/assignment/stats outcome structure as above.
An empty selection is valid. A failed assignment rolls back the entire creation under
the recommended all-or-nothing policy; preserve the draft on failure.

Propose an `Idempotency-Key` per creation attempt, bound server-side to verified actor,
canonical payload and stored outcome. Replaying the same key/payload returns the same
round/outcome; reusing a key with different input returns 409. Define retention,
concurrent replay handling, lookup/reconciliation and expiry before implementation.
This needs backend storage/transaction design separately agreed; no idempotency or
draft columns are being added here. Keep the key across a failed/uncertain retry; issue
a new key only for a deliberately new logical creation. AID-214 implements same-tab reload recovery through the existing actor-scoped API-05 replay contract. See [creation recovery](AID-128-creation.md#retry-and-reconciliation) for persistence, authorization, cleanup and current-read reconciliation.

## Cross-page and all-matching selection proposal

Explicit cross-page selection can retain a small set of IDs independent of current
query/page. For large all-matching selection, propose a server-issued opaque snapshot
token bound to actor, canonical filters/sort context, round (or unsaved creation
context), creation time and expiry. Snapshot creation is a new operation requiring an
agreed route, method (proposed POST), auth, limits, error and response contract. Example
input is the query model above excluding page/pageSize/selectedOnly; example output:
`{selection_token:"opaque",matched_count:101,eligible_count:97,expires_at:"2026-11-29T10:15:00Z"}`.

Store membership server-side (or another backend-owned stable snapshot representation)
so the browser need not fetch every record. Sorting does not change membership. Keep
explicit additions/exclusions relative to the snapshot, then submit, for example:

```json
{
  "action": "assign",
  "round_id": "10000000-0000-4000-8000-000000000001",
  "selection": {
    "token": "opaque",
    "include_ids": [],
    "exclude_ids": ["20000000-0000-4000-8000-000000000001"]
  }
}
```

Provide authorized paginated review and count endpoints for that selection. Explicit
additions/exclusions must be UUIDs, deduplicated, bounded, and revalidated; a token never
grants access or bypasses eligibility. Define whether multiple additive bulk selections
are supported (the demo's action is additive); a single replace-only token would lose
previous selections outside the filter. Agree how an unsaved creation token is consumed
by an atomic create or rebound to a newly created round in the two-operation workflow.

Snapshot membership should be fixed at issuance: newly matching households are not
silently added later. Eligibility, permissions, status and existing assignments must
still be checked at confirmation in the transaction. Report drift, conflicts, expired
tokens (proposed 410) and actual accepted totals. Offer refresh/review while retaining
explicit choices. A signed query alone rerun later is a dynamic query, not a fixed
membership snapshot; that alternative requires explicit agreed user semantics.
Define snapshot storage, expiration, cleanup, replay/consumption rules, resource caps
and selection result pagination. Tokens are not durable drafts. None of these
operations currently exists in the frontend or checked-in backend.

## Server business rules and concurrency

- Verify the authenticated coordinator from trusted staff data for every management
  mutation; never trust the client role, creator or eligibility flags. Keep current
  RLS and read-only grants in force until a separately reviewed backend change.
- Enforce valid normalized name/date; only planned/active rounds accept assignments.
  Active beneficiaries with pending reviews remain eligible; inactive/duplicate and
  missing households cannot be newly assigned.
- Preserve `UNIQUE (round_id, beneficiary_id)` and the separate unique pickup FK.
  Use the assignment row's ID for pickup history; never delete/reinsert historical
  assignments or reset a pickup to make a retry succeed.
- Within a transaction, coordinate locks/conditional checks for round status,
  beneficiary eligibility/duplicate decisions and assignments, in a consistent order.
  Uniqueness alone prevents duplicate membership but does not prevent a status change
  race. Concurrent retries/additions must produce one membership and honest outcomes.
  Agree all-or-nothing versus partial batch semantics and idempotency before shipping.
- Assigned/completed counts include all stored assignments/pickups; pending includes only active uncollected memberships. Additions increase assigned/pending
  equally without changing completed. Removal, cancellation/status changes, pickup
  verification and item management are outside this frontend handoff.

## State management migration

`DistributionSessionProvider` currently owns synthetic initial rounds/households,
per-round assignment additions, derived membership/count projections, one unfinished
creation draft (fields and IDs), draft reset revision, and success notices. The reducer
handles local validation/revalidation, duplicate prevention and synchronous commits.
It provides no persistence, server authorization or concurrency protection.

After integration, database-generated IDs, rounds/statuses, beneficiary eligibility,
duplicate-review state, assignments, pickup totals and mutation outcomes become
backend-authoritative. Replace `MOCK_DISTRIBUTIONS`, `MOCK_BENEFICIARIES` and seeded
memberships with authorized paginated read adapters and the agreed stats projection.
Keep synthetic data only in explicit test/demo fixtures; do not silently fall back
to it after an API failure or mix synthetic IDs with real mutations.

Keep form values, creation step/history URLs, filters/sort/page, local selection
intent/token exclusions, validation messages, focus and pending-request state local.
Retain creation fields and selections through server errors. The current independent
assignment callback clears selection synchronously; integration must change that
boundary to await success and retain rejected/error selections. This is future backend
work, not implemented here. Only successful authoritative results consume drafts;
partial two-step creation also retains its created round ID and retry identity.

Replace reducer count increments with returned server totals or invalidate/refetch
list, detail, membership, eligibility and status summaries after success. Do not
derive global counts from pages or optimistically clear pickup history. Revalidate
when returning to review; mutations must still perform their own transactional checks.

The provider wraps coordinator pages in `app/(dashboard)/layout.tsx`, keyed by the
signed-in identity, because its lifetime must outlast individual route pages and
navigation to other modules. Next.js Activity can retain local page controls, while
page eviction can discard them; neither should destroy confirmed session data or a
creation draft. Provider placement is not an authorization boundary: every server
distribution page retains its own coordinator guard. After backend integration,
server/cache data may move to route data loaders or an existing shared query layer;
reconsider a narrower provider only once drafts survive intended cross-module
navigation independently and behavior is regression-tested. No new state library is
required by this contract.

Drafts are **session-only**. Refresh, new tab or sign-out resets them today. Durable
drafts, crash recovery, cross-device continuation and durable request reconciliation
require separately agreed backend contracts. No browser storage or fake persistence
is introduced by AID-111.
