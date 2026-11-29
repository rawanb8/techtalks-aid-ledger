# Distribution management: design and integration notes

This frontend implements PRD R3 using the supplied PRD and TDD (reviewed locally on
28 November 2026), the distribution/assignment migrations, and AidLedger's Sand &
Teal design system. Document template instructions and release prerequisites are
reference material. The redesign belongs to the earlier frontend work; AID-111
adds tests and integration documentation only.
No authentication, migrations, RLS, pickup operations or dependencies were changed.

## Audit and decisions

The old `/distributions` page stored list/create/details/assign as a local `view`
union alongside confirmed round data. The project enables `cacheComponents` and
partial prefetching. Next.js 16.4.6 uses React Activity to hide recently visited
pages while preserving their state. Returning through the sidebar to the same URL
therefore restored the last assignment view. Browser history also could not
represent those local screen transitions. Resetting that entire component would
have risked deleting confirmed session data along with navigation state.

Creation previously ended after name/date, requiring a return to the list, details,
and assignment before a plan was complete. Round cards repeated titles, badges,
counts and buttons. Five statistic cards, assignment statistic cards, nested filter
panels and a separate selection sidebar made basic actions hard to scan.

The new journey is list → round details → households → review → create → list.
Assignments are optional. Earlier steps retain fields and selected IDs. Back to
distributions leaves a resumable draft; Cancel or Discard draft removes unfinished
work only. Create distribution round always starts a new blank draft. The list
provides a separate Continue draft action. Confirmation validates and commits the
round and eligible assignments together in one reducer update, then clears the
draft. Repeated submission cannot create another round from the consumed draft.

The management table has search, date/name sorting, status filtering, bounded
pagination, dates, status, assignments and pickup progress. A compact totals line
preserves the cancelled count without oversized summary panels. On small screens,
date and pickup information move into the round-name cell. Existing details group
assigned/completed/pending counts together, retain progress and offer independent
assignment for planned/active rounds. Every screen links to the list.

## Routes and state ownership

- `/distributions`: list only. The sidebar always targets this route.
- `/distributions/new`: details; `?step=households` and `?step=review` represent the
  remaining steps and participate in browser back/forward navigation.
- `/distributions/[roundId]`: details, with a clear unavailable-round state.
- `/distributions/[roundId]/assign`: independent assignment workspace.

Every server page calls the existing coordinator route guard before rendering.
`DistributionSessionProvider` wraps coordinator content in the existing signed-in
layout so data survives route eviction and navigation to other modules. It is keyed
by the signed-in identity, never a module singleton. It owns rounds, per-round
assignment additions and one unfinished creation draft. It contains no screen/view
state and never writes browser storage or calls the backend.

`draftRevision` resets validation and picker controls when a new draft starts,
a draft is discarded or creation finishes, including when Activity has retained a
page. The list resets its filters after a new round is added so confirmation cannot
hide the created round behind an old filter. Independent assignment uses the
router's `bfcacheId` and round identity/count as a component key: new visits start
fresh, browser history can restore unfinished work, and completed assignments never
reappear as a stale selected draft. The assignment review keeps its picker mounted
but hidden, preserving query and pagination when returning to selection.

## Component responsibilities

- Removed `DistributionCard` and the `DistributionView` state machine.
- Refactored `DistributionList` into a paginated management table, `DistributionForm`
  into controlled validated details, and `DistributionDetails` into a compact round
  overview. Existing shared buttons, links, headers, fields and empty states remain.
- Added `DistributionCreation` for the three planning steps, `DistributionRoundScreen`
  for route/data lookup, and `DistributionFrame` for the list link, route focus,
  feedback and a single quiet Demo workspace label per screen.
- Extracted `HouseholdPicker` as the controlled selection workspace used by creation
  and `BeneficiaryAssignment`. Search/location/sort are immediately visible;
  secondary filters expand on demand. A single sticky toolbar above the results holds selection count,
  selected-only review, clear selection and next/back actions.
- `BeneficiaryFilters` and `AssignmentPagination` provide labelled controls.
  `SelectedHouseholds` renders a bounded review with individual removal (pagination appears only for multiple pages), rather
  than another long sidebar. `AssignmentReview` confirms additional assignments.
- `beneficiary-query.ts` owns normalized search, combined filters, stable sorting,
  pagination and additive bulk selection. `assignment-preview.ts` owns eligibility
  and final revalidation. `distribution-session.tsx` owns session transactions and
  count projection. No temporary view reset can remove confirmed assignments.

Selection is independent of the visible page. Page selection and all matching
eligible results are separate, explicitly labelled actions. The bulk action reports
its full eligible count and new additions. Filters/sort/page changes preserve IDs;
selected-only results and review stay bounded to 25/50/100 and 25 rows respectively.
The index and queries are memoized, using Set membership for assignments/selections.

## Rules and schema alignment

Only planned/active rounds accept additions. Inactive households, confirmed
duplicates, unknown IDs and existing members are excluded, including on confirmation.
Pending duplicate review does not block an otherwise eligible active household.
Assignments remain independent per round and cannot be added twice. New assignments
increase assigned and pending totals equally; existing completed counts never change.
Pending means the absence of a pickup, not an invented assignment-status column.

Name/date validation is shared between the form and commit boundary. Reused names,
past dates and creation without households remain allowed. No unsupported fields
were introduced. `pendingDuplicateReview` is a projection of duplicate_reviews,
not a new beneficiary column; registration sorting appears only when timestamps
are available. All 500 demonstration household records are fictitious and deterministic.
Seed rounds include membership IDs consistent with their initial assigned totals.

## Limitations and backend handoff

See the [AID-111 backend integration contract](distribution-backend-contract.md) for
schema fields, TDD API references, the current write-permission conflict, proposed
bulk/atomic operations, scalable selection and the state migration plan.

Session memory survives in-app navigation, including eviction of individual pages.
A full refresh, new tab or sign-out resets it. These are session drafts, not durable
autosave or crash recovery. There is no localStorage, sessionStorage, IndexedDB,
pretend API, new database draft status or claim that data was saved permanently.
Durable drafts need a backend contract agreed with the integration owner. A direct
history/review URL without valid draft details offers a link to complete the details
and cannot commit incomplete data. A created session-only ID is unavailable after reload.

Injected aggregate-only rounds may omit assignment identities; their counts are
preserved, but historical membership cannot be inferred without those IDs. Real
integration must return memberships/pickups, authoritative totals and permissions.

Replace the in-memory source with paginated queries accepting the existing typed
search/filter/sort/page contract. Cross-page bulk selection should use a query
snapshot or selection token plus explicit inclusions/exclusions, with server-side
review pagination. The create/assign endpoint must authorize the coordinator,
transactionally revalidate eligibility/status, preserve unique (round_id,
beneficiary_id), and return actual added/rejected IDs and totals. Do not treat the
client reducer as an authorization or concurrency boundary. Server errors should
preserve the draft for correction/retry; success alone should consume it.

No backend integration, pickup verification, assignment removal, item management
or distribution-status editing is implemented by this frontend redesign.

## Verification

For the current AID-111 gap audit and final command results, see
[Distribution coverage and verification](distribution-verification.md). The results
below are the historical pre-AID-110 baseline.

Run `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`.
Unit tests cover the continuous workflow, blank subsequent plans, editable prior
steps, cancellation/resumption, Activity sidebar regression, route/history behavior,
session-data retention, role guards on every new route, eligibility, deduplication,
500-record bulk selection, bounded review and preserved completed pickup counts.

Run `npx playwright test --config playwright.distributions.config.ts` for real Next.js
browser checks at 375, 834 and 1440 pixels plus sidebar/history/assignment/draft tests.
This dedicated config starts a loopback Auth/PostgREST fixture and a local app at
localhost:3100. The app's auth checks run unchanged against this synthetic upstream;
there are no real account credentials or remote writes. The fixture is test-only,
never imported by the app. The tests seed a fixture session cookie before opening the app; sign-in is covered
separately by the auth tests. Windows uses installed Chrome; set PLAYWRIGHT_CHANNEL to
override it. On other platforms, install the normal Playwright Chromium runtime.
Default e2e runs skip these tests unless the dedicated configuration is selected.
Screenshots and traces are written under the ignored `build/` directory. These tests
validate frontend integration and navigation, not live Supabase or database behavior.

Verified on 28 November 2026: lint, TypeScript and the production build passed;
all 208 unit tests in 19 files passed, and all five dedicated Chrome tests passed.
The rendered list, household workspace and review were inspected at all three
viewport sizes. Unit verification used two workers to fit local resources.
`next dev` also regenerated its configured agent-feedback guidance in AGENTS.md.

For the AID-110 state audit, recovery behavior and updated verification results, see
[Distribution UI states](distribution-ui-states.md).
