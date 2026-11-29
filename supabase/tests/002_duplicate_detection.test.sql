-- AID-95: duplicate matching, registration flags, and coordinator decisions
-- with synthetic households. Run with: npx supabase test db
BEGIN;
SELECT plan(27);

INSERT INTO auth.users (id, email) VALUES
    ('11111111-1111-1111-1111-111111111111', 'coordinator@example.org'),
    ('22222222-2222-2222-2222-222222222222', 'volunteer@example.org');
INSERT INTO public.users (id, full_name, role) VALUES
    ('11111111-1111-1111-1111-111111111111', 'Test Coordinator', 'coordinator'),
    ('22222222-2222-2222-2222-222222222222', 'Test Volunteer', 'volunteer');

-- --------------------------------------------------------- normalization
SELECT is(private.normalize_family_name('El-Khoury Family'), private.normalize_family_name('Khouri'), 'El-Khoury Family = Khouri');
SELECT is(private.normalize_family_name('Al Haddad'), private.normalize_family_name('Hadad'), 'Al Haddad = Hadad');
SELECT is(private.normalize_family_name('Abou Khalil'), private.normalize_family_name('Abukhalil'), 'Abou Khalil = Abukhalil');
SELECT is(private.normalize_family_name('Chahine'), private.normalize_family_name('Shahine'), 'Chahine = Shahine');
SELECT is(private.name_skeleton(private.normalize_family_name('Daher')), private.name_skeleton(private.normalize_family_name('Dahir')), 'Daher and Dahir share a skeleton');
SELECT is(private.normalize_phone('+961 3 123 456'), private.normalize_phone('03-123456'), 'phone formats compare equal');
SELECT is(private.normalize_area('El Mina'), private.normalize_area('mina'), 'El Mina = Mina');

-- ------------------------------------------------------------- matching
INSERT INTO public.beneficiaries (id, family_name, phone, area, status, registered_by) VALUES
    ('aaaaaaaa-0000-0000-0000-000000000001', 'Khoury', NULL, 'Tripoli', 'active', '22222222-2222-2222-2222-222222222222'),
    ('aaaaaaaa-0000-0000-0000-000000000002', 'Mansour', '+96170111222', 'Beirut', 'active', '22222222-2222-2222-2222-222222222222'),
    ('aaaaaaaa-0000-0000-0000-000000000003', 'Saleh', NULL, 'Tyre', 'duplicate', '22222222-2222-2222-2222-222222222222'),
    ('aaaaaaaa-0000-0000-0000-000000000004', 'Daher', NULL, 'Zahle', 'active', '22222222-2222-2222-2222-222222222222');

SELECT is((SELECT reasons FROM private.find_duplicate_candidates('El Khouri', NULL, 'Tripoli')),
    ARRAY['same_name', 'same_area'], 'El Khouri matches Khoury in the same area, with reasons');
SELECT is((SELECT count(*) FROM private.find_duplicate_candidates('Khoury', NULL, 'Saida')), 0::bigint,
    'same name in a different area, no phone: not flagged');
SELECT is((SELECT reasons FROM private.find_duplicate_candidates('Haidar', '70 111 222', 'Saida')),
    ARRAY['same_phone'], 'same phone is flagged even with a different name');
SELECT is((SELECT score FROM private.find_duplicate_candidates('Mansur', '+961 70 111 222', 'Beirut')), 1.000::numeric,
    'phone + similar name + area scores 1');
SELECT is((SELECT count(*) FROM private.find_duplicate_candidates('Saleh', NULL, 'Tyre')), 0::bigint,
    'records already confirmed as duplicates are not compared');
SELECT is((SELECT reasons FROM private.find_duplicate_candidates('Dahir', NULL, 'Zahle')),
    ARRAY['similar_name', 'same_area'], 'vowel variant (Daher / Dahir) is flagged as a similar name');

-- -------------------------------------------- registration (API-01 shape)
SELECT lives_ok($$
    CREATE TEMP TABLE reg AS
    SELECT public.register_beneficiary_atomic('El-Khouri family', NULL, ' Tripoli ', '22222222-2222-2222-2222-222222222222') AS r
$$, 'volunteer registration succeeds even with a possible duplicate');
SELECT is((SELECT r ->> 'status' FROM reg), 'active', 'new household starts active (never blocked)');
SELECT ok((SELECT (r ->> 'qr_token') IS NOT NULL FROM reg), 'QR token is generated');
SELECT is((SELECT jsonb_array_length(r -> 'possible_duplicates') FROM reg), 1, 'response lists the possible duplicate');
SELECT is((SELECT r -> 'possible_duplicates' -> 0 ->> 'beneficiary_id' FROM reg), 'aaaaaaaa-0000-0000-0000-000000000001', 'it points to the existing Khoury household');
SELECT is((SELECT count(*) FROM public.duplicate_reviews WHERE status = 'pending'), 1::bigint, 'a pending review is saved');
SELECT is((SELECT match_reasons FROM public.duplicate_reviews), ARRAY['same_name', 'same_area'], 'the review stores its reasons');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic('X', NULL, 'Tyre', '22222222-2222-2222-2222-222222222222')$$,
    'AL400', NULL, 'a 1-character family name is rejected');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic('Nassar', NULL, 'Tyre', '99999999-9999-9999-9999-999999999999')$$,
    'AL403', NULL, 'unknown staff id cannot register');

-- ------------------------------------------- review decisions (API-04)
CREATE TEMP TABLE rev AS SELECT id FROM public.duplicate_reviews;

SELECT throws_ok($$SELECT public.review_duplicate((SELECT id FROM rev), 'confirmed', '22222222-2222-2222-2222-222222222222')$$,
    'AL403', NULL, 'volunteer cannot resolve a review');
SELECT throws_ok($$SELECT public.review_duplicate((SELECT id FROM rev), 'merge', '11111111-1111-1111-1111-111111111111')$$,
    'AL400', NULL, 'only confirmed or dismissed are accepted');
SELECT throws_ok($$SELECT public.review_duplicate('eeeeeeee-0000-0000-0000-000000000000', 'confirmed', '11111111-1111-1111-1111-111111111111')$$,
    'AL404', NULL, 'unknown review returns not found');
SELECT is(public.review_duplicate((SELECT id FROM rev), 'confirmed', '11111111-1111-1111-1111-111111111111') ->> 'beneficiary_status',
    'duplicate', 'confirming marks the newer household as duplicate (no merge, no delete)');
SELECT throws_ok($$SELECT public.review_duplicate((SELECT id FROM rev), 'dismissed', '11111111-1111-1111-1111-111111111111')$$,
    'AL409', NULL, 'a resolved review cannot be changed');

SELECT * FROM finish();
ROLLBACK;
