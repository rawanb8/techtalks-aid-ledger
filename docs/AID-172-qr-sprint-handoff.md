# AID-172 | Document QR decisions and open questions

Prepare the R4 handoff for the next pickup sprint. Attach this evidence before Done.

| Evidence | Handoff |
| --- | --- |
| [AID-168 requirements and identifiers](AID-168-qr-requirements-identifiers.md) | Opaque token → beneficiary → assignment in selected active round → unique pickup. |
| [AID-169 scanner feasibility](AID-169-scanner-feasibility.md) | Existing scanner dependency is a candidate. HTTPS, permission recovery and physical-device tests are required for field readiness. |
| [AID-170 interface design](AID-170-qr-interface-design.md) | Select active round, scan, preview, explicitly confirm then see the authoritative outcome. Recover separately from scanner, preview and confirmation failures. |
| [AID-171 API-10 contract](AID-171-qr-api-contract.md) | TDD defines the confirmation write. Preview method/path, volunteer fields, eligibility and retry/reconciliation are pending Yasmine's approval. |

## Implementation sequence after agreement

1. Confirm API-06 active-round selection and the authorized staff scopes. Record
   the API-10 decisions and get the preview design approved before implementation.
2. Build the protected, atomic pickup operation under the established auth and
   RLS model. Use the stored assignment and one-pickup constraint. Return safe
   duplicate and ineligible outcomes and avoid exposing tokens or personal data
   in telemetry.
3. Add the agreed read-only preview or update the UX if the team selects the
   confirmation-only option. Recheck the role, round and assignment at write time.
4. Implement the client-only scanner, stop on navigation and while confirming,
   and wire the explicit confirmation and retry/reconciliation rules.
5. Use synthetic accounts, rounds and QR fixtures in a designated disposable
   Supabase project. Verify auth and RLS by role, invalid tokens, ineligible or
   absent assignments, inactive and changing rounds, and concurrent attempts. A
   duplicate or response replay should leave exactly one pickup. Test slow and
   lost responses, keyboard and screen-reader navigation, actual iOS/Android
   devices, occupied/unavailable cameras, low light and denied permissions.

The design and handoff are complete for Sprint 3 preparation. The API-10 approval,
deployed contracts, staging accounts and device exercise belong to the future
implementation. Verification was an evidence cross-check against the PRD,
TDD, migrations, feasibility and design records. Assessment and recommended Jira
status: Ready for review.
