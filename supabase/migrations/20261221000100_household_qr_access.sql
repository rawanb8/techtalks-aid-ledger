-- AID-226 / AID-254 (S5, audit AUD-004): stop bulk reads of household QR
-- identifiers and internal matching fields; add deliberate, coordinator-only,
-- one-household QR retrieval for reprinting a card.
--
-- Decision (AID-218, docs/permissions.md): ordinary staff reads expose household
-- id, family name, area and status (coordinators may also see the operational
-- phone); ordinary reads exclude stored QR tokens and internal normalized
-- fields for both roles; existing-QR retrieval is coordinator-only, one
-- household at a time; bulk token access/export is prohibited.
--
-- 1. Column grants: authenticated keeps SELECT on the directory columns only.
--    RLS row rules are unchanged. SECURITY DEFINER functions (registration,
--    pickup verification, reports) are unaffected.
-- 2. public.retrieve_household_qr: service_role only, re-checks the coordinator
--    role, returns one household and records who retrieved it and when (the
--    token itself is not copied into the audit row).
-- 3. The shared mutation limiter gains a 'qr_retrieval' quota (30 per
--    coordinator per minute), so retrieval cannot be scripted into bulk export.

-- ================================================================ 1. column grants
REVOKE SELECT ON public.beneficiaries FROM authenticated;
GRANT SELECT (id, family_name, phone, area, status, registered_by, created_at)
    ON public.beneficiaries TO authenticated;

-- ================================================================ 2. audited retrieval
CREATE TABLE private.qr_retrieval_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    beneficiary_id uuid NOT NULL REFERENCES public.beneficiaries (id) ON DELETE RESTRICT,
    retrieved_by uuid NOT NULL REFERENCES public.users (id) ON DELETE RESTRICT,
    retrieved_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX idx_qr_retrieval_events_beneficiary ON private.qr_retrieval_events (beneficiary_id, retrieved_at);
ALTER TABLE private.qr_retrieval_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.qr_retrieval_events FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.retrieve_household_qr(p_beneficiary_id uuid, p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_household public.beneficiaries%ROWTYPE;
BEGIN
    IF p_actor IS NULL OR private.staff_role_of(p_actor) IS DISTINCT FROM 'coordinator' THEN
        RAISE EXCEPTION 'forbidden' USING ERRCODE = 'AL403';
    END IF;
    IF p_beneficiary_id IS NULL THEN
        RAISE EXCEPTION 'invalid_input' USING ERRCODE = 'AL400';
    END IF;

    SELECT * INTO v_household FROM public.beneficiaries WHERE id = p_beneficiary_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'not_found' USING ERRCODE = 'AL404';
    END IF;

    INSERT INTO private.qr_retrieval_events (beneficiary_id, retrieved_by)
    VALUES (v_household.id, p_actor);

    RETURN jsonb_build_object(
        'beneficiary_id', v_household.id,
        'family_name', v_household.family_name,
        'area', v_household.area,
        'status', v_household.status,
        'qr_token', v_household.qr_token);
END $$;

REVOKE ALL ON FUNCTION public.retrieve_household_qr(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.retrieve_household_qr(uuid, uuid) TO service_role;

-- ================================================================ 3. retrieval quota
ALTER TABLE private.mutation_rate_limits DROP CONSTRAINT mutation_rate_limits_operation_check;
ALTER TABLE private.mutation_rate_limits ADD CONSTRAINT mutation_rate_limits_operation_check
    CHECK (operation IN (
        'register', 'review_duplicate', 'change_status',
        'create_round', 'assign_round', 'manage_round', 'qr_retrieval'));

CREATE OR REPLACE FUNCTION public.consume_mutation_rate_limit(p_actor uuid, p_operation text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_limit integer;
    v_now timestamptz := clock_timestamp();
    v_window timestamptz := date_trunc('minute', v_now);
    v_retry integer := greatest(1, ceil(extract(epoch FROM (v_window + interval '1 minute' - v_now)))::integer);
    v_row private.mutation_rate_limits%ROWTYPE;
BEGIN
    v_limit := CASE p_operation
        WHEN 'register' THEN 20
        WHEN 'review_duplicate' THEN 60
        WHEN 'change_status' THEN 30
        WHEN 'create_round' THEN 10
        WHEN 'assign_round' THEN 30
        WHEN 'manage_round' THEN 30
        WHEN 'qr_retrieval' THEN 30
    END;
    IF p_actor IS NULL OR v_limit IS NULL THEN
        RAISE EXCEPTION 'invalid_input' USING ERRCODE = 'AL400';
    END IF;
    IF private.staff_role_of(p_actor) IS NULL THEN
        RAISE EXCEPTION 'forbidden' USING ERRCODE = 'AL403';
    END IF;

    INSERT INTO private.mutation_rate_limits (staff_id, operation, window_start)
    VALUES (p_actor, p_operation, v_window)
    ON CONFLICT (staff_id, operation) DO NOTHING;
    SELECT * INTO v_row FROM private.mutation_rate_limits
    WHERE staff_id = p_actor AND operation = p_operation FOR UPDATE;

    IF v_row.window_start <> v_window THEN
        v_row.window_start := v_window;
        v_row.request_count := 0;
    END IF;

    IF v_row.request_count >= v_limit THEN
        UPDATE private.mutation_rate_limits
        SET window_start = v_row.window_start, request_count = v_row.request_count
        WHERE staff_id = p_actor AND operation = p_operation;
        RETURN jsonb_build_object('allowed', false, 'retry_after', v_retry);
    END IF;

    UPDATE private.mutation_rate_limits
    SET window_start = v_row.window_start, request_count = v_row.request_count + 1
    WHERE staff_id = p_actor AND operation = p_operation;
    RETURN jsonb_build_object('allowed', true, 'retry_after', 0);
END $$;
