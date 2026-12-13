-- AID-212. Keep browser table grants and duplicate-review semantics intact.
BEGIN;

CREATE TABLE private.beneficiary_status_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    beneficiary_id uuid NOT NULL REFERENCES public.beneficiaries(id) ON DELETE RESTRICT,
    changed_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    from_status text NOT NULL,
    to_status text NOT NULL,
    changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK ((from_status = 'active' AND to_status = 'inactive')
        OR (from_status = 'inactive' AND to_status = 'active'))
);
REVOKE ALL ON private.beneficiary_status_events FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.change_beneficiary_status(p_beneficiary_id uuid, p_status text, p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_status text; v_event private.beneficiary_status_events%ROWTYPE;
BEGIN
    IF private.staff_role_of(p_actor) IS DISTINCT FROM 'coordinator' THEN
        RAISE EXCEPTION 'Coordinator access required' USING ERRCODE = 'AL403';
    END IF;
    IF p_beneficiary_id IS NULL OR p_status IS NULL OR p_status NOT IN ('active', 'inactive') THEN
        RAISE EXCEPTION 'Invalid status request' USING ERRCODE = 'AL400';
    END IF;

    -- Conflicts with the household locks used by assignment and duplicate review.
    -- No distribution or pickup row is changed by a household transition.
    SELECT status INTO v_status FROM public.beneficiaries WHERE id = p_beneficiary_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Household not found' USING ERRCODE = 'AL404';
    END IF;
    IF v_status = 'duplicate' OR v_status = p_status THEN
        RAISE EXCEPTION 'Household status has changed or cannot be updated' USING ERRCODE = 'AL409';
    END IF;

    UPDATE public.beneficiaries SET status = p_status WHERE id = p_beneficiary_id;
    INSERT INTO private.beneficiary_status_events(beneficiary_id, changed_by, from_status, to_status)
      VALUES (p_beneficiary_id, p_actor, v_status, p_status) RETURNING * INTO v_event;
    RETURN jsonb_build_object('beneficiary_id', p_beneficiary_id, 'status', p_status,
      'changed_at', v_event.changed_at);
END $$;

REVOKE ALL ON FUNCTION public.change_beneficiary_status(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_beneficiary_status(uuid, text, uuid) TO service_role;

COMMIT;
