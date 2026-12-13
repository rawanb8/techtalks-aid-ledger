-- AID-189: one read snapshot for metadata and existing AID-179 statistics.
-- No table grants, RLS policies, history or existing RPCs are changed.
CREATE FUNCTION public.distribution_round_report(p_round_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_report jsonb;
BEGIN
    -- Use the authenticated identity, never a caller-supplied actor or role.
    -- Check authorization before validating input or disclosing round existence.
    IF auth.uid() IS NULL OR NOT private.is_coordinator() THEN
        RAISE EXCEPTION 'Coordinator required' USING ERRCODE = 'AL403';
    END IF;
    IF p_round_id IS NULL THEN
        RAISE EXCEPTION 'Round required' USING ERRCODE = 'AL400';
    END IF;
    SELECT jsonb_build_object(
        'round', jsonb_build_object('id', r.id, 'name', r.name,
            'distribution_date', r.distribution_date, 'status', r.status),
        'stats', private.round_stats(r.id))
    INTO v_report
    FROM public.distribution_rounds r WHERE r.id = p_round_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Round not found' USING ERRCODE = 'AL404';
    END IF;
    RETURN v_report;
END $$;

REVOKE ALL ON FUNCTION public.distribution_round_report(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.distribution_round_report(uuid) TO authenticated;
COMMENT ON FUNCTION public.distribution_round_report(uuid) IS
'Coordinator-only current round metadata and AID-179 stats in one STABLE query snapshot. Read-only; requires authenticated user context, not a service-role actor parameter.';
