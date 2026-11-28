-- AID-72 + AID-73 check that runs in the Supabase Dashboard SQL Editor.
-- No Docker or CLI needed. Paste the whole file, click Run, read the table.
--
-- Safe on the shared project: all test data is created inside a block that is
-- rolled back at the end, so nothing is left behind.
-- Requires migrations 20261128000100 and 20261128000200 to be applied first.

DROP TABLE IF EXISTS verify_results;
CREATE TEMP TABLE verify_results (n serial, area text, check_name text, result text);

DO $verify$
DECLARE
    -- Collected results survive the rollback below (variables are not rolled back).
    v_area text[] := '{}';
    v_name text[] := '{}';
    v_pass boolean[] := '{}';
    v_count bigint;
    v_text text;
    v_json jsonb;
    v_review uuid;
    v_first uuid;
    v_detected numeric;
    v_alarms bigint;
    c constant uuid := 'c0000000-0000-4000-8000-000000000001';  -- test coordinator
    v constant uuid := 'c0000000-0000-4000-8000-000000000002';  -- test volunteer
    x constant uuid := 'c0000000-0000-4000-8000-000000000003';  -- account without staff profile
BEGIN
  BEGIN
    -- ------------------------------------------------------------ setup
    INSERT INTO auth.users (id, email) VALUES
        (c, 'verify-coordinator@example.invalid'),
        (v, 'verify-volunteer@example.invalid'),
        (x, 'verify-noprofile@example.invalid');
    INSERT INTO public.users (id, full_name, role) VALUES
        (c, 'Verify Coordinator', 'coordinator'),
        (v, 'Verify Volunteer', 'volunteer');

    -- Checks below only look at these test records, so existing households
    -- in the project (which may legitimately match too) don't affect results.
    v_json := public.register_beneficiary_atomic('Haddad', '+9613123456', 'Saida', v);
    v_first := (v_json ->> 'id')::uuid;
    -- Same number typed with the trunk zero, different spelling of the name.
    v_json := public.register_beneficiary_atomic('Al Hadad', '+96103123456', 'Saida', v);
    SELECT (d ->> 'review_id')::uuid INTO v_review
    FROM jsonb_array_elements(v_json -> 'possible_duplicates') d
    WHERE (d ->> 'beneficiary_id')::uuid = v_first;

    -- ------------------------------------------------------ duplicates
    v_area := array_append(v_area, 'Duplicates'); v_name := array_append(v_name, 'Registration is saved and stays active');
    v_pass := array_append(v_pass, (v_json ->> 'status' = 'active' AND v_json ->> 'qr_token' IS NOT NULL));

    v_area := array_append(v_area, 'Duplicates'); v_name := array_append(v_name, 'Possible duplicate is returned with reasons');
    v_pass := array_append(v_pass, EXISTS (
        SELECT 1 FROM jsonb_array_elements(v_json -> 'possible_duplicates') d
        WHERE (d ->> 'beneficiary_id')::uuid = v_first AND d -> 'reasons' ? 'same_phone'));

    v_area := array_append(v_area, 'Duplicates'); v_name := array_append(v_name, 'Pending review is saved');
    v_pass := array_append(v_pass, (SELECT status = 'pending' FROM public.duplicate_reviews WHERE id = v_review));

    v_area := array_append(v_area, 'Duplicates'); v_name := array_append(v_name, 'Same name in another area is not flagged');
    v_pass := array_append(v_pass, NOT EXISTS (
        SELECT 1 FROM private.find_duplicate_candidates('Haddad', NULL, 'Baalbek', NULL, 50) WHERE beneficiary_id = v_first));

    -- ------------------------------------------------ input validation
    v_area := array_append(v_area, 'Validation'); v_name := array_append(v_name, 'Phone not in +961... format is refused (400)');
    BEGIN
        PERFORM public.register_beneficiary_atomic('Nassar', '70 123 456', 'Tyre', v);
        v_pass := array_append(v_pass, false);
    EXCEPTION WHEN SQLSTATE 'AL400' THEN v_pass := array_append(v_pass, true);
    END;

    v_area := array_append(v_area, 'Validation'); v_name := array_append(v_name, 'Family name without letters is refused (400)');
    BEGIN
        PERFORM public.register_beneficiary_atomic('!!!', NULL, 'Tyre', v);
        v_pass := array_append(v_pass, false);
    EXCEPTION WHEN SQLSTATE 'AL400' THEN v_pass := array_append(v_pass, true);
    END;

    v_area := array_append(v_area, 'Validation'); v_name := array_append(v_name, 'Blank area is refused by the table itself');
    BEGIN
        INSERT INTO public.beneficiaries (family_name, area, registered_by) VALUES ('Nassar', '  ', v);
        v_pass := array_append(v_pass, false);
    EXCEPTION WHEN check_violation THEN v_pass := array_append(v_pass, true);
    END;

    -- -------------------------------------------------------- guests
    PERFORM set_config('role', 'anon', true);
    BEGIN
        SELECT count(*) INTO v_count FROM public.beneficiaries;
        v_pass := array_append(v_pass, false);
    EXCEPTION WHEN insufficient_privilege THEN v_pass := array_append(v_pass, true);
    END;
    v_area := array_append(v_area, 'Guest'); v_name := array_append(v_name, 'Cannot read beneficiaries');
    PERFORM set_config('role', 'postgres', true);

    -- ------------------------------------------- account without profile
    PERFORM set_config('role', 'authenticated', true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
    SELECT count(*) INTO v_count FROM public.beneficiaries;
    v_area := array_append(v_area, 'No staff profile'); v_name := array_append(v_name, 'Sees no beneficiaries');
    v_pass := array_append(v_pass, (v_count = 0));
    PERFORM set_config('role', 'postgres', true);

    -- ------------------------------------------------------- volunteer
    PERFORM set_config('role', 'authenticated', true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);

    SELECT count(*) INTO v_count FROM public.beneficiaries;
    v_area := array_append(v_area, 'Volunteer'); v_name := array_append(v_name, 'Can view beneficiaries');
    v_pass := array_append(v_pass, (v_count >= 2));

    SELECT count(*) INTO v_count FROM public.duplicate_review_details;
    v_area := array_append(v_area, 'Volunteer'); v_name := array_append(v_name, 'Cannot see duplicate reviews');
    v_pass := array_append(v_pass, (v_count = 0));

    v_area := array_append(v_area, 'Volunteer'); v_name := array_append(v_name, 'Cannot insert beneficiaries directly');
    BEGIN
        INSERT INTO public.beneficiaries (family_name, area, registered_by) VALUES ('Direct', 'Tyre', v);
        v_pass := array_append(v_pass, false);
    EXCEPTION WHEN insufficient_privilege THEN v_pass := array_append(v_pass, true);
    END;

    v_area := array_append(v_area, 'Volunteer'); v_name := array_append(v_name, 'Cannot promote themselves');
    BEGIN
        UPDATE public.users SET role = 'coordinator' WHERE id = v;
        v_pass := array_append(v_pass, false);
    EXCEPTION WHEN insufficient_privilege THEN v_pass := array_append(v_pass, true);
    END;

    v_area := array_append(v_area, 'Volunteer'); v_name := array_append(v_name, 'Cannot truncate tables');
    BEGIN
        TRUNCATE public.pickups;
        v_pass := array_append(v_pass, false);
    EXCEPTION WHEN insufficient_privilege THEN v_pass := array_append(v_pass, true);
    END;

    v_area := array_append(v_area, 'Volunteer'); v_name := array_append(v_name, 'Cannot call the review function directly');
    BEGIN
        PERFORM public.review_duplicate(v_review, 'confirmed', v);
        v_pass := array_append(v_pass, false);
    EXCEPTION WHEN insufficient_privilege THEN v_pass := array_append(v_pass, true);
    END;
    PERFORM set_config('role', 'postgres', true);

    -- ----------------------------------------------------- coordinator
    PERFORM set_config('role', 'authenticated', true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);

    SELECT registered_by_name INTO v_text FROM public.duplicate_review_details WHERE review_id = v_review;
    v_area := array_append(v_area, 'Coordinator'); v_name := array_append(v_name, 'Sees the review queue with names');
    v_pass := array_append(v_pass, (v_text = 'Verify Volunteer'));

    v_area := array_append(v_area, 'Coordinator'); v_name := array_append(v_name, 'Cannot resolve reviews by direct update');
    BEGIN
        UPDATE public.duplicate_reviews SET status = 'dismissed' WHERE id = v_review;
        v_pass := array_append(v_pass, false);
    EXCEPTION WHEN insufficient_privilege THEN v_pass := array_append(v_pass, true);
    END;
    PERFORM set_config('role', 'postgres', true);

    -- ----------------------------------- decisions (as the Edge Function)
    v_area := array_append(v_area, 'Review decision'); v_name := array_append(v_name, 'Volunteer is refused (403)');
    BEGIN
        PERFORM public.review_duplicate(v_review, 'confirmed', v);
        v_pass := array_append(v_pass, false);
    EXCEPTION WHEN SQLSTATE 'AL403' THEN v_pass := array_append(v_pass, true);
    END;

    v_json := public.review_duplicate(v_review, 'confirmed', c);
    v_area := array_append(v_area, 'Review decision'); v_name := array_append(v_name, 'Confirm marks the newer household duplicate');
    v_pass := array_append(v_pass, (v_json ->> 'beneficiary_status' = 'duplicate'));

    v_area := array_append(v_area, 'Review decision'); v_name := array_append(v_name, 'Second decision is refused (409)');
    BEGIN
        PERFORM public.review_duplicate(v_review, 'dismissed', c);
        v_pass := array_append(v_pass, false);
    EXCEPTION WHEN SQLSTATE 'AL409' THEN v_pass := array_append(v_pass, true);
    END;

    -- ------------------------------- inactive and duplicate households
    -- Newer household is inactive: confirming marks it duplicate.
    v_json := public.register_beneficiary_atomic('Verify Zogheib', NULL, 'Jbeil', v);
    v_first := (v_json ->> 'id')::uuid;
    v_json := public.register_beneficiary_atomic('Verify Zoghaib', NULL, 'Jbeil', v);
    UPDATE public.beneficiaries SET status = 'inactive' WHERE id = (v_json ->> 'id')::uuid;
    SELECT id INTO v_review FROM public.duplicate_reviews
    WHERE beneficiary_id = (v_json ->> 'id')::uuid AND matched_beneficiary_id = v_first;
    v_json := public.review_duplicate(v_review, 'confirmed', c);
    v_area := array_append(v_area, 'Review decision'); v_name := array_append(v_name, 'Confirm marks an inactive newer household duplicate');
    v_pass := array_append(v_pass, (v_json ->> 'beneficiary_status' = 'duplicate'));

    -- Matched household is already a duplicate: confirming is refused.
    v_json := public.register_beneficiary_atomic('Verify Zogheib', NULL, 'Jbeil', v);
    SELECT id INTO v_review FROM public.duplicate_reviews
    WHERE beneficiary_id = (v_json ->> 'id')::uuid LIMIT 1;
    UPDATE public.beneficiaries SET status = 'duplicate'
    WHERE id = (SELECT matched_beneficiary_id FROM public.duplicate_reviews WHERE id = v_review);
    v_area := array_append(v_area, 'Review decision'); v_name := array_append(v_name, 'Cannot confirm against a household already marked duplicate (409)');
    BEGIN
        PERFORM public.review_duplicate(v_review, 'confirmed', c);
        v_pass := array_append(v_pass, false);
    EXCEPTION WHEN SQLSTATE 'AL410' THEN v_pass := array_append(v_pass, true);
    END;

    -- --------------------------------------------- 500-record benchmark
    CREATE TEMP TABLE bench_o ON COMMIT DROP AS
    SELECT gen_random_uuid() AS id, n.name, a.area,
           '+9617' || lpad(((n.i * 8 + a.j) * 7919 % 10000000)::text, 7, '0') AS phone, (n.i * 8 + a.j) AS k
    FROM unnest(ARRAY['Haddad','Khoury','Mansour','Daher','Saleh','Nassar','Haidar','Hamdan','Abou Khalil','Chahine',
                      'Qassem','Farhat','Karam','Najjar','Tannous','Sabbagh','Rizk','Bitar','Azar','Gemayel',
                      'Moussa','Yammine','Fakhoury','Sleiman','Ghanem','Hojeij','Zein','Barakat','Chamoun','Hayek',
                      'Matar','Aoun','Frangieh','Kassab','Maalouf','Nehme','Rahal','Salameh','Tabbara','Wehbe',
                      'Zogheib','Baalbaki','Dagher','Issa','Jaber','Khalife','Mrad','Obeid','Sfeir','Tohme'])
         WITH ORDINALITY AS n(name, i)
    CROSS JOIN unnest(ARRAY['Beirut','Tripoli','Saida','Tyre','Zahle','Baalbek','Jounieh','Nabatieh'])
         WITH ORDINALITY AS a(area, j);
    -- Remove the two setup households so they don't affect the benchmark.
    DELETE FROM public.duplicate_reviews
    WHERE beneficiary_id IN (SELECT id FROM public.beneficiaries WHERE registered_by = v)
       OR matched_beneficiary_id IN (SELECT id FROM public.beneficiaries WHERE registered_by = v);
    DELETE FROM public.beneficiaries WHERE registered_by = v;
    INSERT INTO public.beneficiaries (id, family_name, phone, area, registered_by)
    SELECT id, name, phone, area, v FROM bench_o;

    WITH d AS (
        SELECT o.id AS original_id, k.kind,
               CASE k.kind WHEN 0 THEN 'Al ' || o.name WHEN 1 THEN o.name || ' Family'
                    WHEN 2 THEN replace(replace(o.name, 'ou', 'u'), 'y', 'i') WHEN 3 THEN regexp_replace(o.name, '([a-z])\1', '\1')
                    WHEN 4 THEN upper(o.name) WHEN 5 THEN regexp_replace(o.name, 'a', 'e') WHEN 6 THEN o.name
                    WHEN 7 THEN left(o.name, length(o.name) - 1) WHEN 8 THEN replace(o.name, ' ', '')
                    ELSE 'El-' || lower(o.name) END AS name,
               CASE WHEN k.kind = 6 THEN '0' || substr(o.phone, 5, 1) || ' ' || substr(o.phone, 6, 3) || ' ' || substr(o.phone, 9)
                    WHEN k.kind IN (2, 5) THEN o.phone END AS phone,
               CASE WHEN k.kind = 9 THEN lower(o.area) ELSE o.area END AS area
        FROM bench_o o CROSS JOIN LATERAL (SELECT (o.k / 4) % 10 AS kind) k
        WHERE o.k % 4 = 0
    )
    SELECT avg((EXISTS (SELECT 1 FROM private.find_duplicate_candidates(d.name, d.phone, d.area, NULL, 50) cand
                        WHERE cand.beneficiary_id = d.original_id))::int)
    INTO v_detected FROM d;

    SELECT count(*) INTO v_alarms FROM bench_o o
    WHERE EXISTS (SELECT 1 FROM private.find_duplicate_candidates(o.name, o.phone, o.area, o.id, 50) cand
                  JOIN bench_o other ON other.id = cand.beneficiary_id);  -- only benchmark records count

    v_area := array_append(v_area, 'Benchmark (PRD R2)');
    v_name := v_name || ('500 records: ' || round(v_detected * 100) || '% of known duplicates detected (target 90%), '
                         || v_alarms || ' false alarms of 400');
    v_pass := array_append(v_pass, (v_detected >= 0.9 AND v_alarms <= 20));

    -- Undo everything above.
    RAISE EXCEPTION USING ERRCODE = 'ALRBK', MESSAGE = 'rollback test data';
  EXCEPTION
    WHEN SQLSTATE 'ALRBK' THEN NULL;
    WHEN OTHERS THEN
        v_area := array_append(v_area, 'Setup'); v_name := array_append(v_name, ('Script stopped: ' || SQLERRM));
        v_pass := array_append(v_pass, false);
  END;

  INSERT INTO verify_results (area, check_name, result)
  SELECT a, nm, CASE WHEN p THEN '✅ pass' ELSE '❌ FAIL' END
  FROM unnest(v_area, v_name, v_pass) AS t(a, nm, p);
END
$verify$;

SELECT area, check_name, result FROM (
    SELECT n, area, check_name, result FROM verify_results
    UNION ALL
    SELECT 1000, 'TOTAL', count(*) FILTER (WHERE result LIKE '✅%') || ' of ' || count(*) || ' checks passed',
           CASE WHEN bool_and(result LIKE '✅%') THEN '✅ all good' ELSE '❌ see above' END
    FROM verify_results
) t
ORDER BY n;
