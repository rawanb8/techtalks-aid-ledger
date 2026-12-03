# AID-167 | Test distribution reads and usability

Attach targeted browser and integration evidence before Done.

| Command | Outcome on 4 December 2026 |
| --- | --- |
| `npm run lint` | Passed. |
| `npm run typecheck` | Passed after the production build. The nonincremental check also passed. |
| `npm run test -- --maxWorkers=2 --testTimeout=30000` | 294 tests passed across 25 files. |
| `node node_modules/@playwright/test/cli.js test --config=playwright.distributions.config.ts` | Nine browser scenarios passed in desktop Chrome. |
| `npm run build -- --webpack` | Passed using loopback-only Supabase settings. |
| Live Supabase | Pending an approved disposable project, deployed R3 contracts and role fixtures. |

The preliminary typecheck surfaced inference of optional round data. The
authoritative detail hook now specifies the round type. Two preliminary list
tests expected a hyphen instead of the existing en dash in result ranges.
The corrected tests passed in the full suite. The default Turbopack production
build was outside this pass. The configured Next.js development server ran
successfully for Playwright.

## Coverage

- The existing adapter tests send SDK requests through a mocked HTTP transport.
  They cover authorized list, detail and assignment projections, special
  character handling, stable ordering, exact filtered totals, invalid and absent
  round IDs, empty results and offset recovery. Hook tests cover session
  changes, stale responses, abort, retry and refresh.
- `authoritative-distribution-ui.test.tsx` covers the debounced list,
  combined query, filters and sorting, range and page reset, retry,
  stored assignment rows, missing related information, authorized pickup
  statistics, unknown pickup state, empty results and concealed round actions.
- `assignment-submission.test.tsx` verifies in-flight locking, partial
  confirmation, selective clearing and retry, safe failure copy, retained
  selections and uncertain outcomes.
- The Playwright suite verifies the guarded demo workspace through a local
  Auth/PostgREST fixture. It covers planning and review, assignment history,
  keyboard and focus behavior, loading navigation, empty states and recovery.
  The five viewport runs verify no horizontal page overflow and exercise long
  round and household names.
- Existing route/auth tests exercise coordinator restrictions. Repository
  review confirmed no changes to route guards, migrations or browser write
  permissions. The new UI uses minimal fields and generic failure messages.

## Screenshots

Representative screenshots are committed under
[`docs/evidence/AID-166`](evidence/AID-166). The complete local run also
generated 25 PNGs under `build/distributions-*.png` (list, long-name list,
household picker, long-name picker and review at 360, 390, 768, 1024 and 1440px).
The browser suite uses synthetic demo data. The authoritative list/detail and
protected feedback boundaries were verified through injected fixtures in
component tests. Attach representative captures and this document to AID-167.

Continue with Aya in an approved disposable environment to verify actual RLS
visibility, filtered counts, deployed PostgREST relationship shape and protected
write outcomes. Assessment: independently verified, pending live integration
evidence. Recommended Jira status: In Progress.
