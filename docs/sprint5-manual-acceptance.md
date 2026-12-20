# Sprint 5 manual acceptance and demo

Prepared for Rama on 20 December 2026. The result column below tracks the original manual demo walkthrough. Current automated, local SQL and hosted API outcomes are in [final verification](sprint5-final-verification.md). Those results cover several scenarios below, with physical/device and recorded-demo acceptance still outstanding.
Rama owns execution, screenshots, the physical device run and the demo recording.
Record the application commit, frontend URL, Supabase project, migration versions,
function versions, browser/device, actor role, observed result and sanitized evidence.
Use fictional households and approved synthetic staff accounts throughout.

## Prerequisites

- Deploy the reviewed frontend revision and matching migrations/functions through
  the team's release process. Registration recovery requires the AID-215 migration
  and the keyed POST/GET handler. See the [canonical recovery contract](AID-215-registration-recovery.md).
- Confirm HTTPS, OAuth callback URLs, trusted staff profiles, public project
  configuration and `ALLOWED_ORIGINS`. Enable `AIDLEDGER_QR_PICKUP_ENABLED=1`
  for the approved pickup environment. Registration storage and Web Locks need
  a current browser with secure-context browser APIs and site storage enabled.
- The earlier `manage-distribution-round` HTTP 404 report is historical. The current Dev function is active and the hosted API run completed a round successfully. Verify the target frontend and project revision before manual acceptance. Keep status changes on the protected API.
- Existing-household QR retrieval depends on AID-226/AID-229. Its directory
  action currently explains unavailability. Complete that acceptance scenario
  after the protected retrieval contract and implementation are integrated.
- Prepare separate synthetic rounds for successful collection, closure,
  ineligible households, R5 10/6/4, and R5 10/0/10. Retain original synthetic
  QR cards privately. Keep readable/scannable codes out of recordings and logs.

## Scenarios

Also verify a fresh page has no recovery warning, successful registration clears its pending marker immediately, and storage failures show a storage message. For a legacy unresolved key with forgotten details, Get recovery help must provide the actor/request references and preserve the key after 404. Cancel interrupted registration must open confirmation, then recover an existing receipt or return a verified cancellation before the form unlocks. Exercise delayed POST and lost cancellation responses using the [cancellation acceptance cases](AID-220-registration-cancellation.md#manual-acceptance-to-perform). These follow-up scenarios are unperformed.

| Scenario | Navigate and act | Expected outcome | Result |
| --- | --- | --- | --- |
| Valid registration | Either staff role → Beneficiaries → Register beneficiary. Enter fictional name/area and optional valid phone, acknowledge consent, preview and confirm once. | One household, saved receipt, original duplicate warnings and locally rendered QR. New POST returns 201. | Not performed |
| Invalid input and consent | Same form. Try empty/one-character name, empty area, invalid phone and unchecked consent. | Validation keeps the user in details. Invalid input cannot advance to submission. The checkbox is a staff attestation under the current contract. | Not performed |
| Lost registration response | Same form. Interrupt the response to a submission that may have reached the server. Navigate away and back, then reload. Reconnect and choose Check registration status. | Recovery warning and original actor/key survive. GET returns the original receipt on 200, with the same household and QR, and no new registration. | Not performed |
| Offline before commit | Interrupt connectivity before submission reaches the server. Reload after restoring connectivity, then Check registration status. | A 404 remains unresolved and preserves the key. The UI offers original-details re-entry. A missing receipt alone never starts a fresh request. | Not performed |
| Safe registration replay | From that recovery warning, choose Re-enter original details, enter the same details and consent, preview and confirm Retry original registration. | The same key and payload are used. 201 creates the previously uncommitted registration, or 200 recovers a committed one. One household and original QR result. | Not performed |
| Changed replay/conflict | Re-enter a different name/area/phone for the unresolved key. Also exercise a valid backend 409 conflict using the approved manual API tooling. | Changed details are blocked locally. A server conflict preserves the original key and requires receipt reconciliation. | Not performed |
| Multiple clicks and tabs | Click submission twice, and open registration in two tabs for the same actor. Attempt overlapping submissions. | An immediate in-memory lock and a browser lock protect submission. Tabs converge on the persisted attempt. Receipt recovery/replay uses the existing key. Stale forms reset when another tab changes the attempt. | Not performed |
| Actor/session change | Leave an unresolved registration, sign out and sign in as a different synthetic staff member. Return as the original actor. | Other actors cannot see/recover the original receipt or use its stored attempt. Original actor can reconcile it. Sign-out clears displayed household/QR data and retains the recovery marker. | Not performed |
| Storage failure | Deny site storage and attempt submission. Restore storage and reopen recovery. | No submission starts before the key can be durably saved. Unavailable/damaged recovery storage produces actionable guidance. Preserve an existing marker. | Not performed |
| Directory and details | Beneficiaries. Search by name and full UUID, filter status and clear filters. | Authorized household cards show ID/name/area/status. Coordinator cards additionally show operational phone and lifecycle actions. Volunteer directory requests omit phone and QR. | Not performed |
| Duplicate detection/review | Register a known synthetic variation, then coordinator → Duplicate reviews. Confirm one pair and dismiss another. Reload. | Warning appears at registration, decisions persist, resolved pairs leave the queue and confirmed household becomes duplicate. Volunteer/guest access is denied. | Not performed |
| QR after leaving receipt | Register a household, leave its receipt and reopen Register household before beginning another registration. Choose View last registration receipt. Then inspect a coordinator directory card. | Own latest saved receipt and original QR recover via the original key. Arbitrary existing-household View QR card remains unavailable until AID-226/AID-229. Once integrated, deliberate single-household coordinator retrieval must work and volunteer/guest retrieval must fail. | Not performed |
| Round creation and assignment | Coordinator → Distributions → New distribution. Create planned round, continue to Assign beneficiaries, select eligible households, review and confirm. Reload details. | One stored round, expected memberships and counts. Return navigation and assignment actions are reachable. | Not performed |
| Aid items and activation | Planned round details → aid-item Add/Edit/Remove actions, then Activate round → Confirm activation. | Planned-only item mutations persist. Authoritative details show Active after activation. Errors and uncertain outcomes require reconciliation. Requires working manage-distribution-round deployment. | Not performed |
| Completion and cancellation | Active round → Complete round → Confirm completion. Separately, planned round → Cancel round → Confirm cancellation. Reload each. | Completed/Cancelled state persists and memberships/pickups remain. Closed details offer Check pickup status and omit Verify pickups/assignment mutations. A hosted 404 is recorded as a deployment blocker. | Not performed |
| Successful and repeated pickup | Enabled QR verification, or active round → Verify pickups. Select round, scan assigned active household, review and Confirm pickup. Scan again. | Preview causes no pickup. Explicit confirm returns one server receipt. Repeat is rejected with stored timestamp and unchanged pickup count. | Not performed |
| Ineligible household | Coordinator → Beneficiaries → Deactivate household → Confirm deactivation. Also use a confirmed duplicate. Try new assignment and pickup. | Both ineligible statuses are rejected. Reactivation restores eligibility only for inactive households and preserves pickup history. | Not performed |
| Lost pickup response | Interrupt a confirm response, reconnect and use Check stored pickup status in QR verification. | A completed lookup shows the stored time. Pending/unavailable stays unresolved until appropriate reconciliation. Confirmation is never automatically replayed. | Not performed |
| Closed-round history | Completed/Cancelled details → Check pickup status. Scan or enter a complete prefixed synthetic QR. Repeat for pending, unknown, malformed code and interrupted connection. | Read-only completed timestamp or pending snapshot, safe invalid/unavailable/unknown feedback and user-initiated retry. Requests call pickup-status only. No Confirm pickup action or pickup mutation. | Not performed |
| Authorization | Volunteer directly visits the coordinator's historical reconciliation URL and Reports. Guest opens protected routes. Repeat status lookup using the approved manual API client as volunteer for a closed round. | Coordinator pages reject volunteer/guest access. Closed-round volunteer lookup returns generic STATUS_UNAVAILABLE. No historical identity or status leakage. | Not performed |
| R5 10/6/4 | Coordinator → Reports, select the dedicated active round with ten eligible assignments and six actual pickups. Refresh and reload. | Assigned 10, completed 6, pending 4 from round-report. Counts reflect persisted data, independent of pagination. | Not performed |
| R5 10/0/10 | Reports → separate active round with ten eligible assignments and zero pickups. | Assigned 10, completed 0, pending 10. Empty pickup list retains correct totals. | Not performed |
| Physical HTTPS camera | On actual phone over trusted HTTPS, open live QR verification and closed-round history. Grant rear-camera access. Navigate away or close the camera. | Responsive controls, valid scanning and camera tracks released on close/navigation. Record actual model/browser and viewport/orientation. | Not performed |
| Denied camera and network | Deny permission, use Close camera, allow permission in site settings and retry. Interrupt a status check and reconnect. | Helpful camera guidance, accessible retry/close controls and no extra writes. Coordinator can enter a QR only in historical read-only lookup. | Not performed |

## Recording and submission

Follow registration → duplicate review → planned round/items/assignment → activation
→ eligible pickup/repeat → closure → historical status → both R5 fixtures.
Record mobile camera and denial/recovery separately. Frame screenshots around
fictional status/results. Exclude QR images, entered codes, keys, credentials and
browser network request bodies. Preserve expected-versus-observed notes for each
scenario. A blocked step stays blocked in the recording record.

Rawan owns PRD/TDD coordination and final release approval. Confirm submission
destination, deadline, required media and final deployed revision with the team.
This checklist and the [implementation handoff](sprint5-implementation.md) are
preparation for that acceptance run.
