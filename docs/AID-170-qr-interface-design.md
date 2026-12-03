# AID-170 | Design scanner and active-round selection interface

Prepare the design only. Attach this evidence before Done.

The staff-guarded `/verify` route currently presents `ModulePlaceholder`.
The [standalone annotated wireframes](evidence/AID-170/wireframes.html) reuse
AidLedger's semantic color tokens and show the scan and pre-confirmation
screens side by side on desktop and stacked on mobile. Controls in the
illustrations are inert. The household, round and date are synthetic. The design
asset has no camera or network capability.

## State and recovery annotations

| State | Interface and next action |
| --- | --- |
| No active rounds | Show “No active distribution rounds” and Refresh rounds. |
| No round selected / scanner inactive | Show a labeled round selector and scanner placeholder. Enable Start scanner only after selecting an active round. |
| Requesting camera permission | Announce waiting and offer Cancel. |
| Camera ready / scanning | Keep the round label visible. Show a square scan guide, a brief framing instruction and Stop camera. |
| Permission denied / camera unavailable | Explain site permissions or camera availability. Offer Try camera again or use another device. |
| Invalid or unreadable QR | Explain what could be read or recognized. Keep the round and allow a deliberate rescan. |
| Checking scanned token | Pause scanner input and announce progress. Discard a response if the selected round changes. |
| Eligible assignment preview | Show the selected round, authorized household name and area, and eligibility. Move focus to the preview heading. |
| Explicit confirmation | Enable Confirm pickup only for a current eligible preview. Keep a secondary Scan again action. Keep the button disabled while sending. |
| Already collected / outside selected round | Show the specific authorized rejection and scan another code. Omit record details the caller cannot view. |
| Round no longer active | Invalidate the preview, refresh rounds and return focus to the selector. |
| Network unavailable / verification failure | Keep the round. For a read-only check, offer retry when online or scan again. |
| Confirmation failure | Show the safe rejection or “Pickup status could not be confirmed.” For uncertain outcomes, require reconciliation before another attempt. |
| Authoritative success / reset | Show “Pickup recorded” only after the required response. Allow Scan next household, which clears the previous household and keeps the current round when still active. |

Use visible labels, a logical tab order, 44px-minimum controls, and polite
announcements for progress. Use an alert for failures that require action.
Return focus to the round or scanner action after a reset. Bind each preview
to both the session and selected round. The preview and confirmation contract
awaits review in [AID-171](AID-171-qr-api-contract.md).

## Evidence

Playwright with desktop Chrome rendered the local file at 390px and 1440px.
At both widths the document fit without horizontal overflow, confirmation was
inert and requests stayed local to the file. The mobile panels stacked and
the desktop panels aligned side by side. Both screenshots were inspected.

- [390px mobile wireframe](evidence/AID-170/wireframe-mobile.png)
- [1440px desktop wireframe](evidence/AID-170/wireframe-desktop.png)

Assessment and recommended Jira status: Ready for design review.
