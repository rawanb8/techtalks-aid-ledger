-- AID-127 revised reference suite: 63 pgTAP checks. NOT RUN in this review.
-- Install reviewed replacement reference in disposable database only; never run on production.
-- Direct status updates and pickup inserts below are test fixture setup, not application routes.
BEGIN;
SELECT plan(63);

INSERT INTO auth.users(id,email) VALUES ('f1270000-0000-4000-8000-000000000001','aid127-coordinator@example.org'),('f1270000-0000-4000-8000-000000000002','aid127-volunteer@example.org'),('f1270000-0000-4000-8000-000000000003','aid127-noprofile@example.org');
INSERT INTO public.users(id,full_name,role) VALUES ('f1270000-0000-4000-8000-000000000001','AID127 Coordinator','coordinator'),('f1270000-0000-4000-8000-000000000002','AID127 Volunteer','volunteer');
INSERT INTO public.beneficiaries(id,family_name,area,status,registered_by) VALUES
('f1271000-0000-4000-8000-000000000001','AID127 Test Family 1','Saida','active','f1270000-0000-4000-8000-000000000002'),
('f1271000-0000-4000-8000-000000000002','AID127 Test Family 2','Saida','active','f1270000-0000-4000-8000-000000000002'),
('f1271000-0000-4000-8000-000000000003','AID127 Test Family 3','Saida','active','f1270000-0000-4000-8000-000000000002'),
('f1271000-0000-4000-8000-000000000004','AID127 Test Family 4','Saida','active','f1270000-0000-4000-8000-000000000002'),
('f1271000-0000-4000-8000-000000000005','AID127 Test Family 5','Saida','active','f1270000-0000-4000-8000-000000000002'),
('f1271000-0000-4000-8000-000000000006','AID127 Test Family 6','Saida','active','f1270000-0000-4000-8000-000000000002'),
('f1271000-0000-4000-8000-000000000007','AID127 Test Family 7','Saida','active','f1270000-0000-4000-8000-000000000002'),
('f1271000-0000-4000-8000-000000000008','AID127 Test Family 8','Saida','active','f1270000-0000-4000-8000-000000000002'),
('f1271000-0000-4000-8000-000000000009','AID127 Test Family 9','Saida','active','f1270000-0000-4000-8000-000000000002'),
('f1271000-0000-4000-8000-000000000010','AID127 Test Family 10','Saida','active','f1270000-0000-4000-8000-000000000002'),
('f1271000-0000-4000-8000-000000000011','AID127 Test Family 11','Saida','active','f1270000-0000-4000-8000-000000000002'),
('f1271000-0000-4000-8000-000000000012','AID127 Test Family 12','Saida','active','f1270000-0000-4000-8000-000000000002'),
('f1271000-0000-4000-8000-000000000013','AID127 Test Family 13','Saida','inactive','f1270000-0000-4000-8000-000000000002'),
('f1271000-0000-4000-8000-000000000014','AID127 Test Family 14','Saida','duplicate','f1270000-0000-4000-8000-000000000002');
CREATE TEMP TABLE aid127_receipts(label text PRIMARY KEY,data jsonb NOT NULL) ON COMMIT DROP;
SELECT throws_ok($test$SELECT public.create_distribution_round('AID127 Denied',DATE '2026-12-10','{}'::uuid[],'f1270000-0000-4000-8000-000000000002','f1272000-0000-4000-8000-000000000001')$test$, 'AL403', NULL, 'volunteer cannot create');
SELECT throws_ok($test$SELECT public.create_distribution_round('AID127 Denied',DATE '2026-12-10','{}'::uuid[],'f1270000-0000-4000-8000-000000000003','f1272000-0000-4000-8000-000000000001')$test$, 'AL403', NULL, 'no profile cannot create');
SELECT throws_ok($test$SELECT public.assign_round_households(gen_random_uuid(),ARRAY['f1271000-0000-4000-8000-000000000001']::uuid[],'f1270000-0000-4000-8000-000000000002')$test$, 'AL403', NULL, 'volunteer cannot assign');
SELECT throws_ok($test$SELECT public.remove_round_households(gen_random_uuid(),ARRAY['f1271000-0000-4000-8000-000000000001']::uuid[],'f1270000-0000-4000-8000-000000000002')$test$, 'AL403', NULL, 'volunteer cannot remove');
SELECT ok(NOT has_function_privilege('authenticated','public.create_distribution_round(text,date,uuid[],uuid,uuid)','EXECUTE'), 'browser cannot execute public.create_distribution_round');
SELECT ok(NOT has_function_privilege('anon','public.create_distribution_round(text,date,uuid[],uuid,uuid)','EXECUTE'), 'guest cannot execute public.create_distribution_round');
SELECT ok(has_function_privilege('service_role','public.create_distribution_round(text,date,uuid[],uuid,uuid)','EXECUTE'), 'service role can execute public.create_distribution_round');
SELECT ok(NOT has_function_privilege('authenticated','public.assign_round_households(uuid,uuid[],uuid)','EXECUTE'), 'browser cannot execute public.assign_round_households');
SELECT ok(NOT has_function_privilege('anon','public.assign_round_households(uuid,uuid[],uuid)','EXECUTE'), 'guest cannot execute public.assign_round_households');
SELECT ok(has_function_privilege('service_role','public.assign_round_households(uuid,uuid[],uuid)','EXECUTE'), 'service role can execute public.assign_round_households');
SELECT ok(NOT has_function_privilege('authenticated','public.remove_round_households(uuid,uuid[],uuid)','EXECUTE'), 'browser cannot execute public.remove_round_households');
SELECT ok(NOT has_function_privilege('anon','public.remove_round_households(uuid,uuid[],uuid)','EXECUTE'), 'guest cannot execute public.remove_round_households');
SELECT ok(has_function_privilege('service_role','public.remove_round_households(uuid,uuid[],uuid)','EXECUTE'), 'service role can execute public.remove_round_households');
SET LOCAL ROLE authenticated;
SELECT throws_ok($test$INSERT INTO public.distribution_rounds(name,distribution_date,created_by) VALUES ('AID127 denied',current_date,'f1270000-0000-4000-8000-000000000001')$test$,'42501',NULL,'browser cannot insert rounds');
SELECT throws_ok($test$INSERT INTO public.round_beneficiaries(round_id,beneficiary_id) VALUES (gen_random_uuid(),'f1271000-0000-4000-8000-000000000001')$test$,'42501',NULL,'browser cannot insert assignments');
SELECT throws_ok($test$SELECT * FROM private.request_keys$test$,'42501',NULL,'browser cannot read receipts');
RESET ROLE;
SELECT throws_ok($test$SELECT public.create_distribution_round(' x ',DATE '2026-12-10','{}'::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000002')$test$, 'AL400', NULL, 'name needs two non-space characters');
SELECT throws_ok($test$SELECT public.create_distribution_round(repeat('a ',100),current_date,'{}'::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000002')$test$, 'AL400', NULL, 'normalized name cannot exceed varchar 150');
SELECT throws_ok($test$SELECT public.create_distribution_round(E'Bad\nName',current_date,'{}'::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000002')$test$, 'AL400', NULL, 'raw control character rejected');
SELECT throws_ok($test$SELECT public.create_distribution_round('AID127 Bad Date',NULL,'{}'::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000002')$test$, 'AL400', NULL, 'date required');
SELECT throws_ok($test$SELECT public.create_distribution_round('AID127 Infinite Date','infinity'::date,'{}'::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000002')$test$, 'AL400', NULL, 'infinite date rejected');
SELECT throws_ok($test$SELECT public.create_distribution_round('AID127 Missing Key',current_date,'{}'::uuid[],'f1270000-0000-4000-8000-000000000001',NULL)$test$, 'AL400', NULL, 'key required');
SELECT throws_ok($test$SELECT public.create_distribution_round('AID127 Null Array',DATE '2026-12-10',NULL,'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000002')$test$, 'AL400', NULL, 'explicit null array rejected');
SELECT throws_ok($test$SELECT public.create_distribution_round('AID127 Null ID',DATE '2026-12-10',ARRAY['f1271000-0000-4000-8000-000000000001'::uuid,NULL::uuid],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000002')$test$, 'AL400', NULL, 'null member rejected');
SELECT throws_ok($test$SELECT public.create_distribution_round('AID127 Huge Batch',DATE '2026-12-10',array_fill('f1271000-0000-4000-8000-000000000001'::uuid,ARRAY[1001]),'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000002')$test$, 'AL400', NULL, 'raw input cap before deduplication');
SELECT throws_ok($test$SELECT public.create_distribution_round('AID127 Nested IDs',DATE '2026-12-10',ARRAY[['f1271000-0000-4000-8000-000000000001'::uuid,'f1271000-0000-4000-8000-000000000002'::uuid]],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000002')$test$, 'AL400', NULL, 'nested array rejected');
INSERT INTO aid127_receipts(label,data) SELECT 'empty',public.create_distribution_round('AID127 Empty',current_date-1,'{}'::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000003');
SELECT is((SELECT data FROM aid127_receipts WHERE label='empty')->'stats', '{"assigned":0,"completed":0,"pending":0}'::jsonb, 'empty past-date round accepted with zero counts');
INSERT INTO aid127_receipts(label,data) SELECT 'main',public.create_distribution_round('  AID127   Winter  ',DATE '2026-12-10',ARRAY['f1271000-0000-4000-8000-000000000001','f1271000-0000-4000-8000-000000000002','f1271000-0000-4000-8000-000000000002']::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000004');
SELECT is(((SELECT data FROM aid127_receipts WHERE label='main')->>'added_count')::int, 2, 'create deduplicates valid IDs');
SELECT is((SELECT data FROM aid127_receipts WHERE label='main')->'round'->>'name', 'AID127 Winter', 'name normalized');
SELECT is((SELECT data FROM aid127_receipts WHERE label='main')->'round'->>'status', 'planned', 'round starts planned');
SELECT is((SELECT created_by FROM public.distribution_rounds WHERE id=(SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main')), 'f1270000-0000-4000-8000-000000000001'::uuid, 'creator is verified actor');
SELECT is((SELECT data FROM aid127_receipts WHERE label='main')->'assignments'->0->>'round_id', (SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main')::text, 'assignment receipt has round ID');
SELECT is(((SELECT data FROM aid127_receipts WHERE label='main')->>'rejected_count')::int, 0, 'success contains rejected_count zero');
SELECT throws_ok($test$SELECT public.create_distribution_round('AID127 Bad Batch',DATE '2026-12-10',ARRAY['f1271000-0000-4000-8000-000000000003','f1271000-0000-4000-8000-000000000014']::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000005')$test$, 'AL409', NULL, 'ineligible member rejects entire create');
SELECT is((SELECT count(*) FROM public.distribution_rounds WHERE name='AID127 Bad Batch'), 0::bigint, 'no orphan round after rejected batch');
SELECT is((SELECT count(*) FROM private.request_keys WHERE actor='f1270000-0000-4000-8000-000000000001' AND idempotency_key='f1272000-0000-4000-8000-000000000005'), 0::bigint, 'failed create rolls back key claim');
INSERT INTO aid127_receipts(label,data) SELECT 'recovered',public.create_distribution_round('AID127 Recovered',DATE '2026-12-10',ARRAY['f1271000-0000-4000-8000-000000000003']::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000005');
SELECT is(((SELECT data FROM aid127_receipts WHERE label='recovered')->>'added_count')::int, 1, 'corrected request can use rolled back key');
INSERT INTO aid127_receipts(label,data) SELECT 'replay',public.create_distribution_round('AID127 Winter',DATE '2026-12-10',ARRAY['f1271000-0000-4000-8000-000000000002','f1271000-0000-4000-8000-000000000001']::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000004');
SELECT is((SELECT data FROM aid127_receipts WHERE label='replay')->>'replayed', 'true', 'canonical same-key replay');
SELECT is((SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='replay'), (SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main'), 'replay returns same round');
SELECT is((SELECT count(*) FROM public.distribution_rounds WHERE name='AID127 Winter'), 1::bigint, 'one round after retry');
SELECT throws_ok($test$SELECT public.create_distribution_round('AID127 Other',DATE '2026-12-10','{}'::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000004')$test$, 'AL409', NULL, 'same key different payload refused');
SELECT throws_ok($test$SELECT public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main'),'{}'::uuid[],'f1270000-0000-4000-8000-000000000001')$test$, 'AL400', NULL, 'empty assignment request rejected');
SELECT throws_ok($test$SELECT public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main'),ARRAY['f1271000-0000-4000-8000-000000000004','f1271000-0000-4000-8000-000000000013']::uuid[],'f1270000-0000-4000-8000-000000000001')$test$, 'AL409', NULL, 'mixed eligible and inactive batch rejected');
SELECT is((SELECT count(*) FROM public.round_beneficiaries WHERE round_id=(SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main')), 2::bigint, 'mixed failed assignment commits no rows');
SELECT throws_ok($test$SELECT public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main'),ARRAY['f1271000-0000-4000-8000-000000000099']::uuid[],'f1270000-0000-4000-8000-000000000001')$test$, 'AL409', NULL, 'unknown new member rejected');
SELECT throws_ok($test$SELECT public.assign_round_households(gen_random_uuid(),ARRAY['f1271000-0000-4000-8000-000000000001']::uuid[],'f1270000-0000-4000-8000-000000000001')$test$, 'AL404', NULL, 'unknown round rejected');
INSERT INTO aid127_receipts(label,data) SELECT 'add',public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main'),ARRAY['f1271000-0000-4000-8000-000000000001','f1271000-0000-4000-8000-000000000003']::uuid[],'f1270000-0000-4000-8000-000000000001');
SELECT is(((SELECT data FROM aid127_receipts WHERE label='add')->>'added_count')::int, 1, 'one new assignment added');
SELECT is(((SELECT data FROM aid127_receipts WHERE label='add')->>'already_assigned_count')::int, 1, 'one existing assignment no-op');
INSERT INTO public.pickups(round_beneficiary_id,verified_by) SELECT id,'f1270000-0000-4000-8000-000000000002' FROM public.round_beneficiaries WHERE round_id=(SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main') AND beneficiary_id='f1271000-0000-4000-8000-000000000001';
UPDATE public.beneficiaries SET status='inactive' WHERE id='f1271000-0000-4000-8000-000000000001';
INSERT INTO aid127_receipts(label,data) SELECT 'history',public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main'),ARRAY['f1271000-0000-4000-8000-000000000001','f1271000-0000-4000-8000-000000000003']::uuid[],'f1270000-0000-4000-8000-000000000001');
SELECT is(((SELECT data FROM aid127_receipts WHERE label='history')->>'already_assigned_count')::int, 2, 'historical inactive member still no-op');
SELECT is((SELECT data FROM aid127_receipts WHERE label='history')->'stats', '{"assigned":3,"completed":1,"pending":2}'::jsonb, 'counts preserve historical pickup');
INSERT INTO aid127_receipts(label,data) SELECT 'oldreceipt',public.create_distribution_round('AID127 Winter',DATE '2026-12-10',ARRAY['f1271000-0000-4000-8000-000000000001','f1271000-0000-4000-8000-000000000002']::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000004');
SELECT is((SELECT data FROM aid127_receipts WHERE label='oldreceipt')->'stats', (SELECT data FROM aid127_receipts WHERE label='main')->'stats', 'replay returns original snapshot not current counts');
SELECT throws_ok($test$SELECT public.remove_round_households((SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main'),ARRAY['f1271000-0000-4000-8000-000000000001','f1271000-0000-4000-8000-000000000002']::uuid[],'f1270000-0000-4000-8000-000000000001')$test$, 'AL409', NULL, 'removing completed pickup rejects entire batch');
SELECT is((SELECT count(*) FROM public.round_beneficiaries WHERE round_id=(SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main')), 3::bigint, 'protected mixed removal leaves all memberships');
INSERT INTO aid127_receipts(label,data) SELECT 'remove',public.remove_round_households((SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main'),ARRAY['f1271000-0000-4000-8000-000000000002','f1271000-0000-4000-8000-000000000099']::uuid[],'f1270000-0000-4000-8000-000000000001');
SELECT is(((SELECT data FROM aid127_receipts WHERE label='remove')->>'removed_count')::int, 1, 'pending membership removed');
SELECT is(((SELECT data FROM aid127_receipts WHERE label='remove')->>'already_unassigned_count')::int, 1, 'absent membership reported no-op');
SELECT is((SELECT data FROM aid127_receipts WHERE label='remove')->'stats', '{"assigned":2,"completed":1,"pending":1}'::jsonb, 'removal preserves completed pickup count');
INSERT INTO aid127_receipts(label,data) SELECT 'remove_again',public.remove_round_households((SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main'),ARRAY['f1271000-0000-4000-8000-000000000002']::uuid[],'f1270000-0000-4000-8000-000000000001');
SELECT is(((SELECT data FROM aid127_receipts WHERE label='remove_again')->>'already_unassigned_count')::int, 1, 'repeat removal is no-op');
UPDATE public.distribution_rounds SET status='completed' WHERE id=(SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='empty');
SELECT throws_ok($test$SELECT public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='empty'),ARRAY['f1271000-0000-4000-8000-000000000001']::uuid[],'f1270000-0000-4000-8000-000000000001')$test$, 'AL409', NULL, 'completed round rejects assign');
SELECT throws_ok($test$SELECT public.remove_round_households((SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='empty'),ARRAY['f1271000-0000-4000-8000-000000000001']::uuid[],'f1270000-0000-4000-8000-000000000001')$test$, 'AL409', NULL, 'completed round rejects remove');
INSERT INTO aid127_receipts(label,data) SELECT 'nine',public.create_distribution_round('AID127 Active Scenario',DATE '2026-12-10',ARRAY['f1271000-0000-4000-8000-000000000002','f1271000-0000-4000-8000-000000000003','f1271000-0000-4000-8000-000000000004','f1271000-0000-4000-8000-000000000005','f1271000-0000-4000-8000-000000000006','f1271000-0000-4000-8000-000000000007','f1271000-0000-4000-8000-000000000008','f1271000-0000-4000-8000-000000000009','f1271000-0000-4000-8000-000000000010']::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000006');
UPDATE public.distribution_rounds SET status='active' WHERE id=(SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='nine');
INSERT INTO aid127_receipts(label,data) SELECT 'ten',public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='nine'),ARRAY['f1271000-0000-4000-8000-000000000011']::uuid[],'f1270000-0000-4000-8000-000000000001');
SELECT is((SELECT data FROM aid127_receipts WHERE label='ten')->'stats', '{"assigned":10,"completed":0,"pending":10}'::jsonb, 'tenth household can be added after activation');
INSERT INTO public.duplicate_reviews(beneficiary_id,matched_beneficiary_id,status) VALUES ('f1271000-0000-4000-8000-000000000012','f1271000-0000-4000-8000-000000000011','pending');
INSERT INTO aid127_receipts(label,data) SELECT 'pendingreview',public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='nine'),ARRAY['f1271000-0000-4000-8000-000000000012']::uuid[],'f1270000-0000-4000-8000-000000000001');
SELECT is(((SELECT data FROM aid127_receipts WHERE label='pendingreview')->>'added_count')::int, 1, 'pending duplicate review does not block active household');
UPDATE public.distribution_rounds SET status='cancelled' WHERE id=(SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='recovered');
SELECT throws_ok($test$SELECT public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='recovered'),ARRAY['f1271000-0000-4000-8000-000000000002']::uuid[],'f1270000-0000-4000-8000-000000000001')$test$, 'AL409', NULL, 'cancelled round rejects assignment');
SELECT throws_ok($test$SELECT public.remove_round_households((SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='recovered'),ARRAY['f1271000-0000-4000-8000-000000000003']::uuid[],'f1270000-0000-4000-8000-000000000001')$test$, 'AL409', NULL, 'cancelled round rejects removal');
SELECT * FROM finish();
ROLLBACK;
