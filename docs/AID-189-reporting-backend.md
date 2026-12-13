# AID-189: protected reporting query and endpoint

Implementation handoff for API-12 under AID-180, reviewed 13 December 2026.
Branch: `feature/aid-189-reporting-backend`. Base:
`363e8d816e962af71986a5b6812a974b155fa4a8`.
Implements the [AID-188 contract](AID-188-reporting-contract.md) without changing
its wire fields or pending agreement. Aya's contract agreement, Yasmine's review
and fresh isolated database verification remain pending. No deployment or Jira
update was performed. Full independent acceptance remains AID-190.

## Audit and scope

The base contains PR #31's AID-179 helper/RPC and PR #32's shared `RoundStats`
extraction. [PR #33](https://github.com/rawanb8/techtalks-aid-ledger/pull/33)
merged AID-188 as `cd8541bc8ff39be0aaa792f4929ddfb039cddc28`, with head
`1998e4ca3a570a09d805cb5b5154358ce2c6d990`. Its available description retains
the pending agreements. Subsequent commits add R4 scanner/frontend work and
release/demo evidence; the reporting page remains a guarded placeholder.
The SQL stats/helper, creation/assignment handlers and statistics semantics
have not changed since AID-188's audited `48f720f` revision.

Read the existing AID-179/AID-150 documents, distribution backend/write security
contracts, migrations, read adapter, Edge handlers and tests before implementing.
There is no `supabase/config.toml` or checked-in GitHub Actions workflow in this
base. Existing functions use `supabase/functions/deno.json` for imports and
separate entrypoint/handler files. No generated Database client is present.
This task does not invent project-level Supabase configuration or modify the
R4 frontend, existing write behavior, historical migrations, table RLS or grants.

## Migration version correction after merge

The merged reporting migration originally shared version `20261213000100` with
`beneficiary_lifecycle`. Its filename is now `20261213000150_round_report.sql`;
SQL contents are unchanged. This leaves the lifecycle migration at
`20261213000100` and reserves no conflicting version at `20261213000200`.
The correction is local and uncommitted; it does not change a database's applied
migration history. Before applying migrations to an existing environment, inspect
its history and actual schema to establish which old-version migration ran.
If reporting already ran under the old version, reconcile history with the
environment owner before replaying the renamed file. No migration/history repair
or database execution was performed for this filename correction.

## Query, snapshot and privileges

The existing `public.distribution_round_stats(uuid)` returns counts only.
Combining that RPC with a separate metadata request would not provide the
single-snapshot report required by AID-188. A new forward migration adds
`public.distribution_round_report(p_round_id uuid)`, returning only:

```text
{ round: { id, name, distribution_date, status }, stats: RoundStats }
```

The function is `STABLE SECURITY DEFINER` with `search_path = ''` and
schema-qualified references. It checks `auth.uid()` and the existing trusted
`private.is_coordinator()` helper **before** null validation and round lookup.
The result SELECT constructs metadata and calls unchanged `private.round_stats`
for that same round. No duplicate count formula, cached counter, household/item
join or row pagination is introduced. All four stored round statuses are read.
No row means `AL404`; an existing empty round uses the helper's zero counts.

The report function, nested stats helper and role helpers are `STABLE`.
PostgreSQL uses the calling query's snapshot for their reads, including the
role guard and metadata/count query. This follows the documented
[PostgreSQL function snapshot semantics](https://www.postgresql.org/docs/current/xfunc-volatility.html).
The implementation has no business writes, row locks, volatile mutation calls
or receipt reads. A later request sees later committed data; this is not a
realtime subscription or proof of execution under concurrency in this task.

Default/public execution is revoked, as is execution for `anon`, `service_role`
and `authenticated` before granting only `authenticated` entry to the guarded
RPC. The authorized data scope matches existing coordinator metadata and stats
reads. No existing function grant, private-helper access, table grant or RLS
policy changes. As with the existing stats RPC, an authenticated caller can
invoke the guarded public RPC directly; authorization is enforced in SQL too.
It accepts no actor or role parameter. A service key cannot replace a user's
authenticated context.

## Edge boundary and runtime validation

`round-report/index.ts` creates a fresh Supabase client per request with
`SUPABASE_URL`, the server-provided public `SUPABASE_ANON_KEY`, and the incoming
Authorization header. Sessions are neither persisted nor refreshed, and no
service-role key is used. The handler verifies the token through `auth.getUser`,
reads `users.role` for that verified ID, and calls the reporting RPC using the
same caller context. Client metadata/role/actor claims cannot select the caller.
SQL rechecks the coordinator profile in its query snapshot; revocation committed
before that query is denied even if the earlier Edge profile read allowed it.

Order: origin/method handling, authentication, trusted coordinator profile,
input validation, optional configured limiter, then report lookup. Unauthorized
callers get no input/existence details. `OPTIONS` returns 204; other methods
return 405 with `Allow: GET, OPTIONS`. Supplied origins must match
`ALLOWED_ORIGINS`; all report responses use `Cache-Control: no-store` and
`Vary: Origin`. No new limiter is wired into the entrypoint; the existing
dependency convention supports a future configured shared durable limiter,
with 429 and integer `Retry-After` only when that limiter rejects a request.

Exactly one UUID `round_id` is accepted, normalized to lowercase through the
existing UUID validator. Empty, repeated, padded, malformed and unknown query
parameters are rejected. Bodies and nonzero Content-Length/Transfer-Encoding
body framing are rejected before lookup. No GET Content-Type is required.

`_shared/round-report.ts` introduces only report-specific request, payload,
response/error types and parsers. It imports the existing `RoundStats`,
`AssignReceipt['round']`, UUID parser, metadata parser and count parser.
Unlike an assignment receipt, report metadata accepts completed/cancelled
rounds. Returned round ID must match the request. Counts must be nonnegative
safe integers with `completed + pending <= assigned`. Invalid results fail
as a whole with 500. Runtime parsers copy only approved fields, discarding
PII, mutation receipts, extra fields or database diagnostics. Neither successful
nor failed responses contain individual assignments, pickups, QR tokens,
beneficiary names/phones or verifier identities. The handler logs nothing.

## Counts and examples

- `assigned`: all retained round assignments, including inactive/duplicate.
- `completed`: all assignments with persisted pickups, regardless of current
  household or round status.
- `pending`: active households without a pickup; a pending duplicate review
  alone does not exclude them.

Conceptual `uncollected = assigned - completed` and
`ineligible uncollected = assigned - completed - pending` are not wire fields.
Never substitute subtraction for pending or old creation receipts for a fresh
read. An ineligible uncollected household explains the gap; a previously
collected household remains completed after becoming inactive or duplicate.
Round status changes alone do not reclassify pending or erase history.

Request (synthetic ID; send a valid staff access token and public project key):

```http
GET /functions/v1/round-report?round_id=f1892000-0000-4000-8000-000000000001
Authorization: Bearer <access-token>
apikey: <public-project-key>
```

Success, HTTP 200:

```json
{
  "success": true,
  "data": {
    "round": {
      "id": "f1892000-0000-4000-8000-000000000001",
      "name": "Synthetic reporting round",
      "distribution_date": "2026-12-13",
      "status": "active"
    },
    "stats": { "assigned": 10, "completed": 6, "pending": 4 }
  }
}
```

Missing round, HTTP 404:

```json
{
  "success": false,
  "error": {
    "code": "ROUND_NOT_FOUND",
    "message": "This distribution round no longer exists."
  }
}
```

| Status    | Public code / meaning                                                                                                                                            |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 200 / 204 | Valid report / allowed preflight with no body.                                                                                                                   |
| 400       | `INVALID_INPUT`, including SQL `AL400`.                                                                                                                          |
| 401       | `SIGN_IN_REQUIRED`, missing/rejected token or JWT rejection during RPC.                                                                                          |
| 403       | `FORBIDDEN`, disallowed origin, non-coordinator/missing profile or SQL `AL403`.                                                                                  |
| 404       | `ROUND_NOT_FOUND`, SQL `AL404`, never a fabricated empty success.                                                                                                |
| 405       | `METHOD_NOT_ALLOWED`, includes Allow header.                                                                                                                     |
| 429       | `RATE_LIMITED`, only a configured limiter's rejection; Retry-After is exposed through CORS.                                                                      |
| 500       | `INTERNAL`, unexpected SQL errors or invalid/mismatched report results. No partial data.                                                                         |
| 503       | `SERVICE_UNAVAILABLE`, unavailable/thrown Auth/profile/RPC dependency, connection failure, timeout, missing RPC/schema-cache entry, or invalid limiter response. |

Known distribution SQL transient mappings are reused, with report-specific safe
messages and no mutation error details. Auth/profile infrastructure errors do
not become access denial. Unknown SQL errors do not become not-found. Supabase
gateway authentication failures can occur before the handler and use another
envelope; AID-190 must verify actual gateway/CORS configuration. No gateway
authentication change or hosted deployment was made here.

## Changed files

| File                                                  | Reason                                                                                       |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `supabase/migrations/20261213000150_round_report.sql` | Minimal protected read RPC, one snapshot, narrow execution grant.                            |
| `supabase/functions/_shared/round-report.ts`          | Minimal shared report types and strict input/result validation, reusing stats/round parsers. |
| `supabase/functions/round-report/handler.ts`          | Dependency-injected API-12 handler, authorization order, safe errors and CORS.               |
| `supabase/functions/round-report/index.ts`            | Request-scoped caller-token Supabase wiring and Deno entrypoint.                             |
| `tests/unit/round-report.test.ts`                     | Synthetic handler/contract tests; no database claims.                                        |
| `supabase/tests/010_round_report.test.sql`            | Rollback-only synthetic RPC, privilege, count and preservation coverage.                     |
| `docs/AID-189-reporting-backend.md`                   | Audit, architecture, integration/security handoff and actual validation evidence.            |

## Tests and evidence

Handler tests cover coordinator success, all four lifecycle states, 10/6/4,
zero pickups, empty, all completed, ineligible gap/zero pending, repeated fresh
RPC reads, no sensitive fields, strict queries/body framing, authorization
before input/lookup, missing/invalid/expired tokens, volunteer/missing profile,
CORS/methods, configured limiter, malformed results and safe dependency errors.
These mock RPC responses: the refreshed-count unit test proves fresh calls,
not an actual PostgreSQL pickup transaction.

SQL suite 010 contains 42 authored assertions covering persisted synthetic assignments/pickups, 10/6/4,
zero/empty/all completed, inactive/duplicate before and after pickup, active
pending review, refresh after pickup, lifecycle independence, shared-RPC parity,
guest/volunteer/profile/identity denial, grants, safe search path and STABLE
function metadata. It snapshots eight business tables and compares them after
reads to verify preservation. This is authored coverage pending execution.
The STABLE/catalog assertions verify the snapshot design when executed; they
do not simulate concurrent commits. Yasmine must independently validate races.

Commands ran from the project root on Node `v24.13.0`, npm `11.21.3` and Deno
`2.9.8`, using existing installed dependencies. No packages were installed or
changed. Tested base revision: `363e8d816e962af71986a5b6812a974b155fa4a8`.
All seven listed files are uncommitted working-tree additions and **are not
part of that revision**. No commit, push, merge, deployment or Jira/Notion update.

| Exact command                                                                                                                                                                                                                        | Actual result                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint`                                                                                                                                                                                                                       | Exit 0.                                                                                                                                                                                                          |
| `npm run typecheck`                                                                                                                                                                                                                  | First run exited 1: a new test's inferred union of header objects included undefined properties, incompatible with HeadersInit. Corrected that fixture; rerun exited 0.                                          |
| `npm test -- --maxWorkers=2 --reporter=dot tests/unit/round-report.test.ts` (sandbox)                                                                                                                                                | Exit 1; worker spawn EPERM, no tests executed.                                                                                                                                                                   |
| `npm test -- --maxWorkers=2 --reporter=dot tests/unit/round-report.test.ts` (approved retry)                                                                                                                                         | Exit 0; all 90 report tests passed.                                                                                                                                                                              |
| `npm test -- --maxWorkers=2 --reporter=dot` (approved outside sandbox)                                                                                                                                                               | Exit 1; 707 passed, 5 failed, 37 files reported (34 passed, 3 failed), plus one worker startup error. See failure details below.                                                                                 |
| `npm test -- --maxWorkers=1 --reporter=dot` (approved serial retry)                                                                                                                                                                  | Exit 0; 716 passed across all 38 files, including the expanded report cases. Default test timeouts and repository configuration unchanged.                                                                       |
| `npm run build` (sandbox)                                                                                                                                                                                                            | Exit 1 after successful compilation: TypeScript worker spawn EPERM.                                                                                                                                              |
| `npm run build` (approved retry outside sandbox)                                                                                                                                                                                     | Exit 0; compilation, TypeScript and 15/15 generated pages succeeded.                                                                                                                                             |
| `deno check --config supabase/functions/deno.json supabase/functions/_shared/round-report.ts supabase/functions/round-report/handler.ts supabase/functions/round-report/index.ts`                                                    | Exit 0, including entrypoint and shared dependencies.                                                                                                                                                            |
| `node scripts/sql-editor-tests.mjs --out "$env:TEMP\aid189-db-tests.sql"`                                                                                                                                                            | Exit 0; generated the bundle including suite 010. Generation is not SQL execution or SQL validation.                                                                                                             |
| `npx --no-install prettier --write supabase/functions/_shared/round-report.ts supabase/functions/round-report/handler.ts supabase/functions/round-report/index.ts tests/unit/round-report.test.ts docs/AID-189-reporting-backend.md` | Exit 0. SQL follows existing manual formatting; no formatter dependency added.                                                                                                                                   |
| `npx --no-install prettier --check supabase/functions/_shared/round-report.ts supabase/functions/round-report/handler.ts supabase/functions/round-report/index.ts tests/unit/round-report.test.ts docs/AID-189-reporting-backend.md` | Exit 0.                                                                                                                                                                                                          |
| `git diff --check`                                                                                                                                                                                                                   | Exit 0; tracked changes check. Each new file also checked with `git -c core.autocrlf=false diff --no-index --check -- /dev/null <file>`; no whitespace errors. The no-index command returns 1 for added content. |

Final focused command:
`npm test -- --maxWorkers=1 --reporter=dot tests/unit/round-report.test.ts`
(approved outside sandbox): exit 0, **92 passed** after adding non-finite and
overflow retry-interval cases. Final lint/typecheck and Deno checks cover the
updated sources. The successful build preceded that Edge-only guard refinement;
no application build inputs changed.

The two-worker full run's five failures were default 5-second timeouts in
existing tests: two in `assignment-workspace.test.tsx` (paging/search/sort and
combined filters/bulk selection), two in `distributions.test.tsx` (draft discard
and continuous creation/assignment), and one volunteer registration/shell case
in `auth-server.test.tsx`. The `distribution-ui-states.test.tsx` worker timed out
before startup. All new report tests passed in that run. It overlapped build
validation; the serial retry reduces load without changing existing tests,
repository configuration or timeout settings. These failures are retained as
actual results, not relabeled passes.
Existing Vite, React act, multiple synthetic Supabase client and intentional
Auth/registration failure-path warnings also appeared.

No live database, SQL/pgTAP, concurrency, hosted Auth/RLS/gateway, browser/device
or deployed endpoint validation was performed. PostgreSQL (`psql`), Supabase CLI
and Docker were unavailable on PATH, and no isolated database was provisioned.
The 42 SQL assertions and existing database suites remain unexecuted. Tests use
synthetic data only; no real beneficiary records are used. Independent database
and HTTP acceptance under AID-190 remains required before release.

## Integration for Aya and review for Yasmine

Aya can import the credential-free shared report types and `parseRoundReport`
from `_shared/round-report.ts`; the response remains the AID-188 `round + stats`
shape. Use encoded query parameters and existing staff session/public-key
transport. Validate the envelope/status and report identity, render explicit
pending, refetch after persisted pickup/assignment/status changes, and withhold
or clearly label stale results on read failure. Clear reports on sign-out or
authorization loss. Do not reuse creation/assignment receipts as live reports.
No reporting frontend or client transport is implemented by AID-189.

Yasmine should review the new migration/entrypoint, caller-token isolation,
role recheck, same-snapshot design, direct-RPC boundary, privilege revocations,
empty/not-found distinction and privacy. Run suite 010 plus existing suites
001/006/007/008/009 and the full regressions in a disposable synthetic Supabase
environment after applying all migrations. Execute real HTTP/token/gateway and
concurrent refresh/household/round/pickup cases under AID-190. Never point the
test bundle at production or an unverified shared project.

Unresolved agreements remain AID-188's: Aya's response/count labels, derived
breakdown without new fields, lifecycle meaning of pending and refresh/error
contract; Yasmine's security/count review and fresh database verification; team
TDD/rollout compatibility and throttling/configuration ownership. This compatible
implementation does not mark any agreement approved. No generated-type adoption,
new business rule, reporting table or R4 implementation is included.

## Suggested commit and PR

Commit: `feat(AID-189): add protected current round report endpoint`

PR title: `AID-189: implement coordinator-only round reporting backend`

Suggested description:

> Add API-12 GET round-report using persisted assignments and pickups. A small
> guarded STABLE RPC returns current round metadata and unchanged AID-179 stats
> in one query snapshot. The Edge handler verifies the staff session, requires a
> trusted coordinator profile, forwards caller identity, validates UUID/query and
> returned counts, and exposes only the AID-188 response fields with safe errors.
>
> Add focused synthetic handler tests and rollback-only SQL coverage for counts,
> eligibility/history, authorization and grants. See the validation table for
> actual results and limitations. Database execution/independent AID-190 QA and
> Aya/Yasmine agreement remain pending. No frontend, R4 behavior, existing RLS or
> table grants changed; no deployment performed.
