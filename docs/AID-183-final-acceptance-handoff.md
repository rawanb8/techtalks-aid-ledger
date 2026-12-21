# AID-183 final acceptance handoff — 21 December 2026

## Verified repository and CI

- Latest fetched `origin/main`: `4f6c6340ada3d11e778f278c0d43a63baf742297`. AID-216, AID-217, and AID-219 commits are ancestors of this revision.
- [GitHub Actions run 50682519798](https://github.com/rawanb8/techtalks-aid-ledger/actions/runs/50682519798) completed successfully for that exact commit. The workflow uses a synthetic public Supabase configuration and loopback browser fixtures; it does not authenticate to staging or prove persisted acceptance.
- The source contains protected creation, assignment, lifecycle, item, pickup, and report handlers. Existing browser fixtures cover the 10/6/4 and zero-pickup displays, authorization, negative pickup paths, and recovery; their seeded/in-memory state is not a live result. No redundant local suite was run for this read-only handoff.
- The checkout has no `.vercel/project.json` or tracked `vercel.json`. Only names of local public Supabase environment variables were inspected; neither their values nor an approved target was used. No staging deployment URL, Vercel project session, approved synthetic staff accounts, or staging test data is available here. **Live deployment URL: unverified.**

## Pending live acceptance

None of the following is verified against a persisted staging environment at the tested commit:

- Sign in as coordinator and volunteer, exercise expiry/re-authentication, and verify protected API, RLS, and guest denial.
- Create a planned round; assign nine eligible households; activate; assign a tenth; confirm six distinct QR pickups; reload the round and report and independently read 10 assigned / 6 completed / 4 pending from the staging database.
- Prove a separate ten-assignment zero-pickup round reports 10 / 0 / 10.
- Exercise invalid, repeated, wrong-round, ineligible, and unassigned QR cases; verify no extra pickup rows.
- Exercise lost responses and recovery for creation, assignment, lifecycle/item mutations, and pickup confirmation, checking persisted state before retry.
- Record HTTPS staging URL and deployed commit/IDs, target migration and Edge Function revisions, approved origins/Auth callback settings, physical mobile camera result, and rollback deployment ID. No production change or deployment was attempted.

## Inputs and ownership required to continue

**Rawan:** identify and authorize a synthetic-only staging Vercel URL/project and its exact deployed Git commit; grant a test-capable Vercel session or provide read-only deployment/build evidence; provide synthetic coordinator and volunteer sign-in method/accounts plus permission to create test rounds and pickups; confirm the public Supabase project is the approved staging target and provide its URL/project ref; approve the test window and data cleanup approach. Confirm the expected Google OAuth redirect/Site URL and staging origin.

**Yasmine:** provide the target Supabase migration history and deployed Edge Function inventory/revisions for `create-distribution`, `manage-round-assignment`, `manage-distribution-round`, `verify-pickup`, `pickup-status`, and `round-report`; confirm the staging origin allowlists, QR feature gate, role/RLS policy, rate-limit behavior, and a safe way to inspect persisted round/assignment/pickup/report rows and test six synthetic QR tokens. A read-only SQL Editor result or supervised shared staging session is sufficient; service-role secrets should remain in the project, not in this repository.

Once these inputs exist, run the existing staging acceptance matrix and attach a timestamped result for every step, the actual deployment URL/ID, tested commit, database readback and negative-case evidence to AID-183. CI success and the historical fixture evidence remain separate from live acceptance.
