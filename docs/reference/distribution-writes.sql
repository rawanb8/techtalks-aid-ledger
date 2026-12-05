-- Reference sketch for AID-139 (docs/distribution-write-security.md): protected distribution writes.
-- Not a migration. Pattern: Edge Function (verified user) -> SECURITY DEFINER
-- function executable by service_role only -> role re-checked inside.

CREATE TABLE IF NOT EXISTS private.request_keys (
    actor uuid NOT NULL,
    idempotency_key uuid NOT NULL,
    payload_hash text NOT NULL,
    response jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (actor, idempotency_key)
);
REVOKE ALL ON private.request_keys FROM PUBLIC, anon, authenticated;

-- Shared: validate and add households to a round the caller already locked.
-- All-or-nothing: any ineligible ID rejects the whole batch (AL409 + details).
CREATE OR REPLACE FUNCTION private.add_round_assignments(p_round_id uuid, p_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    v_ids uuid[];
    v_rejected jsonb;
    v_added jsonb;
    v_already int;
BEGIN
    SELECT COALESCE(array_agg(DISTINCT x ORDER BY x), '{}') INTO v_ids FROM unnest(COALESCE(p_ids, '{}')) x WHERE x IS NOT NULL;
    IF cardinality(v_ids) > 1000 THEN
        RAISE EXCEPTION 'At most 1000 households per request' USING ERRCODE = 'AL400';
    END IF;

    -- Lock the households in id order: status can't change until we commit.
    PERFORM 1 FROM public.beneficiaries WHERE id = ANY (v_ids) ORDER BY id FOR SHARE;

    SELECT jsonb_agg(jsonb_build_object('beneficiary_id', i.id,
               'reason', CASE WHEN b.id IS NULL THEN 'not_found' ELSE 'household_' || b.status END) ORDER BY i.id)
    INTO v_rejected
    FROM unnest(v_ids) AS i(id)
    LEFT JOIN public.beneficiaries b ON b.id = i.id
    WHERE b.id IS NULL OR b.status <> 'active';
    IF v_rejected IS NOT NULL THEN
        RAISE EXCEPTION 'Some households cannot be assigned' USING ERRCODE = 'AL409',
            DETAIL = jsonb_build_object('reason', 'households_not_eligible', 'rejected', v_rejected)::text;
    END IF;

    WITH ins AS (
        INSERT INTO public.round_beneficiaries (round_id, beneficiary_id)
        SELECT p_round_id, id FROM unnest(v_ids) AS i(id)
        ON CONFLICT (round_id, beneficiary_id) DO NOTHING
        RETURNING id, beneficiary_id, assigned_at
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', id, 'beneficiary_id', beneficiary_id, 'assigned_at', assigned_at)), '[]'), count(*)
    INTO v_added, v_already FROM ins;
    v_already := cardinality(v_ids) - v_already;

    RETURN jsonb_build_object('added', v_added, 'already_assigned_count', v_already);
END $$;

CREATE OR REPLACE FUNCTION private.round_stats(p_round_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT jsonb_build_object('assigned', count(rb.id), 'completed', count(p.id), 'pending', count(rb.id) - count(p.id))
    FROM public.round_beneficiaries rb LEFT JOIN public.pickups p ON p.round_beneficiary_id = rb.id
    WHERE rb.round_id = p_round_id;
$$;

-- API-05 replacement: create a round, optionally with households, in one transaction.
CREATE OR REPLACE FUNCTION public.create_distribution_round(
    p_name text, p_distribution_date date, p_beneficiary_ids uuid[], p_actor uuid, p_idempotency_key uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_name text := btrim(regexp_replace(COALESCE(p_name, ''), '\s+', ' ', 'g'));
    v_hash text;
    v_key private.request_keys%ROWTYPE;
    v_round public.distribution_rounds%ROWTYPE;
    v_result jsonb;
    v_response jsonb;
BEGIN
    IF p_actor IS NULL OR private.staff_role_of(p_actor) IS DISTINCT FROM 'coordinator' THEN
        RAISE EXCEPTION 'Only coordinators can create rounds' USING ERRCODE = 'AL403';
    END IF;
    IF p_idempotency_key IS NULL THEN
        RAISE EXCEPTION 'Idempotency key is required' USING ERRCODE = 'AL400';
    END IF;
    IF char_length(regexp_replace(v_name, '\s', '', 'g')) NOT BETWEEN 2 AND 150 OR v_name ~ '[[:cntrl:]]' THEN
        RAISE EXCEPTION 'Round name must have 2 to 150 characters' USING ERRCODE = 'AL400';
    END IF;
    IF p_distribution_date IS NULL THEN
        RAISE EXCEPTION 'Distribution date is required' USING ERRCODE = 'AL400';
    END IF;

    -- Idempotency: claim the key first. A concurrent replay waits on the
    -- primary key, then sees the stored response.
    v_hash := md5(jsonb_build_array(v_name, p_distribution_date,
                  (SELECT COALESCE(array_agg(DISTINCT x ORDER BY x), '{}') FROM unnest(COALESCE(p_beneficiary_ids, '{}')) x))::text);
    INSERT INTO private.request_keys (actor, idempotency_key, payload_hash)
    VALUES (p_actor, p_idempotency_key, v_hash)
    ON CONFLICT (actor, idempotency_key) DO NOTHING;
    IF NOT FOUND THEN
        SELECT * INTO v_key FROM private.request_keys
        WHERE actor = p_actor AND idempotency_key = p_idempotency_key;
        IF v_key.payload_hash <> v_hash THEN
            RAISE EXCEPTION 'Idempotency key reused with different input' USING ERRCODE = 'AL409',
                DETAIL = '{"reason": "idempotency_key_reused"}';
        END IF;
        RETURN v_key.response || '{"replayed": true}';
    END IF;

    INSERT INTO public.distribution_rounds (name, distribution_date, status, created_by)
    VALUES (v_name, p_distribution_date, 'planned', p_actor)
    RETURNING * INTO v_round;

    v_result := private.add_round_assignments(v_round.id, p_beneficiary_ids);

    v_response := jsonb_build_object(
        'round', jsonb_build_object('id', v_round.id, 'name', v_round.name,
                 'distribution_date', v_round.distribution_date, 'status', v_round.status),
        'added_count', jsonb_array_length(v_result -> 'added'),
        'already_assigned_count', (v_result ->> 'already_assigned_count')::int,
        'assignments', v_result -> 'added',
        'stats', private.round_stats(v_round.id),
        'replayed', false);
    UPDATE private.request_keys SET response = v_response
    WHERE actor = p_actor AND idempotency_key = p_idempotency_key;
    RETURN v_response;
END $$;

-- API-08 assign: add households to an existing planned/active round.
CREATE OR REPLACE FUNCTION public.assign_round_households(p_round_id uuid, p_beneficiary_ids uuid[], p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_round public.distribution_rounds%ROWTYPE;
    v_result jsonb;
BEGIN
    IF p_actor IS NULL OR private.staff_role_of(p_actor) IS DISTINCT FROM 'coordinator' THEN
        RAISE EXCEPTION 'Only coordinators can assign households' USING ERRCODE = 'AL403';
    END IF;
    IF p_round_id IS NULL OR COALESCE(cardinality(p_beneficiary_ids), 0) = 0 THEN
        RAISE EXCEPTION 'round_id and at least one household are required' USING ERRCODE = 'AL400';
    END IF;
    -- Round first (same order as verify_pickup): its status can't change mid-assign.
    SELECT * INTO v_round FROM public.distribution_rounds WHERE id = p_round_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Round not found' USING ERRCODE = 'AL404'; END IF;
    IF v_round.status NOT IN ('planned', 'active') THEN
        RAISE EXCEPTION 'This round no longer accepts households' USING ERRCODE = 'AL409',
            DETAIL = '{"reason": "round_not_assignable"}';
    END IF;

    v_result := private.add_round_assignments(p_round_id, p_beneficiary_ids);
    RETURN jsonb_build_object(
        'round', jsonb_build_object('id', v_round.id, 'name', v_round.name,
                 'distribution_date', v_round.distribution_date, 'status', v_round.status),
        'added_count', jsonb_array_length(v_result -> 'added'),
        'already_assigned_count', (v_result ->> 'already_assigned_count')::int,
        'assignments', v_result -> 'added',
        'stats', private.round_stats(p_round_id));
END $$;

REVOKE ALL ON FUNCTION private.add_round_assignments(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.round_stats(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_distribution_round(text, date, uuid[], uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.assign_round_households(uuid, uuid[], uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_distribution_round(text, date, uuid[], uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.assign_round_households(uuid, uuid[], uuid) TO service_role;
