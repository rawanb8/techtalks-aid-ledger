# AID-171 | Agree QR request/response with Yasmine

**20 December 2026 update.** API-10 and its status companion are now implemented
in the merged backend. The [canonical contract](qr-pickup-contract.md) records
the current API-11 scope and coordinator history UI. AID-218 defers the earlier
additional paginated pickup-status projection. The Sprint 3 evidence below is
historical. Current UI dependencies and unperformed acceptance are in the
[Sprint 5 handoff](sprint5-implementation.md).

Use the [merged QR pickup contract](qr-pickup-contract.md) as the source for API
shapes, HTTP status and error mappings, permissions, and recovery. Yasmine's
[PR #19](https://github.com/rawanb8/techtalks-aid-ledger/pull/19) merged in
`b45214b` and is present on this branch. Rama explicitly agreed to the seven
decisions on 5 December 2026 and committed to aligning PR #17.
[Rama's PR #19 comment](https://github.com/rawanb8/techtalks-aid-ledger/pull/19#issuecomment-7437321072)

## Frontend integration reference

| Concern | Canonical reference |
| --- | --- |
| Scan and check | Validate and strip the versioned QR prefix locally. Both authenticated API-10 calls require a boolean `confirm`. Send `false` for the read-only check and accept only a validated HTTP 200 eligible response for the current session and round. [QR format](qr-pickup-contract.md#1-qr-format-and-scanner-behavior) · [Authentication](qr-pickup-contract.md#2-authentication-and-authorization) |
| Explicit confirmation | Send `true` from Confirm pickup. Accept only the validated HTTP 201 completed receipt to show “Pickup recorded”. The server controls the verifier and timestamp and revalidates and writes atomically. [Request and success envelopes](qr-pickup-contract.md#3-api-10--request-and-response-contract) · [Locking and duplicate handling](qr-pickup-contract.md#5-atomic-confirmation-and-concurrency) |
| Errors | Validate the canonical failure envelope and branch on HTTP status and `error.code`. An authorized 409 `ALREADY_COLLECTED` requires the stored timestamp in `error.details.picked_up_at`, including the insert-conflict fallback. Omit `details` for all other errors. Unknown, unassigned and inaccessible volunteer verification lookups share the same 404 `NOT_FOUND`. [Exact envelope and types](qr-pickup-contract.md#error-envelope-all-endpoints-in-this-document) · [HTTP outcome table](qr-pickup-contract.md#4-checks-and-outcomes) |
| Uncertain confirmation | Use the protected read-only pickup-status companion. A completed lookup shows the stored status and time. A pending lookup is a snapshot and an unresolved lookup requires coordinator escalation. Confirmation remains unavailable while the outcome is unresolved. History is coordinator-only, including the volunteer's own earlier pickup. [Reconciliation request, responses and role mapping](qr-pickup-contract.md#6-lost-responses-retries-and-historical-reconciliation) |
| Pickup list and privacy | API-11 retains authorized membership reads and individual protected status reconciliation. Additional paginated status projection is deferred under AID-218. Coordinator authorized historical reads remain. [Current read model and grants](qr-pickup-contract.md#8-database-permissions-and-api-11-read-model) |
| Throttling | Honor `Retry-After` on 429 and require an operator action for any later attempt. The shared per-staff limiter runs before the business operation. See the configurable initial limits and fail-closed 503 behavior in the contract. [Privacy and rate limiting](qr-pickup-contract.md#7-privacy-error-handling-and-rate-limiting) |

Use the verified staff session and follow the contract's no-store policy. Keep
QR tokens out of URLs, logs, screenshots, analytics and local storage. Clear
authorized display data on session change and keep camera frames local.
[Privacy and data handling](qr-pickup-contract.md#7-privacy-error-handling-and-rate-limiting)

See [AID-170](AID-170-qr-interface-design.md) for operator states and
[AID-172](AID-172-qr-sprint-handoff.md) for the seven decisions and implementation
gates. The [TDD amendment](qr-pickup-tdd-amendment.md) is draft. This evidence
covers Rama's agreement and the documentation alignment. Confirmation of the
remaining acknowledgments and approval of the shared TDD revision are pending.
API and transaction verification belong to future R4 implementation.
