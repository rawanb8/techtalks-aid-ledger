-- AID-138 (S3-09.2): synthetic staff and households for manual testing on
-- aidledger - dev. Every name, phone and account is fake. Never add real
-- people's data here.
--
-- Before running, create the two login users in Authentication > Users >
-- Add user > Create new user (tick "Auto Confirm User"):
--     test.coordinator@example.org
--     test.volunteer@example.org
-- Then paste this whole file into the SQL Editor and click Run.
--
-- Safe to run again: existing test rows are left as they are. To remove the
-- test data, use the clean-up block at the end of this file.
-- Needs the Sprint 2 migrations (register_beneficiary_atomic).

DO $seed$
DECLARE
    v_coordinator uuid;
    v_volunteer uuid;
    v_round uuid;
BEGIN
    SELECT id INTO v_coordinator FROM auth.users WHERE email = 'test.coordinator@example.org';
    SELECT id INTO v_volunteer FROM auth.users WHERE email = 'test.volunteer@example.org';
    IF v_coordinator IS NULL OR v_volunteer IS NULL THEN
        RAISE EXCEPTION 'Create test.coordinator@example.org and test.volunteer@example.org in Authentication > Users first';
    END IF;
    IF to_regprocedure('public.register_beneficiary_atomic(text,text,text,uuid)') IS NULL THEN
        RAISE EXCEPTION 'This project is missing the Sprint 2 migrations (register_beneficiary_atomic)';
    END IF;

    -- Staff profiles
    INSERT INTO public.users (id, full_name, role) VALUES
        (v_coordinator, 'Test Coordinator', 'coordinator'),
        (v_volunteer, 'Test Volunteer', 'volunteer')
    ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role;

    -- Households, registered through the real function so duplicate reviews
    -- are created exactly as the app would create them.
    IF NOT EXISTS (SELECT 1 FROM public.beneficiaries WHERE registered_by IN (v_coordinator, v_volunteer)) THEN
        PERFORM public.register_beneficiary_atomic('Test Haddad',  '+96170000001', 'Saida',  v_volunteer);
        PERFORM public.register_beneficiary_atomic('Test Saleh',   '+96170000002', 'Saida',  v_volunteer);
        PERFORM public.register_beneficiary_atomic('Test Mansour', NULL,           'Tyre',   v_volunteer);
        PERFORM public.register_beneficiary_atomic('Test Khoury',  '+96170000004', 'Tyre',   v_coordinator);
        PERFORM public.register_beneficiary_atomic('Test Fakhoury', '+96170000005', 'Beirut', v_coordinator);
        PERFORM public.register_beneficiary_atomic('Test Ayoub',   '+96170000006', 'Beirut', v_coordinator);
        -- Likely duplicates, so the review screen has pending items:
        -- same name spelled differently in the same area ...
        PERFORM public.register_beneficiary_atomic('Test Hadad',   '+96170000011', 'Saida',  v_volunteer);
        -- ... and a different name with the same phone number.
        PERFORM public.register_beneficiary_atomic('Test Nassar',  '+96170000004', 'Beirut', v_volunteer);
        -- One inactive household.
        UPDATE public.beneficiaries SET status = 'inactive'
        WHERE family_name = 'Test Ayoub' AND registered_by = v_coordinator;
    END IF;

    -- One planned distribution round with items and three assigned households.
    IF NOT EXISTS (SELECT 1 FROM public.distribution_rounds WHERE name = 'Test round: winter kits') THEN
        INSERT INTO public.distribution_rounds (name, distribution_date, status, created_by)
        VALUES ('Test round: winter kits', current_date + 7, 'planned', v_coordinator)
        RETURNING id INTO v_round;

        INSERT INTO public.round_items (round_id, item_name, quantity_per_family) VALUES
            (v_round, 'Blanket', 2),
            (v_round, 'Food parcel', 1);

        INSERT INTO public.round_beneficiaries (round_id, beneficiary_id)
        SELECT v_round, id FROM public.beneficiaries
        WHERE registered_by IN (v_coordinator, v_volunteer)
          AND family_name IN ('Test Haddad', 'Test Saleh', 'Test Khoury');
    END IF;
END
$seed$;

-- What the test data looks like now.
SELECT 'staff' AS kind, u.full_name::text AS name, u.role::text AS detail
FROM public.users u JOIN auth.users a ON a.id = u.id
WHERE a.email IN ('test.coordinator@example.org', 'test.volunteer@example.org')
UNION ALL
SELECT 'household', family_name::text, area::text || ', ' || status::text
FROM public.beneficiaries
WHERE registered_by IN (SELECT id FROM auth.users WHERE email IN ('test.coordinator@example.org', 'test.volunteer@example.org'))
UNION ALL
SELECT 'pending review', b.family_name::text || ' vs ' || m.family_name::text, array_to_string(r.match_reasons, ', ')
FROM public.duplicate_reviews r
JOIN public.beneficiaries b ON b.id = r.beneficiary_id
JOIN public.beneficiaries m ON m.id = r.matched_beneficiary_id
WHERE r.status = 'pending'
  AND b.registered_by IN (SELECT id FROM auth.users WHERE email IN ('test.coordinator@example.org', 'test.volunteer@example.org'))
UNION ALL
SELECT 'round', d.name::text, d.status::text || ', ' || (SELECT count(*) FROM public.round_beneficiaries rb WHERE rb.round_id = d.id) || ' households'
FROM public.distribution_rounds d WHERE d.name = 'Test round: winter kits';

-- ---------------------------------------------------------------------------
-- Clean-up: to remove all test data, select the block below (without the
-- leading "--") and run it on its own. Then delete the two users in
-- Authentication > Users.
-- ---------------------------------------------------------------------------
-- WITH staff AS (SELECT id FROM auth.users WHERE email IN ('test.coordinator@example.org', 'test.volunteer@example.org')),
-- households AS (SELECT id FROM public.beneficiaries WHERE registered_by IN (SELECT id FROM staff)),
-- rounds AS (SELECT id FROM public.distribution_rounds WHERE created_by IN (SELECT id FROM staff)),
-- links AS (SELECT id FROM public.round_beneficiaries
--           WHERE round_id IN (SELECT id FROM rounds) OR beneficiary_id IN (SELECT id FROM households)),
-- p AS (DELETE FROM public.pickups WHERE round_beneficiary_id IN (SELECT id FROM links) RETURNING 1),
-- rb AS (DELETE FROM public.round_beneficiaries WHERE id IN (SELECT id FROM links) RETURNING 1),
-- ri AS (DELETE FROM public.round_items WHERE round_id IN (SELECT id FROM rounds) RETURNING 1),
-- dr AS (DELETE FROM public.duplicate_reviews
--        WHERE beneficiary_id IN (SELECT id FROM households) OR matched_beneficiary_id IN (SELECT id FROM households) RETURNING 1)
-- SELECT (SELECT count(*) FROM p) AS pickups, (SELECT count(*) FROM rb) AS assignments,
--        (SELECT count(*) FROM ri) AS items, (SELECT count(*) FROM dr) AS reviews;
-- DELETE FROM public.distribution_rounds WHERE created_by IN (SELECT id FROM auth.users WHERE email IN ('test.coordinator@example.org', 'test.volunteer@example.org'));
-- DELETE FROM public.beneficiaries WHERE registered_by IN (SELECT id FROM auth.users WHERE email IN ('test.coordinator@example.org', 'test.volunteer@example.org'));
-- DELETE FROM public.users WHERE id IN (SELECT id FROM auth.users WHERE email IN ('test.coordinator@example.org', 'test.volunteer@example.org'));
