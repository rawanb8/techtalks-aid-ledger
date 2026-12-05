-- Reference tests for docs/distribution-write-security.md. Move to supabase/tests/ together with the migration.
BEGIN;
SELECT plan(25);

INSERT INTO auth.users (id, email) VALUES
    ('11111111-1111-1111-1111-111111111111', 'coordinator@example.org'),
    ('22222222-2222-2222-2222-222222222222', 'volunteer@example.org');
INSERT INTO public.users (id, full_name, role) VALUES
    ('11111111-1111-1111-1111-111111111111', 'Test Coordinator', 'coordinator'),
    ('22222222-2222-2222-2222-222222222222', 'Test Volunteer', 'volunteer');
INSERT INTO public.beneficiaries (id, family_name, area, status, registered_by) VALUES
    ('b0000000-0000-0000-0000-000000000001', 'Test One',   'Saida', 'active',    '22222222-2222-2222-2222-222222222222'),
    ('b0000000-0000-0000-0000-000000000002', 'Test Two',   'Saida', 'active',    '22222222-2222-2222-2222-222222222222'),
    ('b0000000-0000-0000-0000-000000000003', 'Test Three', 'Tyre',  'active',    '22222222-2222-2222-2222-222222222222'),
    ('b0000000-0000-0000-0000-000000000004', 'Test Four',  'Tyre',  'inactive',  '22222222-2222-2222-2222-222222222222'),
    ('b0000000-0000-0000-0000-000000000005', 'Test Five',  'Tyre',  'duplicate', '22222222-2222-2222-2222-222222222222');

-- ------------------------------------------------------------ access
SELECT throws_ok($$SELECT public.create_distribution_round('Winter kits', current_date, NULL, '22222222-2222-2222-2222-222222222222', gen_random_uuid())$$,
    'AL403', NULL, 'volunteers cannot create rounds');
SELECT throws_ok($$SELECT public.assign_round_households(gen_random_uuid(), ARRAY['b0000000-0000-0000-0000-000000000001']::uuid[], '22222222-2222-2222-2222-222222222222')$$,
    'AL403', NULL, 'volunteers cannot assign households');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT public.create_distribution_round('Winter kits', current_date, NULL, '11111111-1111-1111-1111-111111111111', gen_random_uuid())$$,
    '42501', NULL, 'the browser role cannot call the create function directly');
SELECT throws_ok($$INSERT INTO public.distribution_rounds (name, distribution_date, created_by) VALUES ('x', current_date, '11111111-1111-1111-1111-111111111111')$$,
    '42501', NULL, 'the browser role still cannot insert rounds directly');
SELECT throws_ok($$INSERT INTO public.round_beneficiaries (round_id, beneficiary_id) VALUES (gen_random_uuid(), gen_random_uuid())$$,
    '42501', NULL, 'the browser role still cannot insert assignments directly');
SELECT throws_ok($$SELECT * FROM private.request_keys$$, '42501', NULL, 'the browser role cannot read idempotency records');
RESET ROLE;

-- ------------------------------------------------------------ validation
SELECT throws_ok($$SELECT public.create_distribution_round('  x  ', current_date, NULL, '11111111-1111-1111-1111-111111111111', gen_random_uuid())$$,
    'AL400', NULL, 'round name needs 2 non-space characters');
SELECT throws_ok($$SELECT public.create_distribution_round('Winter kits', NULL, NULL, '11111111-1111-1111-1111-111111111111', gen_random_uuid())$$,
    'AL400', NULL, 'distribution date is required');
SELECT throws_ok($$SELECT public.create_distribution_round('Winter kits', current_date, NULL, '11111111-1111-1111-1111-111111111111', NULL)$$,
    'AL400', NULL, 'an idempotency key is required');
SELECT throws_ok($$SELECT public.create_distribution_round('Winter kits', current_date, (SELECT array_agg(gen_random_uuid()) FROM generate_series(1, 1001)), '11111111-1111-1111-1111-111111111111', gen_random_uuid())$$,
    'AL400', NULL, 'batches over 1000 households are refused');

-- ------------------------------------------------------------ create
SELECT is(public.create_distribution_round('Empty round', current_date + 7, NULL, '11111111-1111-1111-1111-111111111111', 'eeeeeeee-0000-0000-0000-000000000001') -> 'stats',
    '{"assigned": 0, "completed": 0, "pending": 0}'::jsonb, 'a round without households starts at zero');
SELECT is((public.create_distribution_round('Winter kits', current_date + 7,
              ARRAY['b0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000002']::uuid[],
              '11111111-1111-1111-1111-111111111111', 'eeeeeeee-0000-0000-0000-000000000002') ->> 'added_count')::int,
    2, 'creating with households assigns each household once');
SELECT is((SELECT status::text || '/' || created_by::text FROM public.distribution_rounds WHERE name = 'Winter kits'),
    'planned/11111111-1111-1111-1111-111111111111', 'new rounds are planned and record the verified creator');

SELECT throws_ok($$SELECT public.create_distribution_round('Bad batch', current_date, ARRAY['b0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000005']::uuid[], '11111111-1111-1111-1111-111111111111', gen_random_uuid())$$,
    'AL409', NULL, 'one ineligible household rejects the whole creation');
SELECT is((SELECT count(*) FROM public.distribution_rounds WHERE name = 'Bad batch'), 0::bigint, 'and no round was created');

-- ------------------------------------------------------------ idempotency
SELECT is((SELECT count(*) FROM public.distribution_rounds WHERE name = 'Winter kits'), 1::bigint, 'one Winter kits round before the retry');
SELECT is(public.create_distribution_round('Winter kits', current_date + 7,
              ARRAY['b0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001']::uuid[],
              '11111111-1111-1111-1111-111111111111', 'eeeeeeee-0000-0000-0000-000000000002') ->> 'replayed',
    'true', 'retrying with the same key and input replays the stored result');
SELECT is((SELECT count(*) FROM public.distribution_rounds WHERE name = 'Winter kits'), 1::bigint, 'and creates no second round');
SELECT throws_ok($$SELECT public.create_distribution_round('Spring kits', current_date + 7, NULL, '11111111-1111-1111-1111-111111111111', 'eeeeeeee-0000-0000-0000-000000000002')$$,
    'AL409', NULL, 'the same key with different input is refused');

-- ------------------------------------------------------------ assign
SELECT is(public.assign_round_households((SELECT id FROM public.distribution_rounds WHERE name = 'Winter kits'),
              ARRAY['b0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000003']::uuid[], '11111111-1111-1111-1111-111111111111')
          - 'round' - 'assignments',
    '{"added_count": 1, "already_assigned_count": 1, "stats": {"assigned": 3, "completed": 0, "pending": 3}}'::jsonb,
    'assigning reports new and already-assigned households, with fresh totals');
SELECT throws_ok($$SELECT public.assign_round_households((SELECT id FROM public.distribution_rounds WHERE name = 'Winter kits'), ARRAY['b0000000-0000-0000-0000-000000000004']::uuid[], '11111111-1111-1111-1111-111111111111')$$,
    'AL409', NULL, 'inactive households cannot be assigned');
SELECT throws_ok($$SELECT public.assign_round_households((SELECT id FROM public.distribution_rounds WHERE name = 'Winter kits'), ARRAY['b0000000-0000-0000-0000-0000000000ff']::uuid[], '11111111-1111-1111-1111-111111111111')$$,
    'AL409', NULL, 'unknown households are rejected, not ignored');
SELECT throws_ok($$SELECT public.assign_round_households(gen_random_uuid(), ARRAY['b0000000-0000-0000-0000-000000000001']::uuid[], '11111111-1111-1111-1111-111111111111')$$,
    'AL404', NULL, 'unknown rounds return not found');
UPDATE public.distribution_rounds SET status = 'completed' WHERE name = 'Empty round';
SELECT throws_ok($$SELECT public.assign_round_households((SELECT id FROM public.distribution_rounds WHERE name = 'Empty round'), ARRAY['b0000000-0000-0000-0000-000000000001']::uuid[], '11111111-1111-1111-1111-111111111111')$$,
    'AL409', NULL, 'completed rounds accept no households');

-- Pickup history is kept when a household later becomes ineligible.
INSERT INTO public.pickups (round_beneficiary_id, verified_by)
SELECT id, '22222222-2222-2222-2222-222222222222' FROM public.round_beneficiaries WHERE beneficiary_id = 'b0000000-0000-0000-0000-000000000001'
  AND round_id = (SELECT id FROM public.distribution_rounds WHERE name = 'Winter kits');
UPDATE public.beneficiaries SET status = 'inactive' WHERE id = 'b0000000-0000-0000-0000-000000000001';
SELECT is(public.assign_round_households((SELECT id FROM public.distribution_rounds WHERE name = 'Winter kits'), ARRAY['b0000000-0000-0000-0000-000000000003']::uuid[], '11111111-1111-1111-1111-111111111111') -> 'stats',
    '{"assigned": 3, "completed": 1, "pending": 2}'::jsonb, 'totals keep the completed pickup of a household that became inactive');

SELECT * FROM finish();
ROLLBACK;
