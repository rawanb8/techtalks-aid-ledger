-- AID-128: creation-only adaptation. Run only in an authorized disposable synthetic database.
-- Apply ordered migrations, not docs/reference/distribution-writes.sql.
-- Direct status updates and pickup inserts below are test fixture setup, not application routes.
BEGIN;
SELECT no_plan();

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
SELECT ok(NOT has_function_privilege('authenticated','public.create_distribution_round(text,date,uuid[],uuid,uuid)','EXECUTE'), 'browser cannot execute public.create_distribution_round');
SELECT ok(NOT has_function_privilege('anon','public.create_distribution_round(text,date,uuid[],uuid,uuid)','EXECUTE'), 'guest cannot execute public.create_distribution_round');
SELECT ok(has_function_privilege('service_role','public.create_distribution_round(text,date,uuid[],uuid,uuid)','EXECUTE'), 'service role can execute public.create_distribution_round');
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
SELECT is((SELECT data->'stats' FROM aid127_receipts WHERE label='main'), '{"assigned":2,"completed":0,"pending":2}'::jsonb, 'initial receipt totals match persisted memberships');
SELECT is((SELECT data->'assignments'->0->>'id' FROM aid127_receipts WHERE label='main'), (SELECT rb.id::text FROM public.round_beneficiaries rb WHERE rb.round_id=(SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main') AND rb.beneficiary_id='f1271000-0000-4000-8000-000000000001'), 'assignment identity is the persisted row ID');
SELECT is((SELECT jsonb_build_object('id',id,'name',name,'distribution_date',distribution_date,'status',status) FROM public.distribution_rounds WHERE id=(SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main')),(SELECT data->'round' FROM aid127_receipts WHERE label='main'),'entire round receipt matches persisted summary');
SELECT is((SELECT jsonb_agg(to_jsonb(rb) ORDER BY beneficiary_id) FROM public.round_beneficiaries rb WHERE round_id=(SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main')),(SELECT data->'assignments' FROM aid127_receipts WHERE label='main'),'all initial assignment identities and timestamps match persisted rows');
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

-- Creation-specific additions. Existing pickups are never mutated by creation or replay.
INSERT INTO public.pickups(round_beneficiary_id,verified_by)
SELECT id,'f1270000-0000-4000-8000-000000000002' FROM public.round_beneficiaries
WHERE round_id=(SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main')
AND beneficiary_id='f1271000-0000-4000-8000-000000000001';
UPDATE public.distribution_rounds SET status='active' WHERE id=(SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main');
INSERT INTO aid127_receipts(label,data) SELECT 'historical',public.create_distribution_round('AID127 Winter',DATE '2026-12-10',ARRAY['f1271000-0000-4000-8000-000000000001','f1271000-0000-4000-8000-000000000002']::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000004');
SELECT is((SELECT data - 'replayed' FROM aid127_receipts WHERE label='historical'), (SELECT data - 'replayed' FROM aid127_receipts WHERE label='main'), 'replay preserves complete historical receipt after status and pickup changes');
SELECT is(private.round_stats((SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main')), '{"assigned":2,"completed":1,"pending":1}'::jsonb, 'stats derive from actual memberships and pickups');
SELECT is((SELECT count(*) FROM public.pickups WHERE round_beneficiary_id IN (SELECT id FROM public.round_beneficiaries WHERE round_id=(SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main'))), 1::bigint, 'pickup history remains intact');
SELECT is((SELECT response FROM private.request_keys WHERE actor='f1270000-0000-4000-8000-000000000001' AND idempotency_key='f1272000-0000-4000-8000-000000000004'), (SELECT data FROM aid127_receipts WHERE label='main'), 'stored receipt remains immutable');
SELECT is((SELECT count(*) FROM public.round_beneficiaries WHERE round_id=(SELECT (data->'round'->>'id')::uuid FROM aid127_receipts WHERE label='main')), 2::bigint, 'replay and repeated IDs create no duplicate memberships');

INSERT INTO public.duplicate_reviews(beneficiary_id,matched_beneficiary_id,status)
VALUES ('f1271000-0000-4000-8000-000000000012','f1271000-0000-4000-8000-000000000011','pending');
INSERT INTO aid127_receipts(label,data) SELECT 'pendingreview',public.create_distribution_round('AID128 Pending Review',DATE '2026-12-10',ARRAY['f1271000-0000-4000-8000-000000000012']::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000007');
SELECT is(((SELECT data->>'added_count' FROM aid127_receipts WHERE label='pendingreview'))::int, 1, 'pending duplicate review does not block an active household');
SELECT throws_ok($test$SELECT public.create_distribution_round('AID128 Missing',current_date,ARRAY['f1271000-0000-4000-8000-000000000099']::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000008')$test$, 'AL409', NULL, 'missing household rejects creation');
SELECT throws_ok($test$SELECT public.create_distribution_round('AID128 Inactive',current_date,ARRAY['f1271000-0000-4000-8000-000000000013']::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000008')$test$, 'AL409', NULL, 'inactive household rejects creation');
SELECT is((SELECT count(*) FROM private.request_keys WHERE actor='f1270000-0000-4000-8000-000000000001' AND idempotency_key='f1272000-0000-4000-8000-000000000008'), 0::bigint, 'invalid households leave no key');
SELECT is((SELECT count(*) FROM public.round_beneficiaries WHERE beneficiary_id='f1271000-0000-4000-8000-000000000014'), 0::bigint, 'invalid batch leaves no assignments');
SELECT throws_ok($test$SELECT public.create_distribution_round('AID128 Range',DATE '10000-01-01','{}'::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000008')$test$, 'AL400', NULL, 'date above ISO range rejected');
SELECT throws_ok($test$SELECT public.create_distribution_round('AID128 Range',DATE '0001-01-01 BC','{}'::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000008')$test$, 'AL400', NULL, 'BC date rejected');
SELECT throws_ok($test$SELECT public.create_distribution_round(NULL,current_date,'{}'::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000008')$test$, 'AL400', NULL, 'missing name rejected');
SELECT throws_ok($test$SELECT public.create_distribution_round(' ',current_date,'{}'::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000008')$test$, 'AL400', NULL, 'empty normalized name rejected');
SELECT throws_ok($test$SELECT public.create_distribution_round(U&'Bad\0085Name',current_date,'{}'::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000008')$test$, 'AL400', NULL, 'C1 control rejected');
INSERT INTO aid127_receipts(label,data) SELECT 'unicode',public.create_distribution_round(U&'\00a0Winter\2003aid\feff',DATE '0001-01-01','{}'::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000009');
SELECT is((SELECT data->'round'->>'name' FROM aid127_receipts WHERE label='unicode'), 'Winter aid', 'Unicode whitespace agrees with Edge normalization');
SELECT ok(NOT has_function_privilege('authenticated','private.distribution_ids(uuid[],boolean)','EXECUTE'), 'browser cannot execute selection helper');
SELECT ok(NOT has_function_privilege('authenticated','private.round_stats(uuid)','EXECUTE'), 'browser cannot execute stats helper');
SELECT ok(NOT has_function_privilege('authenticated','private.add_round_assignments(uuid,uuid[])','EXECUTE'), 'browser cannot execute assignment helper');
SET LOCAL ROLE authenticated;
SELECT throws_ok($test$SELECT public.create_distribution_round('AID128 Direct',current_date,'{}'::uuid[],'f1270000-0000-4000-8000-000000000001','f1272000-0000-4000-8000-000000000010')$test$, '42501', NULL, 'direct browser RPC execution denied');
RESET ROLE;
SELECT throws_ok($test$SELECT public.create_distribution_round('AID128 No Actor',current_date,'{}'::uuid[],NULL,'f1272000-0000-4000-8000-000000000010')$test$, 'AL403', NULL, 'null actor denied');
INSERT INTO public.users(id,full_name,role) VALUES ('f1270000-0000-4000-8000-000000000003','AID128 Second Coordinator','coordinator');
INSERT INTO aid127_receipts(label,data) SELECT 'otheractor',public.create_distribution_round('AID128 Other Actor',DATE '2026-12-10','{}'::uuid[],'f1270000-0000-4000-8000-000000000003','f1272000-0000-4000-8000-000000000004');
SELECT isnt((SELECT data->'round'->>'id' FROM aid127_receipts WHERE label='otheractor'), (SELECT data->'round'->>'id' FROM aid127_receipts WHERE label='main'), 'identical key is independently scoped to actor');
-- AID-131: a failure after assignments are inserted rolls back round, key and rows.
CREATE TEMP TABLE aid131_rounds_before ON COMMIT DROP AS SELECT * FROM public.distribution_rounds;
CREATE TEMP TABLE aid131_assignments_before ON COMMIT DROP AS SELECT * FROM public.round_beneficiaries;
CREATE TEMP TABLE aid131_keys_before ON COMMIT DROP AS SELECT * FROM private.request_keys;
CREATE TEMP TABLE aid131_pickups_before ON COMMIT DROP AS SELECT * FROM public.pickups;
CREATE FUNCTION pg_temp.aid131_abort_creation() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'Synthetic post-insert failure' USING ERRCODE='P0131';
END $fn$;
CREATE TRIGGER aid131_abort_creation AFTER INSERT ON public.round_beneficiaries
FOR EACH STATEMENT EXECUTE FUNCTION pg_temp.aid131_abort_creation();
SELECT throws_ok($$SELECT public.create_distribution_round('AID131 Rollback',DATE '2026-12-10',ARRAY['f1271000-0000-4000-8000-000000000003']::uuid[],'f1270000-0000-4000-8000-000000000001','f1312000-0000-4000-8000-000000000001')$$,'P0131',NULL,'post-insert failure aborts creation');
SELECT results_eq('SELECT * FROM public.distribution_rounds ORDER BY id','SELECT * FROM aid131_rounds_before ORDER BY id','failed creation restores rounds exactly');
SELECT results_eq('SELECT * FROM public.round_beneficiaries ORDER BY id','SELECT * FROM aid131_assignments_before ORDER BY id','failed creation restores assignments exactly');
SELECT results_eq('SELECT * FROM private.request_keys ORDER BY actor,idempotency_key','SELECT * FROM aid131_keys_before ORDER BY actor,idempotency_key','failed creation restores key claims and receipts exactly');
SELECT results_eq('SELECT * FROM public.pickups ORDER BY id','SELECT * FROM aid131_pickups_before ORDER BY id','failed creation preserves historical pickups exactly');
DROP TRIGGER aid131_abort_creation ON public.round_beneficiaries;
INSERT INTO aid127_receipts SELECT 'postinsert-retry',public.create_distribution_round('AID131 Rollback',DATE '2026-12-10',ARRAY['f1271000-0000-4000-8000-000000000003']::uuid[],'f1270000-0000-4000-8000-000000000001','f1312000-0000-4000-8000-000000000001');
SELECT is((SELECT data->>'replayed' FROM aid127_receipts WHERE label='postinsert-retry'),'false','same key succeeds as fresh creation after post-insert rollback');
SELECT * FROM finish();
ROLLBACK;
