# AID-110: distribution UI states

Baseline: PR #9 is merged at `8fecf69`. The AID-110 branch starts at the same
commit as local `main`. This work preserves the distribution redesign and does
not implement AID-111, backend integration, persistence or new business rules.

## Gap analysis

| Requirement                    | Already implemented and retained                                                                                                                                                                     | AID-110 work                                                                                                                                                                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Loading                        | Shared `LoadingState` announces a status, hides its decorative spinner and respects reduced motion. Dashboard loading stays inside the app shell. In-memory filtering and selection are synchronous. | Add route-segment loading files for list, creation, details and assignment, all using the existing shared loader. This scopes fallbacks to navigation below an already-mounted layout. No delays or simulated operations were added to the app. |
| Unavailable IDs                | Both details and assignment render “Round not available”, focus the heading and offer Back to distributions.                                                                                         | Verify existing behavior; retain it.                                                                                                                                                                                                            |
| Unexpected errors              | Session data and the creation draft live above distribution pages in `DistributionSessionProvider`.                                                                                                  | Add a distribution-specific `error.tsx`, with the existing `Alert`, heading focus, framework `retry()` and the existing list link. No exception messages, stack traces or technical identifiers are displayed.                                  |
| No rounds / no matching rounds | Shared `EmptyState`, creation action and search/status reset already exist.                                                                                                                          | Verify existing behavior; retain it.                                                                                                                                                                                                            |
| No matching households         | Shared `EmptyState` offers Show all households without clearing selections.                                                                                                                          | Verify existing behavior; retain it.                                                                                                                                                                                                            |
| No eligible households         | Disabled rows explain individual eligibility restrictions; page and matching selection exclude them.                                                                                                 | Add one polite status when results exist but none can be selected. Rows and reasons remain available.                                                                                                                                           |
| No selected households         | Creation supports zero households; selection counts and disabled assignment confirmation already exist.                                                                                              | Add explicit guidance when the last household is removed from an independent assignment review. Preserve its focus target and Back to selection action.                                                                                         |
| No assigned households         | Planned rounds show “No households assigned yet” and offer assignment. Zero counts avoid an invalid progress bar.                                                                                    | Verify existing behavior; retain it.                                                                                                                                                                                                            |
| Responsive layout              | Compact table, mobile metadata, wrapping filters/pagination, three-column steps and grouped actions already exist.                                                                                   | Stress long distribution and household names; constrain long notice text and recently assigned names within their flex containers.                                                                                                              |
| Accessibility                  | Labels, inline validation associations, first-invalid-field focus, route heading focus, review focus, selection announcements and keyboard selection already exist.                                  | Extend coverage for loading, safe errors, recovery, the newly explicit empty states, long labels and sticky-control visibility.                                                                                                                 |

## Error and state ownership

The route boundary is below the existing dashboard layout and its session provider.
A recoverable page failure therefore does not delete committed rounds, assignments,
pickup totals, draft fields or creation selections. A test-only throwing component
verifies a real React boundary retry with the actual error UI and provider.
No error switches, artificial failures or test routes are shipped in application code.

The boundary handles unexpected rendering/page failures. It does not override
coordinator authorization redirects or handle failures in ancestor layouts. The
existing client-side unavailable-ID state remains appropriate for session-only
rounds; no database lookup or server-side 404 was invented.

Transient picker filters, pages and unconfirmed independent assignment selections
can reset if their component is recreated after an unexpected error. The creation
draft and confirmed session data remain available. Full refresh/sign-out still
resets this frontend session; durable recovery requires the existing backend handoff.

## Verification approach

Reuse the existing unit and dedicated Playwright suites. New coverage checks safe
error announcements/retry, draft/selection/confirmed-data retention, unavailable IDs,
no eligible matches, removal of the final review selection and long household data.

The existing viewport tests remain at 375, 834 and 1440 pixels. They now include a
long round name entered through the actual form, long household label layout,
focused checkbox/action hit testing, navigation/toolbars, pagination and overflow.
For household layout only, the browser temporarily replaces a rendered label with
a long test string, measures the real CSS, captures it, and restores the text before
interacting. Long-name selection/confirmation uses injected records in unit tests.

The loopback auth fixture can hold page authentication after proxy authentication
has succeeded. This lets the real Next.js loading shell stream while the page is
pending; the browser verifies navigation remains usable, then releases the request.
This control exists only in the test fixture. It adds no application delay, backend
endpoint or fake persistence. Error recovery is exercised with a test-only boundary,
not by adding an artificial failure to the running app.

Required checks:

- `npm run lint`
- `npm run typecheck`
- `npm test` (two workers are used locally to fit available resources)
- `npm run build`
- `npx playwright test --config playwright.distributions.config.ts`

Browser tests use the existing synthetic auth fixture, not a live Supabase database.
Screenshots, traces and unit reports are written under the ignored `build/` directory.

## Results

Verified on 28 November 2026:

- Lint and TypeScript: passed.
- Unit tests: all 214 passed across 20 files (two local workers).
- Production build: passed.
- Dedicated Playwright suite: all seven tests passed.
- Mobile (375px), tablet (834px) and desktop (1440px) screenshots inspected;
  no horizontal page overflow or toolbar/focused-control overlap in the tested flows.

No changes were made to the workflow, session reducer/provider, eligibility rules,
authentication, database schema, dependencies or AID-111. Work is uncommitted.
