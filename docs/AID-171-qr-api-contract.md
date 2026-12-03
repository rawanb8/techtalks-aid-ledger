# AID-171 | Agree QR request/response with Yasmine

Align API-10 and explicit confirmation. Attach this evidence before Done.
**Agreement pending.** No teammate approval was found in the reviewed repository
or the project specifications.

## Documented API-10

`POST /functions/v1/verify-pickup` is the pickup write. It accepts
`qr_token` and `round_id` UUIDs, and uses the Supabase session to identify
a volunteer or coordinator. The server checks assignment eligibility for the
selected active round and records the verifier and time. PRD R4 puts operator
confirmation between scan and the recorded pickup. The TDD describes one
write endpoint and specifies no separate read-only preview.
[PRD R4](https://drive.google.com/open?id=13SIh461mhE1AHKHxK-8pHVjm0IhF2i9i)
[TDD API-10](https://drive.google.com/open?id=1p0gSfMz8F2x2-M1uJ3vW_ndL6HKT27GV)

Synthetic documented confirmation payload after the operator presses
**Confirm pickup**. All examples in this document are illustrative.

```http
POST /functions/v1/verify-pickup
Authorization: Bearer <staff-session>
Content-Type: application/json
```

```json
{
  "qr_token": "20000000-0000-4000-8000-000000000001",
  "round_id": "10000000-0000-4000-8000-000000000001"
}
```

```json
{
  "success": true,
  "data": {
    "pickup_id": "50000000-0000-4000-8000-000000000001",
    "status": "completed",
    "picked_up_at": "2026-12-10T09:35:00Z"
  }
}
```

The documented success status is 201. Verify required fields before showing
success. Response status and the timestamp are independent of any camera event.

## Proposed preview and errors

Keep API-10 for confirmed writes. Discuss a separate protected read-only
preview operation that receives the same body and returns only an eligibility
decision and the minimum authorized display fields. Method/path are to be agreed.
A protected POST is one option to keep the token out of URLs. Another option is
an explicitly versioned read-only mode on the Edge Function route, with a separate
server code path. If no read-only preview is approved, the operator can confirm
the selected round and scan context before the existing write, with household
details withheld until an authorized response. That changes the AID-170 preview
flow and needs agreement.

Proposed preview response, HTTP 200, using synthetic display data.

```json
{
  "success": true,
  "data": {
    "eligibility": "eligible",
    "round_id": "10000000-0000-4000-8000-000000000001",
    "household": { "family_name": "Cedar Example household", "area": "North district" }
  }
}
```

An authorized matched preview can omit the household fields for roles that do
not need them. Keep token, phone, lookup diagnostics, internal assignment IDs
and verifier identity out of preview output. A request-time match is advisory.
An explicit UI action gates the write call. The server still authenticates and
revalidates the role, round, token and assignment. A client-supplied confirmation
flag cannot provide authorization.

| Status | Documented class | Proposed safe outcome and code |
| --- | --- | --- |
| 400 | Invalid or missing fields | `INVALID_INPUT`: “Scan a valid AidLedger code and select an active round.” |
| 401 | Staff session missing | `SIGN_IN_REQUIRED`: “Sign in again to continue.” |
| 403 | Caller denied | `FORBIDDEN`: “Your account cannot verify this pickup.” |
| 404 | Token or round unrecognized | `NOT_FOUND`: “Code or round unavailable. Check the selected round and scan again.” |
| 409 | Duplicate, ineligible household or inactive round | `ALREADY_COLLECTED`, `NOT_ASSIGNED`, `INELIGIBLE`, `ROUND_INACTIVE`. “Pickup was already recorded for this round,” “Household is not assigned to this round,” “Household is not eligible for this pickup,” or “Select an active round.” Specific detail depends on role visibility. |
| 500 | Unexpected failure | `REQUEST_FAILED`: “Pickup could not be confirmed. Check its status before trying again.” |
| Network failure | No authoritative response | Show status unknown. Reconnect and reconcile. No automatic write replay. |

Illustrative proposed envelope for a 409 response.
`{"success":false,"error":{"code":"ALREADY_COLLECTED","message":"Pickup was already recorded for this round."}}`

## Transaction and decisions to review

Check staff identity and authorization, UUID format, token-to-beneficiary
resolution, active round and eligibility for that stored assignment. Future
write code should validate and insert atomically, coordinating the round and
assignment checks with status or membership changes. Use the unique
`(round_id, beneficiary_id)` constraint to find one assignment and the unique
`pickups.round_beneficiary_id` constraint to give at most one concurrent insert
a successful outcome. Map repeats to a safe conflict. Derive `verified_by` and
`picked_up_at` inside the protected operation. Existing pickups RLS allows
coordinator reads only. A role-scoped preview or outcome lookup should maintain
that access design.

Yasmine to confirm the preview route or versioned alternative, authorized
preview/duplicate fields for volunteers, eligibility when an assigned household
later becomes inactive or duplicate, the stable error envelope and what to do
after a lost confirmation response. TDD defines repeats as a conflict. A
request identity that can replay the original authorized receipt is optional
and needs agreement before retries can rely on it. Confirm transaction behavior
when assignment or round status changes after preview.

Verification consisted of comparing PRD R4, TDD API-10 and the checked-in schema
and permissions. No API implementation or live calls were part of this ticket.
Assessment: Pending approval. Recommended Jira status: In Progress.

## Message for Yasmine

> Could you review AID-171? I propose keeping API-10 as the explicit confirmation
> write and agreeing a protected read-only preview for the selected round.
> Please confirm the preview route and volunteer fields, eligibility after a
> household status change, the conflict codes, and how to reconcile a lost
> confirmation response. The proposal is in `docs/AID-171-qr-api-contract.md`.
