-- AID-204 (S4, R4): atomic secure QR pickup verification.
-- verify_pickup / read_pickup_status are the agreed reference in
-- docs/qr-pickup-contract.md Appendix A, unchanged (verified in AID-178 and AID-205).
-- consume_pickup_rate_limit is the shared limiter from contract section 7.
-- All three are SECURITY DEFINER, search_path = '', executable by service_role only;
-- the browser keeps no write path to pickups.

CREATE OR REPLACE FUNCTION public.verify_pickup(
    p_qr_token uuid, p_round_id uuid, p_verifier uuid, p_confirm boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_role text;
    v_household public.beneficiaries%ROWTYPE;
    v_round public.distribution_rounds%ROWTYPE;
    v_assignment uuid;
    v_pickup public.pickups%ROWTYPE;
BEGIN
    v_role := private.staff_role_of(p_verifier)::text;
    IF p_verifier IS NULL OR v_role IS NULL
       OR v_role NOT IN ('volunteer', 'coordinator') THEN
        RAISE EXCEPTION 'forbidden' USING ERRCODE = 'AL403';
    END IF;
    IF p_qr_token IS NULL OR p_round_id IS NULL OR p_confirm IS NULL THEN
        RAISE EXCEPTION 'invalid_input' USING ERRCODE = 'AL400';
    END IF;

    SELECT * INTO v_round FROM public.distribution_rounds
    WHERE id = p_round_id FOR SHARE;
    IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
    IF v_round.status <> 'active' THEN
        IF v_role = 'volunteer' THEN
            RETURN jsonb_build_object('result', 'not_found');
        END IF;
        RETURN jsonb_build_object('result', 'round_inactive');
    END IF;

    SELECT * INTO v_household FROM public.beneficiaries
    WHERE qr_token = p_qr_token FOR SHARE;
    IF NOT FOUND THEN RETURN jsonb_build_object('result', 'not_found'); END IF;

    SELECT id INTO v_assignment FROM public.round_beneficiaries
    WHERE round_id = p_round_id AND beneficiary_id = v_household.id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('result', CASE WHEN v_role = 'volunteer'
            THEN 'not_found' ELSE 'not_assigned' END);
    END IF;

    SELECT * INTO v_pickup FROM public.pickups
    WHERE round_beneficiary_id = v_assignment;
    IF FOUND THEN
        RETURN jsonb_build_object('result', 'already_collected',
            'picked_up_at', v_pickup.picked_up_at);
    END IF;
    IF v_household.status <> 'active' THEN
        RETURN jsonb_build_object('result', 'ineligible');
    END IF;
    IF NOT p_confirm THEN
        RETURN jsonb_build_object('result', 'eligible', 'round_id', p_round_id,
            'household', jsonb_build_object('family_name', v_household.family_name,
                'area', v_household.area));
    END IF;

    INSERT INTO public.pickups (round_beneficiary_id, verified_by)
    VALUES (v_assignment, p_verifier)
    ON CONFLICT (round_beneficiary_id) DO NOTHING
    RETURNING * INTO v_pickup;
    IF NOT FOUND THEN
        SELECT * INTO v_pickup FROM public.pickups
        WHERE round_beneficiary_id = v_assignment;
        IF NOT FOUND THEN RAISE EXCEPTION 'pickup conflict could not be reconciled'; END IF;
        RETURN jsonb_build_object('result', 'already_collected',
            'picked_up_at', v_pickup.picked_up_at);
    END IF;
    RETURN jsonb_build_object('result', 'completed', 'pickup_id', v_pickup.id,
        'picked_up_at', v_pickup.picked_up_at);
END $$;

REVOKE ALL ON FUNCTION public.verify_pickup(uuid, uuid, uuid, boolean)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_pickup(uuid, uuid, uuid, boolean)
    TO service_role;

-- Read-only domain operation with row locks to reconcile an in-flight transaction. This does
-- not use a READ ONLY transaction because SELECT FOR SHARE requires locks.
-- Historical reconciliation is coordinator-only.
CREATE OR REPLACE FUNCTION public.read_pickup_status(
    p_qr_token uuid, p_round_id uuid, p_actor uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_role text;
    v_round public.distribution_rounds%ROWTYPE;
    v_household_id uuid;
    v_assignment uuid;
    v_pickup public.pickups%ROWTYPE;
BEGIN
    v_role := private.staff_role_of(p_actor)::text;
    IF p_actor IS NULL OR v_role IS NULL
       OR v_role NOT IN ('volunteer', 'coordinator') THEN
        RAISE EXCEPTION 'forbidden' USING ERRCODE = 'AL403';
    END IF;
    IF p_qr_token IS NULL OR p_round_id IS NULL THEN
        RAISE EXCEPTION 'invalid_input' USING ERRCODE = 'AL400';
    END IF;
    SELECT * INTO v_round FROM public.distribution_rounds
    WHERE id = p_round_id FOR SHARE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('result', CASE WHEN v_role = 'volunteer'
            THEN 'status_unavailable' ELSE 'not_found' END);
    END IF;
    IF v_role = 'volunteer' AND v_round.status <> 'active' THEN
        RETURN jsonb_build_object('result', 'status_unavailable');
    END IF;
    SELECT id INTO v_household_id FROM public.beneficiaries
    WHERE qr_token = p_qr_token FOR SHARE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('result', CASE WHEN v_role = 'volunteer'
            THEN 'status_unavailable' ELSE 'not_found' END);
    END IF;
    SELECT id INTO v_assignment FROM public.round_beneficiaries
    WHERE round_id = p_round_id AND beneficiary_id = v_household_id FOR SHARE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('result', CASE WHEN v_role = 'volunteer'
            THEN 'status_unavailable' ELSE 'not_found' END);
    END IF;
    SELECT * INTO v_pickup FROM public.pickups
    WHERE round_beneficiary_id = v_assignment;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('result', 'pending');
    END IF;
    RETURN jsonb_build_object('result', 'completed',
        'picked_up_at', v_pickup.picked_up_at);
END $$;

REVOKE ALL ON FUNCTION public.read_pickup_status(uuid, uuid, uuid)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_pickup_status(uuid, uuid, uuid)
    TO service_role;

-- ---------------------------------------------------------------------------
-- Shared rate limiter (contract section 7). One bounded row per staff member,
-- fixed UTC minute windows: 60 check/confirm/status calls, of which at most 20
-- confirms. Called by the Edge Functions in its own transaction BEFORE the
-- business RPC, so admitted attempts are counted even if the operation fails.
-- Stores no QR tokens, household fields or request bodies.
-- ---------------------------------------------------------------------------
CREATE TABLE private.pickup_rate_limits (
    staff_id uuid PRIMARY KEY REFERENCES public.users (id) ON DELETE CASCADE,
    window_start timestamptz NOT NULL,
    total_count integer NOT NULL DEFAULT 0 CHECK (total_count >= 0),
    confirm_count integer NOT NULL DEFAULT 0 CHECK (confirm_count >= 0)
);
ALTER TABLE private.pickup_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.pickup_rate_limits FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.consume_pickup_rate_limit(p_actor uuid, p_operation text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    c_total_limit constant integer := 60;
    c_confirm_limit constant integer := 20;
    v_now timestamptz := clock_timestamp();
    v_window timestamptz := date_trunc('minute', v_now);
    v_retry integer := greatest(1, ceil(extract(epoch FROM (v_window + interval '1 minute' - v_now)))::integer);
    v_row private.pickup_rate_limits%ROWTYPE;
BEGIN
    IF p_actor IS NULL OR p_operation IS NULL OR p_operation NOT IN ('check', 'confirm', 'status') THEN
        RAISE EXCEPTION 'invalid_input' USING ERRCODE = 'AL400';
    END IF;
    IF private.staff_role_of(p_actor) IS NULL THEN
        RAISE EXCEPTION 'forbidden' USING ERRCODE = 'AL403';
    END IF;

    INSERT INTO private.pickup_rate_limits (staff_id, window_start)
    VALUES (p_actor, v_window)
    ON CONFLICT (staff_id) DO NOTHING;
    SELECT * INTO v_row FROM private.pickup_rate_limits WHERE staff_id = p_actor FOR UPDATE;

    IF v_row.window_start <> v_window THEN
        v_row.window_start := v_window;
        v_row.total_count := 0;
        v_row.confirm_count := 0;
    END IF;

    IF v_row.total_count >= c_total_limit
       OR (p_operation = 'confirm' AND v_row.confirm_count >= c_confirm_limit) THEN
        UPDATE private.pickup_rate_limits
        SET window_start = v_row.window_start, total_count = v_row.total_count, confirm_count = v_row.confirm_count
        WHERE staff_id = p_actor;
        RETURN jsonb_build_object('allowed', false, 'retry_after', v_retry);
    END IF;

    UPDATE private.pickup_rate_limits
    SET window_start = v_row.window_start,
        total_count = v_row.total_count + 1,
        confirm_count = v_row.confirm_count + CASE WHEN p_operation = 'confirm' THEN 1 ELSE 0 END
    WHERE staff_id = p_actor;
    RETURN jsonb_build_object('allowed', true, 'retry_after', 0);
END $$;

REVOKE ALL ON FUNCTION public.consume_pickup_rate_limit(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_pickup_rate_limit(uuid, text) TO service_role;
