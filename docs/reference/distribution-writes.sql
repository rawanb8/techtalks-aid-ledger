-- AID-127/AID-139 revised reference, NOT an applied migration.
-- Review against current migrations and run in disposable PostgreSQL before promotion.
-- Replaces PR #20 sketch, never install both versions. Fresh private table assumed.
CREATE TABLE private.request_keys (
    actor uuid NOT NULL,
    idempotency_key uuid NOT NULL,
    payload jsonb NOT NULL,
    response jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (actor, idempotency_key)
);
REVOKE ALL ON private.request_keys FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.distribution_ids(p_ids uuid[], p_allow_empty boolean)
RETURNS uuid[] LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_ids uuid[];
BEGIN
    IF p_ids IS NULL OR cardinality(p_ids) > 1000 OR
       COALESCE(array_ndims(p_ids), 1) <> 1 OR
       (NOT p_allow_empty AND cardinality(p_ids) = 0) THEN
        RAISE EXCEPTION 'Invalid household selection' USING ERRCODE = 'AL400';
    END IF;
    IF array_position(p_ids, NULL::uuid) IS NOT NULL THEN
        RAISE EXCEPTION 'Null household ID' USING ERRCODE = 'AL400';
    END IF;
    SELECT COALESCE(array_agg(DISTINCT x ORDER BY x), '{}'::uuid[])
    INTO v_ids FROM unnest(p_ids) x;
    RETURN v_ids;
END $$;

CREATE OR REPLACE FUNCTION private.round_stats(p_round_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT jsonb_build_object('assigned', count(rb.id), 'completed', count(p.id), 'pending', count(rb.id) - count(p.id))
    FROM public.round_beneficiaries rb LEFT JOIN public.pickups p ON p.round_beneficiary_id = rb.id
    WHERE rb.round_id = p_round_id;
$$;

-- Caller has already locked round; IDs are canonical and bounded.
CREATE OR REPLACE FUNCTION private.add_round_assignments(p_round_id uuid, p_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_rejected jsonb; v_added jsonb; v_count int;
BEGIN
    PERFORM 1 FROM public.beneficiaries WHERE id = ANY(p_ids) ORDER BY id FOR SHARE;
    -- An existing membership is a no-op, even if the household later became inactive.
    -- New membership requires active status; existing pickup history is untouched.
    SELECT jsonb_agg(jsonb_build_object('beneficiary_id', i.id,
       'reason', CASE WHEN b.id IS NULL THEN 'not_found' ELSE 'household_' || b.status END) ORDER BY i.id)
    INTO v_rejected FROM unnest(p_ids) i(id)
    LEFT JOIN public.beneficiaries b ON b.id = i.id
    WHERE NOT EXISTS (SELECT 1 FROM public.round_beneficiaries rb WHERE rb.round_id=p_round_id AND rb.beneficiary_id=i.id)
      AND (b.id IS NULL OR b.status <> 'active');
    IF v_rejected IS NOT NULL THEN
        RAISE EXCEPTION 'Some households cannot be assigned' USING ERRCODE = 'AL409',
          DETAIL = jsonb_build_object('reason','households_not_eligible','rejected',v_rejected)::text;
    END IF;
    WITH ins AS (
      INSERT INTO public.round_beneficiaries(round_id,beneficiary_id)
      SELECT p_round_id,id FROM unnest(p_ids) i(id)
      ON CONFLICT(round_id,beneficiary_id) DO NOTHING
      RETURNING id,round_id,beneficiary_id,assigned_at
    ) SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'round_id',round_id,'beneficiary_id',beneficiary_id,'assigned_at',assigned_at) ORDER BY beneficiary_id),'[]'::jsonb), count(*)::int
      INTO v_added,v_count FROM ins;
    RETURN jsonb_build_object('added_count',v_count,'already_assigned_count',cardinality(p_ids)-v_count,'rejected_count',0,'assignments',v_added);
END $$;

CREATE OR REPLACE FUNCTION public.create_distribution_round(p_name text,p_distribution_date date,p_beneficiary_ids uuid[],p_actor uuid,p_idempotency_key uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_name text; v_ids uuid[]; v_payload jsonb; v_key private.request_keys%ROWTYPE;
    v_round public.distribution_rounds%ROWTYPE; v_result jsonb; v_response jsonb;
BEGIN
    IF p_actor IS NULL OR private.staff_role_of(p_actor) IS DISTINCT FROM 'coordinator' THEN
        RAISE EXCEPTION 'Coordinator required' USING ERRCODE='AL403';
    END IF;
    IF p_name IS NULL OR p_name ~ '[[:cntrl:]]' OR char_length(p_name)>1000 THEN
        RAISE EXCEPTION 'Invalid round name' USING ERRCODE='AL400';
    END IF;
    v_name := btrim(regexp_replace(p_name,'\s+',' ','g'));
    IF char_length(regexp_replace(v_name,'\s','','g'))<2 OR char_length(v_name)>150 THEN
        RAISE EXCEPTION 'Round name must contain at least 2 non-space characters and be at most 150 characters' USING ERRCODE='AL400';
    END IF;
    IF p_distribution_date IS NULL OR NOT isfinite(p_distribution_date) OR p_distribution_date < DATE '0001-01-01' OR p_distribution_date > DATE '9999-12-31' OR p_idempotency_key IS NULL THEN
        RAISE EXCEPTION 'Valid date and idempotency key required' USING ERRCODE='AL400';
    END IF;
    v_ids := private.distribution_ids(p_beneficiary_ids,true);
    v_payload := jsonb_build_array(v_name,p_distribution_date,v_ids);
    INSERT INTO private.request_keys(actor,idempotency_key,payload) VALUES(p_actor,p_idempotency_key,v_payload)
    ON CONFLICT(actor,idempotency_key) DO NOTHING;
    IF NOT FOUND THEN
        SELECT * INTO v_key FROM private.request_keys WHERE actor=p_actor AND idempotency_key=p_idempotency_key FOR UPDATE;
        IF NOT FOUND OR v_key.response IS NULL THEN RAISE EXCEPTION 'Missing request receipt'; END IF;
        IF v_key.payload IS DISTINCT FROM v_payload THEN
            RAISE EXCEPTION 'Idempotency key reused with different input' USING ERRCODE='AL409', DETAIL='{"reason":"idempotency_key_reused"}';
        END IF;
        RETURN v_key.response || '{"replayed":true}'::jsonb;
    END IF;
    INSERT INTO public.distribution_rounds(name,distribution_date,status,created_by) VALUES(v_name,p_distribution_date,'planned',p_actor) RETURNING * INTO v_round;
    v_result := private.add_round_assignments(v_round.id,v_ids);
    v_response := v_result || jsonb_build_object('round',jsonb_build_object('id',v_round.id,'name',v_round.name,'distribution_date',v_round.distribution_date,'status',v_round.status), 'stats',private.round_stats(v_round.id),'replayed',false);
    UPDATE private.request_keys SET response=v_response WHERE actor=p_actor AND idempotency_key=p_idempotency_key;
    RETURN v_response;
END $$;

CREATE OR REPLACE FUNCTION public.assign_round_households(p_round_id uuid,p_beneficiary_ids uuid[],p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_round public.distribution_rounds%ROWTYPE; v_ids uuid[]; v_result jsonb;
BEGIN
    IF p_actor IS NULL OR private.staff_role_of(p_actor) IS DISTINCT FROM 'coordinator' THEN RAISE EXCEPTION 'Coordinator required' USING ERRCODE='AL403'; END IF;
    IF p_round_id IS NULL THEN RAISE EXCEPTION 'Round required' USING ERRCODE='AL400'; END IF;
    v_ids := private.distribution_ids(p_beneficiary_ids,false);
    SELECT * INTO v_round FROM public.distribution_rounds WHERE id=p_round_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Round not found' USING ERRCODE='AL404'; END IF;
    IF v_round.status NOT IN ('planned','active') THEN RAISE EXCEPTION 'Round does not accept assignments' USING ERRCODE='AL409', DETAIL='{"reason":"round_not_assignable"}'; END IF;
    v_result := private.add_round_assignments(p_round_id,v_ids);
    RETURN v_result || jsonb_build_object('round',jsonb_build_object('id',v_round.id,'name',v_round.name,'distribution_date',v_round.distribution_date,'status',v_round.status),'stats',private.round_stats(p_round_id));
END $$;

-- API-08 removal reference: only planned/active; refuse whole batch if any pickup exists.
-- Unknown/nonmember IDs are reported as no-ops; no new household eligibility check.
CREATE OR REPLACE FUNCTION public.remove_round_households(p_round_id uuid,p_beneficiary_ids uuid[],p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_round public.distribution_rounds%ROWTYPE; v_ids uuid[]; v_rejected jsonb; v_removed jsonb; v_count int;
BEGIN
    IF p_actor IS NULL OR private.staff_role_of(p_actor) IS DISTINCT FROM 'coordinator' THEN RAISE EXCEPTION 'Coordinator required' USING ERRCODE='AL403'; END IF;
    IF p_round_id IS NULL THEN RAISE EXCEPTION 'Round required' USING ERRCODE='AL400'; END IF;
    v_ids := private.distribution_ids(p_beneficiary_ids,false);
    SELECT * INTO v_round FROM public.distribution_rounds WHERE id=p_round_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Round not found' USING ERRCODE='AL404'; END IF;
    IF v_round.status NOT IN ('planned','active') THEN RAISE EXCEPTION 'Round does not accept removal' USING ERRCODE='AL409', DETAIL='{"reason":"round_not_assignable"}'; END IF;
    PERFORM 1 FROM public.beneficiaries WHERE id=ANY(v_ids) ORDER BY id FOR SHARE;
    PERFORM 1 FROM public.round_beneficiaries WHERE round_id=p_round_id AND beneficiary_id=ANY(v_ids) ORDER BY beneficiary_id FOR UPDATE;
    SELECT jsonb_agg(jsonb_build_object('beneficiary_id',rb.beneficiary_id,'reason','pickup_exists') ORDER BY rb.beneficiary_id) INTO v_rejected
    FROM public.round_beneficiaries rb JOIN public.pickups p ON p.round_beneficiary_id=rb.id WHERE rb.round_id=p_round_id AND rb.beneficiary_id=ANY(v_ids);
    IF v_rejected IS NOT NULL THEN RAISE EXCEPTION 'Completed pickups cannot be removed' USING ERRCODE='AL409', DETAIL=jsonb_build_object('reason','pickup_history_protected','rejected',v_rejected)::text; END IF;
    WITH removed AS (DELETE FROM public.round_beneficiaries WHERE round_id=p_round_id AND beneficiary_id=ANY(v_ids) RETURNING beneficiary_id)
    SELECT COALESCE(jsonb_agg(beneficiary_id ORDER BY beneficiary_id),'[]'::jsonb),count(*)::int INTO v_removed,v_count FROM removed;
    RETURN jsonb_build_object('round',jsonb_build_object('id',v_round.id,'name',v_round.name,'distribution_date',v_round.distribution_date,'status',v_round.status),'removed_count',v_count,'already_unassigned_count',cardinality(v_ids)-v_count,'rejected_count',0,'removed_beneficiary_ids',v_removed,'stats',private.round_stats(p_round_id));
END $$;

REVOKE ALL ON FUNCTION private.distribution_ids(uuid[],boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION private.add_round_assignments(uuid,uuid[]) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION private.round_stats(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.create_distribution_round(text,date,uuid[],uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.assign_round_households(uuid,uuid[],uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.remove_round_households(uuid,uuid[],uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_distribution_round(text,date,uuid[],uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.assign_round_households(uuid,uuid[],uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.remove_round_households(uuid,uuid[],uuid) TO service_role;
