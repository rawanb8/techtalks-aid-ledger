-- AID-228 / AID-259 (S5, AUD-010): durable per-staff mutation quotas.
-- Synthetic staff only. Everything rolls back.
BEGIN;
SELECT plan(26);

INSERT INTO auth.users (id, email) VALUES
    ('a2590000-0000-4000-8000-000000000001', 'rl259.coordinator@example.org'),
    ('a2590000-0000-4000-8000-000000000002', 'rl259.volunteer@example.org'),
    ('a2590000-0000-4000-8000-000000000003', 'rl259.noprofile@example.org');
INSERT INTO public.users (id, full_name, role) VALUES
    ('a2590000-0000-4000-8000-000000000001', 'RL259 Coordinator', 'coordinator'),
    ('a2590000-0000-4000-8000-000000000002', 'RL259 Volunteer', 'volunteer');

-- ============================================================ 1. who can call it
SELECT ok(has_function_privilege('service_role', 'public.consume_mutation_rate_limit(uuid,text)', 'EXECUTE'),
    'the Edge Functions (service role) can use the limiter');
SELECT ok(NOT has_function_privilege('authenticated', 'public.consume_mutation_rate_limit(uuid,text)', 'EXECUTE')
      AND NOT has_function_privilege('anon', 'public.consume_mutation_rate_limit(uuid,text)', 'EXECUTE'),
    'browser and guest cannot use the limiter');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"a2590000-0000-4000-8000-000000000001"}', true);
SELECT throws_ok($$SELECT public.consume_mutation_rate_limit('a2590000-0000-4000-8000-000000000001', 'register')$$,
    '42501', NULL, 'a signed-in browser call is refused (cannot spend or reset quotas)');
SELECT throws_ok($$SELECT count(*) FROM private.mutation_rate_limits$$,
    '42501', NULL, 'the browser cannot read the counters');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT public.consume_mutation_rate_limit('a2590000-0000-4000-8000-000000000001', 'register')$$,
    '42501', NULL, 'a guest call is refused');
RESET ROLE;

-- ============================================================ 2. input checks
SELECT throws_ok($$SELECT public.consume_mutation_rate_limit('a2590000-0000-4000-8000-000000000001', 'delete_everything')$$,
    'AL400', NULL, 'unknown operation refused');
SELECT throws_ok($$SELECT public.consume_mutation_rate_limit(NULL, 'register')$$,
    'AL400', NULL, 'missing actor refused');
SELECT throws_ok($$SELECT public.consume_mutation_rate_limit('a2590000-0000-4000-8000-000000000003', 'register')$$,
    'AL403', NULL, 'account without a staff profile refused');
SELECT is((SELECT count(*) FROM private.mutation_rate_limits), 0::bigint, 'refused inputs create no counters');

-- ============================================================ 3. limits per operation
SELECT is((SELECT count(*) FILTER (WHERE (public.consume_mutation_rate_limit('a2590000-0000-4000-8000-000000000002', 'register') ->> 'allowed')::boolean)
           FROM generate_series(1, 21)), 20::bigint, 'register: 20 per minute');
SELECT is((SELECT count(*) FILTER (WHERE (public.consume_mutation_rate_limit('a2590000-0000-4000-8000-000000000001', 'review_duplicate') ->> 'allowed')::boolean)
           FROM generate_series(1, 61)), 60::bigint, 'review_duplicate: 60 per minute');
SELECT is((SELECT count(*) FILTER (WHERE (public.consume_mutation_rate_limit('a2590000-0000-4000-8000-000000000001', 'change_status') ->> 'allowed')::boolean)
           FROM generate_series(1, 31)), 30::bigint, 'change_status: 30 per minute');
SELECT is((SELECT count(*) FILTER (WHERE (public.consume_mutation_rate_limit('a2590000-0000-4000-8000-000000000001', 'create_round') ->> 'allowed')::boolean)
           FROM generate_series(1, 11)), 10::bigint, 'create_round: 10 per minute');
SELECT is((SELECT count(*) FILTER (WHERE (public.consume_mutation_rate_limit('a2590000-0000-4000-8000-000000000001', 'assign_round') ->> 'allowed')::boolean)
           FROM generate_series(1, 31)), 30::bigint, 'assign_round: 30 per minute');
SELECT is((SELECT count(*) FILTER (WHERE (public.consume_mutation_rate_limit('a2590000-0000-4000-8000-000000000001', 'manage_round') ->> 'allowed')::boolean)
           FROM generate_series(1, 31)), 30::bigint, 'manage_round: 30 per minute');

-- ============================================================ 4. refusal details
SELECT ok((public.consume_mutation_rate_limit('a2590000-0000-4000-8000-000000000002', 'register') ->> 'retry_after')::int BETWEEN 1 AND 60,
    'a refused call says how many seconds to wait (1 to 60)');
SELECT is(public.consume_mutation_rate_limit('a2590000-0000-4000-8000-000000000002', 'register') ->> 'allowed',
    'false', 'still refused within the same minute');
SELECT is((SELECT request_count FROM private.mutation_rate_limits
           WHERE staff_id = 'a2590000-0000-4000-8000-000000000002' AND operation = 'register'),
    20, 'refused calls are not counted');

-- ============================================================ 5. independence
SELECT is(public.consume_mutation_rate_limit('a2590000-0000-4000-8000-000000000002', 'review_duplicate') ->> 'allowed',
    'true', 'quotas are per operation (register exhausted, review still allowed)');
INSERT INTO auth.users (id, email) VALUES ('a2590000-0000-4000-8000-000000000004', 'rl259.volunteer2@example.org');
INSERT INTO public.users (id, full_name, role) VALUES ('a2590000-0000-4000-8000-000000000004', 'RL259 Volunteer 2', 'volunteer');
SELECT is(public.consume_mutation_rate_limit('a2590000-0000-4000-8000-000000000004', 'register') ->> 'allowed',
    'true', 'quotas are per staff member');
SELECT is((SELECT count(*) FROM private.pickup_rate_limits), 0::bigint,
    'the QR pickup limiter is untouched');

-- ============================================================ 6. new minute
UPDATE private.mutation_rate_limits SET window_start = window_start - interval '1 minute'
WHERE staff_id = 'a2590000-0000-4000-8000-000000000002' AND operation = 'register';
SELECT is(public.consume_mutation_rate_limit('a2590000-0000-4000-8000-000000000002', 'register') ->> 'allowed',
    'true', 'a new minute resets the quota');
SELECT is((SELECT request_count FROM private.mutation_rate_limits
           WHERE staff_id = 'a2590000-0000-4000-8000-000000000002' AND operation = 'register'),
    1, 'and counting starts again');

-- ============================================================ 7. no personal data
SELECT is((SELECT array_agg(column_name::text ORDER BY ordinal_position) FROM information_schema.columns
           WHERE table_schema = 'private' AND table_name = 'mutation_rate_limits'),
    ARRAY['staff_id', 'operation', 'window_start', 'request_count'],
    'counters store only staff, operation, window and a count');
SELECT is((SELECT count(*) FROM private.mutation_rate_limits), 8::bigint,
    'one bounded row per staff member and operation');
SELECT ok((SELECT prosecdef AND proconfig @> ARRAY['search_path=""'] FROM pg_catalog.pg_proc
           WHERE oid = 'public.consume_mutation_rate_limit(uuid,text)'::regprocedure),
    'limiter is SECURITY DEFINER with an empty search path');

SELECT * FROM finish();
ROLLBACK;
