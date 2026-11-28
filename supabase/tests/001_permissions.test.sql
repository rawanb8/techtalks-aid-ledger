-- AID-89: guests, non-staff accounts and volunteers cannot reach or change
-- data they are not allowed to (TDD 6.2). Run with: npx supabase test db
BEGIN;
SELECT plan(30);

-- Synthetic staff and records (as the migration owner).
INSERT INTO auth.users (id, email) VALUES
    ('11111111-1111-1111-1111-111111111111', 'coordinator@example.org'),
    ('22222222-2222-2222-2222-222222222222', 'volunteer@example.org'),
    ('33333333-3333-3333-3333-333333333333', 'no-profile@example.org');
INSERT INTO public.users (id, full_name, role) VALUES
    ('11111111-1111-1111-1111-111111111111', 'Test Coordinator', 'coordinator'),
    ('22222222-2222-2222-2222-222222222222', 'Test Volunteer', 'volunteer');
INSERT INTO public.beneficiaries (id, family_name, phone, area, registered_by) VALUES
    ('aaaaaaaa-0000-0000-0000-000000000001', 'Haddad', '+9613123456', 'Saida', '22222222-2222-2222-2222-222222222222'),
    ('aaaaaaaa-0000-0000-0000-000000000002', 'Hadad', '+9613123456', 'Saida', '22222222-2222-2222-2222-222222222222');
INSERT INTO public.duplicate_reviews (id, beneficiary_id, matched_beneficiary_id) VALUES
    ('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001');
INSERT INTO public.distribution_rounds (id, name, distribution_date, status, created_by) VALUES
    ('bbbbbbbb-0000-0000-0000-000000000001', 'Planned round', '2026-12-01', 'planned', '11111111-1111-1111-1111-111111111111'),
    ('bbbbbbbb-0000-0000-0000-000000000002', 'Active round', '2026-12-02', 'active', '11111111-1111-1111-1111-111111111111');

-- ---------------------------------------------------------------- guests
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT count(*) FROM public.beneficiaries$$, '42501', NULL, 'guest cannot read beneficiaries');
SELECT throws_ok($$SELECT count(*) FROM public.users$$, '42501', NULL, 'guest cannot read staff profiles');
SELECT throws_ok($$SELECT count(*) FROM public.duplicate_review_details$$, '42501', NULL, 'guest cannot read duplicate reviews');
SELECT throws_ok($$SELECT public.review_duplicate('dddddddd-0000-0000-0000-000000000001', 'confirmed', '11111111-1111-1111-1111-111111111111')$$,
    '42501', NULL, 'guest cannot call the review function');
RESET ROLE;

-- ------------------------------------------- signed in, but not staff
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333"}', true);
SELECT is((SELECT count(*) FROM public.beneficiaries), 0::bigint, 'account without staff profile sees no beneficiaries');
SELECT is((SELECT count(*) FROM public.distribution_rounds), 0::bigint, 'account without staff profile sees no rounds');
RESET ROLE;

-- ---------------------------------------------------------- volunteer
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
SELECT is((SELECT count(*) FROM public.beneficiaries), 2::bigint, 'volunteer can view beneficiary records');
SELECT is((SELECT count(*) FROM public.duplicate_reviews), 0::bigint, 'volunteer cannot view duplicate reviews');
SELECT is((SELECT count(*) FROM public.duplicate_review_details), 0::bigint, 'volunteer gets no rows from the review queue');
SELECT is((SELECT count(*) FROM public.users), 1::bigint, 'volunteer reads only their own profile');
SELECT results_eq($$SELECT name::text FROM public.distribution_rounds$$, ARRAY['Active round'], 'volunteer sees active rounds only');
SELECT is((SELECT count(*) FROM public.round_items), 0::bigint, 'volunteer cannot view planned aid items');
SELECT is((SELECT count(*) FROM public.pickups), 0::bigint, 'volunteer cannot view pickup records');
SELECT throws_ok($$INSERT INTO public.beneficiaries (family_name, area, registered_by) VALUES ('Direct', 'Tyre', '22222222-2222-2222-2222-222222222222')$$,
    '42501', NULL, 'volunteer cannot insert beneficiaries directly (must use API-01)');
SELECT throws_ok($$UPDATE public.beneficiaries SET status = 'inactive'$$, '42501', NULL, 'volunteer cannot update beneficiaries');
SELECT throws_ok($$DELETE FROM public.beneficiaries$$, '42501', NULL, 'volunteer cannot delete beneficiaries');
SELECT throws_ok($$TRUNCATE public.pickups$$, '42501', NULL, 'volunteer cannot truncate tables (TRUNCATE skips RLS)');
SELECT throws_ok($$UPDATE public.users SET role = 'coordinator' WHERE id = '22222222-2222-2222-2222-222222222222'$$,
    '42501', NULL, 'volunteer cannot promote themselves');
SELECT throws_ok($$SELECT public.review_duplicate('dddddddd-0000-0000-0000-000000000001', 'confirmed', '22222222-2222-2222-2222-222222222222')$$,
    '42501', NULL, 'volunteer cannot call the review function directly');
SELECT throws_ok($$SELECT public.register_beneficiary_atomic('Direct', NULL, 'Tyre', '22222222-2222-2222-2222-222222222222')$$,
    '42501', NULL, 'volunteer cannot bypass the Edge Function to register');
RESET ROLE;

-- -------------------------------------------------------- coordinator
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111"}', true);
SELECT is((SELECT count(*) FROM public.duplicate_review_details WHERE review_status = 'pending'), 1::bigint, 'coordinator sees pending reviews');
SELECT is((SELECT registered_by_name FROM public.duplicate_review_details), 'Test Volunteer', 'coordinator sees who registered the household');
SELECT is((SELECT count(*) FROM public.distribution_rounds), 2::bigint, 'coordinator sees all rounds');
SELECT is((SELECT count(*) FROM public.users), 2::bigint, 'coordinator can read staff profiles');
SELECT throws_ok($$UPDATE public.duplicate_reviews SET status = 'dismissed'$$, '42501', NULL, 'coordinator cannot resolve reviews directly (must use API-04)');
SELECT throws_ok($$UPDATE public.users SET role = 'volunteer'$$, '42501', NULL, 'coordinator cannot change roles');
SELECT throws_ok($$SELECT public.review_duplicate('dddddddd-0000-0000-0000-000000000001', 'confirmed', '11111111-1111-1111-1111-111111111111')$$,
    '42501', NULL, 'coordinator cannot call the review function directly');
RESET ROLE;

-- ---------------------------------------------------- privilege setup
SELECT ok(NOT has_function_privilege('authenticated', 'private.find_duplicate_candidates(text, text, text, uuid, integer)', 'EXECUTE'),
    'matching function is not exposed to signed-in users');
CREATE TABLE public.tmp_future_table (id int);
SELECT ok(NOT has_table_privilege('authenticated', 'public.tmp_future_table', 'SELECT')
          AND NOT has_table_privilege('anon', 'public.tmp_future_table', 'SELECT'),
    'new tables are not open to API roles by default');
SELECT ok(has_function_privilege('service_role', 'public.review_duplicate(uuid, text, uuid)', 'EXECUTE'),
    'Edge Functions (service_role) can call the review function');

SELECT * FROM finish();
ROLLBACK;
