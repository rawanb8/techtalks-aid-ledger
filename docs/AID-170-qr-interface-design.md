# AID-170 | Design scanner and active-round selection interface

The staff-guarded `/verify` route currently presents `ModulePlaceholder`.
The [standalone annotated wireframes](evidence/AID-170/wireframes.html) reuse
AidLedger's semantic color tokens and illustrate scan, review, unknown outcome
and recorded pickup states. Controls are inert, examples are synthetic and the
asset has no camera or network capability.

## State and recovery annotations

| State | Interface and next action |
| --- | --- |
| Active rounds loading / unavailable | Announce loading, keep Start scanner disabled, and offer Refresh rounds when the read fails. Fetch authorized active rounds through API-06. |
| Zero / one / multiple active rounds | With zero, show “No active distribution rounds” and Refresh rounds. Auto-select and label the sole round. With multiple, require a selection before enabling Start scanner. Show the selected round name during scan, check and confirm. |
| Permission requested / scanning | Announce waiting and offer Cancel. Show a square guide, framing instruction and Stop camera. Prefer the rear camera and allow camera selection where supported. |
| Camera denied, busy or missing / unreadable code | Offer site permission help, lighting or framing guidance, Try camera again, or another approved device. Escalate if scanning cannot proceed. MVP has no manual token/name entry, offline pickup or card reissue. |
| Unrecognized QR | Validate the exact `aidledger:v1:` prefix and UUID locally. Reject bare, malformed and unsupported-version codes before sending a request. Once validated, send the UUID as the token field alongside the round and required mode. |
| Checking | Gate repeated detections and pause scanner input. Announce progress. API-10 uses `confirm: false`. A valid 200 eligible response for the current session and round unlocks review. A read-only check can be retried when connected. |
| Eligible assignment | Focus the review heading and show the selected round plus the authorized family name and area. Clear preview on round/session change and ignore stale callbacks. |
| Confirming | Only an explicit Confirm pickup action sends `confirm: true`. Disable repeat confirmation while in flight. Offer Scan again from the eligible preview. |
| Authorized rejection | Show “Aid already collected for this round” with stored time for `ALREADY_COLLECTED`. A volunteer sees the same generic `NOT_FOUND` for unknown or inaccessible verification targets, including unassigned households. Omit household fields on all failures. On closure, refresh rounds and reset the scanner and preview. |
| Throttled | Show the safe rate-limit message and wait the `Retry-After` interval before enabling a deliberate next action. The server returns 429 before the business operation. |
| Confirmation outcome unknown | For timeout, lost or malformed response, unexpected 500/503 or uncertain transport, disable confirmation and offer Check pickup status when online. Keep the original round and token only in memory for the authorized lookup. Keep camera input paused. Avoid a second handover and never replay a confirmation automatically. |
| Reconciliation | Use protected pickup-status. Completed shows “Pickup already recorded” with stored time, then refreshes assignment status. Pending is a snapshot. Retry only if the operator/coordinator has established that it is appropriate, with a fresh eligibility check and explicit new confirmation. For unavailable status or unreliable connectivity, escalate. Volunteer access ends when the round closes. Coordinators can reconcile authorized historical pickups. |
| New pickup recorded | Show “Pickup recorded” only after validating the 201 completed receipt. Use the stored time and retain family name only from the matching authorized preview. Scan next household clears the previous household and keeps the selected round if it is still active. |

Use visible labels, logical focus order, 44px-minimum controls, polite progress
announcements and an alert for failures that require action. Return focus to
the selector or scanner action after a reset and stop/clear the camera on
cancellation or navigation. Follow the [scanner feasibility notes](AID-169-scanner-feasibility.md)
and the [canonical status codes and envelopes](qr-pickup-contract.md#3-api-10--request-and-response-contract).
The protected [API-11 projection](qr-pickup-contract.md#8-database-permissions-and-api-11-read-model)
supplies status/time for the assignment list. Volunteers do not read raw
pickups, verifier identity or historical pickup status.

## Evidence

Playwright rendered the updated local HTML in headless Chrome 158 at
390×844 and 1440×1000. Both widths fit without horizontal overflow. The
paired panels stacked on mobile and used two columns on desktop. All six
illustrated controls were disabled and at least 44px tall. Requests were
limited to the local HTML and stylesheet. Both captures were visually inspected.

- [390px mobile wireframe](evidence/AID-170/wireframe-mobile.png)
- [1440px desktop wireframe](evidence/AID-170/wireframe-desktop.png)

Review the screenshots with the standalone HTML and the state table. Runtime
focus, screen-reader behavior, scanner and API verification belong to the
future implementation.
