-- AID-208 (S4): report access and direct-write denial regression.
-- Who can read round totals, that no browser role can promote itself or write
-- pickups directly, that forged JWT role claims are ignored, and that the new
-- QR pickup functions and rate-limit table are closed to the browser.
-- Synthetic data only. Everything rolls back.
BEGIN;
SELECT plan(30);

INSERT INTO auth.users (id, email) VALUES
    ('a2080000-0000-4000-8000-000000000001', 'qa208.coordinator@example.org'),
    ('a2080000-0000-4000-8000-000000000002', 'qa208.volunteer@example.org'),
    ('a2080000-0000-4000-8000-000000000003', 'qa208.noprofile@example.org');
INSERT INTO public.users (id, full_name, role) VALUES
    ('a2080000-0000-4000-8000-000000000001', 'QA208 Coordinator', 'coordinator'),
    ('a2080000-0000-4000-8000-000000000002', 'QA208 Volunteer', 'volunteer');
INSERT INTO public.beneficiaries (id, family_name, area, status, registered_by) VALUES
    ('b2080000-0000-4000-8000-000000000001', 'QA208 Khalil', 'Saida', 'active', 'a2080000-0000-4000-8000-000000000002'),
    ('b2080000-0000-4000-8000-000000000002', 'QA208 Nasser', 'Saida', 'active', 'a2080000-0000-4000-8000-000000000002');
INSERT INTO public.distribution_rounds (id, name, distribution_date, status, created_by) VALUES
    ('c2080000-0000-4000-8000-000000000001', 'QA208 active', current_date, 'active', 'a2080000-0000-4000-8000-000000000001');
INSERT INTO public.round_beneficiaries (id, round_id, beneficiary_id) VALUES
    ('e2080000-0000-4000-8000-000000000001', 'c2080000-0000-4000-8000-000000000001', 'b2080000-0000-4000-8000-000000000001'),
    ('e2080000-0000-4000-8000-000000000002', 'c2080000-0000-4000-8000-000000000001', 'b2080000-0000-4000-8000-000000000002');
INSERT INTO public.pickups (id, round_beneficiary_id, verified_by) VALUES
    ('f2080000-0000-4000-8000-000000000001', 'e2080000-0000-4000-8000-000000000001', 'a2080000-0000-4000-8000-000000000002');

-- ================================================= 1. round totals (report data)
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"a2080000-0000-4000-8000-000000000001"}', true);
SELECT is(public.distribution_round_stats('c2080000-0000-4000-8000-000000000001'),
    '{"assigned":2,"completed":1,"pending":1}'::jsonb, 'coordinator reads correct round totals');
SELECT throws_ok($$SELECT public.distribution_round_stats('c2080000-0000-4000-8000-0000000000ff')$$,
    'AL404', NULL, 'unknown round is reported as not found');
SELECT is((SELECT count(*) FROM public.pickups WHERE id = 'f2080000-0000-4000-8000-000000000001'), 1::bigint,
    'coordinator can read pickup history');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"a2080000-0000-4000-8000-000000000002"}', true);
SELECT throws_ok($$SELECT public.distribution_round_stats('c2080000-0000-4000-8000-000000000001')$$,
    'AL403', NULL, 'volunteer cannot read round totals');
SELECT is((SELECT count(*) FROM public.pickups), 0::bigint, 'volunteer sees no pickup history');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"a2080000-0000-4000-8000-000000000003"}', true);
SELECT throws_ok($$SELECT public.distribution_round_stats('c2080000-0000-4000-8000-000000000001')$$,
    'AL403', NULL, 'account without a staff profile cannot read round totals');
SELECT is((SELECT count(*) FROM public.pickups), 0::bigint, 'account without a staff profile sees no pickups');
RESET ROLE;

SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT public.distribution_round_stats('c2080000-0000-4000-8000-000000000001')$$,
    '42501', NULL, 'guest cannot call round totals');
SELECT throws_ok($$SELECT count(*) FROM public.pickups$$, '42501', NULL, 'guest cannot read pickups');
RESET ROLE;

-- ================================================= 2. forged role claims are ignored
-- The role comes from public.users, never from the token. A volunteer with a token
-- that claims "coordinator" everywhere is still a volunteer.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
    '{"sub":"a2080000-0000-4000-8000-000000000002","role":"coordinator","app_metadata":{"role":"coordinator"},"user_metadata":{"role":"coordinator"}}', true);
SELECT throws_ok($$SELECT public.distribution_round_stats('c2080000-0000-4000-8000-000000000001')$$,
    'AL403', NULL, 'forged coordinator claims do not unlock round totals');
SELECT is((SELECT count(*) FROM public.pickups), 0::bigint, 'forged coordinator claims do not unlock pickup history');
SELECT is((SELECT count(*) FROM public.users), 1::bigint, 'forged coordinator claims do not unlock other staff profiles');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
    '{"sub":"a2080000-0000-4000-8000-000000000003","role":"coordinator","app_metadata":{"role":"coordinator"}}', true);
SELECT throws_ok($$SELECT public.distribution_round_stats('c2080000-0000-4000-8000-000000000001')$$,
    'AL403', NULL, 'forged claims on an account without a profile are refused');
RESET ROLE;

-- ================================================= 3. no self-promotion
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"a2080000-0000-4000-8000-000000000002"}', true);
SELECT throws_ok($$UPDATE public.users SET role = 'coordinator' WHERE id = 'a2080000-0000-4000-8000-000000000002'$$,
    '42501', NULL, 'volunteer cannot promote themself');
SELECT throws_ok($$DELETE FROM public.users WHERE id = 'a2080000-0000-4000-8000-000000000001'$$,
    '42501', NULL, 'volunteer cannot delete a staff profile');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"a2080000-0000-4000-8000-000000000003"}', true);
SELECT throws_ok($$INSERT INTO public.users (id, full_name, role) VALUES ('a2080000-0000-4000-8000-000000000003', 'Self made', 'coordinator')$$,
    '42501', NULL, 'account without a profile cannot create a coordinator profile');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"a2080000-0000-4000-8000-000000000001"}', true);
SELECT throws_ok($$UPDATE public.users SET role = 'volunteer' WHERE id = 'a2080000-0000-4000-8000-000000000002'$$,
    '42501', NULL, 'even a coordinator cannot change roles from the browser');
RESET ROLE;

SELECT is((SELECT role::text FROM public.users WHERE id = 'a2080000-0000-4000-8000-000000000002'), 'volunteer',
    'volunteer role is unchanged after all attempts');
SELECT is((SELECT count(*) FROM public.users WHERE id = 'a2080000-0000-4000-8000-000000000003'), 0::bigint,
    'no profile was created by the browser');

-- ================================================= 4. direct pickup writes
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"a2080000-0000-4000-8000-000000000002"}', true);
SELECT throws_ok($$INSERT INTO public.pickups (round_beneficiary_id, verified_by) VALUES ('e2080000-0000-4000-8000-000000000002', 'a2080000-0000-4000-8000-000000000002')$$,
    '42501', NULL, 'volunteer cannot record a pickup directly');
SELECT throws_ok($$DELETE FROM public.round_beneficiaries WHERE id = 'e2080000-0000-4000-8000-000000000002'$$,
    '42501', NULL, 'volunteer cannot remove an assignment');
SELECT throws_ok($$UPDATE public.beneficiaries SET status = 'inactive' WHERE id = 'b2080000-0000-4000-8000-000000000002'$$,
    '42501', NULL, 'volunteer cannot change a household status directly');
RESET ROLE;

-- ================================================= 5. QR pickup functions closed to the browser
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"a2080000-0000-4000-8000-000000000001"}', true);
SELECT throws_ok($$SELECT public.verify_pickup(gen_random_uuid(), 'c2080000-0000-4000-8000-000000000001', 'a2080000-0000-4000-8000-000000000001', true)$$,
    '42501', NULL, 'browser cannot call verify_pickup and pick its own verifier');
SELECT throws_ok($$SELECT public.read_pickup_status(gen_random_uuid(), 'c2080000-0000-4000-8000-000000000001', 'a2080000-0000-4000-8000-000000000001')$$,
    '42501', NULL, 'browser cannot call read_pickup_status');
SELECT throws_ok($$SELECT public.consume_pickup_rate_limit('a2080000-0000-4000-8000-000000000001', 'check')$$,
    '42501', NULL, 'browser cannot spend or reset rate limits');
SELECT throws_ok($$SELECT count(*) FROM private.pickup_rate_limits$$,
    '42501', NULL, 'browser cannot read rate-limit counters');
RESET ROLE;

SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT public.verify_pickup(gen_random_uuid(), 'c2080000-0000-4000-8000-000000000001', 'a2080000-0000-4000-8000-000000000001', false)$$,
    '42501', NULL, 'guest cannot call verify_pickup');
RESET ROLE;

-- ================================================= 6. grant inventory
SELECT ok(NOT has_function_privilege('authenticated', 'public.verify_pickup(uuid,uuid,uuid,boolean)', 'EXECUTE'),
    'authenticated has no EXECUTE on verify_pickup');
SELECT ok(NOT has_function_privilege('anon', 'public.consume_pickup_rate_limit(uuid,text)', 'EXECUTE'),
    'anon has no EXECUTE on the rate limiter');
SELECT ok(NOT has_table_privilege('authenticated', 'public.users', 'INSERT, UPDATE, DELETE'),
    'authenticated has no write privilege on staff profiles');

SELECT * FROM finish();
ROLLBACK;
