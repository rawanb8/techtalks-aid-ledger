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
  endpoints. No QR backend, migration, or reporting feature is supplied here.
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

Ten targeted pgTAP assertions ran in a rolled-back synthetic transaction.
Both authenticated roles were denied direct deactivate and reactivate updates.
Inactive and confirmed-duplicate households could not receive a new assignment.
Privileged status changes preserved historical pickups, and restoring an inactive
household to active restored assignment eligibility. The application has no
protected coordinator deactivate/reactivate operation. Keep browser grants
unchanged while the team confirms the lifecycle design. Rejection at actual
pickup time depends on AID-186 and remains unverified.
[Lifecycle TAP output](evidence/sprint4/beneficiary-lifecycle.tap)

## Release checks still open

- Test the directory and review end to end with authorized staff against the
  approved Supabase deployment. The browser fixture and real database tests
  verify different boundaries. AidLedger-Dev responded 204 to both registration
  and review preflights. Authenticated hosted browser checks require synthetic
  staff access.
- AidLedger-Dev returned 404 to the pickup verification and status preflights.
  AID-186 must deliver the protected pickup endpoints. Verify real first and
  repeat pickups, atomicity, rate limiting, coordinator history, and mobile
  HTTPS device behavior before enabling R4 for live use.
- AID-180 and AID-182 cover the dedicated R5 report. AID-183 and AID-196 cover
  the real staged R1–R5 acceptance run. TDD T-06 requires 10 eligible assigned,
  6 collected, 4 pending, and a separate zero-pickup case with access checks.
- Rawan's final approval and the internship's submission logistics are open.
  The PRD template calls for a single collaboratively reviewed PRD submitted
  by the team leader. The TDD template calls for one coherent team TDD with
  architecture and ER diagrams and synthetic examples. The internal Notion
  source was inaccessible through the connected web lookup. Confirm the
  deadline, intake channel, naming and other package requirements before
  submission.
