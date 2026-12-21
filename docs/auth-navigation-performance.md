# Request-scoped authentication deduplication

Follow-up on `fix/performance-optimization`, based on `285ebbb` plus the earlier
uncommitted performance changes. This pass changes only server authentication,
its tests/benchmark fixture and this evidence. Earlier CRUD optimizations remain
intact. Nothing was committed, pushed, merged or deployed.

## Cause and change

`React.cache` already shares staff verification between the layout and page in
one server render. It cannot share its result with the separate Proxy runtime.
Previously a coordinator-only page checked Auth and the database profile in both
places; shared pages repeated Auth while reading the profile once.

`proxy.ts` now forwards an authenticated, cookie-bound internal request assertion.
`src/lib/auth/request-handoff.ts` uses Node's standard HMAC implementation to
authenticate it. `src/lib/auth/server.ts` verifies that assertion before reusing
the proxy's work within the render's existing React cache.

- Coordinator-only routes carry the freshly verified Auth identity and database
  staff profile. The page still enforces its actual route's role permissions.
- Shared routes carry only the verified Auth identity. The server reads and
  validates the current staff profile once. Unused shared-route prefetches do not
  acquire an extra profile query.
- Proxy still verifies Auth on every request, including prefetches, and checks the
  current database role for coordinator-only routes. A replayed client assertion
  does not skip those checks. There is no cache of roles across requests.
- Incoming assertions are removed/replaced. Only request headers are overridden;
  the assertion is not a response header, cookie, browser-storage value or URL.
  Production-mode tests check that internal transport headers are absent from
  public responses. Supabase clients do not forward this header to APIs.
- Cookies bind the assertion to the current session, including proxy-refreshed
  cookies. A 15-second transport expiry and one-second clock-skew tolerance bound
  its validity. This is not an Auth revalidation interval: each new request is
  freshly verified by Proxy before a new assertion is issued.
- Missing/invalid configuration, absent/modified/expired assertions, cookie or key
  mismatch fall back to the original fresh server verification. Missing or invalid
  database profiles still deny access. Cookie/cache headers and matchers remain.

No loading state, UI, route permission, RLS policy, API operation or recovery
workflow changed. No dependency or database changes were needed.

## Production-mode measurements

Chrome and `next start`, synthetic loopback Auth/database service, five samples
per workflow after an excluded warmup. Before uses the production artifact from
the previous pass; after includes this handoff with an ephemeral test-only key.
The same workload is measured with local responses and with an explicitly
simulated 80ms delay per upstream request. Fonts use the same test responses.
These are not deployed Vercel measurements or cold-start tests.

| Request or navigation | Local before → after | 80ms upstream before → after |
| --- | --- | --- |
| Coordinator Dashboard HTTP render | 54 → 69ms | 332 → 239ms |
| Coordinator Reports HTTP render | 43 → 56ms | 409 → 232ms |
| Coordinator Dashboard → Distributions browser navigation | 592 → 300ms | 727 → 523ms |
| Volunteer Dashboard HTTP render | 38 → 44ms | 314 → 237ms |
| Volunteer Dashboard → Beneficiaries browser navigation | 380 → 255ms | 664 → 634ms |

Local standalone HTTP render timings regressed by 6–15ms in this small run; fewer
network calls do not guarantee a local timing improvement. Browser prefetch work
and timing vary. The clearest controlled latency gains are Reports rendering
(43% lower median) and coordinator navigation (28% lower). Do not generalize
these five-sample results into a universal hosted speedup.

Every measured after HTTP render made **one Auth request and one profile query**.
Previously shared pages made two Auth requests plus one profile query;
coordinator-only pages made two of each. Every independent request is freshly
verified; the benchmark asserts this rather than accepting zero checks from cache.
Background prefetches remain separate requests and are not bypassed.

Raw samples are under [auth-navigation evidence](evidence/auth-navigation/).

## Verification

- `npm test -- tests/unit/proxy.test.ts tests/unit/auth-server.test.tsx tests/unit/auth-request-handoff.test.ts`: **89/89 passed**.
- Coverage includes guest denial, all existing route guards, trusted database
  roles, malformed profiles, forged/replayed assertions, role changes, revoked
  sessions, cookie binding/refresh, missing/rotated keys, expiry, fallback, shared
  identity/profile separation and unchanged response cache headers.
- Before and final after production benchmarks each passed for both roles at
  both latency settings. They also verify volunteer/guest restrictions and that
  internal assertions do not reach the client.
- A separate production-mode coordinator run with the key explicitly absent
  passed, verifying the fallback still authenticates requests and denies guests.
- TypeScript, targeted ESLint and final production build passed. Only relevant
  Auth/authorization regressions and navigation measurements were run; CRUD/QR
  suites were not repeated.
- The new benchmark initially waited for retained hidden dashboard content to
  disappear. That assertion was corrected to wait for the visible target heading;
  those failed attempts are not successful measurements.

The new benchmark is `playwright.auth-performance.config.ts` with
`tests/e2e/auth-navigation.spec.ts`. Its existing loopback server creates an
ephemeral key only when `AIDLEDGER_AUTH_HANDOFF_TEST=1`. That flag is test-only;
product code reads only the server configuration below. No real key or assertion
is logged or stored in the evidence.

## Enabling after review

Set **`AIDLEDGER_STAFF_HANDOFF_SECRET`** to the same private, random, base64url
32-byte-or-longer key in both the Proxy and server runtime of the target deployment.
It must be a separate server-only key, not a `NEXT_PUBLIC_*` value or a reused
Supabase credential. For example, generate a key locally with:

```sh
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Store it privately in the target environment and redeploy the reviewed revision.
The same deployment must use the same key across its regions/instances. If keys
are absent, invalid or temporarily inconsistent during rotation, fresh verification
continues and the optimization is skipped. No production setting was changed by
this pass. Vercel latency, cold starts and region placement remain unverified.
