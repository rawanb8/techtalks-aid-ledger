-- AID-205 (S4): QR pickup verification (migration 20261213000200). Every outcome
-- for both roles, read-only checks, trusted verifier and time, repeat attempts,
-- the different-round case, reconciliation, the shared rate limiter and grants.
-- Concurrency needs two sessions and is covered in docs/AID-203-205-qr-pickup.md.
-- Synthetic data only.
BEGIN;
SELECT plan(54);

INSERT INTO auth.users (id, email) VALUES
    ('a2050000-0000-4000-8000-000000000001', 'qr205.coordinator@example.org'),
    ('a2050000-0000-4000-8000-000000000002', 'qr205.volunteer@example.org'),
    ('a2050000-0000-4000-8000-000000000003', 'qr205.noprofile@example.org');
INSERT INTO public.users (id, full_name, role) VALUES
    ('a2050000-0000-4000-8000-000000000001', 'QR Coordinator', 'coordinator'),
    ('a2050000-0000-4000-8000-000000000002', 'QR Volunteer', 'volunteer');
INSERT INTO public.beneficiaries (id, family_name, area, qr_token, status, registered_by) VALUES
    ('b2050000-0000-4000-8000-000000000001', 'QR Haddad',  'Saida',  'c2050000-0000-4000-8000-000000000001', 'active',    'a2050000-0000-4000-8000-000000000002'),
    ('b2050000-0000-4000-8000-000000000002', 'QR Mansour', 'Tyre',   'c2050000-0000-4000-8000-000000000002', 'active',    'a2050000-0000-4000-8000-000000000002'),
    ('b2050000-0000-4000-8000-000000000003', 'QR Saleh',   'Tyre',   'c2050000-0000-4000-8000-000000000003', 'duplicate', 'a2050000-0000-4000-8000-000000000002'),
    ('b2050000-0000-4000-8000-000000000004', 'QR Khoury',  'Beirut', 'c2050000-0000-4000-8000-000000000004', 'active',    'a2050000-0000-4000-8000-000000000002'),
    ('b2050000-0000-4000-8000-000000000005', 'QR Ayoub',   'Beirut', 'c2050000-0000-4000-8000-000000000005', 'active',    'a2050000-0000-4000-8000-000000000002');
INSERT INTO public.distribution_rounds (id, name, distribution_date, status, created_by) VALUES
    ('d2050000-0000-4000-8000-000000000001', 'QR active A',  current_date, 'active',    'a2050000-0000-4000-8000-000000000001'),
    ('d2050000-0000-4000-8000-000000000002', 'QR active B',  current_date, 'active',    'a2050000-0000-4000-8000-000000000001'),
    ('d2050000-0000-4000-8000-000000000003', 'QR planned',   current_date, 'planned',   'a2050000-0000-4000-8000-000000000001'),
    ('d2050000-0000-4000-8000-000000000004', 'QR completed', current_date, 'completed', 'a2050000-0000-4000-8000-000000000001');
INSERT INTO public.round_beneficiaries (id, round_id, beneficiary_id) VALUES
    ('e2050000-0000-4000-8000-000000000001', 'd2050000-0000-4000-8000-000000000001', 'b2050000-0000-4000-8000-000000000001'),
    ('e2050000-0000-4000-8000-000000000002', 'd2050000-0000-4000-8000-000000000001', 'b2050000-0000-4000-8000-000000000002'),
    ('e2050000-0000-4000-8000-000000000003', 'd2050000-0000-4000-8000-000000000001', 'b2050000-0000-4000-8000-000000000003'),
    ('e2050000-0000-4000-8000-000000000004', 'd2050000-0000-4000-8000-000000000002', 'b2050000-0000-4000-8000-000000000001'),
    ('e2050000-0000-4000-8000-000000000005', 'd2050000-0000-4000-8000-000000000003', 'b2050000-0000-4000-8000-000000000004'),
    ('e2050000-0000-4000-8000-000000000006', 'd2050000-0000-4000-8000-000000000004', 'b2050000-0000-4000-8000-000000000005');
INSERT INTO public.pickups (id, round_beneficiary_id, verified_by, picked_up_at) VALUES
    ('f2050000-0000-4000-8000-000000000001', 'e2050000-0000-4000-8000-000000000006', 'a2050000-0000-4000-8000-000000000002', '2026-12-01 10:00+00');

-- ============================================================ 1. access and grants
SELECT throws_ok($$SELECT public.verify_pickup('c2050000-0000-4000-8000-000000000001', 'd2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000003', false)$$,
    'AL403', NULL, 'account without a staff profile cannot verify');
SELECT throws_ok($$SELECT public.verify_pickup('c2050000-0000-4000-8000-000000000001', 'd2050000-0000-4000-8000-000000000001', NULL, false)$$,
    'AL403', NULL, 'missing verifier cannot verify');
SELECT throws_ok($$SELECT public.verify_pickup('c2050000-0000-4000-8000-000000000001', 'd2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000002', NULL)$$,
    'AL400', NULL, 'confirm has no default');
SELECT throws_ok($$SELECT public.read_pickup_status('c2050000-0000-4000-8000-000000000001', 'd2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000003')$$,
    'AL403', NULL, 'account without a staff profile cannot read status');
SELECT ok(NOT has_function_privilege('authenticated', 'public.verify_pickup(uuid,uuid,uuid,boolean)', 'EXECUTE')
      AND NOT has_function_privilege('anon', 'public.verify_pickup(uuid,uuid,uuid,boolean)', 'EXECUTE'),
    'browser and guest cannot execute verify_pickup');
SELECT ok(NOT has_function_privilege('authenticated', 'public.read_pickup_status(uuid,uuid,uuid)', 'EXECUTE')
      AND NOT has_function_privilege('anon', 'public.read_pickup_status(uuid,uuid,uuid)', 'EXECUTE'),
    'browser and guest cannot execute read_pickup_status');
SELECT ok(NOT has_function_privilege('authenticated', 'public.consume_pickup_rate_limit(uuid,text)', 'EXECUTE')
      AND NOT has_function_privilege('anon', 'public.consume_pickup_rate_limit(uuid,text)', 'EXECUTE'),
    'browser and guest cannot execute the rate limiter');
SELECT ok(has_function_privilege('service_role', 'public.verify_pickup(uuid,uuid,uuid,boolean)', 'EXECUTE')
      AND has_function_privilege('service_role', 'public.read_pickup_status(uuid,uuid,uuid)', 'EXECUTE')
      AND has_function_privilege('service_role', 'public.consume_pickup_rate_limit(uuid,text)', 'EXECUTE'),
    'the Edge Functions (service role) can execute all three');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT public.verify_pickup('c2050000-0000-4000-8000-000000000001', 'd2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000002', true)$$,
    '42501', NULL, 'a browser call to verify_pickup is refused');
SELECT throws_ok($$INSERT INTO public.pickups (round_beneficiary_id, verified_by) VALUES ('e2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000002')$$,
    '42501', NULL, 'the browser still cannot insert pickups directly');
SELECT throws_ok($$SELECT * FROM private.pickup_rate_limits$$, '42501', NULL, 'the browser cannot read rate-limit counters');
RESET ROLE;

-- ============================================================ 2. volunteer outcomes
SELECT is(public.verify_pickup('c2050000-0000-4000-8000-000000000001', 'd2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000002', false),
    '{"result": "eligible", "round_id": "d2050000-0000-4000-8000-000000000001", "household": {"area": "Saida", "family_name": "QR Haddad"}}'::jsonb,
    'check returns only the round and the family name and area');
SELECT is((SELECT count(*) FROM public.pickups), 1::bigint, 'check writes nothing');
SELECT is(public.verify_pickup(gen_random_uuid(), 'd2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000002', false) ->> 'result',
    'not_found', 'unknown QR token → not_found');
SELECT is(public.verify_pickup('c2050000-0000-4000-8000-000000000004', 'd2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000002', false) ->> 'result',
    'not_found', 'volunteer: household not assigned → not_found (no leak)');
SELECT is(public.verify_pickup('c2050000-0000-4000-8000-000000000004', 'd2050000-0000-4000-8000-000000000003', 'a2050000-0000-4000-8000-000000000002', false) ->> 'result',
    'not_found', 'volunteer: planned round → not_found');
SELECT is(public.verify_pickup('c2050000-0000-4000-8000-000000000001', gen_random_uuid(), 'a2050000-0000-4000-8000-000000000002', false) ->> 'result',
    'not_found', 'unknown round → not_found');
SELECT is(public.verify_pickup('c2050000-0000-4000-8000-000000000003', 'd2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000002', false),
    '{"result": "ineligible"}'::jsonb, 'confirmed duplicate → ineligible, with no other fields');
SELECT is(public.verify_pickup('c2050000-0000-4000-8000-000000000003', 'd2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000002', true) ->> 'result',
    'ineligible', 'confirming an ineligible household is refused');
SELECT is((SELECT count(*) FROM public.pickups WHERE round_beneficiary_id = 'e2050000-0000-4000-8000-000000000003'), 0::bigint,
    'and no pickup was written');

-- ============================================================ 3. confirm, repeat, different round
SELECT is(public.verify_pickup('c2050000-0000-4000-8000-000000000001', 'd2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000002', true) ->> 'result',
    'completed', 'volunteer confirms an eligible household');
SELECT is((SELECT verified_by FROM public.pickups WHERE round_beneficiary_id = 'e2050000-0000-4000-8000-000000000001'),
    'a2050000-0000-4000-8000-000000000002'::uuid, 'verifier is the trusted caller');
SELECT ok((SELECT picked_up_at BETWEEN now() - interval '1 minute' AND clock_timestamp() FROM public.pickups WHERE round_beneficiary_id = 'e2050000-0000-4000-8000-000000000001'),
    'time is the database clock');
SELECT is(public.verify_pickup('c2050000-0000-4000-8000-000000000001', 'd2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000001', true) - 'picked_up_at',
    '{"result": "already_collected"}'::jsonb, 'repeat confirm (even by another staff) → already_collected, time only');
SELECT is(public.verify_pickup('c2050000-0000-4000-8000-000000000001', 'd2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000002', false) ->> 'result',
    'already_collected', 'repeat check → already_collected');
SELECT is((public.verify_pickup('c2050000-0000-4000-8000-000000000001', 'd2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000002', false) ->> 'picked_up_at')::timestamptz,
    (SELECT picked_up_at FROM public.pickups WHERE round_beneficiary_id = 'e2050000-0000-4000-8000-000000000001'),
    'already_collected reports the stored time');
SELECT is((SELECT count(*) FROM public.pickups WHERE round_beneficiary_id = 'e2050000-0000-4000-8000-000000000001'), 1::bigint,
    'still exactly one pickup after repeats');
SELECT is(public.verify_pickup('c2050000-0000-4000-8000-000000000001', 'd2050000-0000-4000-8000-000000000002', 'a2050000-0000-4000-8000-000000000002', true) ->> 'result',
    'completed', 'the same card succeeds once in a different active round');
SELECT is((SELECT count(*) FROM public.pickups p JOIN public.round_beneficiaries rb ON rb.id = p.round_beneficiary_id
           WHERE rb.beneficiary_id = 'b2050000-0000-4000-8000-000000000001'), 2::bigint, 'one pickup per round for that household');
UPDATE public.beneficiaries SET status = 'inactive' WHERE id = 'b2050000-0000-4000-8000-000000000001';
SELECT is(public.verify_pickup('c2050000-0000-4000-8000-000000000001', 'd2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000002', true) ->> 'result',
    'already_collected', 'already_collected wins over a later status change');

-- ============================================================ 4. coordinator outcomes
SELECT is(public.verify_pickup('c2050000-0000-4000-8000-000000000004', 'd2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000001', false),
    '{"result": "not_assigned"}'::jsonb, 'coordinator: unassigned household → not_assigned, no identity');
SELECT is(public.verify_pickup('c2050000-0000-4000-8000-000000000004', 'd2050000-0000-4000-8000-000000000003', 'a2050000-0000-4000-8000-000000000001', false),
    '{"result": "round_inactive"}'::jsonb, 'coordinator: planned round → round_inactive');
SELECT is(public.verify_pickup('c2050000-0000-4000-8000-000000000005', 'd2050000-0000-4000-8000-000000000004', 'a2050000-0000-4000-8000-000000000001', true) ->> 'result',
    'round_inactive', 'coordinator cannot record a pickup in a completed round');
SELECT is(public.verify_pickup('c2050000-0000-4000-8000-000000000002', 'd2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000001', true) ->> 'result',
    'completed', 'coordinator can confirm in an active round');

-- ============================================================ 5. reconciliation (pickup-status)
SELECT is(public.read_pickup_status('c2050000-0000-4000-8000-000000000001', 'd2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000002') - 'picked_up_at',
    '{"result": "completed"}'::jsonb, 'volunteer sees completed with time only');
SELECT is(public.read_pickup_status('c2050000-0000-4000-8000-000000000003', 'd2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000002'),
    '{"result": "pending"}'::jsonb, 'no pickup yet → pending');
SELECT is(public.read_pickup_status('c2050000-0000-4000-8000-000000000005', 'd2050000-0000-4000-8000-000000000004', 'a2050000-0000-4000-8000-000000000002'),
    '{"result": "status_unavailable"}'::jsonb, 'volunteer: completed round history → status_unavailable');
SELECT is(public.read_pickup_status(gen_random_uuid(), 'd2050000-0000-4000-8000-000000000001', 'a2050000-0000-4000-8000-000000000002'),
    '{"result": "status_unavailable"}'::jsonb, 'volunteer: unknown token → status_unavailable');
SELECT is(public.read_pickup_status('c2050000-0000-4000-8000-000000000005', 'd2050000-0000-4000-8000-000000000004', 'a2050000-0000-4000-8000-000000000001') ->> 'result',
    'completed', 'coordinator can reconcile a completed round');
SELECT is(public.read_pickup_status(gen_random_uuid(), 'd2050000-0000-4000-8000-000000000004', 'a2050000-0000-4000-8000-000000000001'),
    '{"result": "not_found"}'::jsonb, 'coordinator: unknown token → not_found');
SELECT is((SELECT count(*) FROM public.pickups), 4::bigint, 'status lookups never write');

-- ============================================================ 6. shared rate limiter
SELECT is(public.consume_pickup_rate_limit('a2050000-0000-4000-8000-000000000002', 'check') ->> 'allowed',
    'true', 'first call in a window is allowed');
SELECT throws_ok($$SELECT public.consume_pickup_rate_limit('a2050000-0000-4000-8000-000000000002', 'delete')$$,
    'AL400', NULL, 'unknown operation refused');
SELECT throws_ok($$SELECT public.consume_pickup_rate_limit('a2050000-0000-4000-8000-000000000003', 'check')$$,
    'AL403', NULL, 'account without a staff profile refused');
-- 19 more confirms are allowed (20 in total), the 21st is refused.
SELECT is((SELECT count(*) FILTER (WHERE (public.consume_pickup_rate_limit('a2050000-0000-4000-8000-000000000002', 'confirm') ->> 'allowed')::boolean)
           FROM generate_series(1, 21)), 20::bigint, 'at most 20 confirms per minute');
SELECT ok((public.consume_pickup_rate_limit('a2050000-0000-4000-8000-000000000002', 'confirm') ->> 'retry_after')::int BETWEEN 1 AND 60,
    'a refused call says how many seconds to wait');
SELECT is(public.consume_pickup_rate_limit('a2050000-0000-4000-8000-000000000002', 'check') ->> 'allowed',
    'true', 'checks still allowed after the confirm limit');
SELECT is((SELECT total_count FROM private.pickup_rate_limits WHERE staff_id = 'a2050000-0000-4000-8000-000000000002'),
    22, 'admitted calls are counted (1 + 20 + 1), refused ones are not');
SELECT is((SELECT count(*) FILTER (WHERE (public.consume_pickup_rate_limit('a2050000-0000-4000-8000-000000000002', 'status') ->> 'allowed')::boolean)
           FROM generate_series(1, 40)), 38::bigint, 'at most 60 calls per minute in total');
SELECT is(public.consume_pickup_rate_limit('a2050000-0000-4000-8000-000000000001', 'check') ->> 'allowed',
    'true', 'limits are per staff member');
UPDATE private.pickup_rate_limits SET window_start = window_start - interval '1 minute'
WHERE staff_id = 'a2050000-0000-4000-8000-000000000002';
SELECT is(public.consume_pickup_rate_limit('a2050000-0000-4000-8000-000000000002', 'confirm') ->> 'allowed',
    'true', 'a new minute resets the counters');
SELECT is((SELECT total_count || '/' || confirm_count FROM private.pickup_rate_limits WHERE staff_id = 'a2050000-0000-4000-8000-000000000002'),
    '1/1', 'and starts counting again');
SELECT is((SELECT count(*) FROM information_schema.columns WHERE table_schema = 'private' AND table_name = 'pickup_rate_limits'),
    4::bigint, 'the limiter stores only staff, window and two counters');
SELECT is((SELECT count(*) FROM private.pickup_rate_limits), 2::bigint, 'one bounded row per staff member');

SELECT * FROM finish();
ROLLBACK;
