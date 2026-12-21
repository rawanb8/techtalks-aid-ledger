-- AID-226 / AID-254 (S5, AUD-004): no bulk QR reads; deliberate coordinator-only
-- single-household retrieval with an audit trail and a quota. Synthetic data only.
BEGIN;
SELECT plan(32);

INSERT INTO auth.users (id, email) VALUES
    ('a2540000-0000-4000-8000-000000000001', 'qr254.coordinator@example.org'),
    ('a2540000-0000-4000-8000-000000000002', 'qr254.volunteer@example.org'),
    ('a2540000-0000-4000-8000-000000000003', 'qr254.noprofile@example.org');
INSERT INTO public.users (id, full_name, role) VALUES
    ('a2540000-0000-4000-8000-000000000001', 'QR254 Coordinator', 'coordinator'),
    ('a2540000-0000-4000-8000-000000000002', 'QR254 Volunteer', 'volunteer');
INSERT INTO public.beneficiaries (id, family_name, phone, area, qr_token, status, registered_by) VALUES
    ('b2540000-0000-4000-8000-000000000001', 'QR254 Haddad', '+96170000001', 'Saida', 'c2540000-0000-4000-8000-000000000001', 'active',   'a2540000-0000-4000-8000-000000000002'),
    ('b2540000-0000-4000-8000-000000000002', 'QR254 Mansour', NULL,          'Tyre',  'c2540000-0000-4000-8000-000000000002', 'inactive', 'a2540000-0000-4000-8000-000000000002');

-- ============================================================ 1. ordinary reads
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"a2540000-0000-4000-8000-000000000002"}', true);
SELECT is((SELECT count(*) FROM (SELECT id, family_name, area, status, created_at FROM public.beneficiaries
           WHERE id::text LIKE 'b2540000%') d), 2::bigint,
    'volunteer still reads the directory columns');
SELECT throws_ok($$SELECT qr_token FROM public.beneficiaries$$, '42501', NULL,
    'volunteer cannot select QR tokens');
SELECT throws_ok($$SELECT * FROM public.beneficiaries$$, '42501', NULL,
    'volunteer cannot select every column (which would include QR tokens)');
SELECT throws_ok($$SELECT name_key, phone_key, area_key, name_skeleton FROM public.beneficiaries$$, '42501', NULL,
    'volunteer cannot select internal matching fields');
SELECT throws_ok($$SELECT count(*) FROM public.beneficiaries WHERE qr_token = 'c2540000-0000-4000-8000-000000000001'$$, '42501', NULL,
    'volunteer cannot look a household up by QR token through a filter');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"a2540000-0000-4000-8000-000000000001"}', true);
SELECT is((SELECT phone FROM public.beneficiaries WHERE id = 'b2540000-0000-4000-8000-000000000001'), '+96170000001',
    'coordinator still reads the operational phone');
SELECT throws_ok($$SELECT qr_token FROM public.beneficiaries$$, '42501', NULL,
    'coordinator cannot bulk select QR tokens either');
SELECT throws_ok($$SELECT * FROM public.beneficiaries$$, '42501', NULL,
    'coordinator cannot select every column');
SELECT throws_ok($$SELECT public.retrieve_household_qr('b2540000-0000-4000-8000-000000000001', 'a2540000-0000-4000-8000-000000000001')$$,
    '42501', NULL, 'browser cannot call the retrieval function directly');
SELECT throws_ok($$SELECT count(*) FROM private.qr_retrieval_events$$, '42501', NULL,
    'browser cannot read the retrieval audit');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"a2540000-0000-4000-8000-000000000003"}', true);
SELECT is((SELECT count(*) FROM public.beneficiaries), 0::bigint, 'account without a staff profile sees no households');
RESET ROLE;

SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT id FROM public.beneficiaries$$, '42501', NULL, 'guest reads nothing');
SELECT throws_ok($$SELECT public.retrieve_household_qr('b2540000-0000-4000-8000-000000000001', 'a2540000-0000-4000-8000-000000000001')$$,
    '42501', NULL, 'guest cannot call the retrieval function');
RESET ROLE;

-- ============================================================ 2. grant inventory
SELECT ok(NOT has_column_privilege('authenticated', 'public.beneficiaries', 'qr_token', 'SELECT'),
    'authenticated has no SELECT on qr_token');
SELECT ok(NOT has_column_privilege('anon', 'public.beneficiaries', 'qr_token', 'SELECT'),
    'anon has no SELECT on qr_token');
SELECT ok(has_column_privilege('authenticated', 'public.beneficiaries', 'family_name', 'SELECT')
      AND has_column_privilege('authenticated', 'public.beneficiaries', 'status', 'SELECT'),
    'authenticated keeps the directory columns');
SELECT ok(NOT has_table_privilege('authenticated', 'public.beneficiaries', 'INSERT, UPDATE, DELETE'),
    'authenticated still has no write privilege on households');
SELECT ok(has_function_privilege('service_role', 'public.retrieve_household_qr(uuid,uuid)', 'EXECUTE')
      AND NOT has_function_privilege('authenticated', 'public.retrieve_household_qr(uuid,uuid)', 'EXECUTE'),
    'only the Edge Function (service role) can retrieve a QR');

-- ============================================================ 3. retrieval rules
SELECT is(public.retrieve_household_qr('b2540000-0000-4000-8000-000000000001', 'a2540000-0000-4000-8000-000000000001'),
    '{"beneficiary_id": "b2540000-0000-4000-8000-000000000001", "family_name": "QR254 Haddad", "area": "Saida", "status": "active", "qr_token": "c2540000-0000-4000-8000-000000000001"}'::jsonb,
    'coordinator retrieves exactly one household card (no phone)');
SELECT is(public.retrieve_household_qr('b2540000-0000-4000-8000-000000000002', 'a2540000-0000-4000-8000-000000000001') ->> 'status',
    'inactive', 'an inactive household can be retrieved, with its status shown');
SELECT throws_ok($$SELECT public.retrieve_household_qr('b2540000-0000-4000-8000-000000000001', 'a2540000-0000-4000-8000-000000000002')$$,
    'AL403', NULL, 'volunteer cannot retrieve an existing QR');
SELECT throws_ok($$SELECT public.retrieve_household_qr('b2540000-0000-4000-8000-000000000001', 'a2540000-0000-4000-8000-000000000003')$$,
    'AL403', NULL, 'account without a staff profile cannot retrieve');
SELECT throws_ok($$SELECT public.retrieve_household_qr('b2540000-0000-4000-8000-000000000001', NULL)$$,
    'AL403', NULL, 'missing actor cannot retrieve');
SELECT throws_ok($$SELECT public.retrieve_household_qr('b2540000-0000-4000-8000-0000000000ff', 'a2540000-0000-4000-8000-000000000003')$$,
    'AL403', NULL, 'role is checked before existence (no probing of household ids)');
SELECT throws_ok($$SELECT public.retrieve_household_qr('b2540000-0000-4000-8000-0000000000ff', 'a2540000-0000-4000-8000-000000000001')$$,
    'AL404', NULL, 'unknown household is not found');
SELECT throws_ok($$SELECT public.retrieve_household_qr(NULL, 'a2540000-0000-4000-8000-000000000001')$$,
    'AL400', NULL, 'missing household id is invalid');

-- ============================================================ 4. audit trail
SELECT is((SELECT count(*) FROM private.qr_retrieval_events), 2::bigint,
    'only the two successful retrievals were recorded');
SELECT is((SELECT array_agg(beneficiary_id::text || '/' || retrieved_by::text ORDER BY id) FROM private.qr_retrieval_events),
    ARRAY['b2540000-0000-4000-8000-000000000001/a2540000-0000-4000-8000-000000000001',
          'b2540000-0000-4000-8000-000000000002/a2540000-0000-4000-8000-000000000001'],
    'each record names the household and the coordinator');
SELECT is((SELECT array_agg(column_name::text ORDER BY ordinal_position) FROM information_schema.columns
           WHERE table_schema = 'private' AND table_name = 'qr_retrieval_events'),
    ARRAY['id', 'beneficiary_id', 'retrieved_by', 'retrieved_at'],
    'the audit never stores the QR token itself');

-- ============================================================ 5. quota
SELECT is((SELECT count(*) FILTER (WHERE (public.consume_mutation_rate_limit('a2540000-0000-4000-8000-000000000001', 'qr_retrieval') ->> 'allowed')::boolean)
           FROM generate_series(1, 31)), 30::bigint, 'qr_retrieval: 30 per coordinator per minute');
SELECT is(public.consume_mutation_rate_limit('a2540000-0000-4000-8000-000000000001', 'register') ->> 'allowed',
    'true', 'the existing operations still work after the limiter update');
SELECT throws_ok($$SELECT public.consume_mutation_rate_limit('a2540000-0000-4000-8000-000000000001', 'export_all')$$,
    'AL400', NULL, 'unknown operations are still refused');

SELECT * FROM finish();
ROLLBACK;
