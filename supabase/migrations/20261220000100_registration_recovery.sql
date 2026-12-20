-- AID-215 / AID-236: separate actor-scoped registration receipts.
CREATE TABLE private.registration_request_keys (
    actor uuid NOT NULL,
    idempotency_key uuid NOT NULL,
    payload jsonb NOT NULL,
    response jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (actor, idempotency_key)
);
ALTER TABLE private.registration_request_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.registration_request_keys FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.register_beneficiary_keyed(
    p_family_name text, p_phone text, p_area text,
    p_registered_by uuid, p_idempotency_key uuid
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_payload jsonb;
    v_key private.registration_request_keys%ROWTYPE;
    v_response jsonb;
    v_warnings jsonb;
BEGIN
    IF private.staff_role_of(p_registered_by) IS NULL THEN
        RAISE EXCEPTION 'Access denied' USING ERRCODE = 'AL403';
    END IF;
    IF p_idempotency_key IS NULL
       OR char_length(COALESCE(p_family_name, '')) > 500
       OR char_length(COALESCE(p_area, '')) > 500
       OR char_length(COALESCE(p_phone, '')) > 50 THEN
        RAISE EXCEPTION 'Invalid registration information' USING ERRCODE = 'AL400';
    END IF;

    -- Match the existing atomic RPC's storage normalization, not fuzzy matching.
    v_payload := jsonb_build_array(
        btrim(regexp_replace(COALESCE(p_family_name, ''), '\s+', ' ', 'g')),
        NULLIF(btrim(COALESCE(p_phone, '')), ''),
        btrim(regexp_replace(COALESCE(p_area, ''), '\s+', ' ', 'g'))
    );
    INSERT INTO private.registration_request_keys(actor, idempotency_key, payload)
    VALUES (p_registered_by, p_idempotency_key, v_payload)
    ON CONFLICT (actor, idempotency_key) DO NOTHING;

    IF NOT FOUND THEN
        SELECT * INTO v_key FROM private.registration_request_keys
        WHERE actor = p_registered_by AND idempotency_key = p_idempotency_key
        FOR UPDATE;
        IF NOT FOUND OR v_key.response IS NULL THEN
            RAISE EXCEPTION 'Missing registration receipt';
        END IF;
        IF v_key.payload IS DISTINCT FROM v_payload THEN
            RAISE EXCEPTION 'Idempotency key reused with different input'
                USING ERRCODE = 'AL409';
        END IF;
        RETURN v_key.response || '{"replayed":true}'::jsonb;
    END IF;

    -- Reuse the existing validation, advisory locks and duplicate review writes.
    -- Any exception rolls back the claim and all registration writes together.
    v_response := public.register_beneficiary_atomic(
        p_family_name, p_phone, p_area, p_registered_by
    );
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'beneficiary_id', warning->'beneficiary_id',
        'review_status', warning->'review_status'
    ) ORDER BY position), '[]'::jsonb)
    INTO v_warnings
    FROM jsonb_array_elements(v_response->'possible_duplicates')
        WITH ORDINALITY AS warnings(warning, position);

    v_response := jsonb_set(v_response, '{possible_duplicates}', v_warnings);
    UPDATE private.registration_request_keys SET response = v_response
    WHERE actor = p_registered_by AND idempotency_key = p_idempotency_key;
    RETURN v_response || '{"replayed":false}'::jsonb;
END;
$$;

-- AID-233: read-only reconciliation; a missing committed row is indeterminate.
CREATE FUNCTION public.recover_registration_receipt(p_actor uuid, p_idempotency_key uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_response jsonb;
BEGIN
    IF private.staff_role_of(p_actor) IS NULL THEN
        RAISE EXCEPTION 'Access denied' USING ERRCODE = 'AL403';
    END IF;
    IF p_idempotency_key IS NULL THEN
        RAISE EXCEPTION 'Request key required' USING ERRCODE = 'AL400';
    END IF;
    SELECT response INTO v_response FROM private.registration_request_keys
    WHERE actor = p_actor AND idempotency_key = p_idempotency_key;
    RETURN v_response;
END;
$$;

REVOKE ALL ON FUNCTION public.register_beneficiary_keyed(text,text,text,uuid,uuid),
    public.recover_registration_receipt(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_beneficiary_keyed(text,text,text,uuid,uuid),
    public.recover_registration_receipt(uuid,uuid) TO service_role;
