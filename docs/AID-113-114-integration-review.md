# AID-113 / AID-114 integration completion review

Reviewed 6 December 2026 (Asia/Beirut). Branch:
`feature/AID-113-114-integration`, based on freshly fetched `origin/main` at
`6cad011` (includes merged AID-128 through AID-131).

## Requirements and existing implementation

Jira [AID-113](https://rawanb248-1795022062951.atlassian.net/browse/AID-113)
requests integration of registration and directory flows with typed contracts.
[AID-114](https://rawanb248-1795022062951.atlassian.net/browse/AID-114)
requests coordinator review and distribution route integration while preserving
access restrictions. Both are AID-77 subtasks.

Latest main already implements these screens and integrations. No replacement
registration form, directory, review interface, route, API, or database was added.
This record supersedes the current-state blockers in the older AID-113/AID-114
audit sections; their historical test results remain historical.

| Requirement                      | Reviewed implementation / completion                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Registration to directory        | Existing shared API-01 types are re-exported from the Edge contract. Confirmed receipts navigate with the saved UUID; uncertain results retain the draft and supply a one-use family-name search hint. Neither hint is persisted or put in URLs. Directory reads again on entry and supports UUID/name search, all household statuses, optional phones and loading/error/empty recovery.                               |
| Typed household contracts        | One shared `BeneficiaryStatus` and `DirectoryBeneficiary` projection now serve directory/review consumers and distribution types. Existing exports remain compatible. Pending review remains distinct from confirmed duplicate status.                                                                                                                                                                                 |
| Directory/review read boundaries | Directory rows and pending review rows are now checked at runtime. Invalid or partially malformed pages fail instead of displaying an incomplete or unsafe result. Directory output is projected to approved fields. Review reconciliation requires the exact requested household ID set, not just its size.                                                                                                           |
| Coordinator decisions            | Existing queue compares both households, submits one authenticated API-04 decision and reloads all remaining pairs and both household statuses. Runtime receipt checks now reject invalid UUIDs/timestamps and impossible confirm/dismiss status transitions. A failed queue refresh no longer displays a success notice. Stale decision controls stay hidden until manual recovery.                                   |
| Role-based access                | Existing server page guards and trusted `public.users` roles allow both staff roles to register/read the directory. Review and all distribution entry points (list/create/detail/assign) remain coordinator-only. Volunteers redirect to dashboard; guests/invalid profiles redirect to login. Review component also denies volunteers before querying. Existing Edge/RPC guards, RLS and grants remain authoritative. |
| Distribution integration         | Reused the production list/detail/create/assignment routes, read adapters, contract validation and server guards already merged on main. Shared household status types replace duplicate literal declarations. Existing assignments and pickups remain historical records; pending review warnings alone do not disqualify active households.                                                                          |
| Existing UI                      | Retained layouts, components, labels, responsive presentation, navigation and forms. Only failed-reconciliation feedback changes.                                                                                                                                                                                                                                                                                      |

## Additional regression correction

The existing distribution browser test assumed every newly created round appears
on page one of the date-sorted list. Its fixture contains enough later rounds to
place a new round on another page. The test now uses the existing list search
and asserts one stored result. Two other assertions still expected coordinator
creation and assignment to be disabled, predating merged AID-128/AID-129. They now
verify the protected creation link and assignment navigation/cancellation while
preserving stored membership and pickup totals. Pagination, fixture counts and
application behavior are unchanged. The initial run had seven failures across
these three obsolete expectations; it is not counted as a pass. The next full run
passed 28 cases and exposed an incorrect test locator (`Cancel` instead of the
existing `Back to round` button) in the updated navigation case. That locator was
corrected and the case rerun separately; no application change was required.

## Verification

| Check                                       | Result                                                                          |
| ------------------------------------------- | ------------------------------------------------------------------------------- |
| `npm test -- --maxWorkers=2 --reporter=dot` | Final run: 615 passed across 36 files                                           |
| Focused directory/review/distribution rerun | 74 passed across 4 files                                                        |
| `npm run typecheck`                         | Passed                                                                          |
| `npm run build`                             | Passed; all 15 pages generated                                                  |
| `npm run lint`                              | Passed                                                                          |
| Final coordinator decision browser rerun    | 4 passed against final queue validation                                         |
| Registration browser suite                  | 30 passed; 4 expected coordinator-only skips in volunteer project               |
| Distribution browser suite                  | 28 passed in the full run; corrected stored-detail case passed separately (1/1) |

The exact browser commands were:

```powershell
npx --no-install playwright test --config playwright.registration.config.ts
npx --no-install playwright test --config playwright.distributions.config.ts
npx --no-install playwright test --config playwright.distributions.config.ts --grep "stored detail navigation"
npx --no-install playwright test --config playwright.registration.config.ts --project coordinator --grep "coordinator review handles"
```

Browser checks use the real Next.js routes, route guards and browser Supabase SDK
with loopback Auth and synthetic HTTP/service fixtures. They do not establish deployed Edge behavior,
database persistence, SQL transaction safety or RLS execution.

## Remaining release verification

No application requirement identified in these two integration subtasks requires
another screen or replacement API. Live Supabase verification remains blocked:
this checkout has no configured disposable database, PostgreSQL/Supabase CLI or
Docker. The existing rollback-only pgTAP suites and deployed synthetic-session
checks must still verify real registration/directory persistence, review
transactions, permission enforcement and assignment/pickup history. Do not run
fixture writes against real household data. No migration or permission changes
were needed in this review.

Jira statuses were read for scope only and were not changed. Changes are local
for review; no push, merge or deployment was performed.
