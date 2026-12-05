# AID-172 | Document QR decisions and open questions

## Sprint 3 preparation evidence

| Evidence | Handoff |
| --- | --- |
| [AID-168 requirements and identifiers](AID-168-qr-requirements-identifiers.md) | Versioned opaque token resolves to a household, its assignment in the selected active round, and at most one pickup. |
| [AID-169 scanner feasibility](AID-169-scanner-feasibility.md) | Use the locked scanner candidate, with HTTPS, permission recovery and physical-device verification for field readiness. |
| [AID-170 interface design](AID-170-qr-interface-design.md) | Select the active round, scan, check, explicitly confirm, then display the authoritative outcome or reconcile. |
| [AID-171 API alignment](AID-171-qr-api-contract.md) | Use the merged contract for HTTP status, exact envelopes, permissions, rate limiting and reconciliation. |

## Seven decisions

Rama agreed to these decisions for AID-123/AID-171 on 5 December 2026.
See [canonical contract §9](qr-pickup-contract.md#9-resolution-of-the-seven-design-decisions)
and [Rama's PR #19 comment](https://github.com/rawanb8/techtalks-aid-ledger/pull/19#issuecomment-7437321072).

1. Check with `confirm: false`, then explicitly confirm with `confirm: true` for the atomic API-10 write.
2. Encode `aidledger:v1:<uuid>` with no personal data. Validate the prefix and UUID locally and send only the UUID.
3. Use camera scanning for MVP, with no manual entry. Camera or card failures go to another approved device or the coordinator. A coordinator-only manual fallback is a future decision.
4. Load authorized active rounds via API-06. Show an empty state for zero, auto-select one, and require explicit selection for multiple. Keep the round name visible and reset scanner and preview on change or closure.
5. Use `html5-qrcode` 2.3.8 as the scanner candidate, with trusted HTTPS, permission handling and camera cleanup. Verify on physical devices during implementation.
6. Lost or stolen card rotation/reissue is outside MVP. Escalate to a coordinator and preserve pickup history.
7. Give volunteers status and time for authorized active rounds via protected reads, with assignment ID on the list for joining. Historical reconciliation and lists are coordinator-only. Verifier identity stays in existing coordinator-authorized audit access.

## Implementation sequence and open gates

1. Confirm the approved PRD/TDD baseline and remaining acknowledgments with
   Yasmine for SQL, permissions, mappings and throttling, Aya for QR generation
   and fixtures, and the team leader for the TDD amendment and privacy scope.
   Record approval and link the authoritative revision when available.
   [Draft amendment and review roles](qr-pickup-tdd-amendment.md#8-engineering-decisions-and-approval-tdd-10)
2. Coordinate the canonical round → household → assignment lock order with
   API-05/08, round lifecycle and beneficiary status changes. Preserve uniqueness
   and existing pickup history. Review the trusted SQL grants, protected reads
   and shared limiter before any R4 implementation.
   [Atomicity](qr-pickup-contract.md#5-atomic-confirmation-and-concurrency) · [Permissions](qr-pickup-contract.md#8-database-permissions-and-api-11-read-model)
3. Wire scanner and confirmation states after the contract and environment
   gates are met. Resolve uncertain writes through protected status lookup,
   preserve coordinator-only history, and require a fresh check and explicit
   confirmation for any appropriate retry.
   [Reconciliation](qr-pickup-contract.md#6-lost-responses-retries-and-historical-reconciliation)
4. Use a disposable Supabase environment with synthetic accounts and fixtures.
   Verify exact envelopes, role boundaries, throttling, integrity, concurrent
   changes, and lost/delayed responses. Exercise keyboard, screen readers and
   real iOS/Android devices over HTTPS.
   [Future R4 acceptance matrix](qr-pickup-contract.md#10-implementation-and-acceptance-tests-future-r4-sprint)

The Sprint 3 deliverables are the aligned preparation documents and static
wireframes. AID-170 records the viewport checks. AID-123 acceptance still
requires the reviewed PR #17 and test evidence tied to the delivery commit.
Link the evidence to Jira during closeout. Live API, database, camera and field
acceptance belong to R4.
[AID-123 acceptance criteria](https://rawanb248-1795022062951.atlassian.net/browse/AID-123)
