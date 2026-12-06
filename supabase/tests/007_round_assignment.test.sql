-- AID-129. Creation and assignment only; no undeployed removal RPCs.
-- Run exclusively in an authorized disposable synthetic database with all migrations.
BEGIN;
SELECT no_plan();
INSERT INTO auth.users(id,email) VALUES
('f1290000-0000-4000-8000-000000000001','aid129-coordinator@example.test'),
('f1290000-0000-4000-8000-000000000002','aid129-volunteer@example.test'),
('f1290000-0000-4000-8000-000000000003','aid129-noprofile@example.test');
INSERT INTO public.users(id,full_name,role) VALUES
('f1290000-0000-4000-8000-000000000001','AID129 Synthetic Coordinator','coordinator'),
('f1290000-0000-4000-8000-000000000002','AID129 Synthetic Volunteer','volunteer');
INSERT INTO public.beneficiaries(id,family_name,area,status,registered_by)
SELECT ('f1291000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'AID129 Synthetic '||lpad(n::text,3,'0'),CASE WHEN n=35 THEN 'Other area' ELSE 'Test area' END,
CASE WHEN n=13 THEN 'inactive' WHEN n=14 THEN 'duplicate' ELSE 'active' END,'f1290000-0000-4000-8000-000000000002'::uuid FROM generate_series(1,35) n;
CREATE TEMP TABLE aid129_receipts(label text PRIMARY KEY,data jsonb NOT NULL) ON COMMIT DROP;
INSERT INTO aid129_receipts SELECT 'main',public.create_distribution_round('AID129 Synthetic Round',DATE '2026-12-10',ARRAY['f1291000-0000-4000-8000-000000000001']::uuid[],'f1290000-0000-4000-8000-000000000001','f1292000-0000-4000-8000-000000000001');

SELECT throws_ok($$SELECT public.assign_round_households(gen_random_uuid(),ARRAY['f1291000-0000-4000-8000-000000000001']::uuid[],'f1290000-0000-4000-8000-000000000002')$$,'AL403',NULL,'volunteer cannot assign');
SELECT throws_ok($$SELECT public.assign_round_households(gen_random_uuid(),ARRAY['f1291000-0000-4000-8000-000000000001']::uuid[],'f1290000-0000-4000-8000-000000000003')$$,'AL403',NULL,'missing profile cannot assign');
SELECT throws_ok($$SELECT public.assign_round_households(gen_random_uuid(),ARRAY['f1291000-0000-4000-8000-000000000001']::uuid[],NULL)$$,'AL403',NULL,'missing actor cannot assign');
SELECT ok(NOT has_function_privilege('authenticated','public.assign_round_households(uuid,uuid[],uuid)','EXECUTE'),'browser cannot execute assignment RPC');
SELECT ok(NOT has_function_privilege('anon','public.assign_round_households(uuid,uuid[],uuid)','EXECUTE'),'guest cannot execute assignment RPC');
SELECT ok(has_function_privilege('service_role','public.assign_round_households(uuid,uuid[],uuid)','EXECUTE'),'service role can execute assignment RPC');
SELECT ok(NOT has_function_privilege('anon','public.distribution_assignment_candidates(uuid,jsonb)','EXECUTE'),'guest cannot query picker');
SELECT ok(has_function_privilege('authenticated','public.distribution_assignment_candidates(uuid,jsonb)','EXECUTE'),'authenticated read RPC is available with coordinator guard');
SELECT ok(NOT (SELECT prosecdef FROM pg_proc WHERE oid='public.distribution_assignment_candidates(uuid,jsonb)'::regprocedure),'picker is security invoker');
SELECT throws_ok($$SELECT public.assign_round_households(NULL,ARRAY['f1291000-0000-4000-8000-000000000001']::uuid[],'f1290000-0000-4000-8000-000000000001')$$,'AL400',NULL,'round is required');
SELECT throws_ok($$SELECT public.assign_round_households(gen_random_uuid(),'{}'::uuid[],'f1290000-0000-4000-8000-000000000001')$$,'AL400',NULL,'selection must be nonempty');
SELECT throws_ok($$SELECT public.assign_round_households(gen_random_uuid(),NULL,'f1290000-0000-4000-8000-000000000001')$$,'AL400',NULL,'null array is rejected');
SELECT throws_ok($$SELECT public.assign_round_households(gen_random_uuid(),ARRAY[NULL::uuid],'f1290000-0000-4000-8000-000000000001')$$,'AL400',NULL,'null ID is rejected');
SELECT throws_ok($$SELECT public.assign_round_households(gen_random_uuid(),array_fill('f1291000-0000-4000-8000-000000000001'::uuid,ARRAY[1001]),'f1290000-0000-4000-8000-000000000001')$$,'AL400',NULL,'raw 1001 repeated IDs rejected before deduplication');
SELECT throws_ok($$SELECT public.assign_round_households(gen_random_uuid(),ARRAY[['f1291000-0000-4000-8000-000000000001'::uuid,'f1291000-0000-4000-8000-000000000002'::uuid]],'f1290000-0000-4000-8000-000000000001')$$,'AL400',NULL,'nested arrays rejected');
SELECT throws_ok($$SELECT public.assign_round_households(gen_random_uuid(),ARRAY['f1291000-0000-4000-8000-000000000001']::uuid[],'f1290000-0000-4000-8000-000000000001')$$,'AL404',NULL,'missing round rejected');
-- AID-131: denied writes target a real writable round and cannot alter any stored row.
CREATE TEMP TABLE aid131_memberships_before ON COMMIT DROP AS SELECT * FROM public.round_beneficiaries;
SELECT throws_ok($$SELECT public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='main'),ARRAY['f1291000-0000-4000-8000-000000000005']::uuid[],'f1290000-0000-4000-8000-000000000002')$$,'AL403',NULL,'volunteer rejected on existing round');
SELECT throws_ok($$SELECT public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='main'),ARRAY['f1291000-0000-4000-8000-000000000005']::uuid[],NULL)$$,'AL403',NULL,'missing actor rejected on existing round');
SELECT results_eq('SELECT * FROM public.round_beneficiaries ORDER BY id','SELECT * FROM aid131_memberships_before ORDER BY id','denied requests preserve all assignment columns');

-- Force a database failure after insertion, rather than during input validation.
CREATE FUNCTION pg_temp.aid131_abort_assignment() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'Synthetic post-insert failure' USING ERRCODE='P0131';
END $fn$;
CREATE TRIGGER aid131_abort_assignment AFTER INSERT ON public.round_beneficiaries
FOR EACH STATEMENT EXECUTE FUNCTION pg_temp.aid131_abort_assignment();
SELECT throws_ok($$SELECT public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='main'),ARRAY['f1291000-0000-4000-8000-000000000005','f1291000-0000-4000-8000-000000000006']::uuid[],'f1290000-0000-4000-8000-000000000001')$$,'P0131',NULL,'post-insert exception aborts whole assignment batch');
SELECT results_eq('SELECT * FROM public.round_beneficiaries ORDER BY id','SELECT * FROM aid131_memberships_before ORDER BY id','post-insert failure restores assignments exactly');
DROP TRIGGER aid131_abort_assignment ON public.round_beneficiaries;
INSERT INTO aid129_receipts SELECT 'planned',public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='main'),ARRAY['f1291000-0000-4000-8000-000000000001','f1291000-0000-4000-8000-000000000002','f1291000-0000-4000-8000-000000000002']::uuid[],'f1290000-0000-4000-8000-000000000001');
SELECT is((SELECT (data->>'added_count')::int FROM aid129_receipts WHERE label='planned'),1,'one new membership on planned round');
SELECT is((SELECT (data->>'already_assigned_count')::int FROM aid129_receipts WHERE label='planned'),1,'existing membership is no-op');
SELECT is((SELECT data->'stats' FROM aid129_receipts WHERE label='planned'),'{"assigned":2,"completed":0,"pending":2}'::jsonb,'planned round totals from persisted rows');
SELECT is((SELECT data->'assignments'->0->>'beneficiary_id' FROM aid129_receipts WHERE label='planned'),'f1291000-0000-4000-8000-000000000002','receipt contains only newly inserted household');
SELECT is((SELECT data->'assignments'->0->>'id' FROM aid129_receipts WHERE label='planned'),(SELECT id::text FROM public.round_beneficiaries WHERE round_id=(SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='main') AND beneficiary_id='f1291000-0000-4000-8000-000000000002'),'receipt row identity matches database');
SELECT throws_ok($$SELECT public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='main'),ARRAY['f1291000-0000-4000-8000-000000000003','f1291000-0000-4000-8000-000000000013']::uuid[],'f1290000-0000-4000-8000-000000000001')$$,'AL409',NULL,'inactive household rejects entire batch');
SELECT throws_ok($$SELECT public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='main'),ARRAY['f1291000-0000-4000-8000-000000000003','f1291000-0000-4000-8000-000000000014']::uuid[],'f1290000-0000-4000-8000-000000000001')$$,'AL409',NULL,'confirmed duplicate rejects entire batch');
SELECT throws_ok($$SELECT public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='main'),ARRAY['f1291000-0000-4000-8000-000000000003','f1291000-0000-4000-8000-000000000099']::uuid[],'f1290000-0000-4000-8000-000000000001')$$,'AL409',NULL,'missing household rejects entire batch');
SELECT is((SELECT count(*) FROM public.round_beneficiaries WHERE round_id=(SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='main')),2::bigint,'invalid batches leave no partial rows');
INSERT INTO public.pickups(round_beneficiary_id,verified_by) SELECT id,'f1290000-0000-4000-8000-000000000002' FROM public.round_beneficiaries WHERE round_id=(SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='main') AND beneficiary_id='f1291000-0000-4000-8000-000000000001';
CREATE TEMP TABLE aid131_history_before ON COMMIT DROP AS SELECT * FROM public.round_beneficiaries;
CREATE TEMP TABLE aid129_pickup_before ON COMMIT DROP AS SELECT * FROM public.pickups;
UPDATE public.beneficiaries SET status='inactive' WHERE id='f1291000-0000-4000-8000-000000000001';
UPDATE public.beneficiaries SET status='duplicate' WHERE id='f1291000-0000-4000-8000-000000000002';
INSERT INTO aid129_receipts SELECT 'history',public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='main'),ARRAY['f1291000-0000-4000-8000-000000000001','f1291000-0000-4000-8000-000000000002']::uuid[],'f1290000-0000-4000-8000-000000000001');
SELECT is((SELECT (data->>'already_assigned_count')::int FROM aid129_receipts WHERE label='history'),2,'existing inactive/duplicate memberships remain no-ops');
SELECT is((SELECT data->'stats' FROM aid129_receipts WHERE label='history'),'{"assigned":2,"completed":1,"pending":0}'::jsonb,'history retained but duplicate without pickup is not pending');
SELECT results_eq('SELECT * FROM public.round_beneficiaries ORDER BY id','SELECT * FROM aid131_history_before ORDER BY id','repeated assignments preserve identity and timestamp of every existing row');
SELECT results_eq('SELECT * FROM public.pickups ORDER BY id','SELECT * FROM aid129_pickup_before ORDER BY id','pickup identity and timestamps remain unchanged');
SELECT is((SELECT jsonb_array_length(data->'assignments') FROM aid129_receipts WHERE label='history'),0,'no assignment row replaced for no-ops');
UPDATE public.distribution_rounds SET status='active' WHERE id=(SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='main');
INSERT INTO public.duplicate_reviews(beneficiary_id,matched_beneficiary_id,status) VALUES ('f1291000-0000-4000-8000-000000000003','f1291000-0000-4000-8000-000000000004','pending');
INSERT INTO aid129_receipts SELECT 'pending',public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='main'),ARRAY['f1291000-0000-4000-8000-000000000003','f1291000-0000-4000-8000-000000000004']::uuid[],'f1290000-0000-4000-8000-000000000001');
SELECT is((SELECT (data->>'added_count')::int FROM aid129_receipts WHERE label='pending'),2,'active round accepts both sides of pending duplicate review');
INSERT INTO aid129_receipts SELECT 'nine',public.create_distribution_round('AID129 Nine Then Ten',DATE '2026-12-10',(SELECT array_agg(id ORDER BY id) FROM public.beneficiaries WHERE id BETWEEN 'f1291000-0000-4000-8000-000000000003' AND 'f1291000-0000-4000-8000-000000000011'),'f1290000-0000-4000-8000-000000000001','f1292000-0000-4000-8000-000000000002');
UPDATE public.distribution_rounds SET status='active' WHERE id=(SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='nine');
INSERT INTO aid129_receipts SELECT 'ten',public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='nine'),ARRAY['f1291000-0000-4000-8000-000000000012']::uuid[],'f1290000-0000-4000-8000-000000000001');
SELECT is((SELECT data->'stats' FROM aid129_receipts WHERE label='ten'),'{"assigned":10,"completed":0,"pending":10}'::jsonb,'tenth household assigned after activation fixture');
UPDATE public.distribution_rounds SET status='completed' WHERE id=(SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='main');
SELECT throws_ok($$SELECT public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='main'),ARRAY['f1291000-0000-4000-8000-000000000005']::uuid[],'f1290000-0000-4000-8000-000000000001')$$,'AL409',NULL,'completed round rejected');
UPDATE public.distribution_rounds SET status='cancelled' WHERE id=(SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='main');
SELECT throws_ok($$SELECT public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='main'),ARRAY['f1291000-0000-4000-8000-000000000005']::uuid[],'f1290000-0000-4000-8000-000000000001')$$,'AL409',NULL,'cancelled round rejected');
GRANT SELECT ON aid129_receipts TO authenticated;
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT public.assign_round_households(gen_random_uuid(),ARRAY['f1291000-0000-4000-8000-000000000005']::uuid[],'f1290000-0000-4000-8000-000000000001')$$,'42501',NULL,'actual browser RPC execution denied');
SELECT throws_ok($$INSERT INTO public.round_beneficiaries(round_id,beneficiary_id) VALUES (gen_random_uuid(),'f1291000-0000-4000-8000-000000000005')$$,'42501',NULL,'browser direct membership writes remain denied');
SELECT set_config('request.jwt.claim.sub','f1290000-0000-4000-8000-000000000002',true);
SELECT throws_ok($$SELECT public.distribution_assignment_candidates(gen_random_uuid())$$,'AL403',NULL,'volunteer picker access rejected despite staff table SELECT');
SELECT set_config('request.jwt.claim.sub','f1290000-0000-4000-8000-000000000003',true);
SELECT throws_ok($$SELECT public.distribution_assignment_candidates(gen_random_uuid())$$,'AL403',NULL,'no-profile picker access rejected');
SELECT set_config('request.jwt.claim.sub','f1290000-0000-4000-8000-000000000001',true);
SELECT throws_ok($$SELECT public.distribution_assignment_candidates(gen_random_uuid())$$,'AL404',NULL,'picker missing round handled');
SELECT throws_ok($$SELECT public.distribution_assignment_candidates((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='nine'),'null'::jsonb)$$,'AL400',NULL,'picker null query rejected');
SELECT throws_ok($$SELECT public.distribution_assignment_candidates((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='nine'),'{"pageSize":1000}'::jsonb)$$,'AL400',NULL,'picker page bound enforced');
SELECT throws_ok($$SELECT public.distribution_assignment_candidates((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='nine'),'{"role":"coordinator"}'::jsonb)$$,'AL400',NULL,'picker rejects unknown fields');
SELECT is((public.distribution_assignment_candidates((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='nine'))->>'total')::int,35,'picker exact total across all pages');
SELECT is(jsonb_array_length(public.distribution_assignment_candidates((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='nine'))->'items'),25,'picker default page is bounded');
SELECT is((public.distribution_assignment_candidates((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='nine'),'{"page":999}'::jsonb)->>'page')::int,2,'picker clamps shrinking/out-of-range pages');
SELECT is((public.distribution_assignment_candidates((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='nine'))->>'eligibleTotal')::int,21,'eligible total independent of page excludes memberships and invalid statuses');
SELECT is(public.distribution_assignment_candidates((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='nine'))->'stats','{"assigned":10,"completed":0,"pending":10}'::jsonb,'picker whole-round totals are authoritative');
SELECT is(jsonb_array_length(public.distribution_assignment_candidates((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='nine'))->'areas'),2,'areas independent of page');
SELECT is((public.distribution_assignment_candidates((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='nine'),'{"search":"SYNTHETIC 035"}'::jsonb)->>'total')::int,1,'all search tokens match case-insensitively');
SELECT is((public.distribution_assignment_candidates((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='nine'),'{"duplicateReview":"pending"}'::jsonb)->>'total')::int,2,'pending review derives from either side of pair');
SELECT ok(NOT ((public.distribution_assignment_candidates((SELECT (data->'round'->>'id')::uuid FROM aid129_receipts WHERE label='nine'))->'items'->0) ?| ARRAY['phone','qr_token','registered_by']),'picker omits phone, QR and registrar');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
