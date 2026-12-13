-- AID-189. Execute only in an isolated synthetic Supabase database with all migrations.
BEGIN;
SELECT no_plan();
INSERT INTO auth.users(id,email) VALUES
('f1890000-0000-4000-8000-000000000001','aid189-coordinator@example.test'),
('f1890000-0000-4000-8000-000000000002','aid189-volunteer@example.test'),
('f1890000-0000-4000-8000-000000000003','aid189-no-profile@example.test');
INSERT INTO public.users(id,full_name,role) VALUES
('f1890000-0000-4000-8000-000000000001','AID189 Coordinator','coordinator'),
('f1890000-0000-4000-8000-000000000002','AID189 Volunteer','volunteer');
INSERT INTO public.beneficiaries(id,family_name,area,registered_by)
SELECT ('f1891000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
'AID189 Synthetic '||n,'Test area','f1890000-0000-4000-8000-000000000001'::uuid FROM generate_series(1,10) n;
INSERT INTO public.distribution_rounds(id,name,distribution_date,status,created_by) VALUES
('f1892000-0000-4000-8000-000000000001','AID189 main',DATE '2026-12-13','active','f1890000-0000-4000-8000-000000000001'),
('f1892000-0000-4000-8000-000000000002','AID189 empty',DATE '2026-12-13','planned','f1890000-0000-4000-8000-000000000001');
INSERT INTO public.round_beneficiaries(round_id,beneficiary_id)
SELECT 'f1892000-0000-4000-8000-000000000001',id FROM public.beneficiaries
WHERE id BETWEEN 'f1891000-0000-4000-8000-000000000001' AND 'f1891000-0000-4000-8000-000000000010';

SELECT ok(has_function_privilege('authenticated','public.distribution_round_report(uuid)','EXECUTE'),'authenticated can reach guarded report RPC');
SELECT ok(NOT has_function_privilege('anon','public.distribution_round_report(uuid)','EXECUTE'),'guest has no report grant');
SELECT ok(NOT has_function_privilege('service_role','public.distribution_round_report(uuid)','EXECUTE'),'report does not expose a service-role actor route');
SELECT ok(NOT has_function_privilege('authenticated','private.round_stats(uuid)','EXECUTE'),'private stats helper stays private');
SELECT ok(NOT has_table_privilege('authenticated','public.pickups','INSERT'),'report adds no pickup write privilege');
SELECT ok((SELECT prosecdef AND provolatile='s' AND proconfig @> ARRAY['search_path=""']
FROM pg_catalog.pg_proc WHERE oid='public.distribution_round_report(uuid)'::regprocedure),
'report is STABLE SECURITY DEFINER with empty search path');
SELECT is((SELECT provolatile::text FROM pg_catalog.pg_proc WHERE oid='private.round_stats(uuid)'::regprocedure),'s','nested stats shares STABLE calling-query snapshot');
SELECT is((SELECT pronargs::integer FROM pg_catalog.pg_proc WHERE oid='public.distribution_round_report(uuid)'::regprocedure),1,'only round input; no actor or role argument');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{}',true);
SELECT set_config('request.jwt.claim.sub','f1890000-0000-4000-8000-000000000001',true);
SELECT is(public.distribution_round_report('f1892000-0000-4000-8000-000000000001')->'stats',
'{"assigned":10,"completed":0,"pending":10}'::jsonb,'zero pickups');
SELECT is(public.distribution_round_report('f1892000-0000-4000-8000-000000000002'),
'{"round":{"id":"f1892000-0000-4000-8000-000000000002","name":"AID189 empty","distribution_date":"2026-12-13","status":"planned"},"stats":{"assigned":0,"completed":0,"pending":0}}'::jsonb,'existing empty round returns minimal metadata and zeros');
SELECT throws_ok($$SELECT public.distribution_round_report(NULL)$$,'AL400',NULL,'null input rejected for coordinator');
SELECT throws_ok($$SELECT public.distribution_round_report('f1892000-0000-4000-8000-000000000099')$$,'AL404',NULL,'unknown round differs from existing empty round');
RESET ROLE;

-- Persist synthetic pickups directly as existing SQL suites do; no R4 implementation.
INSERT INTO public.pickups(round_beneficiary_id,verified_by)
SELECT id,'f1890000-0000-4000-8000-000000000002' FROM public.round_beneficiaries
WHERE round_id='f1892000-0000-4000-8000-000000000001'
AND beneficiary_id <= 'f1891000-0000-4000-8000-000000000006';
INSERT INTO public.duplicate_reviews(id,beneficiary_id,matched_beneficiary_id,status) VALUES
('f1893000-0000-4000-8000-000000000001','f1891000-0000-4000-8000-000000000007','f1891000-0000-4000-8000-000000000001','pending');
SET LOCAL ROLE authenticated;
SELECT is(public.distribution_round_report('f1892000-0000-4000-8000-000000000001')->'stats',
'{"assigned":10,"completed":6,"pending":4}'::jsonb,'10/6/4 including active household with pending review');
SELECT is(public.distribution_round_report('f1892000-0000-4000-8000-000000000001')->'stats',
public.distribution_round_stats('f1892000-0000-4000-8000-000000000001'),'report matches existing coordinator stats RPC');
RESET ROLE;

UPDATE public.beneficiaries SET status='inactive' WHERE id='f1891000-0000-4000-8000-000000000007';
SET LOCAL ROLE authenticated;
SELECT is(public.distribution_round_report('f1892000-0000-4000-8000-000000000001')->'stats',
'{"assigned":10,"completed":6,"pending":3}'::jsonb,'inactive uncollected household gives one ineligible gap');
RESET ROLE;
UPDATE public.beneficiaries SET status='duplicate' WHERE id='f1891000-0000-4000-8000-000000000007';
UPDATE public.beneficiaries SET status='inactive' WHERE id='f1891000-0000-4000-8000-000000000001';
UPDATE public.beneficiaries SET status='duplicate' WHERE id='f1891000-0000-4000-8000-000000000002';
SET LOCAL ROLE authenticated;
SELECT is(public.distribution_round_report('f1892000-0000-4000-8000-000000000001')->'stats',
'{"assigned":10,"completed":6,"pending":3}'::jsonb,'duplicate uncollected excluded; inactive and duplicate collected remain completed');
RESET ROLE;
UPDATE public.beneficiaries SET status='active' WHERE id='f1891000-0000-4000-8000-000000000007';
INSERT INTO public.pickups(round_beneficiary_id,verified_by)
SELECT id,'f1890000-0000-4000-8000-000000000002' FROM public.round_beneficiaries
WHERE round_id='f1892000-0000-4000-8000-000000000001' AND beneficiary_id='f1891000-0000-4000-8000-000000000007';
SET LOCAL ROLE authenticated;
SELECT is(public.distribution_round_report('f1892000-0000-4000-8000-000000000001')->'stats',
'{"assigned":10,"completed":7,"pending":3}'::jsonb,'next report refresh observes persisted pickup');
RESET ROLE;

UPDATE public.distribution_rounds SET status='planned' WHERE id='f1892000-0000-4000-8000-000000000001';
SELECT is(public.distribution_round_report('f1892000-0000-4000-8000-000000000001')->'round'->>'status','planned','planned round report');
SELECT is(public.distribution_round_report('f1892000-0000-4000-8000-000000000001')->'stats','{"assigned":10,"completed":7,"pending":3}'::jsonb,'planned status preserves historical counts and workload');
UPDATE public.distribution_rounds SET status='completed' WHERE id='f1892000-0000-4000-8000-000000000001';
SELECT is(public.distribution_round_report('f1892000-0000-4000-8000-000000000001')->'round'->>'status','completed','completed round report');
SELECT is(public.distribution_round_report('f1892000-0000-4000-8000-000000000001')->'stats','{"assigned":10,"completed":7,"pending":3}'::jsonb,'lifecycle completion does not zero pending');
UPDATE public.distribution_rounds SET status='cancelled' WHERE id='f1892000-0000-4000-8000-000000000001';
SELECT is(public.distribution_round_report('f1892000-0000-4000-8000-000000000001')->'round'->>'status','cancelled','cancelled round report');
SELECT is(public.distribution_round_report('f1892000-0000-4000-8000-000000000001')->'stats','{"assigned":10,"completed":7,"pending":3}'::jsonb,'cancellation does not erase history/workload');
INSERT INTO public.pickups(round_beneficiary_id,verified_by)
SELECT rb.id,'f1890000-0000-4000-8000-000000000002' FROM public.round_beneficiaries rb
WHERE rb.round_id='f1892000-0000-4000-8000-000000000001'
AND NOT EXISTS (SELECT 1 FROM public.pickups p WHERE p.round_beneficiary_id=rb.id);
SELECT is(public.distribution_round_report('f1892000-0000-4000-8000-000000000001')->'stats',
'{"assigned":10,"completed":10,"pending":0}'::jsonb,'all completed retains ten assignments');

-- Snapshot every business table before repeated reads; no report may mutate them.
CREATE TEMP TABLE aid189_assignments AS TABLE public.round_beneficiaries;
CREATE TEMP TABLE aid189_pickups AS TABLE public.pickups;
CREATE TEMP TABLE aid189_households AS TABLE public.beneficiaries;
CREATE TEMP TABLE aid189_rounds AS TABLE public.distribution_rounds;
CREATE TEMP TABLE aid189_receipts AS TABLE private.request_keys;
CREATE TEMP TABLE aid189_reviews AS TABLE public.duplicate_reviews;
CREATE TEMP TABLE aid189_users AS TABLE public.users;
CREATE TEMP TABLE aid189_items AS TABLE public.round_items;
SET LOCAL ROLE authenticated;
SELECT is(public.distribution_round_report('f1892000-0000-4000-8000-000000000001')->'stats',
public.distribution_round_stats('f1892000-0000-4000-8000-000000000001'),'repeated read keeps shared totals');
SELECT set_config('request.jwt.claim.sub','f1890000-0000-4000-8000-000000000002',true);
SELECT throws_ok($$SELECT public.distribution_round_report('f1892000-0000-4000-8000-000000000001')$$,'AL403',NULL,'volunteer denied existing round');
SELECT throws_ok($$SELECT public.distribution_round_report('f1892000-0000-4000-8000-000000000099')$$,'AL403',NULL,'volunteer cannot probe unknown round');
SELECT throws_ok($$SELECT public.distribution_round_report(NULL)$$,'AL403',NULL,'volunteer authorization precedes input validation');
SELECT set_config('request.jwt.claim.sub','f1890000-0000-4000-8000-000000000003',true);
SELECT throws_ok($$SELECT public.distribution_round_report('f1892000-0000-4000-8000-000000000001')$$,'AL403',NULL,'missing profile denied');
SELECT throws_ok($$SELECT public.distribution_round_report('f1892000-0000-4000-8000-000000000099')$$,'AL403',NULL,'missing profile cannot probe unknown round');
SELECT set_config('request.jwt.claim.sub','',true);
SELECT throws_ok($$SELECT public.distribution_round_report('f1892000-0000-4000-8000-000000000001')$$,'AL403',NULL,'no authenticated identity denied');
SELECT throws_ok($$SELECT public.distribution_round_report('f1892000-0000-4000-8000-000000000099')$$,'AL403',NULL,'missing identity cannot probe unknown round');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT public.distribution_round_report('f1892000-0000-4000-8000-000000000001')$$,'42501',NULL,'guest execute denied');
SELECT throws_ok($$SELECT public.distribution_round_report('f1892000-0000-4000-8000-000000000099')$$,'42501',NULL,'guest cannot probe unknown round');
RESET ROLE;
SELECT results_eq('SELECT * FROM public.round_beneficiaries ORDER BY id','SELECT * FROM aid189_assignments ORDER BY id','assignment history unchanged by reads');
SELECT results_eq('SELECT * FROM public.pickups ORDER BY id','SELECT * FROM aid189_pickups ORDER BY id','pickup history unchanged by reads');
SELECT results_eq('SELECT * FROM public.beneficiaries ORDER BY id','SELECT * FROM aid189_households ORDER BY id','households unchanged by reads');
SELECT results_eq('SELECT * FROM public.distribution_rounds ORDER BY id','SELECT * FROM aid189_rounds ORDER BY id','round metadata unchanged by reads');
SELECT results_eq('SELECT * FROM private.request_keys ORDER BY actor,idempotency_key','SELECT * FROM aid189_receipts ORDER BY actor,idempotency_key','mutation receipts unchanged by reads');
SELECT results_eq('SELECT * FROM public.duplicate_reviews ORDER BY id','SELECT * FROM aid189_reviews ORDER BY id','reviews unchanged by reads');
SELECT results_eq('SELECT * FROM public.users ORDER BY id','SELECT * FROM aid189_users ORDER BY id','staff profiles unchanged by reads');
SELECT results_eq('SELECT * FROM public.round_items ORDER BY id','SELECT * FROM aid189_items ORDER BY id','round items unchanged by reads');
SELECT * FROM finish();
ROLLBACK;
