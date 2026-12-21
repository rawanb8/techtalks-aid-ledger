# Focused performance pass

The later [authentication/navigation follow-up](auth-navigation-performance.md)
records request-scoped deduplication and its separate before/after measurements.

Based on `285ebbb` on `fix/performance-optimization`. Changes remain local for
review. No commit, push, merge, deployment, migration or production configuration
change was performed.

## Changes

| Product file | Targeted optimization |
| --- | --- |
| `src/features/distributions/aid-items.ts` | Fetch round metadata and fully paginated aid items concurrently, between the existing fresh coordinator checks. Item writes use the SDK session instead of an extra Auth HTTP preflight. |
| `src/features/distributions/activate-round.ts` | Use the SDK session before invoking the protected transition endpoint. |
| `src/features/distributions/round-assignment.ts` | Use the SDK session before invoking the protected assignment endpoint. |
| `src/features/distributions/distribution-invalidation.ts` | Add an item-only refresh channel; retain the existing global refresh API for lifecycle, assignment, pickup and uncertain-outcome reconciliation. |
| `src/features/distributions/use-distribution-reads.ts` | Subscribe reads to their resource, preserving query/session invalidation, aborts, retries and loading behavior. |
| `src/features/distributions/components/RoundItems.tsx` | Confirmed item writes refresh their stored snapshot without remounting round details or refetching assignments/totals. Unknown outcomes still require authorized reconciliation. |

An item mutation does not mutate assignments or pickups. Their mounted view and
verified totals now survive that unrelated mutation. The item snapshot still
rereads items and round status before allowing another action. Global lifecycle
changes and explicit recovery continue to invalidate all distribution reads.

No UI styling, loading indicators, API envelope, database permission or QR/recovery
logic changed. Session lookup is an inexpensive client-side prerequisite, not an
authorization decision. The invoked Edge Functions still verify Auth and trusted
staff role, and database operations retain RLS/RPC enforcement. Revoked/forbidden
requests are rejected by those authorities. No new shared data cache, role TTL or
cross-request server session cache was introduced; the SDK's existing user session
is reused. Sensitive reads retain their fresh role checks before and after reading.

## Production-mode measurements

Chrome, `next build` then `next start`, synthetic loopback upstream, identical
fixtures for original and optimized artifacts. Each row is the median of five
samples after one excluded warmup. Navigation measures dashboard → round list →
selected planned round until items and assignments render. Save measures clicking
Save until the stored item is visible and all visible reads settle.

The controlled fixture places the selected round first so scrolling does not
trigger varying prefetch work. Completion uses animation-frame DOM polling to
avoid assertion retry intervals quantizing the measurements. Local test fonts
were supplied consistently for both builds. These are real production-mode
application interactions with a synthetic upstream, not hosted Supabase/Vercel
latency or physical-device measurements.

| Workflow | Before | After | Interpretation |
| --- | ---: | ---: | --- |
| Save aid item, local upstream | 79ms | 59ms | 25% lower median |
| Save aid item, 80ms per upstream request | 891ms | 607ms | 32% lower median |
| Upstream requests per saved item | 15 | 7 | 53% fewer; no assignment or totals refetch |
| Navigation, local upstream | 950ms | 937ms | Essentially unchanged; no speedup claimed |
| Navigation, 80ms per upstream request | 2078ms | 2055ms | Essentially unchanged; no speedup claimed |

Save's Auth HTTP requests fell from five to two and profile queries from four to
two. Its protected mutation and stored item read are retained. These request
counts cover the fixture's observable upstream HTTP requests; they do not count
internal calls inside a deployed Edge Function.

Raw samples are in [the performance evidence directory](evidence/performance/).
Initial measurements involved scrolling and assertion backoff and were superseded
by the controlled comparison above. An experiment disabling eager record-link
prefetch reduced background requests but did not improve the navigation result
and made the initial local samples slower. It was reverted; prefetch is unchanged.

## Verification

- Initial focused Vitest run: seven files, 150 cases, 135 passed and 15 failed.
  The failures caught a callback incompatibility introduced by adding a resource
  argument to the existing global refresh function. Fixed by preserving its
  no-argument contract and adding a separate item refresh function.
- Follow-up: five files, 122/122 passed, covering the affected activation,
  lifecycle, item and refresh-hook tests plus protected round-management handler
  tests. Three other files already passed in the initial run and were not repeated;
  the previously passing hook suite was rerun after changing the refresh API.
  Counts overlap between runs and must not be added as distinct cases.
- Targeted browser regressions: 10/10 passed across coordinator and volunteer.
  Registration reload/404/cancellation, committed receipt recovery, first/repeated
  fake-camera pickup, lost-response recovery and closed-round read-only lookup.
- All four final controlled production benchmark runs passed, with five measured
  navigations and five measured writes in each run, plus excluded warmups.
- TypeScript and targeted ESLint passed. Original, optimized and final preserved-
  prefetch production builds passed. The separate controlled baseline artifact
  was built from the original source, then all working changes were restored.
- Existing permission denial, incomplete paging, authorization change during
  reads, double-submit, malformed receipt and unknown-outcome tests remain.

The harness extends only `tests/e2e/support/distribution-server.mjs`, adds
`playwright.performance.config.ts` and `tests/e2e/performance.spec.ts`, and adds
isolated performance route-type includes to `tsconfig.json`. Updated unit mocks
follow the session API; new checks verify parallel reads and that unrelated
round data stays mounted while global refresh and sign-out still invalidate it.

## Remaining bottlenecks and limits

Navigation still makes fresh proxy/server Auth and profile checks, plus protected
browser reads. Prefetch creates additional background checks. Their cost dominates
the measured navigation path; removing freshness checks or caching verified roles
across requests would need a separate security design and was not done.

The complete beneficiary directory is still fetched in pages before client-side
filtering; larger datasets may need server-side search/pagination. Real upstream
latency, query plans, Vercel cold starts, function region placement and deployed
fonts were not measured or changed in this focused pass.

The smaller request volume and shorter dependency chain apply to Vercel's same
client code, but no deployed Vercel improvement is certified. An approved preview
deployment and authenticated timing traces are needed for that comparison.
