# PR #15: duplicate reviews and registration recovery

Current AID-113/AID-114 completion and verification:
[6 December review](AID-113-114-integration-review.md). The results below describe
the earlier PR.

Implementation date: 5 December 2026 (Asia/Beirut).
Branch: `feature/AID-112-navigation-integration`.

## Scope and implementation

`/duplicates` now reads pending pairs from the existing authorized
`duplicate_review_details` view and presents the new and existing households
side by side (stacked on mobile), with optional phones, areas, UUIDs, household
statuses, match reasons and similarity scores. Coordinators submit one API-04
request through the authenticated browser Supabase client. Decisions are locked
until the request and subsequent reads finish. Success, HTTP 409 and ambiguous
failures reload the pending queue and both households. Failed reconciliation
hides stale review controls until a manual refresh succeeds. The queue is rebuilt
from all remaining pending rows; one decision never clears other pending pairs.

`/beneficiaries` now reads actual authorized beneficiary rows and supports local,
case-insensitive family-name search and full UUID lookup. It shows active,
inactive and duplicate households, including missing phones, with loading,
empty, no-results, error and refresh states. Both read adapters request stable
500-row pages to avoid silently showing only PostgREST's first page. Records are
read again on entry, including restoration of a page retained by React Activity.

The registration receipt links to the directory with its saved UUID prefilled.
Unknown-outcome recovery links carry the submitted family name in a one-use
in-memory hint. Search text is never placed in navigation URLs, persistent
storage or application logs. The directory explains that similar names do not
prove a specific registration succeeded. Existing rejected/unknown semantics,
submission locks and the single-attempt registration API remain intact.

## Existing work reused

- Latest remote refs fetched with `git fetch origin --prune`. Remote main,
  registration, backend, navigation and later distribution branches were
  inspected for directory/review implementations. No AID-74/AID-75 UI was
  available. Jira AID-74 and AID-75 both remained To Do at inspection time.
- Existing shared AppShell, route guards, trusted profile roles, RoleProvider,
  public-key Supabase browser client and design-system components.
- Existing `ReviewDuplicateRequest`, `ReviewDuplicateResponse`,
  `ReviewDuplicateResult`, `DuplicateReviewDetails`, status types and reason labels.
- Existing migrations, invoker-security review view, RLS policies,
  `review-duplicate` Edge Function and transactional `review_duplicate` RPC,
  without changes to detection or write behavior.
- Existing registration validation/API and registration/distribution regression
  suites; existing loopback Auth/PostgREST fixture.

No service credentials, database migrations, dependencies, CI/CD changes or
distribution persistence were added. Synthetic distribution records remain
isolated from live beneficiary data. No hosted beneficiary records were read
or modified for testing. No push or merge was performed.

## Requirements traceability

Sources: [PRD v1.0](https://drive.google.com/file/d/13SIh461mhE1AHKHxK-8pHVjm0IhF2i9i/view),
[TDD v1.0](https://drive.google.com/file/d/1p0gSfMz8F2x2-M1uJ3vW_ndL6HKT27GV/view),
[repository permissions](permissions.md), and
[duplicate backend contract](duplicate-detection.md).
The PRD and TDD were found through connected Drive after local and Confluence
discovery failed, and their relevant sections were checked during implementation.

| Requirement                | Implementation / boundary                                                                                                                                                                                                                                                                                                                                      |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PRD R1 / API-01 / API-02   | Successful receipts and ambiguous-outcome recovery reach a functional authorized directory; no automatic registration retry.                                                                                                                                                                                                                                   |
| PRD R2 / API-04            | Coordinator comparison and decisions reuse existing matching results and atomic review API; no merge or deletion.                                                                                                                                                                                                                                              |
| PRD R3 / TDD 3.3, 4.2, 7.2 | Confirmation sets the newer household to duplicate through existing SQL; dismissal changes neither status. Existing eligibility logic excludes inactive/duplicate households, permits active households with pending warnings, and retains history. Distribution remains a synthetic prototype; real assignment transaction validation is outside this change. |
| TDD 6.2 permission matrix  | Staff-only directory; coordinator-only review page and reads; server guards, RLS and protected backend checks preserved.                                                                                                                                                                                                                                       |
| TDD 4.3 / 7.1 failures     | Prevent repeated decisions, refresh authoritative state after 409 or ambiguous responses, and block stale decisions if refresh fails.                                                                                                                                                                                                                          |

The backend's existing extended API-04 receipt (household IDs/status projections)
is used as defined by the shared contracts. The TDD's minimal example is not used
to replace that established contract. Dismissal preserves inactive or already
duplicate statuses; it does not reactivate a household.

## Files

Created:

- `src/features/beneficiaries/BeneficiaryDirectory.tsx`
- `src/features/beneficiaries/BeneficiaryDirectoryLink.tsx`
- `src/features/beneficiaries/directory-api.ts`
- `src/features/duplicates/DuplicateReviews.tsx`
- `src/features/duplicates/review-api.ts`
- `tests/unit/beneficiaries/directory.test.tsx`
- `tests/unit/duplicate-review-ui.test.tsx`
- `tests/e2e/beneficiary-integration.spec.ts`
- `supabase/tests/005_review_integration.test.sql`
- `docs/pr15-integration-verification.md`

Modified:

- `app/(dashboard)/beneficiaries/page.tsx`
- `app/(dashboard)/duplicates/page.tsx`
- `src/features/beneficiaries/BeneficiaryRegistrationForm.tsx`
- `tests/e2e/beneficiary-registration.spec.ts`
- `playwright.registration.config.ts`

## Verification

Commands run from the repository root:

| Command                                                                                                                                                                                              | Exit code | Result                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint`                                                                                                                                                                                       | 0         | Passed after correcting the new effect lifecycle lint findings.                                                                                                                                                                                         |
| `npm run typecheck`                                                                                                                                                                                  | 0         | Passed after replacing an unsupported shared icon name.                                                                                                                                                                                                 |
| `npm test -- --maxWorkers=2 tests/unit/beneficiaries/directory.test.tsx tests/unit/duplicate-review-ui.test.tsx tests/unit/auth-server.test.tsx tests/unit/beneficiaries/registration-form.test.tsx` | 0         | 84 tests passed in 4 files.                                                                                                                                                                                                                             |
| `npm test -- --maxWorkers=2` (first full run)                                                                                                                                                        | 1         | 344 passed; 4 unchanged distribution tests exceeded their 5-second timeouts while browser verification ran concurrently. The final full-suite result is recorded below.                                                                                                 |
| `npx playwright test --config playwright.registration.config.ts` (first run)                                                                                                                         | 1         | 24 passed, 4 intentionally skipped, 6 failed: new test locator/read-count assumptions and one navigation timeout. Locator/count assertions corrected; the subsequent run passed.                                                                                    |
| `npx playwright test --config playwright.registration.config.ts` (corrected run)                                                                                                                     | 0         | 30 passed; 4 coordinator decision cases intentionally skipped for the volunteer project. Both roles' access, directory states, registration receipts and unknown-outcome recovery passed; coordinator confirm/dismiss/conflict/network recovery passed. |

Additional required runs:

| Command | Exit code | Result |
| --- | --- | --- |
| `npx playwright test --config playwright.distributions.config.ts` | 0 | All 9 existing browser regressions passed, including module navigation, assignment/pickup history, drafts, mobile layouts, keyboard operation and eligibility. |
| `npm run build` | 0 | Production compilation, TypeScript, page-data collection and generation of all 15 pages passed. |

The corrected browser run supersedes the first run's locator/read-count failures.
The final complete unit run was
`npm test -- --maxWorkers=2 --reporter=default --reporter=json --outputFile=build/unit-verification.json`:
**exit 0, 348 tests passed across all 25 files**, with no timeout/configuration
changes. The extra flags only preserve [the results](../build/unit-verification.json).
The isolated `npm test -- --maxWorkers=2 tests/unit/ui.test.tsx` also passed
all 9 tests (exit 0). An intermediate full rerun reported a timeout in that
unchanged shared-button suite; its terminal session became unavailable before
the final summary/exit could be retrieved. The final saved full run passed both
that suite and the previously timed-out distribution suites.

The sandbox initially prevented Vitest worker creation (`spawn EPERM`, exit 1,
no tests executed); focused/full Vitest and Playwright runs use approved process
permissions. No test timeout or production configuration was relaxed.

## Persistence and environment limits

The unit tests mock Supabase reads and function responses. Browser tests use the
real Next.js routes, guards and browser SDK against loopback authentication and
synthetic intercepted HTTP responses. Neither proves live database persistence,
RLS enforcement, deployed Edge Function behavior or concurrent SQL row locking.

No disposable local Supabase stack is configured: no `supabase/config.toml` or
`config.jsonc`, and no Docker, Supabase or `psql` executables are available on PATH.
SQL suites were not executed, and the hosted project was deliberately not used
for fixture inserts or verification reads. The new rollback-only SQL suite
checks persistence, remaining pending pairs, repeat-decision conflict and
preservation of household, assignment and pickup history. Existing suites cover
roles, denied direct writes, matching and inactive/duplicate decision rules.

The one-use search hint supports same-tab client navigation. A full reload or a
new tab clears that convenience; the authorized directory remains searchable.

On a disposable Supabase environment, apply the migrations and run
`supabase test db` including suites 001–005; then verify both deployed Edge
Functions with synthetic staff sessions and registrations. Real persistence,
RLS and transactional/concurrent decisions remain release verification blockers.

## Completion assessment

Both scoped PR #15 findings are implemented and pass local automated verification:
AID-113 reaches a functional authorized directory from both registration outcomes;
AID-114 now has a functional coordinator review UI connected to the existing API.
No additional feature implementation is outstanding within this request.

Do not treat AID-113/AID-114 as fully verified end-to-end integration yet. Their
persistence, deployed permissions and real review transactions still require
the disposable Supabase checks above. Mocked tests are not evidence that those
checks passed. Jira statuses have not been changed. Changes remain local and
uncommitted for review; nothing was pushed or merged.
