-- AID-228 / AID-259 (S5, audit AUD-010): durable per-staff quotas for every
-- Edge Function that changes data. Same design as the QR pickup limiter
-- (20261213000200): fixed UTC minute windows, one bounded row per staff member
-- and operation, counted in its own transaction BEFORE the business RPC, so
-- admitted attempts count even when the operation fails. Refused calls are not
-- counted. Stores no request bodies, names, phones, areas or QR tokens.
--
-- Limits per staff member per minute, set well above normal field use:
--   register 20, review_duplicate 60, change_status 30,
--   create_round 10, assign_round 30, manage_round 30
-- Callable by service_role only (the Edge Functions).

CREATE TABLE private.mutation_rate_limits (
    staff_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
    operation text NOT NULL CHECK (operation IN (
        'register', 'review_duplicate', 'change_status',
        'create_round', 'assign_round', 'manage_round')),
    window_start timestamptz NOT NULL,
    request_count integer NOT NULL DEFAULT 0 CHECK (request_count >= 0),
    PRIMARY KEY (staff_id, operation)
);
ALTER TABLE private.mutation_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.mutation_rate_limits FROM PUBLIC, anon, authenticated;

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

REVOKE ALL ON FUNCTION public.consume_mutation_rate_limit(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_mutation_rate_limit(uuid, text) TO service_role;
