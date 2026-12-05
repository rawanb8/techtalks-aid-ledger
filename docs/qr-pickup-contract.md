# QR pickup contract (API-10, R4)

**Status:** proposal for AID-178 / S3-11, to agree with Rama (frontend) before
R4 is built. Nothing here is implemented yet. Sources: PRD R4, BR-02 and BR-03;
TDD 4.1 (`pickups`), 4.3, 5.1 to 5.2 (API-10, API-11) and 6.

## Decisions at a glance

| Topic | Proposal |
| --- | --- |
| QR content | `aidledger:v1:<qr_token>`, with only the household's random UUID, no personal data |
| Who can verify | Signed-in volunteers and coordinators with a staff profile |
| Flow | Two steps: **check** (no write), then **confirm** (records the pickup) |
| Endpoint | `POST /functions/v1/verify-pickup` → SQL `public.verify_pickup(...)`, executable by `service_role` only |
| One pickup only | Row locks plus the existing `UNIQUE (round_beneficiary_id)`, tested with two simultaneous scans |
| Repeat or retry | Returns 409 `already_collected` with the original time, and whether the caller recorded it |
| Browser access | No writes to `pickups`. Volunteers may read pickup status for active rounds only (TDD 6.2, API-11) |

## 1. What the QR code contains

The card's QR code holds `aidledger:v1:` followed by the household's `qr_token`
(the random UUID created at registration). No name, phone or area.

- The prefix lets the scanner reject unrelated QR codes (a shop's URL, say)
  without calling the server, and leaves room for a future format (`v2`).
- The token identifies a household. It is **not** proof of permission: every scan
  still needs a signed-in staff member, an active round and an assignment.
- UUIDs can't be guessed (122 random bits), and every call needs a staff session,
  so no extra rate limiting is needed for the MVP.

## 2. Who can call it

| Caller | Allowed |
| --- | --- |
| Not signed in | No → 401 |
| Signed in, no staff profile | No → 403 |
| Volunteer | Yes |
| Coordinator | Yes |

The Edge Function takes the user from the verified session token (never from the
request body) and passes that ID to the SQL function. The SQL function checks the
role again, the same pattern as `review-duplicate`.

## 3. Request and response

```
POST /functions/v1/verify-pickup
Authorization: Bearer <session token>
{ "qr_token": "<uuid>", "round_id": "<uuid>", "confirm": false }
```

1. **Check** (`confirm: false`) right after the scan. It writes nothing and
   returns `eligible` with the family name and area, so the volunteer can confirm
   it's the right family before handing over aid.
2. **Confirm** (`confirm: true`) when the volunteer taps **Confirm pickup**. All
   checks run again inside the transaction, and the pickup is recorded.

This follows the PRD and TDD wording, where the volunteer "scans a valid QR code
**and confirms** the pickup" (PRD R4; TDD 2.3 step 5). The TDD's API-10 shows one
POST, so the check step is the only addition. It matters because pickups can't
be edited or deleted (TDD 4.1, `pickups`), so a wrong person's pickup could never
be undone. See open decision 1.

## 4. Checks and outcomes

Checks run in this order. The first failure is returned and nothing is written.

| # | Check | HTTP | `reason` | Scanner shows |
| --- | --- | --- | --- | --- |
| 1 | `qr_token` and `round_id` are UUIDs, `confirm` is a boolean | 400 | `invalid_request` | "This isn't a valid AidLedger code." |
| 2 | Caller is staff | 401 / 403 | `access_denied` | "Please sign in again." |
| 3 | Round exists | 404 | `round_not_found` | "This round no longer exists." |
| 4 | QR token belongs to a household | 404 | `qr_not_recognized` | "Card not recognized." |
| 5 | Round is `active` | 409 | `round_not_active` | "This round isn't active." |
| 6 | Household is assigned to this round | 409 | `not_assigned` + name | "{name} isn't on this round's list." |
| 7 | No pickup yet for this assignment | 409 | `already_collected` + name, time, `verified_by_caller` | "{name} already collected at {time}." |
| 8 | Household status is `active` (not `inactive` or `duplicate`) | 409 | `household_not_eligible` + status | "This household isn't eligible. Ask a coordinator." |
| ✓ | Check step | 200 | `eligible` + name, area | Name, area and a **Confirm pickup** button |
| ✓ | Confirm step | 201 | `recorded` + `pickup_id`, `picked_up_at`, name | "Pickup recorded for {name}." |

`already_collected` comes before the status check, so a household that collected
and was later marked inactive or duplicate still shows the true history.

## 5. One pickup only (atomicity)

The confirm step runs in one transaction:

1. Lock the **round** with `FOR SHARE`, so it can't be completed or cancelled
   during the scan.
2. Lock the **household** with `FOR SHARE`, so its status can't change mid-check.
3. Lock the **assignment** with `FOR UPDATE`. A second scan of the same card waits
   here until the first one finishes.
4. Look for an existing pickup, then `INSERT ... ON CONFLICT (round_beneficiary_id)
   DO NOTHING`. If the insert was skipped, return `already_collected`. A
   constraint error never reaches the user.
5. `verified_by` is the session user, and `picked_up_at` is the database's
   `now()`. Neither can be set by the client.

**Tested** with the reference sketch in the appendix on Postgres 16 with the
current migrations. All eight outcomes behave as listed. Two sessions confirming
the same card at the same moment gave one `recorded` and one `already_collected`
(the second waited for the first), with exactly one pickup row.

## 6. Retries and lost connections

- A double tap, repeat scan or network retry returns `already_collected`. It never
  creates a second pickup.
- If the response is lost, the scanner sends the same request again. When the
  answer is `already_collected` with `verified_by_caller: true`, it shows **"Pickup
  recorded"**, not an error. Either way, the database state is the truth.
- Never assume a pickup failed without asking the server again (TDD 4.3, recovery).

## 7. Privacy

- The QR code contains no personal data.
- Responses carry only the family name and area, and only to signed-in staff with
  a real round. There is no phone and no other household's data.
- Errors don't reveal anything about other households.

## 8. Database permissions

- **No browser writes:** `pickups` keeps having no insert/update/delete grants for
  `anon` or `authenticated` (AID-72). Only `verify_pickup`, through the Edge
  Function, writes pickups.
- **Reads:** the TDD lets volunteers "view active rounds and assigned households
  for pickup" (6.2), with pickup status (API-11). Today `pickups` is
  coordinator-only (`permissions.md` lists this as open for R4). Proposal: add a
  read policy so volunteers see pickups **only for assignments in active rounds**,
  the same scope as their `round_beneficiaries` access. Coordinators keep reading
  all pickups. This is also what the scanner uses to re-check the saved state
  after a lost connection (TDD 4.3 and 8.3).
- Pickups are never edited or deleted through the app.

## 9. Open decisions for Rama

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | Two steps (check, then confirm) or one step as in the TDD? | Two steps, because a wrong pickup can't be undone. The TDD's single POST still works: call it with `confirm: true`. |
| 2 | QR format `aidledger:v1:<uuid>` or the bare UUID? | Prefix, so other QR codes are rejected locally. Card printing must use the same format. |
| 3 | Manual entry when the camera fails? | Not in the MVP. Typing a name skips the "has the card" check (BR-03). Later: coordinator-only fallback. |
| 4 | How does the scanner pick the round? | Auto-select when exactly one round is active, otherwise make the volunteer choose. Show the round name on the scan screen. |
| 5 | Scanner library and devices? | Rama's choice (S3-08). It needs camera permission handling and an HTTPS page. |
| 6 | Lost or stolen card? | Out of scope for the MVP. Later: a coordinator re-issues `qr_token`, and the old card stops working. |
| 7 | What should volunteers see on the round's household list: only pending/collected, or also who verified and when? | Status and time only. Who verified stays coordinator-only (reports). |

## 10. Tests to write with the implementation

pgTAP, on the sandbox runner (`docs/test-environment.md`): each outcome in
section 4; volunteer and coordinator allowed; anon and no-profile refused; check
step writes nothing; pickup keeps the right `verified_by` and server time;
`already_collected` wins over a later status change; no browser role can insert
into `pickups`; volunteers can read pickups for active rounds only. Two simultaneous confirmations need two connections, so that test
runs as a separate script (the appendix scenario), not inside pgTAP.

## Appendix: reference sketch

Used for the tests in section 5. It isn't a migration. The real one also needs
the grants (`REVOKE ALL ... FROM PUBLIC, anon, authenticated; GRANT EXECUTE ... TO
service_role`) and AL-coded errors for the Edge Function to map.

```sql
CREATE FUNCTION public.verify_pickup(p_qr_token uuid, p_round_id uuid, p_verifier uuid, p_confirm boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_household public.beneficiaries%ROWTYPE;
    v_round public.distribution_rounds%ROWTYPE;
    v_assignment uuid;
    v_pickup public.pickups%ROWTYPE;
BEGIN
    IF p_qr_token IS NULL OR p_round_id IS NULL OR p_confirm IS NULL THEN
        RAISE EXCEPTION 'invalid_request' USING ERRCODE = 'AL400';
    END IF;
    IF p_verifier IS NULL OR private.staff_role_of(p_verifier) IS NULL THEN
        RAISE EXCEPTION 'access_denied' USING ERRCODE = 'AL403';
    END IF;

    SELECT * INTO v_round FROM public.distribution_rounds WHERE id = p_round_id FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'round_not_found' USING ERRCODE = 'AL404'; END IF;
    SELECT * INTO v_household FROM public.beneficiaries WHERE qr_token = p_qr_token FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'qr_not_recognized' USING ERRCODE = 'AL404'; END IF;
    IF v_round.status <> 'active' THEN
        RETURN jsonb_build_object('result', 'round_not_active');
    END IF;

    SELECT id INTO v_assignment FROM public.round_beneficiaries
    WHERE round_id = p_round_id AND beneficiary_id = v_household.id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('result', 'not_assigned', 'family_name', v_household.family_name);
    END IF;

    SELECT * INTO v_pickup FROM public.pickups WHERE round_beneficiary_id = v_assignment;
    IF FOUND THEN
        RETURN jsonb_build_object('result', 'already_collected', 'family_name', v_household.family_name,
            'picked_up_at', v_pickup.picked_up_at, 'verified_by_caller', v_pickup.verified_by = p_verifier);
    END IF;
    IF v_household.status <> 'active' THEN
        RETURN jsonb_build_object('result', 'household_not_eligible', 'household_status', v_household.status);
    END IF;
    IF NOT p_confirm THEN
        RETURN jsonb_build_object('result', 'eligible', 'family_name', v_household.family_name, 'area', v_household.area);
    END IF;

    INSERT INTO public.pickups (round_beneficiary_id, verified_by) VALUES (v_assignment, p_verifier)
    ON CONFLICT (round_beneficiary_id) DO NOTHING
    RETURNING * INTO v_pickup;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('result', 'already_collected');
    END IF;
    RETURN jsonb_build_object('result', 'recorded', 'pickup_id', v_pickup.id,
        'picked_up_at', v_pickup.picked_up_at, 'family_name', v_household.family_name);
END $$;
```
