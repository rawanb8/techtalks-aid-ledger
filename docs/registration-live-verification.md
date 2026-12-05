# AID-120 registration deployment and live verification

**Review status:** Ready for review before commit.

**Verification date:** December 5, 2026.

## Deployment

| Item | Recorded value |
| --- | --- |
| Environment | AidLedger-Dev (`leizjxkcytdvoforxvfs`) |
| Branch | `feature/AID-120-registration-deployment` |
| Deployment checkout commit | `2a5a22c64ccd2591237598fe4cdcf39fe2cbefc3` |
| Supabase CLI | `3.4.0` |
| Database | All nine repository migrations applied to AidLedger-Dev |
| Result | Supabase API bundling succeeded and `register-beneficiary` deployed successfully to AidLedger-Dev |

The deployment used the complete function checkout and the explicit Deno import map. The command below reproduces the arguments recorded in local PowerShell history. The commit is the clean checkout HEAD recorded before and after deployment. The command history does not embed a Git SHA.

```powershell
npx.cmd supabase@3.4.0 functions deploy register-beneficiary --use-api --import-map supabase/functions/deno.json --remote=leizjxkcytdvoforxvfs
```

No shared or production project deployment was performed. The local login configuration issue was resolved by using `NEXT_PUBLIC_SUPABASE_ANON_KEY`, the variable name AidLedger reads, for the AidLedger-Dev publishable key.

## Live results on AidLedger-Dev

| Check | Observed result |
| --- | --- |
| CORS preflight (curl) | HTTP `204` |
| Registration without authentication | HTTP `401` |
| Authenticated coordinator registration | Two synthetic coordinator registrations succeeded. |
| Authenticated volunteer registration | The synthetic volunteer registration succeeded. |
| Frontend validation | The form rejected a one-character family name. |
| Authenticated API validation | A one-character family name, a missing area and an invalid phone each returned HTTP `400`. |
| Authenticated account without a staff profile | One otherwise valid synthetic request returned HTTP `403 Forbidden`. |

Database readback confirmed that successful registrations persisted, that `registered_by` matched the authenticated staff caller, and that the verified QR tokens were distinct. The duplicate-detection case produced a persisted `pending` review with match score `0.600` and reasons `same_name` and `same_area`.

| Database readback | Initial | Final |
| --- | ---: | ---: |
| Beneficiaries | 12 | 15 |
| Duplicate reviews | 4 | 5 |
| Unauthorized probe records | Not measured | 0 |

The counts establish the net changes between the two readbacks. They do not prove that existing records were unchanged.

## Earlier automated checks and coverage limits

- The pre-deployment AID-154 investigation passed Deno import resolution, type-checking and linting, and bundled the entry point in memory using Rolldown. Deno's experimental bundler stopped while fetching its Windows esbuild helper. The later successful Supabase API bundle is separate deployment evidence.
- The earlier [PR #15 verification](pr15-integration-verification.md) used Vitest mocks, loopback Auth and intercepted Playwright responses. The [pgTAP suites](../supabase/tests/) are isolated database tests. Neither is evidence for the live HTTP and readback results in this report.
- The [AID-86 live test plan](../supabase/tests/beneficiary-registration.md) includes fault-injection rollback and successful registration with a normalized phone. Those two live cases were outside this verification run. The invalid-phone HTTP `400` covers rejection only.
