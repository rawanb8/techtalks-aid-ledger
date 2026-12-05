# AID-163 distribution read hooks

Implemented on `feature/AID-163-distribution-read-hooks` from `dad6601` on 3 December 2026. The hooks are available for later client integration. The current distribution screens still use the local session provider.

## Files and interfaces

- `src/features/distributions/distribution-read.ts` defines the injectable `DistributionReadAdapter`, the shared-client implementation and the read projections.
- `src/features/distributions/use-distribution-reads.ts` exports the following client hooks. Each accepts an optional adapter as its last argument. Keep injected adapter instances stable between renders.
- `tests/unit/distribution-read.test.ts` exercises the installed Supabase SDK with a mocked HTTP transport. `tests/unit/distribution-read-hooks.test.tsx` exercises hook lifecycle with a mocked adapter.
- `docs/AID-163-distribution-read-hooks.md` records verification and handoff.

| Hook                                     | Inputs                                                                                                                                  | Data                                                                                |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `useDistributions(query?)`               | Optional `search`, `status` (all or one of the four round statuses), `sort` (`date-desc`, `date-asc`, `name-asc`), and one-based `page` | Round page with `rows`, `page`, `pageSize`, `pageCount`, and exact filtered `total` |
| `useDistributionDetails(roundId)`        | Round UUID                                                                                                                              | Round row or `not-found` for an absent or RLS-hidden record                         |
| `useRoundBeneficiaries(roundId, query?)` | Round UUID, optional one-based `page` and `pageSize`                                                                                    | Assignment page with exact visible assignment total for that round                  |

All hooks provide `loading`, `success`, `error`, `retry()` and `refresh()`. Paged reads also provide `empty` with zero total, and detail provides `not-found`. Refresh clears the displayed data while repeating the current query. Errors contain a display-safe message and a stable code.

## Confirmed reads and security

- API-06 selects `id`, `name`, `distribution_date` and `status` from `distribution_rounds`. List uses case-insensitive literal name search with metacharacters escaped, stable ID tie-breaking and 15-row pages. Detail validates the UUID before querying.
- API-11 reads `round_beneficiaries` and embeds a minimal beneficiary projection (ID, family name, area, status) plus the pickup ID and timestamp visible through the unique pickup foreign key. The joins preserve assignment rows when a related record is hidden. Pickup visibility is coordinator-only under the checked-in RLS. A null pickup means no visible record. The query keeps historical assignments for inactive and duplicate beneficiaries and omits phone numbers and QR tokens.
- Assignment pages default to 25 and accept sizes from 1 through 100 after normalization. Both paged reads use exact counts and clamp out-of-range requests using the filtered total. Missing count headers become errors. The returned page reflects any clamp.
- Reads use the existing browser client and its current user session. Each hook waits for initial auth, clears previous data on a session change and aborts superseded requests. Results are scoped to one query and auth state. Supabase RLS and the existing coordinator route guards still enforce authorization.

## Handoff

- **AID-164 list** can call `useDistributions` with the list controls, reset the requested page to 1 when search, status or sort changes, and use the returned page and exact total for pagination. The total belongs to the current filter.
- **AID-165 detail** can use `useDistributionDetails` for round metadata and unavailable state, then `useRoundBeneficiaries` for membership on a visible round. Reset membership pagination when the round changes. Verify the embedded relationship shape and coordinator versus volunteer visibility against the intended Supabase environment before wiring the UI.
- **Shared client**. The browser and server factories in this checkout do not use a generated `Database` type. Aya's shared typed client was unavailable in the checked-out code, and coordination was not verified. Agree with Aya on the generated types and adopt them at the adapter boundary when available.
- **Counts**. The exact assignment result total counts visible assignment rows for one round. Round list and detail rows have no assigned/completed/pending fields. A backend aggregate projection remains unresolved for per-round completion/pending and unfiltered list status totals. Use an agreed, authorized whole-round query before displaying those statistics.

## Verification

The added tests cover list, detail and assignment reads, literal search, filtering, ordering, bounded pagination and recovery from an invalid offset, exact and missing counts, invalid IDs, empty and missing records, historical assignments, safe errors, retry and refresh, stale results, unmount and session transitions. The production build and unit verification do not exercise live Supabase.

| Command                                              | Result                                                                                                                                     |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run lint`                                       | Passed (exit 0).                                                                                                                           |
| `npm run typecheck`                                  | Passed (exit 0).                                                                                                                           |
| `npm run test -- --maxWorkers=2 --testTimeout=30000` | Passed (exit 0). All 288 tests across 23 files passed, including 14 added here.                                                            |
| `npm run build`                                      | Blocked (exit 1). The first run could not fetch existing Google Fonts. Network-enabled retries hit a Turbopack CSS worker startup failure. |

The unrestricted test run started before the implementation and hit existing suite timeouts and worker startup timeouts. A two-worker run with the default five-second timeout passed all new tests and timed out on five existing tests. The passing run raised the timeout through the CLI without changing configuration.

An isolated build from unchanged `dad6601` also failed while downloading existing Google Fonts. The Webpack fallback hit `EPERM` while creating generated output directories in both the feature checkout and an isolated copy. No production build succeeded in this environment.

Live Supabase verification was not performed. Attach this evidence to AID-163 and record Aya's shared-client coordination before moving the Jira task to Done.

## Sprint 3 re-verification

The freshly fetched origin/main remained at dad6601. The five AID-163 files were
present locally before this pass. No local or fetched AID-164 branch or AID-132
client was found. The existing read adapter remains the integration boundary.

`npm run test -- --maxWorkers=2 --testTimeout=30000 tests/unit/distribution-read.test.ts tests/unit/distribution-read-hooks.test.tsx`
passed 15 tests across two files on the starting implementation. These tests use
synthetic data and mocked transports. Historical build notes above describe the
earlier run. See AID-167 for the current regression results.

Jira requirement: coordinate the shared typed client with Aya. Assessment:
implemented, pending client integration and verification against an approved
test Supabase project. Recommended Jira status: In Progress.
