# AID-111 distribution coverage and verification

Audit date: 29 November 2026 (Asia/Beirut). Branch:
`feature/AID-111-distribution-tests-contract`, based on `f5114ec`, which includes
AID-110 (`272e6dc`) and the previous distribution/team changes. No merge, commit or
push is part of this task.

## Gap analysis before changes

Read AGENTS.md, design-system and beneficiary-assignment notes, AID-110 changes and
UI-state notes, the supplied PRD/TDD, all migrations, current API references,
distribution types/provider/validation/query/confirmation code, all distribution
unit/browser suites, and shared auth/proxy/navigation tests. Existing behavior is
already extensively tested; the 208-test/5-browser historical baseline predates
AID-110 and subsequent team integration.

| Requested behavior                                                                                             | Existing coverage                                                                                                                         | Meaningful gap / action                                                                                                                                           |
| -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| List rendering, all four statuses, search/sort/filter, empty and missing rounds                                | `distributions.test.tsx`, `beneficiary-assignment.test.tsx`, browser unavailable-ID test                                                  | Add pagination resets after search/filter/sort and reveal a newly created round despite prior filter.                                                             |
| Correct assigned/completed/pending totals                                                                      | Assignment routed/workspace tests and browser pickup-history regression                                                                   | Already covered, including 500-household bulk additions and preserved completed pickups.                                                                          |
| Required fields and valid/invalid calendar dates                                                               | `distribution-form.test.tsx`, `distribution-validation.test.ts`                                                                           | Already covers boundaries, leap years, malformed dates, normalized name, first-error focus and repeated form submission.                                          |
| Continuous creation, optional selection, previous steps, resumption, fresh drafts, repeated create             | `distributions.test.tsx`, `distribution-session.test.ts`, browser continuous flows/history                                                | Add explicit list Discard draft regression preserving confirmed data, and creation-time eligibility change. Cancellation and reducer replay were already covered. |
| Individual/page/all-matching selection, cross-page/filter retention, bounded review                            | `assignment-workspace.test.tsx`, `beneficiary-query.test.ts`, browser workflows                                                           | Already covered; do not duplicate.                                                                                                                                |
| Inactive/duplicate exclusion, pending review eligibility, independent rounds, completed/cancelled restrictions | `beneficiary-assignment.test.tsx`, `assignment-preview.test.ts`, query tests                                                              | Already covered at component and commit boundaries.                                                                                                               |
| Revalidation while reviewing, duplicate confirmation prevention                                                | Workspace eligibility-change test; preview revalidation/repeated-submit tests                                                             | Add membership arriving during review: confirm only remaining new IDs once and clear consumed selection.                                                          |
| Sidebar/list regression, browser history and cross-module session retention                                    | Routed tests using React Activity plus browser sidebar/history test                                                                       | Already covered.                                                                                                                                                  |
| Every distribution route coordinator-only, volunteer denied                                                    | `auth-server.test.tsx` exercises all four real server pages for both roles and missing sessions; `proxy.test.ts`, navigation/layout tests | Already covered; no auth changes needed.                                                                                                                          |
| Loading/error/empty states and recovery                                                                        | AID-110 `distribution-ui-states.test.tsx`, workspace tests and seven dedicated browser tests                                              | Already covered, including provider retention during real React boundary retry.                                                                                   |
| Mobile/tablet, keyboard and focus                                                                              | Browser at 375/834/1440px, keyboard flow, heading/invalid/review/back focus and hit testing; long-name unit fixtures                      | Already covered by AID-110; retain existing checks.                                                                                                               |

## Changes and scope

Four focused tests added to three existing unit files. All existing tests retained.
The added tests exposed no production defects; production code is unchanged. No
project dependencies, lockfile, database, RLS, auth, storage or live distribution
calls changed.

The [backend integration contract](distribution-backend-contract.md) separates TDD
API references and existing SQL from proposed response projections, protected creation,
bulk assignment semantics, idempotency, transactional creation and selection tokens.
The API-05 direct-write permission conflict must be resolved by the backend owner.

## Final verification

Verified on **29 November 2026 (Asia/Beirut)**:

| Command                                                           | Actual exit status | Result                                                                             |
| ----------------------------------------------------------------- | ------------------ | ---------------------------------------------------------------------------------- |
| `npm run lint`                                                    | 0                  | Passed                                                                             |
| `npm run typecheck`                                               | 0                  | Passed                                                                             |
| `npm test -- --maxWorkers=2`                                      | 0                  | 218 tests passed across 20 files; four additions over the AID-110 baseline of 214. |
| `npm run build`                                                   | 0                  | Production build passed, including TypeScript and page generation.                 |
| `npx playwright test --config playwright.distributions.config.ts` | 0                  | All seven dedicated Chrome tests passed (one worker).                              |

Unit verification uses the same `npm test` script with two local workers to fit
available resources. An initial targeted sandbox run exited 1 before running tests
because child-process creation returned `spawn EPERM`; the complete suite above was
rerun outside that sandbox and passed. Build and browser tests also ran with the
required process/network permissions. Existing Vite configuration and Node color
environment warnings did not fail verification; no config/dependency changes made.

Browser checks covered 375px mobile, 834px tablet and 1440px desktop planning flows,
selection, creation with/without households, navigation/history and session retention,
keyboard validation/focus, loading navigation and unavailable/empty recovery states.
Existing assertions checked horizontal overflow, toolbar position and control hit
testing. Reviewed the generated 375px household workspace and 834px review screenshots;
labels, controls and long round names remained within the layout. Artifacts are in
ignored `build/`. No new browser tests were needed because AID-110 covers these states.

Unit/browser checks use synthetic records. The dedicated browser fixture
exercises the real Next.js app, route authentication code and navigation against a
loopback auth/PostgREST substitute; it does not test deployed Supabase distribution
operations, database transactions, RLS concurrency or the proposed API contracts.

Backend handoff still requires agreement on protected creation versus TDD API-05,
bulk payloads and batch outcomes for API-08, authoritative aggregate/query projections,
idempotency/reconciliation, atomic creation and selection snapshots. Drafts remain
session-only. No AID-112 work, commit, push or merge was performed.
