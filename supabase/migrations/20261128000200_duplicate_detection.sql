-- AID-73 (S2-04): Duplicate detection backend (PRD R2, TDD API-01 and API-04).
-- Rules are documented in docs/duplicate-detection.md.
--   * Possible matches are flagged for review. Registration is never blocked.
--   * Nothing is ever merged or deleted automatically.
--   * Every match explains itself (score + reasons).

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;

-- ---------------------------------------------------------------------------
-- 1. Normalization (AID-91). All IMMUTABLE so they can feed stored columns.
-- ---------------------------------------------------------------------------

-- unaccent() is only STABLE; with a fixed dictionary it is safe to mark IMMUTABLE.
CREATE OR REPLACE FUNCTION private.immutable_unaccent(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE STRICT
SET search_path = ''
AS $$
    SELECT extensions.unaccent('extensions.unaccent'::regdictionary, p_text);
$$;

-- "El-Khoury Family" -> "khuri", "Abou Khalil" -> "abukhalil", "Haddad" -> "hadad".
CREATE OR REPLACE FUNCTION private.normalize_family_name(p_name text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE PARALLEL SAFE
SET search_path = ''
AS $$
DECLARE
    s text := lower(private.immutable_unaccent(COALESCE(p_name, '')));
BEGIN
    -- Punctuation and hyphens become spaces ("El-Khoury" -> "el khoury").
    s := regexp_replace(s, '[^a-z0-9؀-ۿ]+', ' ', 'g');
    -- Words that are not part of the name.
    s := regexp_replace(s, '\m(family|household|famille|the)\M', ' ', 'g');
    -- Abou / Abo / Abu -> abu.
    s := regexp_replace(s, '\m(abou|abo|abu)\M', 'abu', 'g');
    -- Articles: Al, El, Il, Ul.
    s := regexp_replace(s, '\m(al|el|il|ul)\M', ' ', 'g');
    -- Common Lebanese transliteration variants.
    s := replace(s, 'ch', 'sh');   -- Chahine / Shahine
    s := replace(s, 'q', 'k');     -- Qassem / Kassem
    s := replace(s, 'ou', 'u');    -- Khoury / Khury, Mansour / Mansur
    s := replace(s, 'oo', 'u');
    s := replace(s, 'ee', 'i');
    s := regexp_replace(s, '(ie|y)\M', 'i', 'g');   -- Khoury / Khouri
    s := regexp_replace(s, '([a-z])\1+', '\1', 'g'); -- Haddad / Hadad
    RETURN NULLIF(replace(s, ' ', ''), '');
END;
$$;

-- Consonant outline ("dahir" and "daher" -> "dhr"), to catch vowel spelling changes.
CREATE OR REPLACE FUNCTION private.name_skeleton(p_name_key text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
SET search_path = ''
AS $$
    SELECT NULLIF(left(p_name_key, 1) || regexp_replace(substr(p_name_key, 2), '[aeiou]', '', 'g'), '');
$$;

-- Digits only, without the international prefix or trunk zero:
-- "+961 3 123 456", "00961 3123456" and "03 123 456" all become "3123456".
CREATE OR REPLACE FUNCTION private.normalize_phone(p_phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
SET search_path = ''
AS $$
    SELECT NULLIF(
        regexp_replace(
            regexp_replace(
                regexp_replace(regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g'), '^00', ''),
                '^961', ''),
            '^0+', ''),
        '');
$$;

-- "El Mina" -> "mina", "Saïda" -> "saida".
CREATE OR REPLACE FUNCTION private.normalize_area(p_area text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
SET search_path = ''
AS $$
    SELECT NULLIF(
        replace(
            regexp_replace(
                regexp_replace(lower(private.immutable_unaccent(COALESCE(p_area, ''))), '[^a-z0-9؀-ۿ]+', ' ', 'g'),
                '\m(al|el)\M', ' ', 'g'),
            ' ', ''),
        '');
$$;

-- ---------------------------------------------------------------------------
-- 2. Stored match keys and review details
-- ---------------------------------------------------------------------------
ALTER TABLE public.beneficiaries
    ADD COLUMN name_key text GENERATED ALWAYS AS (private.normalize_family_name(family_name)) STORED,
    ADD COLUMN name_skeleton text GENERATED ALWAYS AS (private.name_skeleton(private.normalize_family_name(family_name))) STORED,
    ADD COLUMN phone_key text GENERATED ALWAYS AS (private.normalize_phone(phone)) STORED,
    ADD COLUMN area_key text GENERATED ALWAYS AS (private.normalize_area(area)) STORED;

CREATE INDEX idx_beneficiaries_name_key_trgm
    ON public.beneficiaries USING gin (name_key extensions.gin_trgm_ops);
CREATE INDEX idx_beneficiaries_name_skeleton ON public.beneficiaries (name_skeleton);
CREATE INDEX idx_beneficiaries_phone_key ON public.beneficiaries (phone_key);

ALTER TABLE public.duplicate_reviews
    ADD COLUMN match_score numeric(4, 3) CHECK (match_score BETWEEN 0 AND 1),
    ADD COLUMN match_reasons text[] NOT NULL DEFAULT '{}';

-- ---------------------------------------------------------------------------
-- 3. Explainable matching (AID-92)
--
-- Signals:  same_phone 0.5 · same_name 0.4 · similar_name 0.3 · same_area 0.2
-- Flag when: same phone, OR (same or similar name AND same area).
-- Records already confirmed as duplicates are not compared again.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.find_duplicate_candidates(
    p_family_name text,
    p_phone text,
    p_area text,
    p_exclude_id uuid DEFAULT NULL,
    p_limit integer DEFAULT 5
)
RETURNS TABLE (
    beneficiary_id uuid,
    family_name text,
    area text,
    score numeric,
    reasons text[]
)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    WITH input AS (
        SELECT private.normalize_family_name(p_family_name) AS name_key,
               private.name_skeleton(private.normalize_family_name(p_family_name)) AS skeleton,
               private.normalize_phone(p_phone) AS phone_key,
               private.normalize_area(p_area) AS area_key
    ),
    pool AS (
        SELECT b.id, b.family_name, b.area, b.created_at,
               (i.phone_key IS NOT NULL AND b.phone_key = i.phone_key) AS same_phone,
               (b.name_key = i.name_key) AS same_name,
               (b.name_key <> i.name_key AND (
                    extensions.similarity(b.name_key, i.name_key) >= 0.5
                    OR (length(i.skeleton) >= 3 AND b.name_skeleton = i.skeleton)
               )) AS similar_name,
               (b.area_key = i.area_key
                    OR extensions.similarity(b.area_key, i.area_key) >= 0.6) AS same_area
        FROM public.beneficiaries b, input i
        WHERE b.status <> 'duplicate'
          AND (p_exclude_id IS NULL OR b.id <> p_exclude_id)
          AND (
                (i.phone_key IS NOT NULL AND b.phone_key = i.phone_key)
                OR b.name_key OPERATOR(extensions.%) i.name_key
                OR (length(i.skeleton) >= 3 AND b.name_skeleton = i.skeleton)
          )
    )
    SELECT id,
           family_name::text,
           area::text,
           LEAST(1,
               (CASE WHEN same_phone THEN 0.5 ELSE 0 END)
             + (CASE WHEN same_name THEN 0.4 WHEN similar_name THEN 0.3 ELSE 0 END)
             + (CASE WHEN same_area THEN 0.2 ELSE 0 END)
           )::numeric(4, 3),
           array_remove(ARRAY[
               CASE WHEN same_phone THEN 'same_phone' END,
               CASE WHEN same_name THEN 'same_name' END,
               CASE WHEN similar_name THEN 'similar_name' END,
               CASE WHEN same_area THEN 'same_area' END
           ], NULL)
    FROM pool
    WHERE same_phone OR ((same_name OR similar_name) AND same_area)
    ORDER BY 4 DESC, created_at
    LIMIT p_limit;
$$;

REVOKE ALL ON FUNCTION private.find_duplicate_candidates(text, text, text, uuid, integer) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION private.find_duplicate_candidates(text, text, text, uuid, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 4. Registration with duplicate flags in one transaction (API-01, AID-93).
--    Called by supabase/functions/register-beneficiary with the verified user id.
-- ---------------------------------------------------------------------------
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
    IF private.staff_role_of(p_registered_by) IS NULL THEN
        RAISE EXCEPTION 'Access denied' USING ERRCODE = 'AL403';
    END IF;

    IF char_length(v_family_name) NOT BETWEEN 2 AND 150
       OR char_length(v_area) NOT BETWEEN 1 AND 100
       OR char_length(COALESCE(v_phone, '')) > 20 THEN
        RAISE EXCEPTION 'Invalid registration details' USING ERRCODE = 'AL400';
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

-- ---------------------------------------------------------------------------
-- 5. Pending reviews for the coordinator screen (AID-93, used by AID-75).
--    security_invoker: RLS applies, so volunteers get no rows.
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- 6. Confirm or dismiss a review (API-04, AID-94).
--    Called by supabase/functions/review-duplicate with the verified user id.
--    Error codes: AL400 bad input, AL403 not a coordinator, AL404 no such
--    review, AL409 already resolved.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.review_duplicate(
    p_review_id uuid,
    p_decision text,
    p_reviewer uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_review public.duplicate_reviews%ROWTYPE;
    v_beneficiary_status text;
BEGIN
    IF p_decision IS NULL OR p_decision NOT IN ('confirmed', 'dismissed') THEN
        RAISE EXCEPTION 'Decision must be confirmed or dismissed' USING ERRCODE = 'AL400';
    END IF;

    IF private.staff_role_of(p_reviewer) IS DISTINCT FROM 'coordinator' THEN
        RAISE EXCEPTION 'Only coordinators can review duplicates' USING ERRCODE = 'AL403';
    END IF;

    -- Lock the review: a second coordinator waits, then gets AL409.
    SELECT * INTO v_review FROM public.duplicate_reviews WHERE id = p_review_id FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Review not found' USING ERRCODE = 'AL404';
    END IF;

    IF v_review.status <> 'pending' THEN
        RAISE EXCEPTION 'Review already resolved' USING ERRCODE = 'AL409';
    END IF;

    UPDATE public.duplicate_reviews
    SET status = p_decision, reviewed_by = p_reviewer, reviewed_at = now()
    WHERE id = p_review_id
    RETURNING * INTO v_review;

    -- Confirmed: the newer registration becomes "duplicate" and can no longer be
    -- assigned to rounds. Records are kept; nothing is merged or deleted.
    IF p_decision = 'confirmed' THEN
        UPDATE public.beneficiaries SET status = 'duplicate'
        WHERE id = v_review.beneficiary_id AND status = 'active';
    END IF;

    SELECT status INTO v_beneficiary_status FROM public.beneficiaries WHERE id = v_review.beneficiary_id;

    RETURN jsonb_build_object(
        'review_id', v_review.id,
        'status', v_review.status,
        'reviewed_at', v_review.reviewed_at,
        'beneficiary_id', v_review.beneficiary_id,
        'beneficiary_status', v_beneficiary_status
    );
END;
$$;

-- Writes only through the Edge Functions.
REVOKE ALL ON FUNCTION public.register_beneficiary_atomic(text, text, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.review_duplicate(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_beneficiary_atomic(text, text, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.review_duplicate(uuid, text, uuid) TO service_role;

-- Normalization helpers are internal.
REVOKE ALL ON FUNCTION private.immutable_unaccent(text), private.normalize_family_name(text),
    private.name_skeleton(text), private.normalize_phone(text), private.normalize_area(text)
    FROM PUBLIC, anon, authenticated;
-- service_role may insert rows directly (e.g. seed scripts), which computes the match keys.
GRANT EXECUTE ON FUNCTION private.immutable_unaccent(text), private.normalize_family_name(text),
    private.name_skeleton(text), private.normalize_phone(text), private.normalize_area(text)
    TO service_role;
