-- AID-140 (S3-09.4): independent security QA of the S3-01 distribution writes
-- (20261205000100, 20261206000100, 20261206000200). Complements 006 and 007:
-- direct table changes, invalid state changes, cross-feature eligibility,
-- hostile picker input and role visibility. Synthetic data only.
BEGIN;
SELECT plan(41);

INSERT INTO auth.users (id, email) VALUES
    ('a1400000-0000-4000-8000-000000000001', 'qa140.coordinator@example.org'),
    ('a1400000-0000-4000-8000-000000000002', 'qa140.volunteer@example.org'),
    ('a1400000-0000-4000-8000-000000000003', 'qa140.noprofile@example.org');
INSERT INTO public.users (id, full_name, role) VALUES
    ('a1400000-0000-4000-8000-000000000001', 'QA Coordinator', 'coordinator'),
    ('a1400000-0000-4000-8000-000000000002', 'QA Volunteer', 'volunteer');
INSERT INTO public.beneficiaries (id, family_name, area, status, registered_by) VALUES
    ('b1400000-0000-4000-8000-000000000001', 'QA Haddad',  'Saida', 'active', 'a1400000-0000-4000-8000-000000000002'),
    ('b1400000-0000-4000-8000-000000000002', 'QA Hadad',   'Saida', 'active', 'a1400000-0000-4000-8000-000000000002'),
    ('b1400000-0000-4000-8000-000000000003', 'QA Mansour', 'Tyre',  'active', 'a1400000-0000-4000-8000-000000000002'),
    ('b1400000-0000-4000-8000-000000000004', 'QA Saleh',   'Tyre',  'active', 'a1400000-0000-4000-8000-000000000002');
INSERT INTO public.duplicate_reviews (id, beneficiary_id, matched_beneficiary_id, match_score, match_reasons) VALUES
    ('d1400000-0000-4000-8000-000000000001', 'b1400000-0000-4000-8000-000000000002', 'b1400000-0000-4000-8000-000000000001', 0.6, '{same_name,same_area}');
INSERT INTO public.distribution_rounds (id, name, distribution_date, status, created_by) VALUES
    ('c1400000-0000-4000-8000-000000000001', 'QA planned',   current_date, 'planned',   'a1400000-0000-4000-8000-000000000001'),
    ('c1400000-0000-4000-8000-000000000002', 'QA active',    current_date, 'active',    'a1400000-0000-4000-8000-000000000001'),
    ('c1400000-0000-4000-8000-000000000003', 'QA completed', current_date, 'completed', 'a1400000-0000-4000-8000-000000000001');
INSERT INTO public.round_beneficiaries (id, round_id, beneficiary_id) VALUES
    ('e1400000-0000-4000-8000-000000000001', 'c1400000-0000-4000-8000-000000000002', 'b1400000-0000-4000-8000-000000000003'),
    ('e1400000-0000-4000-8000-000000000002', 'c1400000-0000-4000-8000-000000000001', 'b1400000-0000-4000-8000-000000000004');
INSERT INTO public.pickups (id, round_beneficiary_id, verified_by) VALUES
    ('f1400000-0000-4000-8000-000000000001', 'e1400000-0000-4000-8000-000000000001', 'a1400000-0000-4000-8000-000000000002');
SELECT public.create_distribution_round('QA receipt round', current_date, '{}'::uuid[],
    'a1400000-0000-4000-8000-000000000001', '91400000-0000-4000-8000-000000000001');

-- ================================================= 1. direct changes from the browser
-- Signed in as the coordinator: even the most trusted browser role cannot bypass the protected functions.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"a1400000-0000-4000-8000-000000000001"}', true);
SELECT throws_ok($$UPDATE public.distribution_rounds SET status = 'active' WHERE id = 'c1400000-0000-4000-8000-000000000001'$$,
    '42501', NULL, 'browser cannot change a round status directly');
SELECT throws_ok($$UPDATE public.distribution_rounds SET status = 'planned' WHERE id = 'c1400000-0000-4000-8000-000000000003'$$,
    '42501', NULL, 'browser cannot reopen a completed round');
SELECT throws_ok($$UPDATE public.distribution_rounds SET name = 'Renamed' WHERE id = 'c1400000-0000-4000-8000-000000000001'$$,
    '42501', NULL, 'browser cannot rename a round');
SELECT throws_ok($$DELETE FROM public.distribution_rounds WHERE id = 'c1400000-0000-4000-8000-000000000001'$$,
    '42501', NULL, 'browser cannot delete a round');
SELECT throws_ok($$UPDATE public.round_beneficiaries SET round_id = 'c1400000-0000-4000-8000-000000000001' WHERE id = 'e1400000-0000-4000-8000-000000000001'$$,
    '42501', NULL, 'browser cannot move an assignment to another round');
SELECT throws_ok($$DELETE FROM public.round_beneficiaries WHERE id = 'e1400000-0000-4000-8000-000000000002'$$,
    '42501', NULL, 'browser cannot remove an assignment');
SELECT throws_ok($$INSERT INTO public.pickups (round_beneficiary_id, verified_by) VALUES ('e1400000-0000-4000-8000-000000000002', 'a1400000-0000-4000-8000-000000000001')$$,
    '42501', NULL, 'browser cannot record a pickup');
SELECT throws_ok($$UPDATE public.pickups SET picked_up_at = now() - interval '1 day' WHERE id = 'f1400000-0000-4000-8000-000000000001'$$,
    '42501', NULL, 'browser cannot rewrite a pickup time');
SELECT throws_ok($$DELETE FROM public.pickups WHERE id = 'f1400000-0000-4000-8000-000000000001'$$,
    '42501', NULL, 'browser cannot delete pickup history');
SELECT throws_ok($$INSERT INTO public.round_items (round_id, item_name, quantity_per_family) VALUES ('c1400000-0000-4000-8000-000000000001', 'Blanket', 1)$$,
    '42501', NULL, 'browser cannot add round items');
SELECT throws_ok($$UPDATE private.request_keys SET response = '{}'$$,
    '42501', NULL, 'browser cannot tamper with idempotency receipts');
RESET ROLE;

-- ================================================= 2. who can see what
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT count(*) FROM public.distribution_rounds$$, '42501', NULL, 'guest cannot read rounds at all');
SELECT throws_ok($$SELECT count(*) FROM public.round_beneficiaries$$, '42501', NULL, 'guest cannot read assignments at all');
SELECT throws_ok($$SELECT public.distribution_assignment_candidates('c1400000-0000-4000-8000-000000000001', '{}')$$,
    '42501', NULL, 'guest cannot call the picker');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"a1400000-0000-4000-8000-000000000003"}', true);
SELECT is((SELECT count(*) FROM public.distribution_rounds), 0::bigint, 'signed-in account without a staff profile sees no rounds');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"a1400000-0000-4000-8000-000000000002"}', true);
SELECT is((SELECT count(*) FROM public.distribution_rounds WHERE name LIKE 'QA %' AND status <> 'active'), 0::bigint,
    'volunteer sees no planned or completed rounds');
SELECT is((SELECT count(*) FROM public.distribution_rounds WHERE id = 'c1400000-0000-4000-8000-000000000002'), 1::bigint,
    'volunteer sees the active round');
SELECT is((SELECT count(*) FROM public.round_beneficiaries WHERE id = 'e1400000-0000-4000-8000-000000000002'), 0::bigint,
    'volunteer sees no assignments of a planned round');
SELECT is((SELECT count(*) FROM public.pickups), 0::bigint, 'volunteer cannot read raw pickups');
SELECT throws_ok($$SELECT * FROM private.request_keys$$, '42501', NULL, 'volunteer cannot read idempotency receipts');
SELECT throws_ok($$SELECT public.distribution_assignment_candidates('c1400000-0000-4000-8000-000000000002', '{}')$$,
    'AL403', NULL, 'volunteer cannot use the assignment picker');
RESET ROLE;

-- ================================================= 3. picker: hostile input, no leaks
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"a1400000-0000-4000-8000-000000000001"}', true);
SELECT is((public.distribution_assignment_candidates('c1400000-0000-4000-8000-000000000001', '{"search":"%"}') ->> 'total')::int,
    0, 'search "%" is literal, not a wildcard');
SELECT is((public.distribution_assignment_candidates('c1400000-0000-4000-8000-000000000001', '{"search":".*"}') ->> 'total')::int,
    0, 'search ".*" is literal, not a regex');
SELECT lives_ok($$SELECT public.distribution_assignment_candidates('c1400000-0000-4000-8000-000000000001', '{"search":"x'' OR 1=1; DROP TABLE public.pickups; --"}')$$,
    'search with quotes and SQL is treated as plain text');
SELECT is((SELECT count(*) FROM public.pickups), 1::bigint, 'and pickups still exist');
SELECT throws_ok($$SELECT public.distribution_assignment_candidates('c1400000-0000-4000-8000-000000000001', '{"pageSize":1000000}')$$,
    'AL400', NULL, 'oversized page size refused');
SELECT throws_ok($$SELECT public.distribution_assignment_candidates('c1400000-0000-4000-8000-000000000001', '{"sort":"family_name; DROP TABLE x"}')$$,
    'AL400', NULL, 'unknown sort value refused');
SELECT is((SELECT count(*) FROM jsonb_array_elements(public.distribution_assignment_candidates('c1400000-0000-4000-8000-000000000001', '{}') -> 'items') i
           WHERE i ? 'phone' OR i ? 'qr_token' OR i ? 'registered_by'), 0::bigint, 'picker items expose no phone, QR token or registrar');
SELECT is((public.distribution_assignment_candidates('c1400000-0000-4000-8000-000000000003', '{}') ->> 'eligibleTotal')::int,
    0, 'nothing is eligible for a completed round');
RESET ROLE;

-- ================================================= 4. eligibility across features
-- A pending duplicate review never blocks assignment.
SELECT is((public.assign_round_households('c1400000-0000-4000-8000-000000000001',
              ARRAY['b1400000-0000-4000-8000-000000000002']::uuid[], 'a1400000-0000-4000-8000-000000000001') ->> 'added_count')::int,
    1, 'household with a pending review can be assigned');
-- Confirm it as a duplicate through the real review function, then try again elsewhere.
SELECT is(public.review_duplicate('d1400000-0000-4000-8000-000000000001', 'confirmed', 'a1400000-0000-4000-8000-000000000001') ->> 'beneficiary_status',
    'duplicate', 'review_duplicate confirms the household as duplicate');
SELECT throws_ok($$SELECT public.assign_round_households('c1400000-0000-4000-8000-000000000002', ARRAY['b1400000-0000-4000-8000-000000000002']::uuid[], 'a1400000-0000-4000-8000-000000000001')$$,
    'AL409', NULL, 'a confirmed duplicate cannot be assigned to another round');
SELECT is((SELECT count(*) FROM public.round_beneficiaries WHERE beneficiary_id = 'b1400000-0000-4000-8000-000000000002'), 1::bigint,
    'its earlier assignment is kept (no history lost)');
SELECT is((public.assign_round_households('c1400000-0000-4000-8000-000000000001',
              ARRAY['b1400000-0000-4000-8000-000000000002']::uuid[], 'a1400000-0000-4000-8000-000000000001') ->> 'already_assigned_count')::int,
    1, 're-assigning it to its own round is a harmless no-op');
SELECT throws_ok($$SELECT public.create_distribution_round('QA with duplicate', current_date, ARRAY['b1400000-0000-4000-8000-000000000001','b1400000-0000-4000-8000-000000000002']::uuid[], 'a1400000-0000-4000-8000-000000000001', '91400000-0000-4000-8000-000000000002')$$,
    'AL409', NULL, 'creating a round with a confirmed duplicate is rejected as a whole');
SELECT is((SELECT count(*) FROM public.distribution_rounds WHERE name = 'QA with duplicate'), 0::bigint, 'and leaves no round behind');

-- ================================================= 5. invalid state changes via the functions
SELECT throws_ok($$SELECT public.assign_round_households('c1400000-0000-4000-8000-000000000003', ARRAY['b1400000-0000-4000-8000-000000000001']::uuid[], 'a1400000-0000-4000-8000-000000000001')$$,
    'AL409', NULL, 'completed round cannot gain households');
SELECT is((SELECT count(*) FROM public.round_beneficiaries WHERE round_id = 'c1400000-0000-4000-8000-000000000003'), 0::bigint,
    'and none were added');
SELECT is((SELECT status FROM public.distribution_rounds WHERE id = 'c1400000-0000-4000-8000-000000000003'), 'completed',
    'assignment attempts never change a round status');
SELECT throws_ok($$SELECT public.create_distribution_round('QA other actor', current_date, '{}'::uuid[], 'a1400000-0000-4000-8000-000000000002', '91400000-0000-4000-8000-000000000001')$$,
    'AL403', NULL, 'a volunteer cannot replay a coordinator receipt by reusing its key');
SELECT is((SELECT id FROM public.pickups), 'f1400000-0000-4000-8000-000000000001'::uuid, 'pickup history untouched by every test above');

SELECT * FROM finish();
ROLLBACK;
