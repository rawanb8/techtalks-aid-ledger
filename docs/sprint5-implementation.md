# Sprint 5 UI implementation handoff

20 December 2026. Rama's AID-220–224 work is based on fetched `main`
`384f68b20ab5a9f6f2cf3230e89562a5ee4a394b`, on branch
`feature/AID-220-224-sprint5-ui`. The deliverable is the uncommitted working diff
against that base. A final implementation commit/PR and deployed revision remain
to be recorded after review. Source inspection and diff review are the evidence
for this change. Automated tests, Playwright, builds, hosted checks and physical
testing were intentionally left to Rama. Acceptance remains unverified.

## AID-220 / AID-245 / AID-247

Registration uses the existing protected POST/GET recovery operations and success
envelopes in the [AID-215 contract](AID-215-registration-recovery.md). The API
adapter accepts new HTTP 201 and recovered HTTP 200, pins the original actor's
session token, sends `Idempotency-Key`, bounds request time and preserves uncertain
outcomes. The legacy optional-context adapter signature remains available to
existing callers. The production form always supplies actor and key.

The form persists a versioned actor/key marker and a SHA-256 digest salted with
that random key over the validated payload. Browser local storage contains no
household fields, receipt or QR token. The digest allows equality checking when
the operator re-enters original details after reload. Spelling and interior
spacing must match the original validated client payload. Existing trimming and
phone normalization still apply. This digest serves local replay safety. It is
not server authorization or encrypted household storage.

Browser Web Locks serialize actor-specific marker creation/acknowledgment across
tabs. An immediate ref lock blocks duplicate clicks. Missing browser lock support
or failed persistence blocks sending. Session change unmounts displayed personal
data while retaining the original actor's marker. Cross-tab marker changes and
navigation-cache restoration remount the form to discard stale fields/QR data.

Check registration status is visible above the form for a restored/uncertain
attempt. A missing GET receipt, rejected retry, conflict, timeout or unverifiable
response preserves the attempt. Re-enter original details reuses its key and
allows POST only if the validated payload digest agrees. A successful response
recovers the same household, original duplicate warnings and original QR.
A validated successful POST or GET clears the pending marker immediately, including after navigation. A separate actor-scoped completed receipt reference enables View last registration receipt on an otherwise fresh page. A fresh first request rejected definitively can release its marker while holding the browser lock through the whole request. A rejection of an older retry preserves its key. Storage failures have a distinct blocked state. Get recovery help exposes request/actor references for authorized investigation when original details are forgotten. A 404 preserves the key. The new atomic DELETE cancellation operation permanently resolves a never-committed uncertain request or returns its committed receipt. See [cancellation contract and deployment](AID-220-registration-cancellation.md). Database and Edge rollout precede frontend acceptance.

Markers are scoped to the same origin/browser profile. Clearing site data or
switching devices loses browser recovery context. The completed receipt reference identifies the most recently verified registration for this actor. A later success replaces it. Existing household retrieval is a separate protected operation.

### AID-220 initialization follow-up

Source review found successful requests retained in pending storage until an explicit start-another action, plus storage exceptions labeled as unresolved requests. This follow-up corrects both classifications and preserves legacy pending keys for protected reconciliation. Actual browser storage was unavailable through the connected browser context, so no individual persisted key or its server outcome was diagnosed or deleted. No tests were run.

## AID-221 / AID-241 / AID-248

Completed/Cancelled distribution details expose Check pickup status, linking to
`/distributions/[roundId]/pickup-status`. Server authorization inherits the
coordinator-only distribution module. The screen also checks session identity
and loads the authoritative round before rendering its controls.

It reuses the shared `PickupCamera`, prefixed UUID parser and `requestPickup`
status operation. Manual entry is permitted only on this read-only coordinator
screen, as requested for Sprint 5. It sends the UUID in the JSON body, with no QR
in URLs, storage or logs. The only operation used is `pickup-status`. Result states
include stored completion/time, pending snapshot, malformed code, unavailable,
unknown connection outcome and rate limiting. Retry is explicit and respects
`Retry-After`. Input/scan changes clear prior results. Closing/navigating releases
the scanner and unmounting clears transient input/token state.

Pickup, membership and report data are untouched. The status endpoint's existing
durable quota accounting still applies. Live verification retains camera-only
preview and explicit confirmation in active rounds. No shared endpoint shape or
permission was changed.

Rama reports HTTP 404 `NOT_FOUND` / Requested function was not found for
`manage-distribution-round` on the configured project. The affected round remains
Active. This run did not reproduce or bypass that deployment failure. AID-227
(Yasmine's release parity work), with Aya's AID-183 deployment integration, must
establish the matching function and migration rollout before hosted lifecycle
and newly closed-round acceptance. Existing closed rounds can be used only when
available through ordinary authorized application reads.

## AID-222 / AID-243 / AID-246

Rawan's [AID-218 decision](https://rawanb248-1795022062951.atlassian.net/browse/AID-218)
and [20 December comment](https://rawanb248-1795022062951.atlassian.net/browse/AID-218?focusedCommentId=10133)
select synthetic-only scope. Her comment records that formal team review remains
pending. Both roles receive a newly registered household QR. Existing QR access
is deliberate, coordinator-only and limited to one household. Bulk token access
is excluded. NGO real-data consent/retention approval remains pending.

The consent checkbox remains required for form progression and replay. Its copy
identifies fictional demo use. The merged API does not accept a consent field or
persist consent evidence, and no policy version or retention period has been
invented. No new consent metadata is sent.

The directory omits phone from volunteer queries/cards. Coordinator cards retain
operational phone, show the unavailable View QR card action with an explanation,
and link to Recover my registration receipt. The receipt path can recover that
actor's latest keyed registration. There is no separate household-detail route in
the current codebase. Directory cards are the existing household-detail surface.

**Remaining implementation dependency** — Yasmine's AID-226/AID-229 still need
the protected single-household QR retrieval contract/implementation and database
privacy enforcement. Neither a retrieval endpoint nor an approved request/error
schema exists in fetched `main`. The button is
disabled until that integration is available. Do not replace it with raw
`beneficiaries.qr_token` SELECT. Loading, failure, forbidden and unavailable
retrieval states must be wired to the actual agreed contract when supplied.
Client phone minimization does not establish database grant enforcement.

## AID-223 / AID-244 / AID-249

README, API-10/API-11 notes, canonical pickup contract status and recovery
references now describe implemented operations and deferred projection work.
Historical Sprint 3/4 evidence retains its original context. The new manual
checklist supplies the current demo sequence, expected outcomes and deployment
dependencies without adding execution evidence.

Rawan's existing [PRD v1.1](https://app.notion.com/p/503428346cb6826b9b74812b65c703e3)
and [TDD v1.2](https://app.notion.com/p/0f4428346cb682a59652818b865452d4)
remain the shared requirements. Coordination handoff to Rawan consists of the
coordinator historical typed-code UI scope, the durable marker/re-entry workflow,
and the outstanding Yasmine-owned retrieval/consent contracts. Confirm their
wording in those documents through the existing review process. This change does
not record new team approval or rewrite the shared PRD/TDD.

The coordination handoff was posted on
[AID-223 comment 10151](https://rawanb248-1795022062951.atlassian.net/browse/AID-223?focusedCommentId=10151).
It records the local/uncommitted scope, original API dependencies and unperformed
acceptance. Jira statuses remain unchanged.

## AID-224 / AID-251 / AID-252

The [manual acceptance and demo checklist](sprint5-manual-acceptance.md) gives
navigation, expected outcomes and unperformed result fields. Rama will perform
the hosted/physical tests and record the demo. Hosted deployment parity, actual
mobile camera behavior, persisted 10/6/4 and 10/0/10 fixtures and release/submission
sign-off remain outstanding.

## UI and source review

Source review followed registration from navigation to validation, confirmation,
receipt, directory link and QR generation. It followed distributions from list to
details, creation/assignment, existing aid-item and lifecycle controls, reports,
active verification and the added historical route. Existing confirmation,
loading, empty, error and retry patterns were retained. Responsive source uses
wrapping action groups, full-width inputs, bounded content widths, 44px primary
controls and local scanner cleanup. Actual visual/keyboard/mobile verification
belongs to the manual run.

Registration component/endpoint browser fixtures predate this recovery flow.
Existing fixture results cannot establish the new keyed GET/POST, Web Locks,
cross-tab, actor/session or historical route behavior. No new test results or
screenshots are attached. No deploy, hosted configuration, Jira transition,
commit, merge or push was performed for this Sprint 5 change.

## Cancellation follow-up

AID-220 now adds a forward migration and changes the existing registration handler/entrypoint for actor-scoped atomic cancellation. The UI exposes a confirmed cancellation action and unlocks only after the server returns a verified receipt or cancellation result. Deployment and concurrency verification remain unperformed. See [exact deployment instructions](AID-220-registration-cancellation.md).

## Changed files

Modified existing files are listed below.

- `app/(dashboard)/beneficiaries/register/page.tsx`
- `src/features/beneficiaries/BeneficiaryRegistrationForm.tsx`
- `src/features/beneficiaries/registration-api.ts`
- `supabase/functions/register-beneficiary/handler.ts`
- `supabase/functions/register-beneficiary/index.ts`
- `src/features/beneficiaries/BeneficiaryDirectory.tsx`
- `src/features/beneficiaries/directory-api.ts`
- `src/features/distributions/components/AuthoritativeDistributionDetails.tsx`
- `src/config/routes.ts`
- `src/lib/navigation.ts`
- `README.md`
- `docs/qr-pickup-contract.md`
- `docs/AID-171-qr-api-contract.md`
- `docs/AID-215-registration-recovery.md`

New files are listed below.

- `src/features/beneficiaries/use-registration-recovery.ts`
- `supabase/migrations/20261220000200_registration_cancellation.sql`
- `docs/AID-220-registration-cancellation.md`
- `src/features/pickups/HistoricalPickupStatus.tsx`
- `app/(dashboard)/distributions/[roundId]/pickup-status/page.tsx`
- `docs/sprint5-implementation.md`
- `docs/sprint5-manual-acceptance.md`

## Action inventory

| Location | Added or changed action | Availability |
| --- | --- | --- |
| `/beneficiaries/register`, above the form | Check registration status | Restored/uncertain actor-scoped attempt |
| Same recovery panel | Re-enter original details | Returns to original-details entry, retaining the key |
| Same recovery panel | Cancel interrupted registration → Confirm cancellation | Atomically recovers an existing receipt or permanently cancels the original key |
| Verified cancellation result | Start a new registration | Clears the form after validated server resolution |
| Same form's final confirmation | Retry original registration | Valid unchanged replay of an unresolved attempt |
| Saved registration receipt | Register another household | Starts a fresh form after verified pending-marker cleanup |
| `/beneficiaries`, coordinator household card | View QR card | Disabled with an explanation until protected retrieval exists |
| Same coordinator card | Recover my registration receipt | Opens registration to recover the actor's latest keyed receipt |
| `/distributions/[roundId]`, page-header actions | Check pickup status | Completed/Cancelled round only |
| `/distributions/[roundId]/pickup-status` | Check pickup status, Scan household QR | Coordinator-only authoritative closed-round screen |
| Same historical screen's result | Check status again | Explicit status retry, subject to quota cooldown |
| Same historical screen | Back to round details, Try again | Return navigation and failed-round-read recovery |

The reused scanner retains Close camera. Existing live Confirm pickup stays in
the active verification workflow. Existing round transition, item, assignment and
report controls remain the routes into their approved operations.

## Suggested Git handoff

Review the uncommitted diff and manually accept the intended scenarios first.
The commands below are suggestions and have not been executed. `git add --all`
assumes the file inventory above still matches the worktree when Rama runs it.

```sh
git status --short --branch
git diff
git add --all
git commit -m "feat(AID-220,AID-221): add durable registration recovery and historical status UI"
git push -u origin feature/AID-220-224-sprint5-ui
gh pr create --base main --head feature/AID-220-224-sprint5-ui --title "Sprint 5 registration recovery and historical pickup UI"
```
