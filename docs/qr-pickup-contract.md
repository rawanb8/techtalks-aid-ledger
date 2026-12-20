# QR pickup contract (API-10, R4)

**Current implementation note — 20 December 2026.** API-10 verification and its protected pickup-status companion are implemented in the merged AID-186 backend. This document retains their wire contract. Source baseline is main `384f68b20ab5a9f6f2cf3230e89562a5ee4a394b`. Sprint 5 adds durable registration recovery and a coordinator closed-round status screen in a working feature diff. Current focused browser, local SQL and hosted API outcomes are recorded in [Sprint 5 final verification](sprint5-final-verification.md). Physical mobile and final hosted frontend acceptance remain pending. Registration uses the separate [AID-215 contract](AID-215-registration-recovery.md). The [Sprint 5 handoff](sprint5-implementation.md) records current UI, dependencies and evidence boundaries. The original [TDD amendment](qr-pickup-tdd-amendment.md) remains historical design context. Shared PRD/TDD coordination belongs to Rawan.

**Sources:** PRD R4, BR-01/02/03; TDD 2.3, 4.1–4.3, 5.1–5.2 (API-10, API-11), 6 and 8; [PR #19](https://github.com/rawanb8/techtalks-aid-ledger/pull/19); [Rama's PR #17](https://github.com/rawanb8/techtalks-aid-ledger/pull/17) (AID-168–172); [existing backend permissions](permissions.md). API-05/08 and the distribution security work are separate Sprint 3 deliverables.

## Decisions at a glance

| Topic | Current contract |
| --- | --- |
| QR content | `aidledger:v1:<qr_token>`; opaque UUID only |
| Authorization | Authenticated volunteer/coordinator with a trusted staff profile; check again in SQL |
| Operator flow | Read-only eligibility check, explicit confirm, authoritative result |
| API-10 | `POST /functions/v1/verify-pickup` with required boolean `confirm` |
| Unknown outcome | Read-only `POST /functions/v1/pickup-status`; never automatically replay a write |
| API-11 | Existing authorized round membership reads and individual protected status lookup. Additional paginated pickup-status projection deferred under AID-218. Volunteer raw pickup reads remain denied. |
| Atomicity | Lock round, household, assignment; preserve existing uniqueness constraint |
| Repeats | 409 `ALREADY_COLLECTED` with authorized timestamp; never a second pickup |
| Privacy | No household data on failed lookup; volunteers have active-round access only; historical reconciliation is coordinator-only |
| Throttling | Shared server-side per-staff limits; return 429 before business operation |

## 1. QR format and scanner behavior

The card encodes `aidledger:v1:` followed by the household's `beneficiaries.qr_token` (random UUID). It contains no name, phone, area or round ID. The scanner validates the prefix and UUID locally and sends only the UUID in JSON. An unrelated QR code or unsupported version is rejected locally. The QR is an identifier, not authentication, authorization or proof of the holder's identity. Staff must check the household against the authorized preview before handing over aid.

The implemented PickupQrCard generator and PickupCamera scanner use this prefix and canonical UUID representation. Registration and recovered receipts render a local QR image. Bare UUIDs and unsupported prefixes are rejected by the scanner. No token in URLs, logs, analytics, local storage, screenshots or error text; keep camera frames local. Synthetic fixtures only in tests.

The implementation uses the `Html5Qrcode` client API from `html5-qrcode` 2.3.8 and local generation through `qrcode` 1.5.4. Load the scanner in a Next.js Client Component, use trusted HTTPS, request video only, prefer the rear camera, and offer camera selection where supported. Stop/pause after a valid scan and during check/confirm, ignore repeated callbacks and stale responses after round changes, and stop/clear on cancellation/navigation. Handle denied, busy, missing or unreadable cameras with safe user-initiated recovery; never confirm automatically. Physical device readiness is unverified.

## 2. Authentication and authorization

| Caller | Allowed behavior |
| --- | --- |
| Missing, expired or invalid session | 401 `SIGN_IN_REQUIRED`; no data or write |
| Valid session without an authorized staff profile | 403 `FORBIDDEN`; no data or write |
| Volunteer | Check/confirm assigned households in an active round and use individual active-round reconciliation |
| Coordinator | Same pickup checks and active-round write restrictions, plus authorized historical status and existing membership/audit reads |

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

A duplicate response means the household already has a pickup in this round; it does **not** prove that the current request, or even the current volunteer's latest action, recorded it. Pickup confirmation relies on assignment uniqueness and protected reconciliation. Registration uses separate actor-scoped idempotency receipts under AID-215. Do not label a prior pickup as success for a new attempt.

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

The Sprint 5 coordinator entry is Completed/Cancelled round details → Check pickup status, at `/distributions/[roundId]/pickup-status`. It accepts a camera scan or explicitly entered complete `aidledger:v1:<uuid>` code, validates locally and sends only the UUID to this status endpoint. This historical screen exposes status lookup and user-initiated retry. It never calls verify-pickup. Live pickup verification remains camera-only and active-round-only. QR input stays transient.

For any unresolved volunteer lookup (missing round/token/assignment or unauthorized history), return identical 404 `STATUS_UNAVAILABLE`; for an unresolved coordinator lookup, return generic 404 `NOT_FOUND`. A pending status means no pickup was visible at the time of the lookup, not necessarily that the household is currently eligible or that an earlier request cannot still arrive. Serialize the lookup against an in-progress confirmation with a shared assignment lock; delayed requests may still execute afterward. Never assume that pending proves the original request failed. Require a fresh eligibility check and an explicit new confirmation only when the operator/coordinator has established that a retry is appropriate; uniqueness and revalidation still apply. If completed, show “Pickup already recorded” with time, do not confirm again, and refresh assignment status. If unavailable or the network remains unreliable, retain an unknown state and escalate; do not queue offline writes.

## 7. Privacy, error handling and rate limiting

- Preview includes family name and area only after confirming a valid active-round assignment and current eligibility. No phone, QR token, unrelated household data or verifier identity in responses. No name/area on unassigned or other failure outcomes. No household attributes in reconciliation or raw logs.
- Verify the role and round scope on every operation, including reads. The AID-218 synthetic-release decision excludes stored QR/internal normalized fields from ordinary household reads. Existing QR retrieval must be deliberate, coordinator-only and single-household. New-registration QR remains available to both staff roles. Database enforcement and retrieval are AID-226/AID-229 dependencies. See [permissions](permissions.md) and [Sprint 5 handoff](sprint5-implementation.md).
- Use fixed error messages; log only non-sensitive request identifiers, timestamps, operation names and sanitized outcome classes. Do not log tokens, names, phone numbers, session tokens, entire request bodies, camera frames, or internal identifiers that are not needed for debugging. No client-facing stack traces. Disable caching of protected data.
- The implemented service-role-only `consume_pickup_rate_limit` uses a private per-staff fixed UTC-minute counter, shared across Edge instances. The current migration sets 60 combined check/confirm/status requests and at most 20 confirmations per minute. The constants are in `20261213000200_qr_pickup_verification.sql`. A separate 30-list limit belongs to the deferred list design. Counter accounting commits before the business RPC and contains no QR or household fields. HTTP 429 includes `Retry-After`; the UI waits and requires a later operator action. See the [backend release record](AID-186-187-qr-pickup-release.md).
- Missing or failed limiter admission fails closed through the existing sanitized endpoint envelope. Reconcile an uncertain confirmation through status lookup. Physical-device throughput and platform abuse controls still need environment verification.

## 8. Database permissions and API-11 read model

The existing permission model uses authenticated browser SELECT with RLS and protected server writes. `pickups` currently has coordinator-only read policy; volunteers cannot SELECT its rows. Preserve that rule rather than broadening its RLS policy. PostgreSQL RLS restricts rows, not columns; granting volunteer SELECT for active-round rows would expose `verified_by` if table-level SELECT remains granted. Do not add that policy.

AID-218 retains authorized `/rest/v1/round_beneficiaries` membership reads and existing protected individual verification/status reconciliation. Coordinators retain their authorized pickup reads for history and audit. The frontend treats pickup rows hidden by RLS as unavailable. Whole-round reporting comes from the implemented coordinator-only `round-report` API-12 and its canonical [reporting contract](AID-188-reporting-contract.md).

The additional paginated `round-pickup-status` projection is deferred. It is absent from the deployed-function requirements for this scope. This document's earlier proposed list envelope is superseded by that scope decision. No new volunteer raw pickup grant is introduced. The companion status endpoint in section 6 is the current narrow individual projection and enforces coordinator-only history.

Privileged pickup routines revoke execution from `PUBLIC`, `anon` and `authenticated` and grant only `service_role`. The merged migration uses trusted actor checks and protected SQL routines. Ordinary database privacy enforcement and controlled household QR access remain tracked under AID-226/AID-229. Read-model source is `src/features/distributions/distribution-read.ts`.

## 9. Resolution of the seven design decisions

The table records the implemented pickup scope and the historical design trail. Formal approval evidence must be checked separately. Rama's agreement on PR #19 is recorded in [AID-171](AID-171-qr-api-contract.md). Rawan's current selected synthetic-release scope is recorded in AID-218, with formal team review still pending in comment 10133.

| # | Decision | Current behavior and coordination |
| --- | --- | --- |
| 1 | One vs two steps | Implemented API-10 read-only preview followed by explicit confirmation with the required `confirm` boolean and atomic server revalidation. |
| 2 | QR encoding | Generator, scanner and backend use `aidledger:v1:<uuid>`. Local validation strips the prefix and sends only the UUID. |
| 3 | Manual entry | Live pickup uses camera scanning and explicit confirmation. Sprint 5 permits coordinator typed prefixed codes solely for read-only closed-round status reconciliation. Offline confirmation queuing remains excluded. |
| 4 | Round selection | Fetch authorized active rounds via API-06. Zero: empty state, no scan; one: auto-select and show name; multiple: explicit selection. Reset scanner/preview when round changes or closes. |
| 5 | Scanner library/devices | Client-only `html5-qrcode` 2.3.8 scanner is implemented. Physical HTTPS device acceptance is pending. |
| 6 | Lost/stolen cards | Token rotation/reissue is outside MVP. Escalate to coordinator; no unapproved manual redemption. Document future rotation without deleting historical pickups. |
| 7 | Volunteer data | Protected individual check/recovery is active-round-only. Status/time only on recovery. Historical lookup is coordinator-only. Additional list projection is deferred under AID-218. |

Shared PRD/TDD review, NGO real-data privacy decisions and release approval remain separately tracked. Existing backend implementation does not establish final acceptance. The Sprint 5 historical typed-code entry follows Rama's implementation request and should be included in Rawan's shared-document coordination.

## 10. Acceptance cases and evidence boundaries

Use a disposable synthetic environment. Historical backend results are recorded with their original revision in [AID-186/AID-187](AID-186-187-qr-pickup-release.md) and earlier sprint records. They do not establish this Sprint 5 diff's behavior or current hosted parity. Rama will execute the [Sprint 5 manual checklist](sprint5-manual-acceptance.md). The final verification record separates completed automated/local SQL/hosted API checks from outstanding physical-device and final frontend checks.

| Area | Required cases / pass condition |
| --- | --- |
| Input and authentication | Invalid JSON/UUID/boolean, unknown fields, missing `confirm`, invalid method, guest, expired token, no-profile and unauthorized role rejected; no pickup |
| Preview | Valid volunteer/coordinator check returns only allowed fields; check never inserts a pickup; repeated scanner callbacks do not write |
| Eligibility | Unknown token/round, non-active round, unassigned household, inactive/duplicate household rejected with exact status/code and no personal fields; volunteer unassigned and unknown results identical; existing active-round pickup wins over later household-status change |
| Confirmation | Eligible assignment creates one pickup with session caller and database time, 201 exact envelope; another round can have its own pickup |
| Duplicate and race | Normal repeat and forced conflict fallback return identical error shape and authorized timestamp; two sessions confirming same assignment yield one 201 and one 409, exactly one row |
| Concurrent mutation | Confirm vs completion/cancellation and household deactivation/duplicate review; no invalid pickup or lost history; verify compatible lock order with distribution operations. Assignment removal is deferred under AID-218. |
| Retry/recovery | Lost 201, prior pickup by same staff, pickup by another staff, delayed request, pending status, closed round, unavailable network; no automatic replay, no false current-request success, no second distribution |
| Historical permissions | Any volunteer lookup after closure denied identically to absent history, regardless of verifier; coordinator authorized historical lookup; no historical list exposure to volunteers |
| API-11 | Authorized membership reads, coordinator history and protected individual status outcomes. Hidden volunteer pickup rows remain unavailable. Additional paginated status projection is deferred. Raw volunteer pickup SELECT returns no rows or denial. |
| SQL grants | Guest and authenticated roles cannot execute privileged RPCs or insert/update/delete pickups; service role calls still require valid authorized actor |
| Failure/throttle | Exact 400/401/403/404/405/409/429/500/503 envelopes; Retry-After; shared limits across instances, counter rollover and business-failure accounting; no pickup write when throttled or limiter unavailable; sanitized logs and no-store |
| Browser/device | Explicit confirm; zero/one/multiple active rounds; round changed after preview; stale callbacks; actual Android Chrome/iOS Safari/desktop HTTPS, permissions denied/revoked, busy/no camera, low light and damaged print, navigation cleanup, keyboard/screen reader |
| End-to-end | PRD R4/TDD T-04/T-05; R5 regression 10 assigned, 6 completed, 4 pending; repeated/invalid attempts leave counts unchanged |

Use pgTAP for SQL constraints, permissions and functional outcomes; separate two-connection scripts for concurrent confirmation and mutation tests. Use Edge Function integration tests for HTTP envelopes, auth and limiter; Vitest for typed client validation, Playwright for browser flow; manually verify physical devices. Link exact tested commit, environment and redacted evidence. Do not equate static review or fixture tests with live deployment.

## Appendix A — reference SQL sketch (not a migration)

This historical reference sketch supplied the business routines for the merged `20261213000200_qr_pickup_verification.sql` migration. Use the actual migration and backend release record for implementation and revision-specific evidence. The internal `result` strings below are translated into the public response envelope by the Edge mapper. No SQL or transaction verification was executed for this Sprint 5 UI diff.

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
