# QR pickup contract (API-10, R4)

**Status:** Revised, decision-ready proposal for AID-178 / S3-11 and AID-171 / S3-08. Documentation only. The decisions below are recommended for team approval; no teammate sign-off, deployed API, migration or new test execution is claimed. Supersedes the original PR #19 proposal if approved. The TDD changes required by this proposal are listed in [qr-pickup-tdd-amendment.md](qr-pickup-tdd-amendment.md).

**Sources:** PRD R4, BR-01/02/03; TDD 2.3, 4.1–4.3, 5.1–5.2 (API-10, API-11), 6 and 8; [PR #19](https://github.com/rawanb8/techtalks-aid-ledger/pull/19); [Rama's PR #17](https://github.com/rawanb8/techtalks-aid-ledger/pull/17) (AID-168–172); [existing backend permissions](permissions.md). API-05/08 and the distribution security work are separate Sprint 3 deliverables.

## Decisions at a glance

| Topic | Revised proposal |
| --- | --- |
| QR content | `aidledger:v1:<qr_token>`; opaque UUID only |
| Authorization | Authenticated volunteer/coordinator with a trusted staff profile; check again in SQL |
| Operator flow | Read-only eligibility check, explicit confirm, authoritative result |
| API-10 | `POST /functions/v1/verify-pickup` with required boolean `confirm` |
| Unknown outcome | Read-only `POST /functions/v1/pickup-status`; never automatically replay a write |
| API-11 | Protected round pickup-status list; no volunteer SELECT grant on raw `pickups` |
| Atomicity | Lock round, household, assignment; preserve existing uniqueness constraint |
| Repeats | 409 `ALREADY_COLLECTED` with authorized timestamp; never a second pickup |
| Privacy | No household data on failed lookup; volunteers have active-round access only; historical reconciliation is coordinator-only |
| Throttling | Shared server-side per-staff limits; return 429 before business operation |

## 1. QR format and scanner behavior

The card encodes `aidledger:v1:` followed by the household's `beneficiaries.qr_token` (random UUID). It contains no name, phone, area or round ID. The scanner validates the prefix and UUID locally and sends only the UUID in JSON. An unrelated QR code or unsupported version is rejected locally. The QR is an identifier, not authentication, authorization or proof of the holder's identity. Staff must check the household against the authorized preview before handing over aid.

The generation and scanning implementations must agree on the exact prefix and canonical UUID representation. AID-168 notes that the existing registration interface displays the token as text and does not yet render a QR image. The future generator must use the agreed format; any existing bare-UUID test fixtures must be updated together. No implicit legacy format is accepted in this proposal. No token in URLs, logs, analytics, local storage, screenshots or error text; keep camera frames local. Synthetic fixtures only in tests.

Use the `Html5Qrcode` client API from `html5-qrcode` 2.3.8 (identified in Rama's AID-169); `qrcode` 1.5.4 is the generation candidate identified there. Recheck the lockfile at implementation. Load the scanner in a Next.js Client Component, use trusted HTTPS, request video only, prefer the rear camera, and offer camera selection where supported. Stop/pause after a valid scan and during check/confirm, ignore repeated callbacks and stale responses after round changes, and stop/clear on cancellation/navigation. Handle denied, busy, missing or unreadable cameras with safe user-initiated recovery; never confirm automatically. Physical device readiness is unverified.

## 2. Authentication and authorization

| Caller | Allowed behavior |
| --- | --- |
| Missing, expired or invalid session | 401 `SIGN_IN_REQUIRED`; no data or write |
| Valid session without an authorized staff profile | 403 `FORBIDDEN`; no data or write |
| Volunteer | Check/confirm assigned households in an active round; active-round status list and reconciliation only |
| Coordinator | Same pickup checks and active-round write restrictions; authorized historical status and list reads for any existing round |

The Edge Function verifies the Supabase access token using the trusted auth service, obtains the caller ID from the verified session, and uses service credentials only on the server. The SQL function verifies that the caller's trusted profile role is `volunteer` or `coordinator`. Reject unknown roles and never accept `verified_by`, `picked_up_at`, staff role or household identity from the request body. `confirm` controls operation mode, not permission. The browser cannot call the privileged SQL functions or write to `pickups`. Keep the service-role credential out of client code and logs.

## 3. API-10 — request and response contract

`POST /functions/v1/verify-pickup`

Headers: `Authorization: Bearer <staff-session>`, `Content-Type: application/json`. Return JSON and `Cache-Control: no-store` on all outcomes. CORS must use the application's approved origins and existing authenticated Edge Function conventions. Unsupported methods return 405; malformed JSON, non-object bodies, unknown fields, invalid UUIDs and missing/non-boolean `confirm` return 400. No automatic default for `confirm`.

```json
{
  "qr_token": "20000000-0000-4000-8000-000000000001",
  "round_id": "10000000-0000-4000-8000-000000000001",
  "confirm": false
}
```

- `confirm: false`: **check**. Validate all eligibility conditions, return authorized minimal display fields, and do not create a pickup. A preview is advisory and may become stale.
- `confirm: true`: **confirm**. Send only after the operator explicitly confirms the selected household and round. Revalidate everything atomically and record one pickup. No client-side preview state bypasses server checks.

### Success — check (200)

```json
{
  "success": true,
  "data": {
    "status": "eligible",
    "round_id": "10000000-0000-4000-8000-000000000001",
    "household": {
      "family_name": "Cedar Example household",
      "area": "North district"
    }
  }
}
```

### Success — confirm (201)

```json
{
  "success": true,
  "data": {
    "status": "completed",
    "pickup_id": "50000000-0000-4000-8000-000000000001",
    "picked_up_at": "2026-12-10T09:35:00Z"
  }
}
```

The timestamp is a server-generated ISO 8601 instant. Retain the family name from the matching preview for UI context; do not include it again in the receipt. Clear preview data on round/session change. All examples are synthetic.

### Error envelope (all endpoints in this document)

```json
{
  "success": false,
  "error": {
    "code": "ALREADY_COLLECTED",
    "message": "Aid already collected for this round.",
    "details": { "picked_up_at": "2026-12-10T09:35:00Z" }
  }
}
```

`details` is required for an authorized `ALREADY_COLLECTED` response only, and omitted for every other error. Both the normal duplicate and insert-conflict fallback must use this exact shape. No `verified_by`, `verified_by_caller`, raw SQLSTATE, household name, token, stack trace or internal diagnostic in an error. Clients branch on `error.code`, not human-readable `message`. Unknown/unexpected errors are safe generic failures. UI success requires the correct HTTP status and validated envelope; a camera detection or HTTP transport success alone is not a recorded pickup.

### Canonical TypeScript contract (reference; not implementation)

```ts
export type UUID = string; // runtime validation required
export type ISOInstant = string; // runtime validation required
export type VerifyPickupRequest = {
  qr_token: UUID;
  round_id: UUID;
  confirm: boolean;
};
export type PickupStatusRequest = Omit<VerifyPickupRequest, 'confirm'>;
export type Eligible = {
  status: 'eligible'; round_id: UUID;
  household: { family_name: string; area: string };
};
export type Completed = {
  status: 'completed'; pickup_id: UUID; picked_up_at: ISOInstant;
};
export type Pending = { status: 'pending' };
export type StoredPickup = { status: 'completed'; picked_up_at: ISOInstant };
export type ErrorCode =
  | 'INVALID_INPUT' | 'SIGN_IN_REQUIRED' | 'FORBIDDEN' | 'NOT_FOUND'
  | 'ROUND_INACTIVE' | 'NOT_ASSIGNED' | 'INELIGIBLE'
  | 'ALREADY_COLLECTED' | 'STATUS_UNAVAILABLE' | 'RATE_LIMITED'
  | 'METHOD_NOT_ALLOWED' | 'REQUEST_FAILED' | 'SERVICE_UNAVAILABLE';
export type ApiSuccess<T> = { success: true; data: T };
export type ApiError = { success: false; error:
  | { code: 'ALREADY_COLLECTED'; message: string;
      details: { picked_up_at: ISOInstant } }
  | { code: Exclude<ErrorCode, 'ALREADY_COLLECTED'>; message: string;
      details?: never }
};
export type VerifyPickupResponse = ApiSuccess<Eligible | Completed> | ApiError;
export type PickupStatusResponse = ApiSuccess<Pending | StoredPickup> | ApiError;
export type RoundPickupStatusItem = {
  assignment_id: UUID;
} & ({ status: 'pending'; picked_up_at: null }
  | { status: 'completed'; picked_up_at: ISOInstant });
export type RoundPickupStatusPage = {
  round_id: UUID; items: RoundPickupStatusItem[]; next_cursor: UUID | null;
};
export type RoundPickupStatusResponse = ApiSuccess<RoundPickupStatusPage> | ApiError;
```

## 4. Checks and outcomes

Authenticate and authorize before querying operational data; validate request shape and apply shared rate limiting before the business operation. In the trusted SQL operation, resolve the round, enforce the active-round scope before resolving a household, find the matching token and assignment, check existing pickup, then check current household eligibility. Confirmations acquire locks as specified below. Failures create no pickup. Operational rate-limit counters may still be updated in a separate transaction.

| HTTP | `error.code` / success status | Meaning and safe user-facing message |
| --- | --- | --- |
| 200 | `eligible` | Authorized eligible household; show name, area and explicit Confirm button |
| 201 | `completed` | New pickup committed; show confirmation and stored time |
| 400 | `INVALID_INPUT` | Invalid/missing input. “Scan a valid AidLedger code and select an active round.” |
| 401 | `SIGN_IN_REQUIRED` | Missing/invalid session. “Sign in again to continue.” |
| 403 | `FORBIDDEN` | Caller lacks authorized staff role. “Your account cannot verify this pickup.” |
| 404 | `NOT_FOUND` | Round or QR not recognized, or volunteer lacks an authorized active-round assignment. “Code or round unavailable. Check the selected round and scan again.” |
| 409 | `ROUND_INACTIVE` | Coordinator attempts verification in a non-active round. “Select an active round.” |
| 409 | `NOT_ASSIGNED` | Coordinator only: recognized household not assigned to the active round. “Household is not assigned to this round.” No identity fields. |
| 409 | `ALREADY_COLLECTED` | Existing pickup for an authorized active-round assignment. “Aid already collected for this round.” Include stored time only. |
| 409 | `INELIGIBLE` | Assigned household is inactive or a confirmed duplicate. “Household is not eligible for this pickup. Ask a coordinator.” No raw status or other identity fields. |
| 429 | `RATE_LIMITED` | Throttled before the operation. “Too many requests. Try again shortly.” Include `Retry-After` in seconds. |
| 405 | `METHOD_NOT_ALLOWED` | Unsupported HTTP method; no operation performed. |
| 500 | `REQUEST_FAILED` | Unexpected error. “Unable to complete the request. Check pickup status before trying again.” |
| 503 | `SERVICE_UNAVAILABLE` | Required service unavailable. “Service unavailable. Check pickup status before trying again.” |

`ALREADY_COLLECTED` takes precedence over a later household-status change for an authorized active-round assignment. A closed round is not a valid verification target; use the separate reconciliation operation for history. For volunteers, unknown tokens, unassigned households and inaccessible rounds all return the same `NOT_FOUND` envelope, without identifying whether a household exists. Coordinators retain the generic `NOT_ASSIGNED` conflict for a recognized household in an active round, because their existing role permits broader beneficiary access. Neither outcome includes household identity fields. This does not address unrelated existing beneficiary SELECT access or timing side channels.

SQL internal outcomes are translated by one Edge Function mapper into the external envelope above; SQL `result`/exceptions must never be passed directly to clients. Map the existing trusted SQLSTATE conventions (`AL400`, `AL403`, `AL404`, `AL409`) and known internal outcomes to the fixed codes; unexpected exceptions become 500. The Edge Function separately handles 401, 405, 429 and service availability. Never infer success from a missing database response.

## 5. Atomic confirmation and concurrency

Use the existing `UNIQUE (round_id, beneficiary_id)` on `round_beneficiaries` and `UNIQUE (round_beneficiary_id)` on `pickups`. No separate mutable pickup-status column.

1. Recheck the trusted staff role. Lock the selected round `FOR SHARE`; verify it is active and visible to the caller.
2. Resolve the token and lock the household `FOR SHARE`; lock the matching assignment `FOR UPDATE`.
3. If a pickup exists, return its authorized timestamp as `ALREADY_COLLECTED`, even if the household was later made inactive or duplicate. Otherwise require household status `active`.
4. Check mode returns `eligible` without inserting a pickup or modifying domain records; only separate rate-limit accounting may write its counter. Confirm mode inserts a pickup using the trusted caller and database timestamp, with `ON CONFLICT (round_beneficiary_id) DO NOTHING`.
5. If the insert conflicts, re-read the existing pickup and return exactly the same `ALREADY_COLLECTED` fields as the normal duplicate path. If a row unexpectedly cannot be recovered, raise a generic failure instead of inventing a receipt.
6. Return 201 only after the database transaction has committed successfully. The sketch assumes PostgreSQL READ COMMITTED isolation (the normal RPC default); if a serialization/deadlock/timeout error occurs, fail safely and reconcile rather than automatically replaying a confirmation.

The confirmation lock order is **round → household → assignment**. The distribution assignment/removal, round lifecycle and beneficiary status/review operations must use a compatible locking strategy and respect existing pickup history. Validate this integration with AID-118/API-05/08 and the distribution-security work before R4 implementation. A removal or state transition must not race through a successful confirmation; the winning transaction determines eligibility. Two competing confirmations can yield at most one committed pickup. The unique constraint remains the final protection even if another trusted write path exists. No application operation edits or deletes successful pickups.

## 6. Lost responses, retries and historical reconciliation

A duplicate response means the household already has a pickup in this round; it does **not** prove that the current request, or even the current volunteer's latest action, recorded it. No idempotency receipt table/request ID is added in this MVP proposal. Do not label a prior pickup as success for a new attempt.

A check request is read-only and can be retried after reconnection. A confirmation request with a timeout, lost response, unexpected 500/503 or uncertain transport result enters **outcome unknown**. Disable confirmation and don't automatically replay it. Keep the selected round/token in transient memory only while reconciling. Do not hand out a second package or infer failure from a timeout. Use the protected read-only operation below; if still uncertain, contact the coordinator before resuming physical distribution.

### Read-only outcome lookup

`POST /functions/v1/pickup-status` (API-10 companion; no pickup/domain write)

Same authentication and no-store rules. Body:

```json
{
  "qr_token": "20000000-0000-4000-8000-000000000001",
  "round_id": "10000000-0000-4000-8000-000000000001"
}
```

For an authorized active-round assignment, return HTTP 200 with one of:

```json
{"success":true,"data":{"status":"completed","picked_up_at":"2026-12-10T09:35:00Z"}}
```

```json
{"success":true,"data":{"status":"pending"}}
```

A coordinator may perform the same lookup for any existing round/assignment, including a closed round. A volunteer has active-round access only; return identical 404 `STATUS_UNAVAILABLE`: “Pickup status unavailable. Ask a coordinator.” for any non-active round before resolving the token or household. The coordinator can use the same protected read-only lookup to reconcile a lost confirmation response after the round closes, regardless of which staff member verified the pickup. This preserves the existing role boundary and does not grant volunteers historical access. Return only status and time, never family data, assignment ID or verifier identity. No new historical permission exception is introduced.

For any unresolved volunteer lookup (missing round/token/assignment or unauthorized history), return identical 404 `STATUS_UNAVAILABLE`; for an unresolved coordinator lookup, return generic 404 `NOT_FOUND`. A pending status means no pickup was visible at the time of the lookup, not necessarily that the household is currently eligible or that an earlier request cannot still arrive. Serialize the lookup against an in-progress confirmation with a shared assignment lock; delayed requests may still execute afterward. Never assume that pending proves the original request failed. Require a fresh eligibility check and an explicit new confirmation only when the operator/coordinator has established that a retry is appropriate; uniqueness and revalidation still apply. If completed, show “Pickup already recorded” with time, do not confirm again, and refresh assignment status. If unavailable or the network remains unreliable, retain an unknown state and escalate; do not queue offline writes.

## 7. Privacy, error handling and rate limiting

- Preview includes family name and area only after confirming a valid active-round assignment and current eligibility. No phone, QR token, unrelated household data or verifier identity in responses. No name/area on unassigned or other failure outcomes. No household attributes in reconciliation or raw logs.
- Verify the role and round scope on every operation, including reads. The current baseline allows volunteers broad beneficiary reads (`permissions.md`); this proposal does not claim to repair that existing policy. Its endpoint responses are narrower. Broader permission review remains a separate security/privacy decision.
- Use fixed error messages; log only non-sensitive request identifiers, timestamps, operation names and sanitized outcome classes. Do not log tokens, names, phone numbers, session tokens, entire request bodies, camera frames, or internal identifiers that are not needed for debugging. No client-facing stack traces. Disable caching of protected data.
- Authentication and random UUIDs do not replace throttling. During implementation use a protected database-backed atomic limiter, shared across Edge instances and scoped to the authenticated staff ID. Initial **proposed, not measured** limits per fixed UTC minute: 60 combined check/confirm/status calls, including at most 20 confirm calls, and 30 list calls per staff. These limits are configurable; fixed windows allow a burst at the minute boundary, so tune using actual device/NGO testing and add tighter controls if justified. Prevent uncontrolled scanner callbacks and apply existing platform-level unauthenticated abuse controls where available.
- A single bounded counter row per staff member holds the current UTC minute and counters. A trusted service-role-only operation atomically locks/upserts the row, resets counters when the minute changes, and admits or rejects each request; count admitted attempts even when the subsequent business operation fails. Persist the limiter decision in its own transaction before calling the business RPC. Do not store QR tokens, household fields or request bodies in this counter. The design does not require a background worker or a separate service. Review the migration and grant model in the future R4 sprint; this documentation PR does not create the table.
- A throttled request gets 429 and `Retry-After` (whole seconds until the next window) before the business operation starts. If the limiter cannot enforce the agreed limit, return 503 without starting the operation. Do not automatically replay a confirmation after 429/503. Test limits across Edge instances, counter resets and safe errors.

## 8. Database permissions and API-11 read model

The existing permission model uses authenticated browser SELECT with RLS and protected server writes. `pickups` currently has coordinator-only read policy; volunteers cannot SELECT its rows. Preserve that rule rather than broadening its RLS policy. PostgreSQL RLS restricts rows, not columns; granting volunteer SELECT for active-round rows would expose `verified_by` if table-level SELECT remains granted. Do not add that policy.

Provide a protected projection through a new read-only Edge Function for API-11 pickup status, backed by a trusted SQL query. Keep authorized existing `/rest/v1/round_beneficiaries` reads for assignment data; combine using `assignment_id`. Coordinators retain their existing authorized pickup reads for audit/reporting, including verifier identity. Both roles get the same minimal projection through the new endpoint.

`GET /functions/v1/round-pickup-status?round_id=<uuid>&limit=50&after=<uuid>`

- `round_id` required UUID; `limit` optional integer 1–100, default 50; `after` optional UUID cursor from the previous page. Reject malformed values with 400. No QR tokens in URLs.
- Volunteers: active rounds only. Coordinators: any existing round. Missing or unauthorized round: identical 404 `NOT_FOUND`. Staff role required; no guests/no-profile access.
- Join `round_beneficiaries` to `pickups` via the unique assignment reference; scope to selected round before projecting. Order by assignment UUID ascending, filter `id > after` if provided, fetch `limit + 1`, and return the last emitted ID as `next_cursor` only if more rows exist. Empty list is 200; `next_cursor: null` at end. Pagination reflects current records, not a cross-page snapshot. Recheck authorization each page. Counts are authoritative backend facts, never calculated from a partial page.

```json
{
  "success": true,
  "data": {
    "round_id": "10000000-0000-4000-8000-000000000001",
    "items": [
      {"assignment_id":"30000000-0000-4000-8000-000000000001","status":"completed","picked_up_at":"2026-12-10T09:35:00Z"},
      {"assignment_id":"30000000-0000-4000-8000-000000000002","status":"pending","picked_up_at":null}
    ],
    "next_cursor": null
  }
}
```

No verifier identity, caller-matching flag, family details, QR token or pickup ID in the projection. Keep browser INSERT/UPDATE/DELETE on `pickups` revoked; no browser execution of privileged routines. The reconciliation endpoint is a separate narrow projection; historical reconciliation remains coordinator-only. The future migration must explicitly revoke execute from `PUBLIC`, `anon` and `authenticated` and grant only `service_role` for each privileged function. Use `SECURITY DEFINER SET search_path = ''`, schema-qualified references, trusted actor validation and a minimally privileged trusted owner. Do not add broad browser grants to make frontend work easier.

## 9. Resolution of the seven design decisions

These are recommended resolutions based on both proposals, not a record of teammate agreement.

| # | Decision | Recommended resolution / owner to acknowledge |
| --- | --- | --- |
| 1 | One vs two steps | Two steps on API-10; required `confirm` boolean and no implicit write. Rama + Yasmine agree UI and contract. |
| 2 | QR encoding | Versioned prefix `aidledger:v1:<uuid>`; Aya acknowledges generator/registration integration, Rama scanner and fixtures, Yasmine validation. |
| 3 | Manual entry | No manual token/name entry or offline pickup queue in MVP. Camera failures require another approved device or coordinator escalation; no claim that token possession proves identity. |
| 4 | Round selection | Fetch authorized active rounds via API-06. Zero: empty state, no scan; one: auto-select and show name; multiple: explicit selection. Reset scanner/preview when round changes or closes. |
| 5 | Scanner library/devices | Adopt Rama's existing `html5-qrcode` 2.3.8 candidate, subject to actual HTTPS device tests; client-only low-level API. No device compatibility claim yet. |
| 6 | Lost/stolen cards | Token rotation/reissue is outside MVP. Escalate to coordinator; no unapproved manual redemption. Document future rotation without deleting historical pickups. |
| 7 | Volunteer data | Active-round list and recovery only through protected projection. Status/time and assignment ID (list only); no verifier identity. Historical reconciliation is coordinator-only. |

**Required acknowledgments before merge/implementation:** Rama (scanner/UI and typed contract), Yasmine (SQL, permissions, outcomes and throttling), Aya (QR generation format), team leader (TDD change and privacy scope). Confirm that the approved PRD/TDD versions are the ones in use; the provided TDD is v1.0 and the proposal references PRD v1.1. Update AID-171/AID-178 evidence and link the approved contract in both PRs. Do not mark the stories Done merely because this revised document exists.

## 10. Implementation and acceptance tests (future R4 sprint)

Use a disposable Supabase environment with synthetic accounts/data only. The original PR #19 reports a PostgreSQL 16 reference-sketch experiment in which eight checks and two simultaneous confirmations were exercised, with one recorded pickup. The eight illustrative JSON blocks were parsed successfully and the reference TypeScript declarations passed a strict `tsc --noEmit` check. The revised SQL, HTTP operations, permission policies, device behavior and deployment have **not** been executed or verified; original experiment results do not certify the revision.

| Area | Required cases / pass condition |
| --- | --- |
| Input and authentication | Invalid JSON/UUID/boolean, unknown fields, missing `confirm`, invalid method, guest, expired token, no-profile and unauthorized role rejected; no pickup |
| Preview | Valid volunteer/coordinator check returns only allowed fields; check never inserts a pickup; repeated scanner callbacks do not write |
| Eligibility | Unknown token/round, non-active round, unassigned household, inactive/duplicate household rejected with exact status/code and no personal fields; volunteer unassigned and unknown results identical; existing active-round pickup wins over later household-status change |
| Confirmation | Eligible assignment creates one pickup with session caller and database time, 201 exact envelope; another round can have its own pickup |
| Duplicate and race | Normal repeat and forced conflict fallback return identical error shape and authorized timestamp; two sessions confirming same assignment yield one 201 and one 409, exactly one row |
| Concurrent mutation | Confirm vs completion/cancellation, household deactivation/duplicate review, assignment removal; no invalid pickup or lost history, no unresolved deadlock; verify compatible lock order with distribution operations |
| Retry/recovery | Lost 201, prior pickup by same staff, pickup by another staff, delayed request, pending status, closed round, unavailable network; no automatic replay, no false current-request success, no second distribution |
| Historical permissions | Any volunteer lookup after closure denied identically to absent history, regardless of verifier; coordinator authorized historical lookup; no historical list exposure to volunteers |
| API-11 | Active volunteer list, coordinator historical list, missing/unauthorized round, empty/multiple pages, invalid cursor/limit; status/time correct, no verifier/token/phone; raw volunteer pickup SELECT returns no rows or denied |
| SQL grants | Guest and authenticated roles cannot execute privileged RPCs or insert/update/delete pickups; service role calls still require valid authorized actor |
| Failure/throttle | Exact 400/401/403/404/405/409/429/500/503 envelopes; Retry-After; shared limits across instances, counter rollover and business-failure accounting; no pickup write when throttled or limiter unavailable; sanitized logs and no-store |
| Browser/device | Explicit confirm; zero/one/multiple active rounds; round changed after preview; stale callbacks; actual Android Chrome/iOS Safari/desktop HTTPS, permissions denied/revoked, busy/no camera, low light and damaged print, navigation cleanup, keyboard/screen reader |
| End-to-end | PRD R4/TDD T-04/T-05; R5 regression 10 assigned, 6 completed, 4 pending; repeated/invalid attempts leave counts unchanged |

Use pgTAP for SQL constraints, permissions and functional outcomes; separate two-connection scripts for concurrent confirmation and mutation tests. Use Edge Function integration tests for HTTP envelopes, auth and limiter; Vitest for typed client validation, Playwright for browser flow; manually verify physical devices. Link exact tested commit, environment and redacted evidence. Do not equate static review or fixture tests with live deployment.

## Appendix A — reference SQL sketch (not a migration)

This is a revised, unexecuted reference design. It assumes the existing table/column names, UUID uniqueness and `private.staff_role_of(uuid)` helper from the permissions design. The internal `result` strings below are not public response codes. Production migrations must be reviewed and tested in a disposable environment, including transaction semantics, exact function ownership and grants. Run all grants and definitions in one migration transaction so a privileged function is never exposed with default EXECUTE permissions.

```sql
BEGIN;

CREATE OR REPLACE FUNCTION public.verify_pickup(
    p_qr_token uuid, p_round_id uuid, p_verifier uuid, p_confirm boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_role text;
    v_household public.beneficiaries%ROWTYPE;
    v_round public.distribution_rounds%ROWTYPE;
    v_assignment uuid;
    v_pickup public.pickups%ROWTYPE;
BEGIN
    v_role := private.staff_role_of(p_verifier)::text;
    IF p_verifier IS NULL OR v_role IS NULL
       OR v_role NOT IN ('volunteer', 'coordinator') THEN
        RAISE EXCEPTION 'forbidden' USING ERRCODE = 'AL403';
    END IF;
    IF p_qr_token IS NULL OR p_round_id IS NULL OR p_confirm IS NULL THEN
        RAISE EXCEPTION 'invalid_input' USING ERRCODE = 'AL400';
    END IF;

    SELECT * INTO v_round FROM public.distribution_rounds
    WHERE id = p_round_id FOR SHARE;
    IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
    IF v_round.status <> 'active' THEN
        IF v_role = 'volunteer' THEN
            RETURN jsonb_build_object('result', 'not_found');
        END IF;
        RETURN jsonb_build_object('result', 'round_inactive');
    END IF;

    SELECT * INTO v_household FROM public.beneficiaries
    WHERE qr_token = p_qr_token FOR SHARE;
    IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;

    SELECT id INTO v_assignment FROM public.round_beneficiaries
    WHERE round_id = p_round_id AND beneficiary_id = v_household.id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('result', CASE WHEN v_role = 'volunteer'
            THEN 'not_found' ELSE 'not_assigned' END);
    END IF;

    SELECT * INTO v_pickup FROM public.pickups
    WHERE round_beneficiary_id = v_assignment;
    IF FOUND THEN
        RETURN jsonb_build_object('result', 'already_collected',
            'picked_up_at', v_pickup.picked_up_at);
    END IF;
    IF v_household.status <> 'active' THEN
        RETURN jsonb_build_object('result', 'ineligible');
    END IF;
    IF NOT p_confirm THEN
        RETURN jsonb_build_object('result', 'eligible', 'round_id', p_round_id,
            'household', jsonb_build_object('family_name', v_household.family_name,
                'area', v_household.area));
    END IF;

    INSERT INTO public.pickups (round_beneficiary_id, verified_by)
    VALUES (v_assignment, p_verifier)
    ON CONFLICT (round_beneficiary_id) DO NOTHING
    RETURNING * INTO v_pickup;
    IF NOT FOUND THEN
        SELECT * INTO v_pickup FROM public.pickups
        WHERE round_beneficiary_id = v_assignment;
        IF NOT FOUND THEN RAISE EXCEPTION 'pickup conflict could not be reconciled'; END IF;
        RETURN jsonb_build_object('result', 'already_collected',
            'picked_up_at', v_pickup.picked_up_at);
    END IF;
    RETURN jsonb_build_object('result', 'completed', 'pickup_id', v_pickup.id,
        'picked_up_at', v_pickup.picked_up_at);
END $$;

REVOKE ALL ON FUNCTION public.verify_pickup(uuid, uuid, uuid, boolean)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_pickup(uuid, uuid, uuid, boolean)
    TO service_role;

-- Read-only domain operation with row locks to reconcile an in-flight transaction. This does
-- not use a READ ONLY transaction because SELECT FOR SHARE requires locks.
-- Historical reconciliation is coordinator-only.
CREATE OR REPLACE FUNCTION public.read_pickup_status(
    p_qr_token uuid, p_round_id uuid, p_actor uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_role text;
    v_round public.distribution_rounds%ROWTYPE;
    v_household_id uuid;
    v_assignment uuid;
    v_pickup public.pickups%ROWTYPE;
BEGIN
    v_role := private.staff_role_of(p_actor)::text;
    IF p_actor IS NULL OR v_role IS NULL
       OR v_role NOT IN ('volunteer', 'coordinator') THEN
        RAISE EXCEPTION 'forbidden' USING ERRCODE = 'AL403';
    END IF;
    IF p_qr_token IS NULL OR p_round_id IS NULL THEN
        RAISE EXCEPTION 'invalid_input' USING ERRCODE = 'AL400';
    END IF;
    SELECT * INTO v_round FROM public.distribution_rounds
    WHERE id = p_round_id FOR SHARE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('result', CASE WHEN v_role = 'volunteer'
            THEN 'status_unavailable' ELSE 'not_found' END);
    END IF;
    IF v_role = 'volunteer' AND v_round.status <> 'active' THEN
        RETURN jsonb_build_object('result', 'status_unavailable');
    END IF;
    SELECT id INTO v_household_id FROM public.beneficiaries
    WHERE qr_token = p_qr_token FOR SHARE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('result', CASE WHEN v_role = 'volunteer'
            THEN 'status_unavailable' ELSE 'not_found' END);
    END IF;
    SELECT id INTO v_assignment FROM public.round_beneficiaries
    WHERE round_id = p_round_id AND beneficiary_id = v_household_id FOR SHARE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('result', CASE WHEN v_role = 'volunteer'
            THEN 'status_unavailable' ELSE 'not_found' END);
    END IF;
    SELECT * INTO v_pickup FROM public.pickups
    WHERE round_beneficiary_id = v_assignment;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('result', 'pending');
    END IF;
    RETURN jsonb_build_object('result', 'completed',
        'picked_up_at', v_pickup.picked_up_at);
END $$;

REVOKE ALL ON FUNCTION public.read_pickup_status(uuid, uuid, uuid)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_pickup_status(uuid, uuid, uuid)
    TO service_role;

COMMIT;
```

To avoid a missing-round existence oracle on reconciliation, the Edge mapper must return `STATUS_UNAVAILABLE` for all unresolved volunteer reconciliation lookups (including internal `not_found` and `status_unavailable` results); return `NOT_FOUND` for coordinator unresolved lookups. This applies equally to active-round missing assignments. In the public contract, `STATUS_UNAVAILABLE` is HTTP 404. An authorized active-round pending/completed result remains 200. The role is obtained from trusted context, not the browser. The public response contains no `result` field.

The historical coordinator-only rule is enforced before resolving the token for a volunteer in a non-active round. Do not add a volunteer exception without a separately reviewed TDD change.

API-11 list implementation: verify staff role; lock or consistently read the round within the same transaction used for the query; return generic not-found to unauthorized volunteers; join scoped assignments to pickups; project assignment ID, derived status and timestamp only; use the pagination contract in section 8. Keep any SQL function service-role-only. Do not expose `SELECT p.*` or create a view that accidentally bypasses RLS.

## Appendix B — source and handoff

- Yasmine: [PR #19](https://github.com/rawanb8/techtalks-aid-ledger/pull/19), original reference sketch and proposed decisions.
- Rama: [PR #17](https://github.com/rawanb8/techtalks-aid-ledger/pull/17), especially `AID-169-scanner-feasibility.md`, `AID-171-qr-api-contract.md` and `AID-172-qr-sprint-handoff.md`.
- Existing permissions: [docs/permissions.md](permissions.md), AID-72 and migration `20261128000100_backend_permissions.sql`.
- Test environment: [PR #18](https://github.com/rawanb8/techtalks-aid-ledger/pull/18); verify approved environment access and merge status before running any database tests.
- TDD amendment: [qr-pickup-tdd-amendment.md](qr-pickup-tdd-amendment.md).

Implementation, deployment, device verification and final R4 acceptance remain future work. This revision closes the identified documentation gaps as proposed decisions; review and approval are still required.
