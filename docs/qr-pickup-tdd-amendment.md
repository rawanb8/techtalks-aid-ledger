# Proposed TDD amendment — API-10 and API-11 (R4)

**Status:** Draft amendment for AID-178/AID-171. Applies to the supplied AidLedger TDD v1.0 after team approval; not a claim that the shared TDD has already been edited. The canonical detailed contract is [qr-pickup-contract.md](qr-pickup-contract.md). No changes to PRD R4 or BR-01/02/03, database schema, production environment or Sprint 3 implementation scope are made by this document.

## 1. Change control

| Existing section | Proposed change |
| --- | --- |
| 2.2–2.3 | Separate scanning, read-only preview, explicit confirmation and read-only recovery |
| 4.1 `pickups`, 4.2–4.3 | Preserve unique assignment reference; document lock order and safe reconciliation |
| 5.1–5.2 | Amend API-10 request/response and add read-only companion; extend API-11 with protected status projection |
| 6.1–6.3 | Scope volunteer pickup reads, hide verifier identity, retain coordinator-only historical reconciliation; throttle sensitive operations |
| 7.1–7.2 | Clarify eligible, already-collected and unknown outcomes; no new persistent pickup state |
| 8.1–8.3 | Add contract, permission, recovery, concurrency and real-device cases |
| 9.2 | Synthetic test environment; no production release before approval |
| 10.2 Decision 3, 10.3 | Versioned opaque QR format and outstanding approvals |

## 2. Architecture and primary data flow (TDD 2.2–2.3)

Replace the QR pickup portion of the workflow with:

1. Staff select an authorized active round and scan a QR code containing `aidledger:v1:<qr_token>` using a client-only scanner. No database write occurs at detection.
2. API-10 receives the token UUID, round UUID and `confirm: false`; validates staff identity, active round, assignment and eligibility; returns only authorized family name and area for confirmation.
3. The operator explicitly confirms. API-10 receives `confirm: true`, revalidates all conditions inside one trusted PostgreSQL transaction and returns the authoritative outcome. `verified_by` and `picked_up_at` are server-controlled. A repeated attempt returns a conflict and preserves existing pickup history.
4. If the outcome is unknown, disable confirmation and use the protected read-only status lookup. Do not automatically replay writes or infer that an already recorded pickup belongs to the current request. Refresh authorized assignment status and escalate unresolved cases to a coordinator.
5. Reports continue to derive completed and pending counts from existing assignments and pickups. No separate pickup-status table or column is introduced.

## 3. Integrity and transactions (TDD 4.1–4.3)

Keep `UNIQUE(round_id, beneficiary_id)` and `UNIQUE(pickups.round_beneficiary_id)`. The verification transaction acquires locks in round → household → assignment order, validates a trusted staff role and active round, then checks the existing pickup before checking current household status. Confirmed pickups are immutable through normal application operations. On an insert conflict, recover the stored authorized timestamp and return the same conflict envelope as a normal repeat. Distribution mutations and beneficiary review/status changes must use a compatible locking strategy; test concurrent changes. Read-only check and recovery may acquire row locks but never create pickups.

Replace the retry wording with: a timeout or lost confirmation response has an unknown outcome. Query the protected outcome lookup before any retry; a pending lookup is a snapshot, not proof the earlier request cannot still complete. Require fresh check and explicit operator confirmation for any appropriate retry, with uniqueness as the final guarantee. Completed lookup shows an already recorded state, not proof the latest request succeeded. If the round has closed or scope is unavailable, reconcile with an authorized coordinator.

## 4. Interface design (TDD 5.1–5.2)

| Operation | Method / route | Role | Change |
| --- | --- | --- | --- |
| API-10 | POST `/functions/v1/verify-pickup` | Volunteer, Coordinator | Required `qr_token`, `round_id` UUIDs and explicit boolean `confirm`; false checks, true atomically records |
| API-10 companion | POST `/functions/v1/pickup-status` | Volunteer, Coordinator | Read-only lookup of authoritative pickup status, including coordinator-only historical reconciliation |
| API-11 existing | GET `/rest/v1/round_beneficiaries` | Volunteer, Coordinator | Preserve authorized assignment read behavior |
| API-11 status projection | GET `/functions/v1/round-pickup-status` | Volunteer, Coordinator | Protected paged status/time projection keyed by assignment ID; no raw volunteer pickup access |

API-10 successes: 200 eligible preview, 201 completed receipt. All endpoints use `success/data` and `success:false/error` with stable error codes. Errors include 400 invalid input, 401 missing/invalid session, 403 unauthorized role, 404 unavailable/unknown resource, 405 invalid method, 409 business conflict, 429 throttled, 500 unexpected failure and 503 required service unavailable. `ALREADY_COLLECTED` includes only the stored timestamp; no verifier identity or family data. See canonical contract sections 3–4 for exact shapes, status mapping and messages, section 6 for reconciliation and section 8 for pagination.

The original TDD API-10 example body with only two UUIDs must be updated to add `confirm: true`; check mode explicitly uses `false`. Keep the existing 201 `success: true` / `data.status: completed` receipt fields. The QR prefix is parsed by the scanner; API receives only the UUID. All authorization and eligibility are rechecked on confirmation. No client-side guard substitutes for the server.

## 5. Permission matrix and privacy (TDD 6.1–6.3)

| Action | Guest | Volunteer | Coordinator |
| --- | --- | --- | --- |
| Check/confirm eligible pickup in active round | No | Yes | Yes |
| Read active-round assignment pickup status/time | No | Yes, protected projection | Yes |
| Read historical round pickup-status list | No | No | Yes |
| Reconcile own recorded pickup after round closes | No | No; ask coordinator | Yes |
| Reconcile another staff member's historical pickup | No | No | Yes |
| Read verifier identity from raw pickup records | No | No | Yes, existing authorized policy |
| Direct browser write or privileged RPC execution | No | No | No |

Keep existing coordinator-only raw pickup SELECT policy. RLS is row-based, not column-based; use a protected projection for volunteer status/time rather than granting broader table read access. Historical reconciliation is coordinator-only; volunteers receive a generic unavailable response without disclosing other history. No additional historical permission is proposed. The API must not reveal a household name/area on an unassigned or otherwise failed lookup. Volunteer unknown/unassigned/inaccessible verification outcomes share the same generic NOT_FOUND response. Existing broader beneficiary SELECT permissions are outside this amendment and remain a separate security review item.

Enforce authenticated per-staff shared rate limits, platform unauthenticated protections where available, `Retry-After` and safe failures; use bounded, database-backed per-staff fixed-minute counters in a separate trusted transaction before the business operation. Initial configurable values and test requirements are specified in the contract. Do not log household names, phone numbers, QR tokens, access tokens or full bodies. No browser writes or elevated credentials. Preserve the original data retention constraints; no automatic token reissue, pickup reversal or offline queue is added.

## 6. Business rules and recovery (TDD 7)

Pending and completed remain derived from absence/presence of a pickup row. `eligible` is a read-only advisory API result. “Outcome unknown” is a transient client state, not a database status. Only explicit authorized confirmation in an active round can create a pickup. A later inactive/duplicate household status does not erase existing pickup history. No manual token/name entry, offline redemption or lost-card replacement is added to MVP scope. A camera or service failure requires safe recovery or coordinator escalation.

## 7. Testing and release (TDD 8–9)

Extend T-04/T-05/T-07 with check-no-write, exact envelopes, normal and fallback duplicate outcomes, absent/unauthorized assignment, active-round scope, historical receipt access, rate limits, closed-round recovery, delayed requests, concurrent assignment removal/status transition and denied privileged SQL calls. Test API-11 minimal projection and pagination. Retain T-06/T-08 counts: 10 assigned, 6 completed, 4 pending; no repeated pickup accepted. Run pgTAP, separate two-connection concurrency scripts, authenticated Edge integration, Vitest, Playwright and physical device tests in a disposable environment with synthetic data. Record the tested commit and results. The original SQL experiment is not verification of the revised implementation. No live API, database migration or production release is authorized by this documentation-only amendment.

## 8. Engineering decisions and approval (TDD 10)

Amend Decision 3 to require the versioned opaque QR format, local parsing, explicit preview/confirm, no PII, and no token-as-authorization assumption. Record no manual entry or token rotation in MVP. Adopt the existing scanner candidate subject to device tests. Approve the minimal protected API-11 projection, coordinator-only historical reconciliation, shared database-backed limiter design and generic volunteer lookup error normalization before implementation. Align with distribution locking decisions in API-05/08.

| Reviewer | Acknowledgment required |
| --- | --- |
| Rama | UI flow, scanner, typed response contract and recovery |
| Yasmine | SQL semantics, grants, status projection, error mapping and throttling |
| Aya | QR generation format and fixtures |
| Team leader | Approved source versions, privacy scope and TDD amendment |

**Review status:** pending. The team should incorporate these amendments into the authoritative shared TDD and increment its version according to its document-control process after approval. The uploaded TDD is marked Draft; confirm the current reviewed baseline rather than assuming the uploaded copy is authoritative. Cross-link the approved revision to AID-171/AID-178 and both PRs. API-05/08 remain a separate workstream.
