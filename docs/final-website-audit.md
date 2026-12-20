# Final website audit

20 December 2026, Rama's `feature/AID-220-224-sprint5-ui` branch. Started at
`eb8b2ac406b734557a1f2dfec3fddffe26c1d3e4`. Fetched origin before reviewing.
Main remained `384f68b20ab5a9f6f2cf3230e89562a5ee4a394b`.

This follow-up used the running application in a browser, with actual form,
navigation and confirmation interactions. Its upstream was an opt-in loopback
fixture using synthetic households and in-memory persistence. Registration,
lifecycle and round-management HTTP handlers were the repository implementations.
The fixture is not evidence of PostgreSQL locking, deployed functions or production
RLS. Those boundaries retain the separate evidence in
[Sprint 5 verification](sprint5-final-verification.md).

Reviewed README, repository contracts, the implementation handoff and previous
verification. Shared Notion PRD/TDD links could not be opened in this session.
Their contents and final approval were not independently re-certified. Read-only
Jira recheck found AID-226 and AID-229 still To Do, owned by Yasmine, with no
published contract comments. No Jira state was changed.

## Pages and interactions

| Page or surface | Audit and outcome |
| --- | --- |
| Login | Empty submission shows field errors. Synthetic coordinator and volunteer password sign-in works. Show/hide password works. Logout returns to login. OAuth callback/security retains prior automated evidence; actual Google account sign-in was not performed. |
| Dashboard | Role-specific hero/module links work. Fixed two panels that falsely claimed there were no registrations/activity despite stored records. They now lead to authorized stored-record workflows. |
| Registration | Fresh form has no recovery warning. Empty/short name and unchecked consent prevent submission. Preview, continue, confirmation, saved receipt and local QR generation work. Register another clears the form. No screenshot containing a QR is published. Recovery/404/cancellation/reload retain the previous browser, SQL and hosted evidence. |
| Beneficiaries | Header recovery/register links, search and active/inactive filters work. Coordinator deactivation confirmation, cancel, submit, refresh, inactive filter and reactivation work. Volunteer view omits phone and status mutation controls. Cards display available household details; no separate detail route/backend exists. |
| Duplicate reviews | Registered a similar synthetic household, opened the generated pair, inspected comparison/reasons, confirmed duplicate and refreshed the resolved queue. Original stayed active, new household became duplicate. Dismissal/error/race behavior retains prior focused evidence. |
| Distributions | List, next/previous pagination, name search, status and sort controls work. No-match message and Clear filters work. Create distribution round reaches the form. |
| Round creation | Entered name/date, reviewed, created an empty round, inspected stored receipt/current details, followed View stored round and assignment navigation. |
| Round details | Stored totals, household names, assignment dates and pickup times render. Assignment pagination exposes households 26–27 and the stored pickup on the second page. Report, assignment and pickup links are present for permitted states. |
| Household assignment | Selected two eligible households, reviewed and confirmed. Stored assignments read back, selected rows became disabled as already assigned, totals updated to two pending. Previous bulk selection/filter/race evidence remains applicable. |
| Aid items | Add, edit quantity, reload and stored readback work. Removal confirmation supports keeping the item. Confirmed removal and planned-round cancellation are covered by the focused browser regression. Active/closed rounds show read-only items. |
| Round lifecycle | Planned→active→completed confirmed through actual controls. Closed round removes assignment mutation and exposes Check pickup status. Planned cancellation and Keep round unchanged are covered by regression. No live aid record was changed. |
| QR verification | Volunteer active-round selection, Refresh rounds, Start scanner and Close camera work in the browser. No manual entry exists on the live pickup page. Physical scanning was unavailable. Prior fake-camera preview/confirm/repeat/lost-response and hosted API evidence are reused. |
| Historical pickup status | Completed-round navigation, code field, disabled empty lookup, scan/open/close controls and mobile layout inspected. Prior read-only completed/pending lookup, invalid input and volunteer denial evidence is reused. No claim of a new fixture-backed historical API test. |
| Reports | View report opens the selected stored round. Actual 27/2/25 totals agree with the fixture's assignments and pickups. Refresh report shows loading then the same totals. Choose a round links back to distributions. Previous 10/6/4 and 10/0/10 browser/hosted evidence is retained. |
| Header/sidebar/profile | Household search, breadcrumbs, role-filtered navigation, account panel and logout inspected. Fixed stale logout state after actor changes and incorrect mobile expanded state. Mobile close/Escape/focus trapping remain. Desktop sidebar collapse/expand is checked by regression. |
| Additional routes | `/` redirects through dashboard. Auth callback remains a server endpoint with prior unit coverage. Unknown/error/loading routes are framework states, not additional business workflows. Real OAuth and deployed error behavior were not newly verified. |

## Issues fixed and changed controls

1. The account menu could stay open with a permanently disabled **Logging out…**
   button after signing out and logging in as another staff member. Successful
   sign-out now replaces the document at `/login`, discarding preserved client
   route/layout state. Failure still offers retry. Existing actor-scoped unresolved
   registration markers are not cleared by this change.
2. On mobile, **Toggle navigation** incorrectly announced expanded even while
   the drawer was closed. It now observes the 1024px media query and announces
   the drawer state on mobile and sidebar state on desktop. Drawer keyboard
   listeners stop when the desktop layout is active.
3. Dashboard's **Recent registrations** and **Recent activity** were unconditional
   empty placeholders. Their existing panels now describe stored-record navigation.
   Added **Browse households** for both roles, **View distribution rounds** for
   coordinators and **Verify a pickup** for volunteers. No activity feed or
   unapproved read endpoint was invented.
4. Registration and historical lookup repeated **AidLedger** in browser titles.
   Child metadata now relies on the root title template. Login's browser title
   also contains the brand once. Visible page headings/design are preserved.

These are the only added or changed product controls. Existing recovery,
cancellation, lifecycle, item, report and historical actions were preserved.
**View QR card** in coordinator directory cards remains disabled with its
existing explanation because arbitrary-household retrieval has no approved
contract. Both roles retain **Recover my registration receipt** for their own
latest receipt. No QR-token SELECT, privacy-policy invention or permission change
was introduced. AID-226/AID-229 are the external dependencies for AID-222.

## Responsive and accessibility review

Interactive screenshots were inspected at mobile 375/390px, tablet 768px and
desktop 1024/1440px across the audited workflows. Sand/teal/coral tokens, cards,
spacing and existing button patterns remain. No redesign was needed. Browser
regressions cover all five widths and both roles, including protected route
redirects, page headings, stored records, horizontal overflow, drawer focus and
expanded state. This is browser emulation, not physical-device verification.

Long household/round names containing an unbroken 120-character segment passed
375px overflow checks in saved registration, directory, round detail and assignment
views. Inspected committed [coordinator mobile](evidence/sprint5/audit-directory-coordinator-375.png)
and [volunteer desktop](evidence/sprint5/audit-directory-volunteer-1440.png) captures
show synthetic records and current navigation. These screenshots contain no QR.

Local-font test responses avoid external font downloads; the final production
Google-font typography still needs deployed review. Visual contrast/focus was
reviewed, but no formal screen-reader or WCAG certification was performed.

## Verification

Focused results and exact commands are recorded in
[the final verification follow-up](sprint5-final-verification.md#final-website-audit-follow-up).
The first new browser run failed at a common ambiguous locator matching a hidden
preserved login heading. The locator was corrected to the visible/current page.
The first typecheck caught a new test-config union type; explicit server settings
resolved it. A later aid-item removal check exposed an incorrect RPC action in
the new fixture (`delete_item` instead of the handler's SQL action `delete`).
After correcting the fixture, only that scenario was rerun. The long-name checks
also needed their success-message locator corrected to **Household registered**.
These failed attempts are not counted as successful acceptance runs.

The audit fixture also initially lacked permitted volunteer active-round reads.
It now mirrors the existing active-only read policy. That transient fixture error
was not a product/backend permission defect. Audit mode must be explicitly enabled
and binds its service to loopback. No audit routes are added to the product.

## Deployment and outstanding attention

No schema migration, Edge Function deployment, origin setting or production data
change is required by this UI follow-up. Release the final branch frontend using
the existing authorized deployment process. For environments missing the earlier
registration cancellation backend, use the exact
[ordered deployment instructions](AID-220-registration-cancellation.md#deploy-in-order),
review migration history and deploy backend before frontend.

Remaining external checks are AID-226/AID-229 contracts, formal shared privacy and
release approval where required, real HTTPS phone camera behavior, real OAuth,
the hosted frontend revision/font review and final demo recording. Existing Dev
API verification does not establish that this UI revision is deployed. No new
team approval or full submission acceptance is claimed. No PR, main merge or Jira
transition was performed.
