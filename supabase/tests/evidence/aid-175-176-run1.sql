-- AID-175 / AID-176, run 1 of 2 (aidledger - dev only). Synthetic data only.
-- Registers 3 "Evidence ..." households through the real registration function,
-- then confirms one duplicate review and dismisses another through the real
-- review function, as the seeded Test Volunteer and Test Coordinator.
-- Everything below is ONE transaction: it commits only if every step behaves
-- as expected, otherwise nothing is saved. Run once; run 2 reads it back.

CREATE TEMP TABLE IF NOT EXISTS evidence_steps (n int, step text, result text);
TRUNCATE evidence_steps;

DO $evidence$
DECLARE
    v_vol uuid;
    v_coord uuid;
    v_r1 jsonb; v_r2 jsonb; v_r3 jsonb;
    v_review_name uuid; v_review_phone uuid;
    v_before bigint;
    v_res jsonb;
    n int := 0;
BEGIN
    SELECT id INTO v_vol FROM auth.users WHERE email = 'test.volunteer@example.org';
    SELECT id INTO v_coord FROM auth.users WHERE email = 'test.coordinator@example.org';
    IF v_vol IS NULL OR v_coord IS NULL THEN
        RAISE EXCEPTION 'STOPPED, nothing saved: run supabase/seed/synthetic-test-data.sql first (test accounts missing).';
    END IF;
    IF EXISTS (SELECT 1 FROM public.beneficiaries WHERE family_name LIKE 'Evidence %') THEN
        RAISE EXCEPTION 'STOPPED, nothing saved: evidence households already exist. Run 2 reads them back.';
    END IF;

    -- AID-175: registration and review creation in one call
    v_r1 := public.register_beneficiary_atomic('Evidence Barakat', '+96170000101', 'Nabatieh', v_vol);
    n := n + 1; INSERT INTO evidence_steps VALUES (n, 'Register Evidence Barakat (new family)',
        'saved, ' || jsonb_array_length(v_r1 -> 'possible_duplicates') || ' possible duplicates');

    v_r2 := public.register_beneficiary_atomic('Evidence Barrakat', '+96170000102', 'Nabatieh', v_vol);
    n := n + 1; INSERT INTO evidence_steps VALUES (n, 'Register Evidence Barrakat (same name, other spelling)',
        'saved, flagged: ' || COALESCE((SELECT string_agg(d ->> 'family_name', ', ') FROM jsonb_array_elements(v_r2 -> 'possible_duplicates') d), 'nothing'));

    v_r3 := public.register_beneficiary_atomic('Evidence Zein', '+96170000101', 'Nabatieh', v_vol);
    n := n + 1; INSERT INTO evidence_steps VALUES (n, 'Register Evidence Zein (same phone as Barakat)',
        'saved, flagged: ' || COALESCE((SELECT string_agg(d ->> 'family_name', ', ') FROM jsonb_array_elements(v_r3 -> 'possible_duplicates') d), 'nothing'));

    SELECT id INTO v_review_name FROM public.duplicate_reviews
    WHERE beneficiary_id = (v_r2 ->> 'id')::uuid AND matched_beneficiary_id = (v_r1 ->> 'id')::uuid;
    SELECT id INTO v_review_phone FROM public.duplicate_reviews
    WHERE beneficiary_id = (v_r3 ->> 'id')::uuid AND matched_beneficiary_id = (v_r1 ->> 'id')::uuid;
    IF v_review_name IS NULL OR v_review_phone IS NULL THEN
        RAISE EXCEPTION 'STOPPED, nothing saved: expected duplicate reviews were not created.';
    END IF;

    -- AID-175: an invalid registration saves nothing (no household, no review)
    SELECT count(*) INTO v_before FROM public.beneficiaries;
    BEGIN
        PERFORM public.register_beneficiary_atomic('Evidence !!!', 'not a phone', 'Nabatieh', v_vol);
        RAISE EXCEPTION 'STOPPED, nothing saved: an invalid registration was accepted.';
    EXCEPTION WHEN SQLSTATE 'AL400' THEN NULL;
    END;
    n := n + 1; INSERT INTO evidence_steps VALUES (n, 'Register with an invalid phone',
        'refused (400), households before/after: ' || v_before || '/' || (SELECT count(*) FROM public.beneficiaries));

    -- AID-176: who may decide
    BEGIN
        PERFORM public.review_duplicate(v_review_name, 'confirmed', v_vol);
        RAISE EXCEPTION 'STOPPED, nothing saved: a volunteer could resolve a review.';
    EXCEPTION WHEN SQLSTATE 'AL403' THEN NULL;
    END;
    n := n + 1; INSERT INTO evidence_steps VALUES (n, 'Volunteer tries to confirm', 'refused (403)');

    -- AID-176: confirm and dismiss as the coordinator
    v_res := public.review_duplicate(v_review_name, 'confirmed', v_coord);
    n := n + 1; INSERT INTO evidence_steps VALUES (n, 'Coordinator confirms Barrakat vs Barakat',
        v_res ->> 'status' || '; Barrakat ' || (v_res ->> 'previous_beneficiary_status') || ' -> ' || (v_res ->> 'beneficiary_status')
        || '; Barakat stays ' || (v_res ->> 'matched_status'));

    v_res := public.review_duplicate(v_review_phone, 'dismissed', v_coord);
    n := n + 1; INSERT INTO evidence_steps VALUES (n, 'Coordinator dismisses Zein vs Barakat',
        v_res ->> 'status' || '; Zein stays ' || (v_res ->> 'beneficiary_status') || '; Barakat stays ' || (v_res ->> 'matched_status'));

    BEGIN
        PERFORM public.review_duplicate(v_review_name, 'dismissed', v_coord);
        RAISE EXCEPTION 'STOPPED, nothing saved: a resolved review was changed again.';
    EXCEPTION WHEN SQLSTATE 'AL409' THEN NULL;
    END;
    n := n + 1; INSERT INTO evidence_steps VALUES (n, 'Coordinator tries to change the confirmed review', 'refused (409)');
END
$evidence$;

SELECT n, step, result FROM evidence_steps ORDER BY n;
