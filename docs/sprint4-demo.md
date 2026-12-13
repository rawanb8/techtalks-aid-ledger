# Sprint 4 demo script and submission checklist

Use a disposable environment and fictional accounts and households. This
script describes the full demonstration once the pending pickup and reporting
dependencies are deployed. Current screenshots are from the running
application with synthetic loopback HTTP fixtures.

## Demonstration

| Step | Operator action and expected result |
| --- | --- |
| 1. Authentication | Sign in as the synthetic coordinator and verify the coordinator navigation. In a separate session verify that a volunteer cannot enter Duplicate Reviews or Reports and that a guest reaches login. |
| 2. Create a round | Create a planned round named Synthetic Winter Kits. Verify the stored round appears after reload. Prepare an active round through the team's authorized staging setup and document the action. |
| 3. Register | Register a fictional household with consent recorded in the form. Verify the saved receipt. Try invalid input and verify there is no extra household. |
| 4. Find the household | Search the directory by name and UUID. Filter by household status and clear the filter. Verify the roster at a mobile width. |
| 5. Flag a duplicate | Register a fictional variation with the same phone or an equivalent name and area. Verify possible duplicate guidance on the receipt. |
| 6. Review | Confirm the suspicious pair as coordinator. Dismiss a different pending pair. Reload and check the resolved rows leave the pending queue and the confirmed household displays the duplicate status. |
| 7. Generate a card | Show the issued QR for an eligible household. The QR carries only the versioned opaque identifier. Exclude the scannable image from published screenshots. |
| 8. Scan in an active round | Assign an eligible household and use QR verification over HTTPS. Select the correct active round, grant camera access and scan the issued card. Exercise permission-denied recovery separately. |
| 9. Check eligibility | Verify the preview shows only the selected round, authorized family name and area. Confirm there is no new pickup before the next step. |
| 10. Record collection | Press Confirm pickup once. Verify the server timestamp and authoritative receipt. Exercise lost-response reconciliation with a synthetic round and check the stored outcome before any retry. |
| 11. Reject a repeat | Scan the same card in the same round again. Verify the duplicate response and unchanged pickup count. |
| 12. Report | Open the dedicated coordinator report after delivery of R5. Run T-06 with 10 eligible assignments, 6 completed and 4 pending. Exercise a zero-pickup round and rejected volunteer and guest access. |

The live end-to-end recording is pending the staging pickup endpoints (AID-186)
and dedicated report (AID-180 and AID-182). The existing browser outputs are
fixture evidence. Record a new demo on the approved stage, with no visible
credentials, personal records or QR tokens.

## Evidence and contributions

- [Synthetic mobile directory](evidence/sprint4/directory-mobile.png)
- [Synthetic mobile duplicate review](evidence/sprint4/duplicate-review-mobile.png)
- [Synthetic desktop pickup receipt](evidence/sprint4/pickup-desktop.png)
- [Synthetic mobile pickup receipt](evidence/sprint4/pickup-mobile.png)
- [Directory interaction video](evidence/sprint4/directory-demo.webm)
- [Duplicate review interaction video](evidence/sprint4/duplicate-review-demo.webm)
- [Release and verification record](sprint4-release.md)

| Teammate | Verified contribution |
| --- | --- |
| Rama Marwan Mohammad | Beneficiary-directory and review UI contributions (`9ea6f27`, `1ba821c`, `d23beb8`), distribution read/UX work in PR #16, QR preparation in PR #17, Sprint 4 frontend, protected beneficiary lifecycle at commit 8474d81, and live directory, duplicate-review and lifecycle verification. |
| Rawan Al Basha | Integrated shared routes, registration, directory and review in PR #15, implemented protected distribution creation and assignment in PRs #25 and #26, and coordinated design work. Reporting implementation was also integrated through PRs #35 and #37. Release approval is pending. |
| Yasmine El Hariri | Backend permissions and duplicate detection (`c2ca9b5`, `ff64dc7`), QR contract PR #19, SQL test environment and distribution QA in PRs #18, #22 and #29. Implemented the QR pickup backend in PR #36, now deployed on AidLedger-Dev. |
| Aya Hajjaoui | Google Auth and registration API (`69a1c12`, `952c038`), registration verification in PR #21, distribution integration and regression evidence in PRs #23 and #24, and Sprint 4 workflow integration in PR #34. |

## Submission checklist

- [Shared PRD](https://drive.google.com/open?id=13SIh461mhE1AHKHxK-8pHVjm0IhF2i9i) and [shared TDD](https://drive.google.com/open?id=1p0gSfMz8F2x2-M1uJ3vW_ndL6HKT27GV) contain Sprint 4 implementation status for team review.
- [README and environment instructions](../README.md), release record, exact Git revision, and Jira evidence.
- Approved staging URL, synthetic-data demonstration recording, and the signed-off R1â€“R5 verification evidence.
- Rawan's approval and team confirmation of TechTalks submission destination, format and deadline.


## Live demonstration readiness update - 13 December 2026

Authentication, registration, directory search, status filters, duplicate
confirmation and dismissal, and lifecycle status changes have passed manual
development-environment verification.

The QR backend is deployed and both CORS checks pass. The QR screen is
accessible locally. Live QR pickup and rejection scenarios have been verified using QR Test Round (synthetic).

Existing videos and screenshots remain fixture-based evidence. A complete
hosted R1-R5 recording and final approval are still required.


## Latest acceptance evidence

- Successful QR pickup: PASS.
- Duplicate pickup rejection: PASS.
- Ineligible household rejection: PASS.
- Three live screenshots captured.
- PRD and TDD updated.
- Existing automated verification evidence retained.

Pending: hosted demonstration, physical mobile testing,
live recovery, R5 acceptance and final approval.