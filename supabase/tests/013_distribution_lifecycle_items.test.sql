-- AID-211. Disposable synthetic Supabase only; no hosted/shared execution.
BEGIN;
SELECT no_plan();
INSERT INTO auth.users(id,email) VALUES
('a2110000-0000-4000-8000-000000000001','aid211-coordinator@example.test'),
('a2110000-0000-4000-8000-000000000002','aid211-volunteer@example.test');
INSERT INTO public.users(id,full_name,role) VALUES
('a2110000-0000-4000-8000-000000000001','AID211 Coordinator','coordinator'),
('a2110000-0000-4000-8000-000000000002','AID211 Volunteer','volunteer');
INSERT INTO public.beneficiaries(id,family_name,area,status,registered_by)
SELECT ('a2111000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'AID211 Synthetic '||n,'Test area',
CASE n WHEN 11 THEN 'inactive' WHEN 12 THEN 'duplicate' ELSE 'active' END,
'a2110000-0000-4000-8000-000000000001'::uuid FROM generate_series(1,12) n;
INSERT INTO public.distribution_rounds(id,name,distribution_date,status,created_by)
SELECT ('a2112000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'AID211 state '||state,DATE '2026-12-13',state,
'a2110000-0000-4000-8000-000000000001'::uuid
FROM (VALUES (1,'planned'),(2,'active'),(3,'completed'),(4,'cancelled')) s(n,state);
INSERT INTO public.round_items(id,round_id,item_name,quantity_per_family)
SELECT ('a2113000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
('a2112000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'Historical rice',1 FROM generate_series(1,4) n;
CREATE TEMP TABLE aid211_rounds_before AS TABLE public.distribution_rounds;

SELECT ok(NOT has_function_privilege('authenticated','public.transition_distribution_round(uuid,text,uuid)','EXECUTE'),'browser cannot execute privileged transition RPC');
SELECT ok(NOT has_function_privilege('anon','public.manage_round_item(uuid,text,uuid,text,numeric,uuid)','EXECUTE'),'guest cannot execute privileged item RPC');
SELECT ok(has_function_privilege('service_role','public.transition_distribution_round(uuid,text,uuid)','EXECUTE'),'trusted Edge can invoke transition');
SELECT ok(has_function_privilege('service_role','public.manage_round_item(uuid,text,uuid,text,numeric,uuid)','EXECUTE'),'trusted Edge can invoke item operation');
SELECT ok(prosecdef AND proconfig @> ARRAY['search_path=""'],'new mutation has safe definer boundary: '||proname)
FROM pg_catalog.pg_proc WHERE oid IN ('public.transition_distribution_round(uuid,text,uuid)'::regprocedure,
'public.manage_round_item(uuid,text,uuid,text,numeric,uuid)'::regprocedure);

-- All thirteen forbidden/self edges in the four-state matrix; no fixture state changes.
SELECT throws_ok(format('SELECT public.transition_distribution_round(%L::uuid,%L,%L::uuid)',
'a2112000-0000-4000-8000-'||lpad(source::text,12,'0'),target,'a2110000-0000-4000-8000-000000000001'),
'AL409',NULL,'forbidden transition '||source||' -> '||target)
FROM (VALUES (1,'planned'),(1,'completed'),(2,'planned'),(2,'active'),(2,'cancelled'),
(3,'planned'),(3,'active'),(3,'completed'),(3,'cancelled'),
(4,'planned'),(4,'active'),(4,'completed'),(4,'cancelled')) edges(source,target);
SELECT throws_ok($$SELECT public.transition_distribution_round('a2112000-0000-4000-8000-000000000001','unknown','a2110000-0000-4000-8000-000000000001')$$,'AL400',NULL,'invalid status rejected');
SELECT throws_ok($$SELECT public.transition_distribution_round(NULL,'active','a2110000-0000-4000-8000-000000000001')$$,'AL400',NULL,'missing round rejected');
SELECT throws_ok($$SELECT public.transition_distribution_round('a2112000-0000-4000-8000-000000000099','active','a2110000-0000-4000-8000-000000000001')$$,'AL404',NULL,'unknown round rejected');
SELECT results_eq('SELECT * FROM public.distribution_rounds ORDER BY id','SELECT * FROM aid211_rounds_before ORDER BY id','failed transitions preserve all round columns');

CREATE TEMP TABLE aid211_receipts(label text PRIMARY KEY,data jsonb);
INSERT INTO aid211_receipts SELECT 'create',public.create_distribution_round('AID211 nine then ten',DATE '2026-12-13',
(SELECT array_agg(id ORDER BY id) FROM public.beneficiaries WHERE id BETWEEN 'a2111000-0000-4000-8000-000000000001' AND 'a2111000-0000-4000-8000-000000000009'),
'a2110000-0000-4000-8000-000000000001','a2115000-0000-4000-8000-000000000001');
SELECT is((SELECT data->'stats' FROM aid211_receipts WHERE label='create'),'{"assigned":9,"completed":0,"pending":9}'::jsonb,'nine assignments created while planned');
INSERT INTO aid211_receipts SELECT 'rice',public.manage_round_item((SELECT (data->'round'->>'id')::uuid FROM aid211_receipts WHERE label='create'),
'create',NULL,' Rice ',2,'a2110000-0000-4000-8000-000000000001');
SELECT is((SELECT data->'item'->>'item_name' FROM aid211_receipts WHERE label='rice'),'Rice','planned create trims ASCII edge spaces');
INSERT INTO aid211_receipts SELECT 'edited',public.manage_round_item((SELECT (data->'round'->>'id')::uuid FROM aid211_receipts WHERE label='create'),
'update',(SELECT (data->'item'->>'id')::uuid FROM aid211_receipts WHERE label='rice'),'Rice',3,'a2110000-0000-4000-8000-000000000001');
SELECT is((SELECT data->'item'->>'quantity_per_family' FROM aid211_receipts WHERE label='edited'),'3','planned item update persisted');
INSERT INTO aid211_receipts SELECT 'soap',public.manage_round_item((SELECT (data->'round'->>'id')::uuid FROM aid211_receipts WHERE label='create'),
'create',NULL,'Soap',1,'a2110000-0000-4000-8000-000000000001');
SELECT throws_ok(format('SELECT public.manage_round_item(%L::uuid,%L,NULL,%L,%L::numeric,%L::uuid)',
(SELECT data->'round'->>'id' FROM aid211_receipts WHERE label='create'),'create','Invalid quantity',quantity,'a2110000-0000-4000-8000-000000000001'),
'AL400',NULL,'invalid quantity '||quantity) FROM (VALUES ('0'),('-1'),('1.5'),('2147483648'),('NaN'),('Infinity'),('-Infinity')) q(quantity);
SELECT throws_ok($$SELECT public.manage_round_item('a2112000-0000-4000-8000-000000000001','create',NULL,'Bad quantity','malformed'::numeric,'a2110000-0000-4000-8000-000000000001')$$,'22P02',NULL,'malformed typed SQL quantity cannot reach mutation');
SELECT throws_ok(format('SELECT public.manage_round_item(%L::uuid,%L,NULL,%L,1,%L::uuid)',
(SELECT data->'round'->>'id' FROM aid211_receipts WHERE label='create'),'create',item_name,'a2110000-0000-4000-8000-000000000001'),
'AL400',NULL,'invalid item name') FROM (VALUES (''),('   '),(repeat('x',101)),(E'Rice\n')) names(item_name);
SELECT throws_ok($$SELECT public.manage_round_item((SELECT (data->'round'->>'id')::uuid FROM aid211_receipts WHERE label='create'),'create',NULL,'Rice',1,'a2110000-0000-4000-8000-000000000001')$$,'23505',NULL,'duplicate name respects existing unique constraint');
SELECT throws_ok($$SELECT public.manage_round_item((SELECT (data->'round'->>'id')::uuid FROM aid211_receipts WHERE label='create'),'update',(SELECT (data->'item'->>'id')::uuid FROM aid211_receipts WHERE label='soap'),'Rice',99,'a2110000-0000-4000-8000-000000000001')$$,'23505',NULL,'duplicate rename aborts whole update');
SELECT is((SELECT quantity_per_family FROM public.round_items WHERE id=(SELECT (data->'item'->>'id')::uuid FROM aid211_receipts WHERE label='soap')),1,'failed rename leaves quantity unchanged');
SELECT throws_ok($$SELECT public.manage_round_item('a2112000-0000-4000-8000-000000000001','update',(SELECT (data->'item'->>'id')::uuid FROM aid211_receipts WHERE label='rice'),'Rice',1,'a2110000-0000-4000-8000-000000000001')$$,'AL404',NULL,'cannot move/edit another round item');
SELECT throws_ok($$SELECT public.manage_round_item('a2112000-0000-4000-8000-000000000099','create',NULL,'Rice',1,'a2110000-0000-4000-8000-000000000001')$$,'AL404',NULL,'item creation requires existing round');
SELECT is(public.manage_round_item((SELECT (data->'round'->>'id')::uuid FROM aid211_receipts WHERE label='create'),'delete',
(SELECT (data->'item'->>'id')::uuid FROM aid211_receipts WHERE label='soap'),NULL,NULL,'a2110000-0000-4000-8000-000000000001')->>'removed_item_id',
(SELECT data->'item'->>'id' FROM aid211_receipts WHERE label='soap'),'planned item removal returns original ID');
SELECT is((SELECT count(*) FROM public.round_items WHERE round_id=(SELECT (data->'round'->>'id')::uuid FROM aid211_receipts WHERE label='create')),1::bigint,'only planned Rice remains; invalid operations leave no partial rows');

-- Activate through the new supported operation, not an owner UPDATE fixture.
SELECT is(public.transition_distribution_round((SELECT (data->'round'->>'id')::uuid FROM aid211_receipts WHERE label='create'),
'active','a2110000-0000-4000-8000-000000000001')->'round'->>'status','active','planned -> active through protected operation');
INSERT INTO public.duplicate_reviews(beneficiary_id,matched_beneficiary_id,status) VALUES
('a2111000-0000-4000-8000-000000000010','a2111000-0000-4000-8000-000000000009','pending');
INSERT INTO aid211_receipts SELECT 'ten',public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid211_receipts WHERE label='create'),
ARRAY['a2111000-0000-4000-8000-000000000010']::uuid[],'a2110000-0000-4000-8000-000000000001');
SELECT is((SELECT count(*) FROM public.round_beneficiaries WHERE round_id=(SELECT (data->'round'->>'id')::uuid FROM aid211_receipts WHERE label='create')),10::bigint,'exactly ten persisted memberships after active-round addition');
SELECT is((SELECT data->'stats' FROM aid211_receipts WHERE label='ten'),'{"assigned":10,"completed":0,"pending":10}'::jsonb,'authoritative 10/0/10; pending duplicate review did not exclude active tenth household');
SELECT is(public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid211_receipts WHERE label='create'),
ARRAY['a2111000-0000-4000-8000-000000000010','a2111000-0000-4000-8000-000000000010']::uuid[],
'a2110000-0000-4000-8000-000000000001')->>'already_assigned_count','1','repeated assignment remains documented deduplicated no-op');
SELECT throws_ok(format('SELECT public.assign_round_households(%L::uuid,ARRAY[%L]::uuid[],%L::uuid)',
(SELECT data->'round'->>'id' FROM aid211_receipts WHERE label='create'),id,'a2110000-0000-4000-8000-000000000001'),
'AL409',NULL,'reject new inactive/duplicate/nonexistent household') FROM (VALUES
('a2111000-0000-4000-8000-000000000011'),('a2111000-0000-4000-8000-000000000012'),('a2111000-0000-4000-8000-000000000099')) invalid(id);

CREATE TEMP TABLE aid211_items_before AS TABLE public.round_items;
SELECT throws_ok(format('SELECT public.manage_round_item(%L::uuid,%L,%s,%s,%s,%L::uuid)',
'a2112000-0000-4000-8000-'||lpad(n::text,12,'0'),action,
CASE WHEN action='create' THEN 'NULL' ELSE quote_literal('a2113000-0000-4000-8000-'||lpad(n::text,12,'0'))||'::uuid' END,
CASE WHEN action='delete' THEN 'NULL' ELSE quote_literal('Changed history') END,
CASE WHEN action='delete' THEN 'NULL' ELSE '2' END,'a2110000-0000-4000-8000-000000000001'),
'AL409',NULL,'frozen item operation: round '||n||', '||action)
FROM (VALUES (2),(3),(4)) states(n) CROSS JOIN (VALUES ('create'),('update'),('delete')) actions(action);
SELECT results_eq('SELECT * FROM public.round_items ORDER BY id','SELECT * FROM aid211_items_before ORDER BY id','active/completed/cancelled item data preserved exactly');

-- Successful pickups are direct synthetic SQL fixtures, not an R4 endpoint run.
INSERT INTO public.pickups(round_beneficiary_id,verified_by)
SELECT id,'a2110000-0000-4000-8000-000000000002' FROM public.round_beneficiaries
WHERE round_id=(SELECT (data->'round'->>'id')::uuid FROM aid211_receipts WHERE label='create')
AND beneficiary_id <= 'a2111000-0000-4000-8000-000000000006';
CREATE TEMP TABLE aid211_assignments_before AS TABLE public.round_beneficiaries;
CREATE TEMP TABLE aid211_pickups_before AS TABLE public.pickups;
CREATE TEMP TABLE aid211_keys_before AS TABLE private.request_keys;
SELECT is(private.round_stats((SELECT (data->'round'->>'id')::uuid FROM aid211_receipts WHERE label='create')),
'{"assigned":10,"completed":6,"pending":4}'::jsonb,'fixture pickup report is 10/6/4');
UPDATE public.beneficiaries SET status='inactive' WHERE id IN ('a2111000-0000-4000-8000-000000000001','a2111000-0000-4000-8000-000000000009');
UPDATE public.beneficiaries SET status='duplicate' WHERE id IN ('a2111000-0000-4000-8000-000000000002','a2111000-0000-4000-8000-000000000010');
SELECT is(private.round_stats((SELECT (data->'round'->>'id')::uuid FROM aid211_receipts WHERE label='create')),
'{"assigned":10,"completed":6,"pending":2}'::jsonb,'collected inactive/duplicate remain completed; two ineligible uncollected explain the gap');
SELECT is(public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid211_receipts WHERE label='create'),
ARRAY['a2111000-0000-4000-8000-000000000001','a2111000-0000-4000-8000-000000000002']::uuid[],
'a2110000-0000-4000-8000-000000000001')->>'already_assigned_count','2','repeated historical assignments preserve pickups after status change');
SELECT is(public.transition_distribution_round((SELECT (data->'round'->>'id')::uuid FROM aid211_receipts WHERE label='create'),
'completed','a2110000-0000-4000-8000-000000000001')->'round'->>'status','completed','active -> completed through protected operation');
SELECT is(private.round_stats((SELECT (data->'round'->>'id')::uuid FROM aid211_receipts WHERE label='create')),
'{"assigned":10,"completed":6,"pending":2}'::jsonb,'completion does not rewrite reporting classification');
SELECT is(public.transition_distribution_round('a2112000-0000-4000-8000-000000000001','cancelled',
'a2110000-0000-4000-8000-000000000001')->'round'->>'status','cancelled','planned -> cancelled through protected operation');
SELECT throws_ok($$SELECT public.assign_round_households((SELECT (data->'round'->>'id')::uuid FROM aid211_receipts WHERE label='create'),ARRAY['a2111000-0000-4000-8000-000000000001']::uuid[],'a2110000-0000-4000-8000-000000000001')$$,'AL409',NULL,'completed round rejects assignment even for historical membership');
SELECT throws_ok($$SELECT public.assign_round_households('a2112000-0000-4000-8000-000000000001',ARRAY['a2111000-0000-4000-8000-000000000001']::uuid[],'a2110000-0000-4000-8000-000000000001')$$,'AL409',NULL,'cancelled round rejects assignments');
SELECT throws_ok($$DELETE FROM public.round_beneficiaries WHERE id=(SELECT round_beneficiary_id FROM aid211_pickups_before LIMIT 1)$$,'23503',NULL,'restrictive FK prevents deleting a collected assignment');
SELECT is(public.create_distribution_round('AID211 nine then ten',DATE '2026-12-13',
(SELECT array_agg(id ORDER BY id) FROM public.beneficiaries WHERE id BETWEEN 'a2111000-0000-4000-8000-000000000001' AND 'a2111000-0000-4000-8000-000000000009'),
'a2110000-0000-4000-8000-000000000001','a2115000-0000-4000-8000-000000000001')-'replayed',
(SELECT data-'replayed' FROM aid211_receipts WHERE label='create'),'creation replay preserves original receipt after lifecycle/eligibility/pickup changes');

SET LOCAL ROLE service_role;
SELECT throws_ok($$SELECT public.transition_distribution_round('a2112000-0000-4000-8000-000000000002','completed','a2110000-0000-4000-8000-000000000002')$$,'AL403',NULL,'trusted RPC still rejects volunteer actor');
SELECT throws_ok($$SELECT public.manage_round_item(NULL,'create',NULL,'Rice',1,'a2110000-0000-4000-8000-000000000002')$$,'AL403',NULL,'item authorization precedes validation');
SELECT throws_ok($$SELECT public.transition_distribution_round(gen_random_uuid(),'active',NULL)$$,'AL403',NULL,'missing actor denied before round lookup');
SELECT throws_ok($$SELECT public.transition_distribution_round(gen_random_uuid(),'active',gen_random_uuid())$$,'AL403',NULL,'missing profile denied before round lookup');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a2110000-0000-4000-8000-000000000001',true);
SELECT throws_ok($$SELECT public.transition_distribution_round(gen_random_uuid(),'active','a2110000-0000-4000-8000-000000000001')$$,'42501',NULL,'even coordinator browser cannot choose an RPC actor');
SELECT throws_ok($$SELECT public.manage_round_item(gen_random_uuid(),'create',NULL,'Rice',1,'a2110000-0000-4000-8000-000000000001')$$,'42501',NULL,'browser cannot invoke privileged item RPC');
SELECT throws_ok($$UPDATE public.distribution_rounds SET status='active'$$,'42501',NULL,'browser cannot bypass lifecycle rules');
SELECT throws_ok($$INSERT INTO public.round_items(round_id,item_name,quantity_per_family) VALUES(gen_random_uuid(),'Rice',1)$$,'42501',NULL,'browser item insert denied');
SELECT throws_ok($$UPDATE public.round_items SET quantity_per_family=2$$,'42501',NULL,'browser item update denied');
SELECT throws_ok($$DELETE FROM public.round_items$$,'42501',NULL,'browser item delete denied');
SELECT throws_ok($$UPDATE public.pickups SET picked_up_at=now()$$,'42501',NULL,'browser cannot rewrite pickup history');
SELECT throws_ok($$DELETE FROM public.pickups$$,'42501',NULL,'browser cannot erase pickup history');
SELECT throws_ok($$DELETE FROM public.round_beneficiaries$$,'42501',NULL,'browser cannot erase assignments');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT public.transition_distribution_round(gen_random_uuid(),'active',NULL)$$,'42501',NULL,'guest cannot invoke transition RPC');
SELECT throws_ok($$INSERT INTO public.round_items(round_id,item_name,quantity_per_family) VALUES(gen_random_uuid(),'Rice',1)$$,'42501',NULL,'guest direct item write denied');
RESET ROLE;
SELECT results_eq('SELECT * FROM public.round_beneficiaries ORDER BY id','SELECT * FROM aid211_assignments_before ORDER BY id','all historical assignment IDs/timestamps remain intact');
SELECT results_eq('SELECT * FROM public.pickups ORDER BY id','SELECT * FROM aid211_pickups_before ORDER BY id','all pickup IDs/verifiers/timestamps remain intact');
SELECT results_eq('SELECT * FROM private.request_keys ORDER BY actor,idempotency_key','SELECT * FROM aid211_keys_before ORDER BY actor,idempotency_key','all immutable request receipts remain intact');
SELECT results_eq('SELECT * FROM public.round_items ORDER BY id','SELECT * FROM aid211_items_before ORDER BY id','aid item history retained through completion/cancellation and failures');
SELECT * FROM finish();
ROLLBACK;
