# Sprint 5 verification and remaining work

The [final website audit](final-website-audit.md) and the follow-up below record
the later interactive page review and UI repairs. Earlier results below remain
historical evidence for their stated source revision.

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

## Final website audit follow-up

20 December 2026, starting from `eb8b2ac`. Reviewed the running application with
synthetic coordinator/volunteer sessions and actual browser form/navigation
actions. The [page-by-page record](final-website-audit.md) identifies controls,
fixes, evidence boundaries and external dependencies.

Fixed stale pending logout state after a later sign-in, mobile navigation's
incorrect expanded announcement, misleading dashboard empty-state claims and
duplicate brand text in browser titles. Dashboard now links to households and
the role's permitted distribution workflow. Permissions, registration recovery,
QR contracts and existing backend operations are unchanged.

| Focused verification | Actual outcome |
| --- | --- |
| `npm test -- tests/unit/auth-server.test.tsx` | 52/52 passed. Viewport mock updated for the shell's media-query subscription. |
| `npm run typecheck` | Initial new Playwright config had a union-type error. Explicit server configuration fixed it; the following run passed. |
| `npm run lint` | No errors, same two existing unused-variable warnings in the unrelated registration recovery SQL runner. |
| Website audit route/navigation matrix | 10/10 passed, coordinator and volunteer at 375, 390, 768, 1024 and 1440px. Twelve page variants per case, including historical lookup and selected/unselected reports, stored directory readback, active-round selection, direct-route denial, overflow and drawer keyboard/expanded state. |
| Logout regression | 2/2 passed, repeated actor switches and signing in again as the same actor. Each new session can log out. |
| Aid-item/lifecycle regression | 1/1 passed after fixing the new fixture's delete RPC action. Add, edit, reload, keep item, confirmed removal, keep round, cancellation and read-only reload. One volunteer case intentionally skipped because this is coordinator-only; role denial was checked by the matrix. |
| Long-name mobile acceptance | 2/2 passed after correcting the test's success-message locator. Both roles registered a long synthetic name and searched it; coordinator also created a long-named round and opened assignment. No document overflow at 375px. |
| Full unit suite / production build | Not rerun. This audit reused prior evidence and focused on changed functionality, as requested. |

Total new browser coverage is **15 distinct passing cases**, with one deliberate
coordinator-only skip. They were run incrementally, not as one clean full-suite
invocation. First attempt failed all 13 executable cases at an ambiguous hidden
cached-page heading. Correcting the locator produced 12 passes and the fixture
delete failure. Only the failed item scenario and added long-name checks were
then run. The two long-name checks initially stopped on an incorrect success-text
assertion; both passed after correcting it. No failed assertion was waived.

Commands used `npx --no-install playwright test --config playwright.website-audit.config.ts`,
then `--last-failed`, a focused `--grep 'planned aid items|long household'`,
and finally `--grep 'long household'`. The config starts its own opt-in loopback
fixture and does not reuse an arbitrary service already on port 3100. During the
interactive phase the audit's own server was reused explicitly; the normal
developer server on port 3000 was not stopped or changed. Automatic screenshots
and traces are disabled in this new spec to avoid retaining registration QR
images; explicit directory-only screenshots are safe synthetic evidence.

Previous 288 unit cases, 25 browser scenarios, targeted follow-ups, local SQL
concurrency and hosted Dev API 10/6/4, 10/0/10, authorization and reconciliation
results were reused for unchanged workflows. None was relabelled as newly run.
This follow-up did not deploy schema/functions or certify a hosted frontend.
AID-226/AID-229, real OAuth/HTTPS physical-phone camera, deployed fonts/revision,
formal release/privacy approvals and the final demo remain as documented.
