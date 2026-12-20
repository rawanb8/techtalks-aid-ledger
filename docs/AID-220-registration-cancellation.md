# AID-220 atomic registration cancellation

This forward change extends the existing registration recovery contract. It was initially prepared without execution. The follow-up [final verification](sprint5-final-verification.md) records passing local transaction/concurrency checks and hosted HTTPS cancellation/recovery outcomes. This agent run performed no deployment.

## Protected operation

`DELETE /functions/v1/register-beneficiary` accepts the authenticated staff bearer
token and `Idempotency-Key: <original UUID>` header. It needs no household payload.
The Edge verifies the user and trusted volunteer/coordinator profile and derives
the actor from that identity. Staff can resolve only their own actor/key. Browser
roles cannot execute the underlying RPC or access the private receipt table.

The service-only `cancel_registration_request(uuid,uuid)` atomically claims the
same `(actor, idempotency_key)` unique row as `register_beneficiary_keyed`. A
concurrent claim waits for the competing transaction to commit or roll back.

- If registration commits first, cancellation returns the original registration
  receipt, including the original household ID, QR and duplicate warnings.
- If cancellation claims first, it commits a permanent tombstone with
  `cancelled_at`, null payload and null response. A delayed keyed registration
  encounters that row and raises `AL410` before household creation. The Edge maps
  this to HTTP 409 with the existing string-error envelope.
- A registration rollback leaves no claim. Cancellation may then claim the key.
- Repeated cancellation returns the same terminal result. Cancellation never
  deletes a household, QR, review or committed receipt.

Both resolution outcomes use HTTP 200. Existing registration success retains its
canonical envelope. Cancellation returns exactly the following shape, with the
original request UUID in `request_key`.

```json
{"success":true,"data":{"status":"cancelled","request_key":"10000000-0000-4000-8000-000000000001"}}
```

GET recovery also returns this cancellation envelope for a tombstoned key. A
missing GET receipt still returns HTTP 404 and remains indeterminate. Auth, input,
method and unexpected failures retain the registration error envelope. All
responses are `Cache-Control: no-store`. CORS now advertises DELETE alongside
GET/POST and the idempotency header. Existing registration-origin behavior stays
in the shared registration handler.

Tombstones have no automatic expiry. Deleting one would re-enable delayed
submissions and must never be used as a cleanup or rollback mechanism. Legacy
unkeyed registration remains compatible but cannot participate in per-key recovery.
Use the updated form's keyed requests for this workflow.

## Operator workflow

Register household → unresolved request → **Cancel interrupted registration** →
**Confirm cancellation**. The dialog explains that a completed registration will
be recovered. A validated receipt displays the saved household/QR. A validated
cancellation clears the matching local pending marker and offers **Start a new
registration**, which resets the form. A 404, timeout, missing RPC, stale function,
invalid response or session mismatch preserves the unresolved key. Repeat DELETE
or use GET to reconcile a lost cancellation response. The client verifies the
returned cancellation key before unlocking.

## Deploy in order

From the repository root, use the Supabase CLI with authenticated access to the
intended synthetic project. The configured Dev project used in existing setup is
`leizjxkcytdvoforxvfs`. Substitute another project only through the team's approved
deployment process. CLI flags below were checked through local help output.

1. Review pending migrations on that explicit project.

   ```powershell
   supabase db push --project-ref leizjxkcytdvoforxvfs --skip-vault --dry-run
   ```

   The required new migration is
   `supabase/migrations/20261220000200_registration_cancellation.sql`.
   Its prerequisite is `20261220000100_registration_recovery.sql` and all earlier
   migrations. For a project already at the recovery baseline, the pending set
   should contain only the new cancellation migration. Review any other pending
   work before applying it.

2. Apply the reviewed migration set, preserving tombstones and existing receipts.

   ```powershell
   supabase db push --project-ref leizjxkcytdvoforxvfs --skip-vault
   ```

3. Deploy the changed existing Edge Function from the same checkout.

   ```powershell
   supabase functions deploy register-beneficiary --project-ref leizjxkcytdvoforxvfs --use-api --import-map supabase/functions/deno.json
   ```

   Deploy `supabase/functions/register-beneficiary/handler.ts` and `index.ts`
   together with their existing shared imports. There is no new function name.
   Keep the existing JWT/auth configuration and server-only Supabase credentials.
   Permit DELETE and `Idempotency-Key` through any external gateway/proxy.

4. Deploy the frontend from this reviewed feature branch through the usual
   frontend release process, pointed at that same Supabase project. The changed
   registration files are `registration-api.ts`, `use-registration-recovery.ts`
   and `BeneficiaryRegistrationForm.tsx`. The existing actor-aware registration
   route is also required. No new environment variable is introduced.

The repository's existing local CLI binary can replace `supabase` in these
commands as `& .\build\aid212-supabase\supabase.exe` on this Windows checkout.
Deployment commands above are instructions for Rama and were not executed.

## Manual acceptance to perform

- Cancel an unresolved key with forgotten details and no committed receipt.
  Verify a cancellation response and a fresh form after confirmation.
- Send a delayed original POST after cancellation and verify HTTP 409 and no
  household creation. Repeat cancellation and GET and verify the terminal result.
- Commit registration first, then cancel. Verify the original receipt and QR,
  with unchanged household/review counts.
- Use separate database sessions to hold a keyed registration claim while
  cancellation waits. Exercise commit and rollback, then reverse the winner.
  Verify one terminal state and at most one household.
- Drop the cancellation response. Reload, use GET or cancel again, and verify
  resolution before a fresh key is allowed.
- Exercise a different actor, guest, nonstaff, expired session, malformed key,
  unavailable migration/function, network failure and storage-cleanup failure.
  Verify authorization, preserved unresolved keys and no premature unlock.

The final verification record identifies completed local and hosted API cases. Physical/mobile and hosted frontend acceptance remain separate.
