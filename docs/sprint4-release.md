# Sprint 4 release record

Candidate evidence as of 13 December 2026. Baseline `48f720f` includes the merged
Sprint 3 QR preparation and distribution work. This record covers Rama's five top-level items and six
assigned Sprint 4 subtasks. The R4 and R5 staging workflow remains open.

Feature commits: `f2db306` (directory and review evidence) and `9d9b4f3`
(QR frontend), plus `cf2703a` for the rejection cases. These build on `cd8541b`, which includes the merged
[reporting contract](AID-188-reporting-contract.md).

## Changes

- AID-74 adds a status filter to the existing authenticated beneficiary
  directory, which retains family-name and UUID search, authorized database
  reads, and loading, empty and retry states.
- AID-68 and AID-75 retain the merged duplicate detection and review path.
  Browser checks cover a refreshed review queue after confirm or dismiss.
  Database checks cover staff visibility, auditing, committed decisions and a
  repeated resolution conflict.
- AID-184 adds locally generated opaque QR cards and a protected pickup screen.
  The scanner uses `html5-qrcode` 2.3.8 and authorized active rounds. It checks
  eligibility before enabling explicit confirmation and uses protected
  reconciliation when the response is lost. The scanner is enabled through
  `AIDLEDGER_QR_PICKUP_ENABLED=1` in environments with verified pickup
  endpoints. The QR backend and migration were subsequently merged through PR #36. Reporting was merged through PRs #35 and #37.
- AID-185 refreshes the README, shared PRD and TDD status, and
  [synthetic demo script](sprint4-demo.md).

## Verification

| Check | Evidence |
| --- | --- |
| Dependency inspection | `npm ls --depth=0` identified the installed top-level dependencies. The local install lists optional platform packages as extraneous. No package manifest or lockfile changes. |
| Static checks | `npm run lint` and `npm run typecheck` passed. |
| Unit tests | `npm run test -- --maxWorkers=2 --testTimeout=30000`, 626 passed across 37 files. |
| Deno Edge handlers | `deno test --config supabase/functions/deno.json --frozen supabase/functions`, 4 passed. The npm download timed out, and the official GitHub binary ran the suite successfully. |
| Production compilation | `npm run build`, optimized production build completed. |
| Registration, directory, review and pickup browser tests | `npm exec -- playwright test --config playwright.registration.config.ts`, 38 passed and 4 coordinator-only cases skipped for the volunteer project. Executed the application with loopback Auth and HTTP fixtures and a synthetic Chromium camera stream. |
| Distribution browser regression | `npm exec -- playwright test --config playwright.distributions.config.ts`, 30 passed, including stored round details, creation, assignment, role controls and collectible pending totals. |
| Database | `psql -X -h 127.0.0.1 -p 55483 -U postgres -d postgres -v ON_ERROR_STOP=1 -qAt -f <suite>`, all 296 pgTAP checks from the nine checked-in suites passed against the migrations on an isolated PostgreSQL 18 database with test Auth roles. No hosted database was written. |
| Committed data readback | Two independent `psql` connections committed and then read four synthetic households and confirm/dismiss decisions. One plausible match per duplicate pair, unique tokens, coordinator review access, volunteer review denial and guest directory denial were checked. |
| R2 benchmark | 500 synthetic inputs, 100 of 100 seeded matches detected and 0 of 400 distinct households flagged. This measures the checked-in fixture. |

## Beneficiary lifecycle evidence (AID-212)

The protected coordinator deactivate/reactivate operation was implemented
and pushed directly to main at commit `8474d81`.

- All 14 lifecycle pgTAP assertions passed.
- All 629 unit tests passed at the lifecycle revision.
- 68 applicable Playwright tests passed, with four role-specific skips.
- Lint and production build passed.
- Migration `20261213000100` is applied on AidLedger-Dev.
- The `change-beneficiary-status` Edge Function is deployed.
- Lifecycle CORS was configured for localhost development.
- Live coordinator deactivation and reactivation both succeeded.
- Both status transitions persisted after browser refresh.
- Assignment eligibility, authorization, auditing and historical pickup
  preservation were verified by local database tests.

Live ineligible-household QR pickup rejection was verified on 13 December 2026.

## Live verification update - 13 December 2026

Verified manually against AidLedger-Dev using synthetic household records:

- Authorized coordinator login and beneficiary directory.
- Beneficiary registration, search and status filtering.
- Registration persistence after page refresh.
- Duplicate detection, confirmation and dismissal.
- Duplicate review decisions persist after refresh.
- Coordinator household deactivation and reactivation.
- Lifecycle status persistence after refresh.

After integrating teammate changes through revision `74e8316`:

- 46 QR pickup handler unit tests passed.
- ESLint, TypeScript and production build passed.
- `verify-pickup` and `pickup-status` are deployed on AidLedger-Dev.
- QR migration `20261213000200` is applied.
- Both QR endpoint CORS preflights returned HTTP 204.
- The QR verification page opened successfully with the local feature flag.

## Release checks still open

- Physical mobile HTTPS and live lost-response recovery remain pending.
- Distribution creation currently reports an unresolved previous creation.
  Coordinate reconciliation and deployment with the distribution owners.
- Physical mobile HTTPS camera and lost-response verification remain open.
- Reporting migration `20261213000150` and the dedicated reporting endpoint
  were not deployed at the recorded environment inspection.
- Complete staged R1-R5 acceptance, including TDD T-06:
  10 eligible assigned, 6 collected and 4 pending.
- Obtain Rawan's approval and confirm TechTalks submission requirements.
- Record the approved staging revision and final synthetic demonstration.
- Production QR activation remains subject to the team release gates.


## Live QR acceptance results - 13 December 2026

Environment: AidLedger-Dev
Distribution: QR Test Round (synthetic)

| Test | Result |
| --- | --- |
| Family 01 - First pickup | PASS |
| Family 01 - Repeated pickup rejection | PASS |
| Family 02 - Ineligible household rejection | PASS |

Screenshots were captured for all three scenarios.
PRD and TDD updates are completed.
Physical mobile HTTPS testing, live lost-response recovery,
R5 acceptance and final release approval remain pending.