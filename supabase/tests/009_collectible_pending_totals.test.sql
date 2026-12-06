-- AID-179. Run only in a disposable synthetic Supabase database with all migrations.
BEGIN;
SELECT no_plan();
INSERT INTO auth.users(id,email) VALUES
('f1790000-0000-4000-8000-000000000001','aid179-coordinator@example.test'),
('f1790000-0000-4000-8000-000000000002','aid179-volunteer@example.test');
INSERT INTO public.users(id,full_name,role) VALUES
('f1790000-0000-4000-8000-000000000001','AID179 Coordinator','coordinator'),
('f1790000-0000-4000-8000-000000000002','AID179 Volunteer','volunteer');
INSERT INTO public.beneficiaries(id,family_name,area,registered_by)
SELECT ('f1791000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'AID179 Synthetic '||n,'Test area','f1790000-0000-4000-8000-000000000001'::uuid FROM generate_series(1,5) n;
CREATE TEMP TABLE aid179_receipt AS SELECT public.create_distribution_round('AID179 Round',DATE '2026-12-10',
(SELECT array_agg(id ORDER BY id) FROM public.beneficiaries WHERE id BETWEEN 'f1791000-0000-4000-8000-000000000001' AND 'f1791000-0000-4000-8000-000000000005'),
'f1790000-0000-4000-8000-000000000001','f1792000-0000-4000-8000-000000000001') AS data;
CREATE TEMP TABLE aid179_assignments AS SELECT * FROM public.round_beneficiaries WHERE round_id=(SELECT (data->'round'->>'id')::uuid FROM aid179_receipt);
CREATE TEMP TABLE aid179_keys AS SELECT * FROM private.request_keys;
INSERT INTO public.duplicate_reviews(id,beneficiary_id,matched_beneficiary_id,status) VALUES
('f1793000-0000-4000-8000-000000000001','f1791000-0000-4000-8000-000000000002','f1791000-0000-4000-8000-000000000001','pending'),
('f1793000-0000-4000-8000-000000000002','f1791000-0000-4000-8000-000000000004','f1791000-0000-4000-8000-000000000001','pending');
SELECT is(private.round_stats((SELECT (data->'round'->>'id')::uuid FROM aid179_receipt)),
'{"assigned":5,"completed":0,"pending":5}'::jsonb,'pending reviews alone do not affect collectible totals');
INSERT INTO public.pickups(round_beneficiary_id,verified_by) SELECT id,'f1790000-0000-4000-8000-000000000002' FROM aid179_assignments WHERE beneficiary_id='f1791000-0000-4000-8000-000000000004';
CREATE TEMP TABLE aid179_pickups AS SELECT * FROM public.pickups;
SELECT public.review_duplicate('f1793000-0000-4000-8000-000000000001','confirmed','f1790000-0000-4000-8000-000000000001');
SELECT public.review_duplicate('f1793000-0000-4000-8000-000000000002','confirmed','f1790000-0000-4000-8000-000000000001');
UPDATE public.beneficiaries SET status='inactive' WHERE id='f1791000-0000-4000-8000-000000000003';
SELECT is(private.round_stats((SELECT (data->'round'->>'id')::uuid FROM aid179_receipt)),
'{"assigned":5,"completed":1,"pending":2}'::jsonb,'confirmed duplicate and inactive non-pickups are excluded; historical pickup stays completed');
SELECT is(public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid179_receipt),ARRAY['f1791000-0000-4000-8000-000000000002']::uuid[],'f1790000-0000-4000-8000-000000000001')->'stats',
'{"assigned":5,"completed":1,"pending":2}'::jsonb,'assignment no-op receipt uses corrected totals');
SELECT results_eq('SELECT * FROM public.round_beneficiaries WHERE round_id=(SELECT (data->''round''->>''id'')::uuid FROM aid179_receipt) ORDER BY id','SELECT * FROM aid179_assignments ORDER BY id','all assignment identities and timestamps are preserved');
SELECT results_eq('SELECT * FROM public.pickups ORDER BY id','SELECT * FROM aid179_pickups ORDER BY id','all pickup history is preserved');
SELECT is(public.create_distribution_round('AID179 Round',DATE '2026-12-10',(SELECT array_agg(beneficiary_id ORDER BY beneficiary_id) FROM aid179_assignments),'f1790000-0000-4000-8000-000000000001','f1792000-0000-4000-8000-000000000001')-'replayed',
(SELECT data-'replayed' FROM aid179_receipt),'same-key retry keeps original receipt even after duplicate confirmation');
SELECT results_eq('SELECT * FROM private.request_keys ORDER BY actor,idempotency_key','SELECT * FROM aid179_keys ORDER BY actor,idempotency_key','stored idempotency receipts are unchanged');
GRANT SELECT ON aid179_receipt TO authenticated;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','f1790000-0000-4000-8000-000000000001',true);
SELECT is(public.distribution_round_stats((SELECT (data->'round'->>'id')::uuid FROM aid179_receipt)),
'{"assigned":5,"completed":1,"pending":2}'::jsonb,'authorized read/report RPC shares backend totals');
SELECT is(public.distribution_assignment_candidates((SELECT (data->'round'->>'id')::uuid FROM aid179_receipt),'{"search":"no match","page":999}'::jsonb)->'stats',
'{"assigned":5,"completed":1,"pending":2}'::jsonb,'filtered empty picker keeps whole-round corrected totals');
SELECT throws_ok($$SELECT public.distribution_round_stats(NULL)$$,'AL400',NULL,'null round rejected');
SELECT throws_ok($$SELECT public.distribution_round_stats('f1799000-0000-4000-8000-000000000099')$$,'AL404',NULL,'unknown round rejected for coordinator');
SELECT set_config('request.jwt.claim.sub','f1790000-0000-4000-8000-000000000002',true);
SELECT throws_ok($$SELECT public.distribution_round_stats((SELECT (data->'round'->>'id')::uuid FROM aid179_receipt))$$,'AL403',NULL,'volunteer cannot read privileged totals');
SELECT set_config('request.jwt.claim.sub','',true);
SELECT throws_ok($$SELECT public.distribution_round_stats(gen_random_uuid())$$,'AL403',NULL,'missing staff session cannot read totals');
RESET ROLE;
SELECT ok(NOT has_function_privilege('anon','public.distribution_round_stats(uuid)','EXECUTE'),'guest cannot execute statistics RPC');
SELECT ok(NOT has_function_privilege('authenticated','private.round_stats(uuid)','EXECUTE'),'private helper stays inaccessible to browser');
-- Restore eligibility: a retained membership becomes pending again without reassigning.
UPDATE public.beneficiaries SET status='active' WHERE id='f1791000-0000-4000-8000-000000000003';
SELECT is(private.round_stats((SELECT (data->'round'->>'id')::uuid FROM aid179_receipt))->>'pending','3','reactivated household returns to pending');
UPDATE public.beneficiaries SET status='inactive' WHERE id IN ('f1791000-0000-4000-8000-000000000001','f1791000-0000-4000-8000-000000000003','f1791000-0000-4000-8000-000000000005');
SELECT is(private.round_stats((SELECT (data->'round'->>'id')::uuid FROM aid179_receipt)),'{"assigned":5,"completed":1,"pending":0}'::jsonb,'pending reaches zero without deleting ineligible historical assignments');
SELECT is(private.round_stats(gen_random_uuid()),'{"assigned":0,"completed":0,"pending":0}'::jsonb,'empty totals are zero');
SELECT * FROM finish();
ROLLBACK;
