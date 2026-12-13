# Sprint 4 final integration and release handoff

This record supersedes older implementation-availability statements in the
Sprint 4 release notes. Inspection date is 13 December 2026.

## Revision and implementation

Fetched main was `e7e89bd`. AID-182 merged through PR #35, AID-183 through
PR #34, reporting backend through PR #37, QR backend through PR #36, and
round lifecycle backend through PR #40. The previous reporting/distribution
integration commit `317e246` was still on its feature branch. This branch merges
it as `734aa1eed4bd449aa515254a0680957f8b8c5970`.

The final application revision tested is
`62b450aa1edb3216423ad64569244ccbfc0d9c09`. Commit `a0d6886` adds CI only.
Subsequent handoff edits contain verification evidence.

| Boundary                  | Executable implementation and integration                                                                                                                                                                                                                   |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1 registration/directory | register-beneficiary handler, protected persisted directory reads, validation, search/filter and QR card on the registration receipt                                                                                                                        |
| R2 duplicate prevention   | review-duplicate handler and coordinator review UI, duplicate detection and eligibility checks                                                                                                                                                              |
| R3 API-05/API-08          | create-distribution and manage-round-assignment handlers, authoritative candidate/membership RPCs, protected UI, stable creation keys and uncertain-write reconciliation                                                                                    |
| Round activation          | manage-distribution-round handler from AID-211, shared round-management parser and lifecycle SQL. Added coordinator planned-round activation UI with confirmation, duplicate-click protection and required stored-status reload after an uncertain response |
| R4 AID-186                | verify-pickup and pickup-status handlers/indexes, shared pickup pipeline, SQL verify_pickup/read_pickup_status and rate limiter. Existing scanner consumes their exact response shapes and reconciles lost confirmations                                    |
| R5 API-12                 | round-report handler/index, distribution_round_report RPC and shared parser. Server reporting sends the verified coordinator's token, uses no-store, validates whole-round counts, redirects on denial and supports refresh/retry                           |

Creation now invalidates distribution reads. Assignment and confirmed/reconciled
pickups already invalidate those reads. Existing AID-183 QR navigation, staff
authorization and direct-write/RLS boundaries are preserved. No teammate-owned
backend logic or migrations changed.

Migration versions are unique in the current source. Lifecycle remains
`20261213000100`, reporting is `20261213000150`, pickup is
`20261213000200`, and round lifecycle/items is `20261213000300`.
Hosted migration history remains unverified.

## Executed checks

| Check                                                        | Exact revision and result                                                                                                                                             |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full Vitest, once, npm test -- --maxWorkers=2 --reporter=dot | At 734aa1e, 873/873 passed across 43 files. This preceded the activation UI addition                                                                                  |
| Focused final Vitest                                         | At 62b450a, 162/162 passed across 7 files covering activation, round management, authoritative details, reporting transport/UI and QR transport/handlers              |
| TypeScript and ESLint                                        | Passed at 62b450a                                                                                                                                                     |
| Production build                                             | Passed at 62b450a, generated 15/15 pages                                                                                                                              |
| Database runner preparation                                  | scripts/sql-editor-tests.mjs generated build/final-release-db-checks.sql. SQL assertions were not executed                                                            |
| CI configuration                                             | verify.yml parses and passes Prettier. Runs static checks, unit tests, build and both isolated browser suites on PRs/main. Hosted GitHub Actions execution is pending |

At application revision 62b450a, Playwright with
`playwright.distributions.config.ts` passed 37/37 checks, including activation,
10/6/4, 10/0/10, refreshed eligibility and role denial.
`playwright.registration.config.ts` passed 38 checks with 4 existing
coordinator-only exclusions in the volunteer project. Camera frames and
HTTP/database upstreams are synthetic. No new exclusions were introduced.
Changed-file formatting and git diff checks passed. Git-normalized application
content remains the tested 62b450a revision.

Focused files are `round-activation.test.tsx`, `round-management.test.ts`,
`authoritative-distribution-ui.test.tsx`, `report-source.test.ts`,
`reporting.test.tsx`, `pickup-handlers.test.ts`, and `pickup-api.test.ts`.
The full suite includes registration, directory, creation, assignment,
idempotency, membership and access-control regressions.

Existing Vite/module, React act, synthetic Auth error, multiple-client and
getSession user warnings were emitted. Server reporting checks the trusted
Auth user/profile before obtaining the token, and the backend verifies it again.
No assertions were weakened or new skips added.

## Hosted evidence and acceptance gaps

Read-only probes targeted the project configured in local environment settings,
`ibuzlhdituhwkrclrwfj.supabase.co`. Its approval as the isolated staging target
could not be established. Only a public URL/key were available. No staff
credentials, direct database credentials, local PostgreSQL/Docker tools or
Vercel project session were available.

| Function                  | OPTIONS with localhost:3000 Origin | Guest request |
| ------------------------- | ---------------------------------- | ------------- |
| register-beneficiary      | 404                                | 404           |
| create-distribution       | 404                                | 404           |
| manage-round-assignment   | 404                                | 404           |
| manage-distribution-round | 404                                | 404           |
| round-report              | 404                                | 404           |
| verify-pickup             | 403, no allow-origin header        | 401           |
| pickup-status             | 403, no allow-origin header        | 401           |

These results establish reachability and denial only. A gateway 404 does not
prove deployment state in another project. The localhost origin is rejected by
the QR services. The approved HTTPS staging origin and its CORS policy remain
unverified. Historical AidLedger-Dev results in sprint4-release.md were recorded
by teammates and were not reproduced here.

| Acceptance requirement                                 | Current evidence and remaining hosted verification                                                                                                                     |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 10 registered and assigned, 6 pickups, 4 pending       | Fixture browser totals use seeded memberships/pickup history. Live registration of ten, six real confirmations and committed independent database readback remain open |
| Zero pickups                                           | Fixture 10/0/10. Live report and database readback remain open                                                                                                         |
| Invalid/repeated/wrong-round QR; ineligible/unassigned | Scanner parser, handler and browser fixtures cover rejection paths. Target database enforcement remains unexecuted here                                                |
| Guest/volunteer denial                                 | Trusted page guards, handler fixtures and browser checks. Guest QR endpoints return 401. Authenticated hosted role checks remain open                                  |
| Concurrent pickup confirmations                        | SQL source uses locks and uniqueness, with checked-in database/concurrency evidence from teammates. No two-session database race was executed in this task             |
| Lost responses/reconciliation                          | Fixture UI and transport checks. Persisted hosted outcome and safe retry remain open                                                                                   |
| Reports denied to guests/volunteers                    | Page and handler tests. Hosted dedicated endpoint currently returns 404                                                                                                |
| Physical mobile HTTPS camera                           | Synthetic Chromium camera fixtures only. Real device run remains open                                                                                                  |

## Deployment and rollback

No vercel.json or local Vercel project link exists. Existing Next.js build
configuration uses server Auth cookies, Proxy and dynamic protected routes.
The repository previously had only .github/workflows/.gitkeep. The new workflow
uses synthetic public configuration and loopback services, with no deployment
steps or hosted secrets.

Before release, the owner must confirm the approved Vercel project/domain,
repository root, Node 24/build settings, Preview/Production environment scope,
and the target Supabase project's reviewed migration history and Edge inventory.
Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY for that target.
Keep service-role keys in Edge secrets. Match ALLOWED_ORIGINS to approved HTTPS
origins. Verify Supabase Auth Site URL/redirect allowlist and Google OAuth
callback through /auth/callback using approved synthetic coordinator/volunteer
accounts. Keep AIDLEDGER_QR_PICKUP_ENABLED unset until target pickup acceptance
and release approval. Record actual deployment IDs and run the full persisted
R1-R5 acceptance matrix before production promotion.

Rollback preparation must record the previously approved Vercel deployment ID
and environment settings. With owner approval, disable the scanner flag and
redeploy/promote that previous deployment. The application integration baseline
734aa1e is available as a code reference preceding the activation UI. Its hosted
deployment approval is not established. Retain assignments, pickups and audit
history. Database changes require backend-owner review and an approved forward
fix or rollback plan. No migration rollback, function deletion, account
creation, live configuration change or production deployment was performed.

## Jira evidence

| Issue                                                                   | Evidence in this handoff and repository                                                                                                                                                                             |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [AID-67](https://rawanb248-1795022062951.atlassian.net/browse/AID-67)   | Registration/directory/QR card integrated. Full unit and registration browser evidence. Current hosted registration endpoint returns 404, and persisted live acceptance remains open                                |
| [AID-119](https://rawanb248-1795022062951.atlassian.net/browse/AID-119) | Approved API-05/API-08 transports, typed authoritative reads, eligibility/membership, stable keys, error/reconciliation handling and refreshed counts                                                               |
| [AID-120](https://rawanb248-1795022062951.atlassian.net/browse/AID-120) | Production build succeeds. Read-only endpoint evidence above. Deployment, synthetic staff credentials and committed hosted readback remain release dependencies                                                     |
| [AID-121](https://rawanb248-1795022062951.atlassian.net/browse/AID-121) | Exact test revisions/results above, browser regression, changed-file checks and CI workflow                                                                                                                         |
| [AID-182](https://rawanb248-1795022062951.atlassian.net/browse/AID-182) | Merged reporting UI connected to API-12, validated metrics, loading/empty/errors/retries, denial and refresh tests. Live endpoint acceptance remains open                                                           |
| [AID-183](https://rawanb248-1795022062951.atlassian.net/browse/AID-183) | Merged QR navigation, approved activation integration, fixture workflow checks, hosted endpoint inventory, CI and deployment/rollback handoff. Staged persisted R1-R5 and approved Vercel deployment remain blocked |

Aya's independently actionable frontend integration and local release checks
are complete subject to the results recorded here. Release acceptance remains
open for credentials, target deployment/configuration, persisted staging
verification, real-device testing, review and approval.
