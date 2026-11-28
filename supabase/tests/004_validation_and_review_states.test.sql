-- AID-73 review follow-up: database-level input validation (negative tests)
-- and how confirming a review treats inactive and duplicate households.
-- Run with: npx supabase test db
BEGIN;
SELECT plan(44);

INSERT INTO auth.users (id, email) VALUES
    ('11111111-1111-1111-1111-111111111111', 'coordinator@example.org'),
    ('22222222-2222-2222-2222-222222222222', 'volunteer@example.org'),
    ('33333333-3333-3333-3333-333333333333', 'noprofile@example.org');
INSERT INTO public.users (id, full_name, role) VALUES
    ('11111111-1111-1111-1111-111111111111', 'Test Coordinator', 'coordinator'),
    ('22222222-2222-2222-2222-222222222222', 'Test Volunteer', 'volunteer');

-- ================================================ registration: bad input
-- Every case below must be refused with AL400 (HTTP 400) and save nothing.
SELECT throws_ok($$SELECT public.register_beneficiary_atomic(NULL, NULL, 'Tyre', '22222222-2222-2222-2222-222222222222')$$,
    'AL400', NULL, 'missing family name is rejected');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic('   ', NULL, 'Tyre', '22222222-2222-2222-2222-222222222222')$$,
    'AL400', NULL, 'blank family name is rejected');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic(repeat('a', 151), NULL, 'Tyre', '22222222-2222-2222-2222-222222222222')$$,
    'AL400', NULL, 'family name over 150 characters is rejected');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic(repeat('a', 75) || ' ' || repeat('b', 76), NULL, 'Tyre', '22222222-2222-2222-2222-222222222222')$$,
    'AL400', NULL, '151 non-whitespace characters are rejected even with an internal space');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic('A' || U&'\00A0\2003', NULL, 'Tyre', '22222222-2222-2222-2222-222222222222')$$,
    'AL400', NULL, 'whitespace cannot satisfy the two-character minimum');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic(repeat('a', 5000), NULL, 'Tyre', '22222222-2222-2222-2222-222222222222')$$,
    'AL400', NULL, 'very long input is rejected before processing');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic('!!!', NULL, 'Tyre', '22222222-2222-2222-2222-222222222222')$$,
    'AL400', NULL, 'family name with only symbols is rejected');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic('12345', NULL, 'Tyre', '22222222-2222-2222-2222-222222222222')$$,
    'AL400', NULL, 'family name with only digits is rejected');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic('Nas' || chr(7) || 'sar', NULL, 'Tyre', '22222222-2222-2222-2222-222222222222')$$,
    'AL400', NULL, 'family name with a control character is rejected');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic('Nassar', NULL, NULL, '22222222-2222-2222-2222-222222222222')$$,
    'AL400', NULL, 'missing area is rejected');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic('Nassar', NULL, '  ', '22222222-2222-2222-2222-222222222222')$$,
    'AL400', NULL, 'blank area is rejected');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic('Nassar', NULL, '---', '22222222-2222-2222-2222-222222222222')$$,
    'AL400', NULL, 'area with only symbols is rejected');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic('Nassar', NULL, repeat('b', 101), '22222222-2222-2222-2222-222222222222')$$,
    'AL400', NULL, 'area over 100 characters is rejected');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic('Nassar', '70123456', 'Tyre', '22222222-2222-2222-2222-222222222222')$$,
    'AL400', NULL, 'phone without +country code is rejected');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic('Nassar', '+961 70 123 456', 'Tyre', '22222222-2222-2222-2222-222222222222')$$,
    'AL400', NULL, 'phone with spaces is rejected (the API sends +96170123456)');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic('Nassar', '+0123456', 'Tyre', '22222222-2222-2222-2222-222222222222')$$,
    'AL400', NULL, 'phone starting with +0 is rejected');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic('Nassar', '+9617012345678901', 'Tyre', '22222222-2222-2222-2222-222222222222')$$,
    'AL400', NULL, 'phone over 15 digits is rejected');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic('Nassar', 'call me', 'Tyre', '22222222-2222-2222-2222-222222222222')$$,
    'AL400', NULL, 'phone with letters is rejected');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic('Nassar', NULL, 'Tyre', NULL)$$,
    'AL403', NULL, 'missing staff id is refused');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic('Nassar', NULL, 'Tyre', '33333333-3333-3333-3333-333333333333')$$,
    'AL403', NULL, 'signed-in account without a staff profile is refused');
SELECT is((SELECT count(*) FROM public.beneficiaries), 0::bigint, 'nothing was saved by the rejected calls');

-- Valid edge cases still work.
SELECT lives_ok($$SELECT public.register_beneficiary_atomic('  Abou   Khalil  ', '', 'Saïda', '22222222-2222-2222-2222-222222222222')$$,
    'extra spaces, accents and an empty phone are accepted');
SELECT is((SELECT family_name::text FROM public.beneficiaries), 'Abou Khalil', 'spaces are tidied before saving');
SELECT lives_ok($$SELECT public.register_beneficiary_atomic('Khoury', '+96170123456', 'Beirut', '22222222-2222-2222-2222-222222222222')$$,
    'international phone format is accepted');
SELECT is(
    private.count_family_name_characters(repeat(U&'\+010400', 75) || U&'\00A0\2003' || repeat('B', 75)),
    150, 'counts Unicode code points and ignores Unicode whitespace');
SELECT is(
    public.register_beneficiary_atomic(repeat('A', 75) || '   ' || repeat('B', 75), NULL, 'Tyre', '22222222-2222-2222-2222-222222222222') ->> 'family_name',
    repeat('A', 75) || ' ' || repeat('B', 75), '150 non-whitespace characters and an internal space are returned');
SELECT is((SELECT char_length(family_name) FROM public.beneficiaries
    WHERE family_name = repeat('A', 75) || ' ' || repeat('B', 75)), 151,
    'the full name, including the internal space, is stored');

-- ==================================== table rules (direct inserts and updates)
SELECT throws_ok($$INSERT INTO public.beneficiaries (family_name, area, registered_by) VALUES (' ', 'Tyre', '22222222-2222-2222-2222-222222222222')$$,
    '23514', NULL, 'table refuses a blank family name');
SELECT throws_ok($$INSERT INTO public.beneficiaries (family_name, area, registered_by)
    VALUES (repeat('a', 75) || ' ' || repeat('b', 76), 'Tyre', '22222222-2222-2222-2222-222222222222')$$,
    '23514', NULL, 'table also refuses 151 non-whitespace family name characters');
SELECT throws_ok($$INSERT INTO public.beneficiaries (family_name, area, registered_by) VALUES ('Nassar', '   ', '22222222-2222-2222-2222-222222222222')$$,
    '23514', NULL, 'table refuses a blank area');
SELECT throws_ok($$UPDATE public.beneficiaries SET status = 'deleted'$$,
    '23514', NULL, 'table refuses an unknown household status');
SELECT throws_ok($$INSERT INTO public.duplicate_reviews (beneficiary_id, matched_beneficiary_id, match_reasons)
    SELECT min(id::text)::uuid, max(id::text)::uuid, ARRAY['looks_similar'] FROM public.beneficiaries$$,
    '23514', NULL, 'table refuses an unknown match reason');
SELECT throws_ok($$INSERT INTO public.duplicate_reviews (beneficiary_id, matched_beneficiary_id, match_score)
    SELECT min(id::text)::uuid, max(id::text)::uuid, 1.5 FROM public.beneficiaries$$,
    '23514', NULL, 'table refuses a score above 1');

-- ======================================================= review: bad input
-- Households and reviews for the state tests below.
INSERT INTO public.beneficiaries (id, family_name, area, status, registered_by) VALUES
    ('bbbbbbbb-0000-0000-0000-000000000001', 'Original A', 'Tyre', 'active',    '22222222-2222-2222-2222-222222222222'),
    ('bbbbbbbb-0000-0000-0000-000000000002', 'Newer A',    'Tyre', 'inactive',  '22222222-2222-2222-2222-222222222222'),
    ('bbbbbbbb-0000-0000-0000-000000000003', 'Original B', 'Tyre', 'inactive',  '22222222-2222-2222-2222-222222222222'),
    ('bbbbbbbb-0000-0000-0000-000000000004', 'Newer B',    'Tyre', 'active',    '22222222-2222-2222-2222-222222222222'),
    ('bbbbbbbb-0000-0000-0000-000000000005', 'Original C', 'Tyre', 'duplicate', '22222222-2222-2222-2222-222222222222'),
    ('bbbbbbbb-0000-0000-0000-000000000006', 'Newer C',    'Tyre', 'active',    '22222222-2222-2222-2222-222222222222');
INSERT INTO public.duplicate_reviews (id, beneficiary_id, matched_beneficiary_id, match_score, match_reasons) VALUES
    ('dddddddd-0000-0000-0000-00000000000a', 'bbbbbbbb-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000001', 0.6, '{same_name,same_area}'),
    ('dddddddd-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000004', 'bbbbbbbb-0000-0000-0000-000000000003', 0.6, '{same_name,same_area}'),
    ('dddddddd-0000-0000-0000-00000000000c', 'bbbbbbbb-0000-0000-0000-000000000006', 'bbbbbbbb-0000-0000-0000-000000000005', 0.6, '{same_name,same_area}');

SELECT throws_ok($$SELECT public.review_duplicate(NULL, 'confirmed', '11111111-1111-1111-1111-111111111111')$$,
    'AL400', NULL, 'missing review id is rejected');
SELECT throws_ok($$SELECT public.review_duplicate('dddddddd-0000-0000-0000-00000000000a', NULL, '11111111-1111-1111-1111-111111111111')$$,
    'AL400', NULL, 'missing decision is rejected');
SELECT throws_ok($$SELECT public.review_duplicate('dddddddd-0000-0000-0000-00000000000a', 'Confirmed ', '11111111-1111-1111-1111-111111111111')$$,
    'AL400', NULL, 'decision must match exactly');
SELECT throws_ok($$SELECT public.review_duplicate('dddddddd-0000-0000-0000-00000000000a', 'confirmed', NULL)$$,
    'AL403', NULL, 'missing reviewer is refused');
SELECT throws_ok($$SELECT public.review_duplicate('dddddddd-0000-0000-0000-00000000000a', 'confirmed', '33333333-3333-3333-3333-333333333333')$$,
    'AL403', NULL, 'account without a staff profile is refused');

-- ============================================ review: household states
-- Newer household is inactive: confirming still marks it duplicate.
SELECT is(public.review_duplicate('dddddddd-0000-0000-0000-00000000000a', 'confirmed', '11111111-1111-1111-1111-111111111111')
          - 'reviewed_at' - 'review_id' - 'beneficiary_id' - 'matched_beneficiary_id',
    '{"status": "confirmed", "beneficiary_status": "duplicate", "previous_beneficiary_status": "inactive", "matched_status": "active"}'::jsonb,
    'confirming an inactive newer household marks it duplicate');

-- Matched household is inactive: confirming is allowed and reported.
SELECT is(public.review_duplicate('dddddddd-0000-0000-0000-00000000000b', 'confirmed', '11111111-1111-1111-1111-111111111111') ->> 'matched_status',
    'inactive', 'confirming against an inactive original is allowed and reports matched_status');
SELECT is((SELECT status::text FROM public.beneficiaries WHERE id = 'bbbbbbbb-0000-0000-0000-000000000003'),
    'inactive', 'the inactive original is left unchanged');

-- Matched household is itself a duplicate: confirming is refused, nothing changes.
SELECT throws_ok($$SELECT public.review_duplicate('dddddddd-0000-0000-0000-00000000000c', 'confirmed', '11111111-1111-1111-1111-111111111111')$$,
    'AL410', NULL, 'cannot confirm against a household that is already a duplicate');
SELECT is((SELECT status::text || '/' || (SELECT status::text FROM public.beneficiaries WHERE id = 'bbbbbbbb-0000-0000-0000-000000000006')
           FROM public.duplicate_reviews WHERE id = 'dddddddd-0000-0000-0000-00000000000c'),
    'pending/active', 'the refused review stays pending and the household stays active');
SELECT is(public.review_duplicate('dddddddd-0000-0000-0000-00000000000c', 'dismissed', '11111111-1111-1111-1111-111111111111') ->> 'beneficiary_status',
    'active', 'the same review can still be dismissed, without changing the household');

SELECT * FROM finish();
ROLLBACK;
