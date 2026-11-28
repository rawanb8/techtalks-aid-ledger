-- AID-84: API-01 counts family-name characters without whitespace.

-- Keep this character set in sync with JavaScript \s. Use a fixed collation
-- for the Unicode ranges so counting does not depend on the database locale.
CREATE FUNCTION private.count_family_name_characters(p_name text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = ''
AS $$
    SELECT char_length(regexp_replace(
        p_name COLLATE pg_catalog."C",
        U&'[\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]',
        '',
        'g'
    ));
$$;

REVOKE ALL ON FUNCTION private.count_family_name_characters(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.count_family_name_characters(text) TO service_role;

-- PostgreSQL blocks the type change while the view and generated expressions
-- depend on family_name. Restore their definitions without using CASCADE.
DROP VIEW public.duplicate_review_details;

ALTER TABLE public.beneficiaries
    DROP COLUMN name_key,
    DROP COLUMN name_skeleton,
    DROP CONSTRAINT beneficiaries_family_name_valid;

-- The RPC's existing raw input limit is 500. Allow that much storage, while
-- separately enforcing the 150 non-whitespace character limit.
ALTER TABLE public.beneficiaries
    ALTER COLUMN family_name TYPE varchar(500),
    ADD CONSTRAINT beneficiaries_family_name_valid CHECK (
        private.count_family_name_characters(family_name) BETWEEN 2 AND 150
        AND family_name !~ '[[:cntrl:]]'
    ),
    ADD COLUMN name_key text GENERATED ALWAYS AS (private.normalize_family_name(family_name)) STORED,
    ADD COLUMN name_skeleton text GENERATED ALWAYS AS (private.name_skeleton(private.normalize_family_name(family_name))) STORED;

-- Recreate the two indexes removed with their generated columns.
CREATE INDEX idx_beneficiaries_name_key_trgm
    ON public.beneficiaries USING gin (name_key extensions.gin_trgm_ops);
CREATE INDEX idx_beneficiaries_name_skeleton ON public.beneficiaries (name_skeleton);

CREATE VIEW public.duplicate_review_details
WITH (security_invoker = true) AS
SELECT
    r.id AS review_id,
    r.status AS review_status,
    r.match_score,
    r.match_reasons,
    r.created_at AS flagged_at,
    r.reviewed_at,
    reviewer.full_name AS reviewed_by_name,
    b.id AS beneficiary_id,
    b.family_name,
    b.phone,
    b.area,
    b.status AS beneficiary_status,
    b.created_at AS registered_at,
    registrar.full_name AS registered_by_name,
    m.id AS matched_beneficiary_id,
    m.family_name AS matched_family_name,
    m.phone AS matched_phone,
    m.area AS matched_area,
    m.status AS matched_status,
    m.created_at AS matched_registered_at
FROM public.duplicate_reviews r
JOIN public.beneficiaries b ON b.id = r.beneficiary_id
JOIN public.beneficiaries m ON m.id = r.matched_beneficiary_id
LEFT JOIN public.users registrar ON registrar.id = b.registered_by
LEFT JOIN public.users reviewer ON reviewer.id = r.reviewed_by;

GRANT SELECT ON public.duplicate_review_details TO authenticated;

-- Replacing the existing function preserves its owner and execution grants.
CREATE OR REPLACE FUNCTION public.register_beneficiary_atomic(
    p_family_name text,
    p_phone text,
    p_area text,
    p_registered_by uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_family_name text := btrim(regexp_replace(COALESCE(p_family_name, ''), '\s+', ' ', 'g'));
    v_area text := btrim(regexp_replace(COALESCE(p_area, ''), '\s+', ' ', 'g'));
    v_phone text := NULLIF(btrim(COALESCE(p_phone, '')), '');
    v_new public.beneficiaries%ROWTYPE;
    v_locks bigint[];
    v_lock bigint;
    v_duplicates jsonb;
BEGIN
    IF p_registered_by IS NULL OR private.staff_role_of(p_registered_by) IS NULL THEN
        RAISE EXCEPTION 'Access denied' USING ERRCODE = 'AL403';
    END IF;

    -- Keep the existing database input safeguards before any writes.
    IF char_length(COALESCE(p_family_name, '')) > 500
       OR char_length(COALESCE(p_area, '')) > 500
       OR char_length(COALESCE(p_phone, '')) > 50 THEN
        RAISE EXCEPTION 'Input is too long' USING ERRCODE = 'AL400';
    END IF;

    IF private.count_family_name_characters(v_family_name) NOT BETWEEN 2 AND 150
       OR v_family_name !~ '[[:alpha:]]'
       OR v_family_name ~ '[[:cntrl:]]' THEN
        RAISE EXCEPTION 'Family name must have 2 to 150 non-whitespace characters and contain letters'
            USING ERRCODE = 'AL400';
    END IF;

    IF char_length(v_area) NOT BETWEEN 1 AND 100
       OR v_area !~ '[[:alnum:]]'
       OR v_area ~ '[[:cntrl:]]' THEN
        RAISE EXCEPTION 'Area must have 1 to 100 characters' USING ERRCODE = 'AL400';
    END IF;

    -- International format, e.g. +96170123456 (E.164, same as the Edge Function).
    IF v_phone IS NOT NULL AND v_phone !~ '^\+[1-9][0-9]{1,14}$' THEN
        RAISE EXCEPTION 'Phone must use international format, e.g. +96170123456'
            USING ERRCODE = 'AL400';
    END IF;

    -- Serialize registrations that share a name or phone, so two simultaneous
    -- registrations of the same household still flag each other.
    SELECT array_agg(k ORDER BY k) INTO v_locks
    FROM unnest(ARRAY[
        hashtextextended('name:' || COALESCE(private.normalize_family_name(v_family_name), ''), 0),
        hashtextextended('phone:' || COALESCE(private.normalize_phone(v_phone), ''), 0)
    ]) AS k;
    FOREACH v_lock IN ARRAY v_locks LOOP
        PERFORM pg_advisory_xact_lock(v_lock);
    END LOOP;

    INSERT INTO public.beneficiaries (family_name, phone, area, registered_by)
    VALUES (v_family_name, v_phone, v_area, p_registered_by)
    RETURNING * INTO v_new;

    WITH candidates AS (
        SELECT * FROM private.find_duplicate_candidates(v_family_name, v_phone, v_area, v_new.id)
    ),
    flagged AS (
        INSERT INTO public.duplicate_reviews (beneficiary_id, matched_beneficiary_id, match_score, match_reasons)
        SELECT v_new.id, c.beneficiary_id, c.score, c.reasons FROM candidates c
        ON CONFLICT ((LEAST(beneficiary_id, matched_beneficiary_id)), (GREATEST(beneficiary_id, matched_beneficiary_id)))
        DO NOTHING
        RETURNING id, matched_beneficiary_id
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'review_id', f.id,
               'beneficiary_id', c.beneficiary_id,
               'family_name', c.family_name,
               'area', c.area,
               'score', c.score,
               'reasons', to_jsonb(c.reasons),
               'review_status', 'pending'
           ) ORDER BY c.score DESC), '[]'::jsonb)
    INTO v_duplicates
    FROM flagged f JOIN candidates c ON c.beneficiary_id = f.matched_beneficiary_id;

    RETURN jsonb_build_object(
        'id', v_new.id,
        'family_name', v_new.family_name,
        'status', v_new.status,
        'qr_token', v_new.qr_token,
        'possible_duplicates', v_duplicates
    );
END;
$$;
