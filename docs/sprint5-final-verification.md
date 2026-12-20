# Sprint 5 verification and remaining work

20 December 2026. Starting revision `d7cbca8` on
`feature/AID-220-224-sprint5-ui`. Verified source follow-up is `15dd502`. The documentation commit carrying this
record contains the evidence and records that exact source revision. No PR, main merge, Jira transition or deployment
was performed by this run.

## AID-222

Both roles can now reach their own latest protected registration receipt from
the Beneficiaries page header, including when the directory is empty. That
receipt recovers its original QR through the existing actor-scoped GET operation.
Registration retains required staff consent attestation, original QR generation
and duplicate warnings. Volunteer directory queries omit phone and QR fields.

Arbitrary existing-household QR retrieval remains blocked. Freshly fetched main
is `384f68b`, with no protected retrieval endpoint or agreed request/error schema.
Read-only Jira inspection found AID-226 and AID-229 still To Do with no added
contract comments. Yasmine owns those dependencies. AID-218 records Rawan's
selected synthetic-only role boundary and pending formal review. The coordinator
View QR card action stays disabled with an explanation until that contract is
provided. No broad token query or invented consent metadata was introduced.

## AID-223

README, recovery/cancellation contracts and this evidence record identify current
behavior and deployment boundaries. Earlier source-only and manual-preparation
documents retain their historical context and link here for current outcomes.
The shared PRD/TDD still require Rawan's coordination, including the pending
privacy decisions. This run did not add team approval evidence.

The earlier manage-distribution-round missing-function report is historical.
Current Dev inspection lists it ACTIVE version 1, and authenticated hosted
creation, assignment, activation and completion succeeded. Registration is
ACTIVE version 6, verify-pickup and pickup-status version 3, and round-report
version 1. A read-only CLI database metadata query timed out while initializing
the login role, so migration-history parity was not certified through that path.
Actual protected cancellation/recovery operations succeeded over HTTPS.

## AID-224 results

| Verification | Actual result |
| --- | --- |
| `npm run typecheck` | Passed. Rechecked after the UI fixes. |
| `npm run lint` | Zero errors, two existing unused-variable warnings in `supabase/tests/registration_recovery_concurrency.ts`. Focused lint on changed files passed. |
| Focused Vitest pass | Eleven files, 288 cases. Initial run had 286 passes and two stale synchronous auth-page assertions. Updating the synthetic auth callback and awaited form assertion resolved both. Only the affected auth file was rerun, with 52/52 passing. The other ten files passed in their original run. |
| `playwright.sprint5.config.ts` | 25/25 passed. Recovery across reload/404, cancellation, committed receipt/QR recovery, closed-round read-only lookup, volunteer denial, fake-camera pickup preview/confirmation/repeat/loss, permission denial, reporting, and website routes at 360/1440px. |
| Mobile drawer follow-up | 2/2 passed for the newly added keyboard-focus check, one per role. |
| Desktop settled-page follow-up | 2/2 passed after requiring page headings and the empty directory state before screenshots. An earlier screenshot captured a loading screen and was replaced. |
| Topbar follow-up | 2/2 passed for the working household-search link, one per role. The first attempt could not start its dev server after an external font download/module-resolution failure. Test-only local font responses and an isolated cache recovery allowed the targeted check to finish. |
| Local SQL migration and concurrency | Both registration migrations applied to a disposable local PostgreSQL 18 database. Cancellation-first rejected a waiting delayed registration with AL410 and zero households. Registration-first returned the identical original receipt/QR with one household. Registration rollback allowed cancellation with no partial household. Repeated DELETE/GET tombstone recovery, denied authenticated RPC execution and indeterminate missing receipt passed. Fixture actor and related rows were removed. The disposable local database was then dropped and the local test server stopped. |
| Hosted HTTPS API acceptance | Existing synthetic coordinator/volunteer sessions verified. Cancellation blocked delayed POST with 409. GET recovered the original receipt/QR and unchanged replay returned 200. Cancellation after commit returned the same receipt. Six previews left status pending until explicit confirmations. Repeated pickup returned ALREADY_COLLECTED. Inactive household returned INELIGIBLE. Authoritative reports returned 10/6/4 and separate 10/0/10. Closure and coordinator historical timestamp succeeded. Volunteer history/report and guest report access were denied. |

The focused unit command selected registration form, contract, resolution and
validation tests, pickup API/handlers, reporting/source/handler, auth-server and
navigation files. No full test suite or production build was run.

Browser fixtures use the real application routes and synthetic upstream HTTP
responses. They establish browser behavior and route gating. Local SQL checks
establish transaction behavior independently. Hosted API checks use the configured
Dev service and its database, with staff authorization. These are separate evidence
boundaries. Hosted frontend revision, real OAuth interaction, physical-device
camera behavior, actual denied camera permission on phones, and the final recorded
demo remain unverified.

The SQL runner is `supabase/tests/registration_cancellation_concurrency.mjs`.
It requires a disposable `aidledger_s5_` database migrated through cancellation,
`AID220_LOCAL_DATABASE`, and optionally `AID220_PSQL`. It connects only to loopback
port 15483. Its independent psql sessions observe actual lock contention before
committing or rolling back the holder. It prints outcome summaries and keeps QR
values in memory.

Hosted synthetic fixtures are retained under **Synthetic Sfive depogs** for team
review. They comprise ten households, two rounds and their associated test data.
The [sanitized hosted result record](evidence/sprint5/hosted-results.json) includes
round IDs and outcomes. The ignored local `build/sprint5-hosted-manifest.json`
contains the fixture IDs/request references. No credentials or QR tokens were
written to the evidence files. Cancellation tombstones must remain permanent.

## Website review and fixes

Reviewed dashboard, beneficiary directory/registration, verification, distribution
list/creation/detail/assignment/history, duplicates, reports and guest/login flow
from source and synthetic browser navigation. Both roles were checked at 360 and
1440 pixels, including coordinator-page denials and horizontal-overflow assertions.
New cancellation confirmation and historical status actions were exercised.
Existing creation/assignment/item/lifecycle controls were inspected against their
protected adapters. The hosted API run exercised the corresponding round lifecycle.

Fixed the mobile navigation dialog so Tab/Shift+Tab stays within its controls.
Escape closes it and restores focus through the existing behavior. Replaced the
inert search placeholder and unsupported shortcut advertisement with a working
household-search link. Removed the inert notification placeholder. Moved the
own-receipt recovery entry point to the directory header for both roles.

The fixture dev server now uses `.next/browser-tests` through the optional
`AIDLEDGER_UI_TEST_DIST_DIR`, with matching route-type includes. This preserves the
operator's running normal dev server and default cache. Normal application
behavior uses `.next` when the variable is absent.

Inspected the settled [mobile](evidence/sprint5/directory-360.png) and
[desktop](evidence/sprint5/directory-1440.png) screenshots. The existing palette,
components, spacing and responsive wrapping remain. These captures preceded the
subsequent topbar link repair, which passed its separate shortcut checks. Google Fonts requests failed
in this environment and Next used fallback fonts, so final typography should be
checked on the actual deployed frontend with working font delivery. The fixture
runner now supplies local-font responses only for browser tests to remove that
external dependency. Production continues to use the configured Google fonts.

## Deployment and attention

Dev already passed the protected API checks above. This run made no schema or
function deployment. For another environment missing cancellation, follow the
[database → function → frontend deployment instructions](AID-220-registration-cancellation.md#deploy-in-order).
Review pending migration history before applying it. Deploy the final feature
branch frontend through the normal release process when authorized.

Yasmine must supply AID-226/AID-229's protected single-household retrieval and
consent/origin contract before the remaining AID-222 integration can be finished.
Rawan owns shared-document coordination and formal release decisions. Rama still
needs the physical HTTPS mobile run and final demo/acceptance recording. No real
household data is authorized for this synthetic release.
