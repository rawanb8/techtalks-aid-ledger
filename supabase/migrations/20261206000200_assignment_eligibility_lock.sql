-- AID-130: validate exactly the household rows locked by this statement.
-- Separate lock/read statements could observe a newly inserted, unlocked household.
CREATE OR REPLACE FUNCTION private.add_round_assignments(p_round_id uuid, p_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_rejected jsonb; v_added jsonb; v_count int;
BEGIN
    WITH locked_households AS MATERIALIZED (
        SELECT id, status FROM public.beneficiaries
        WHERE id = ANY(p_ids) ORDER BY id FOR SHARE
    )
    SELECT jsonb_agg(jsonb_build_object('beneficiary_id', i.id,
       'reason', CASE WHEN b.id IS NULL THEN 'not_found' ELSE 'household_' || b.status END) ORDER BY i.id)
    INTO v_rejected FROM unnest(p_ids) i(id)
    LEFT JOIN locked_households b ON b.id = i.id
    WHERE NOT EXISTS (SELECT 1 FROM public.round_beneficiaries rb WHERE rb.round_id=p_round_id AND rb.beneficiary_id=i.id)
      AND (b.id IS NULL OR b.status <> 'active');
    IF v_rejected IS NOT NULL THEN
        RAISE EXCEPTION 'Some households cannot be assigned' USING ERRCODE = 'AL409',
          DETAIL = jsonb_build_object('reason','households_not_eligible','rejected',v_rejected)::text;
    END IF;
    -- Existing memberships remain no-ops; never update assignments or pickups.
    WITH ins AS (
      INSERT INTO public.round_beneficiaries(round_id,beneficiary_id)
      SELECT p_round_id,id FROM unnest(p_ids) i(id)
      ON CONFLICT(round_id,beneficiary_id) DO NOTHING
      RETURNING id,round_id,beneficiary_id,assigned_at
    ) SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'round_id',round_id,'beneficiary_id',beneficiary_id,'assigned_at',assigned_at) ORDER BY beneficiary_id),'[]'::jsonb), count(*)::int
      INTO v_added,v_count FROM ins;
    RETURN jsonb_build_object('added_count',v_count,'already_assigned_count',cardinality(p_ids)-v_count,'rejected_count',0,'assignments',v_added);
END $$;

REVOKE ALL ON FUNCTION private.add_round_assignments(uuid,uuid[]) FROM PUBLIC,anon,authenticated;
