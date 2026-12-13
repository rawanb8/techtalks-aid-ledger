-- AID-190: integrated R3/R4/R5 journey. Disposable synthetic Supabase ONLY.
-- All fixtures, audit rows and receipts roll back. No historical migration changes.
BEGIN;
SELECT no_plan();

INSERT INTO auth.users(id,email) VALUES
('a1900000-0000-4000-8000-000000000001','aid190-coordinator@example.test'),
('a1900000-0000-4000-8000-000000000002','aid190-volunteer@example.test'),
('a1900000-0000-4000-8000-000000000003','aid190-no-profile@example.test');
INSERT INTO public.users(id,full_name,role) VALUES
('a1900000-0000-4000-8000-000000000001','AID190 Synthetic Coordinator','coordinator'),
('a1900000-0000-4000-8000-000000000002','AID190 Synthetic Volunteer','volunteer');

-- Each independent scenario has its own ten households. No duplicate reversal.
CREATE TEMP TABLE aid190_households AS
SELECT scenario,n,('a1901000-0000-4000-8000-'||lpad((scenario*100+n)::text,12,'0'))::uuid AS id
FROM generate_series(1,9) scenario CROSS JOIN generate_series(1,10) n;
INSERT INTO public.beneficiaries(id,family_name,area,registered_by)
SELECT id,'AID190 Synthetic '||scenario||' '||n,'Test area',
'a1900000-0000-4000-8000-000000000001'::uuid FROM aid190_households;
CREATE TEMP TABLE aid190_rounds(scenario integer PRIMARY KEY,receipt jsonb,round_id uuid);
GRANT SELECT ON aid190_households TO service_role,authenticated;
GRANT SELECT,INSERT,UPDATE ON aid190_rounds TO service_role;
GRANT SELECT ON aid190_rounds TO authenticated;

SET LOCAL ROLE service_role;
INSERT INTO aid190_rounds(scenario,receipt)
SELECT scenario,public.create_distribution_round('AID190 Synthetic scenario '||scenario,DATE '2026-12-13',
array_agg(id ORDER BY n),'a1900000-0000-4000-8000-000000000001',
('a1902000-0000-4000-8000-'||lpad(scenario::text,12,'0'))::uuid)
FROM aid190_households WHERE n<=9 GROUP BY scenario;
UPDATE aid190_rounds SET round_id=(receipt->'round'->>'id')::uuid;
SELECT is(receipt->'stats','{"assigned":9,"completed":0,"pending":9}'::jsonb,
'protected planned creation has nine assignments: scenario '||scenario) FROM aid190_rounds;
SELECT is(public.transition_distribution_round(round_id,'active','a1900000-0000-4000-8000-000000000001')->'round'->>'status',
'active','protected activation: scenario '||scenario) FROM aid190_rounds;
SELECT is(public.assign_round_households(r.round_id,ARRAY[h.id],'a1900000-0000-4000-8000-000000000001')->>'added_count',
'1','tenth assigned while active: scenario '||r.scenario)
FROM aid190_rounds r JOIN aid190_households h USING(scenario) WHERE h.n=10;
RESET ROLE;

SELECT set_config('request.jwt.claims','{}',true);
SELECT set_config('request.jwt.claim.sub','a1900000-0000-4000-8000-000000000001',true);
SET LOCAL ROLE authenticated;
SELECT is(public.distribution_round_report(round_id)->'stats','{"assigned":10,"completed":0,"pending":10}'::jsonb,
'dedicated report before pickups: scenario '||scenario) FROM aid190_rounds;
RESET ROLE;

-- Real protected R4 check AND explicit confirm. There are no fixture pickup INSERTs.
SET LOCAL ROLE service_role;
SELECT is(public.verify_pickup(b.qr_token,r.round_id,'a1900000-0000-4000-8000-000000000002',false)->>'result',
'eligible','R4 read-only check: '||h.scenario||'/'||h.n)
FROM aid190_households h JOIN aid190_rounds r USING(scenario)
JOIN public.beneficiaries b ON b.id=h.id WHERE h.n<=6;
RESET ROLE;
SELECT is((SELECT count(*) FROM public.pickups p JOIN public.round_beneficiaries rb ON rb.id=p.round_beneficiary_id
JOIN aid190_rounds r ON r.round_id=rb.round_id),0::bigint,'checks created no pickups');
SET LOCAL ROLE service_role;
SELECT is(public.verify_pickup(b.qr_token,r.round_id,'a1900000-0000-4000-8000-000000000002',true)->>'result',
'completed','R4 explicit confirmation: '||h.scenario||'/'||h.n)
FROM aid190_households h JOIN aid190_rounds r USING(scenario)
JOIN public.beneficiaries b ON b.id=h.id WHERE h.n<=6;
RESET ROLE;
SELECT is((SELECT count(*) FROM public.pickups p JOIN public.round_beneficiaries rb ON rb.id=p.round_beneficiary_id
WHERE rb.round_id=r.round_id),6::bigint,'exactly six persisted pickups: scenario '||r.scenario) FROM aid190_rounds r;
CREATE TEMP TABLE aid190_six_pickups AS
SELECT p.* FROM public.pickups p JOIN public.round_beneficiaries rb ON rb.id=p.round_beneficiary_id
JOIN aid190_rounds r ON r.round_id=rb.round_id;
CREATE TEMP TABLE aid190_assignments AS
SELECT rb.* FROM public.round_beneficiaries rb JOIN aid190_rounds r ON r.round_id=rb.round_id;

SET LOCAL ROLE authenticated;
SELECT is(public.distribution_round_report(round_id)->'stats','{"assigned":10,"completed":6,"pending":4}'::jsonb,
'A: persisted integrated 10/6/4: scenario '||scenario) FROM aid190_rounds;
SELECT is(public.distribution_round_report(round_id)->'stats',public.distribution_round_stats(round_id),
'dedicated report agrees with existing stats RPC: scenario '||scenario) FROM aid190_rounds;
SELECT is(public.distribution_round_report(r.round_id)->'round',
jsonb_build_object('id',d.id,'name',d.name,'distribution_date',d.distribution_date,'status',d.status),
'report metadata matches persisted round: scenario '||r.scenario)
FROM aid190_rounds r JOIN public.distribution_rounds d ON d.id=r.round_id;
RESET ROLE;

-- Independent B/C/D/E/F/G. All status changes use supported protected operations.
INSERT INTO public.duplicate_reviews(id,beneficiary_id,matched_beneficiary_id,status)
SELECT ('a1903000-0000-4000-8000-'||lpad(h.scenario::text,12,'0'))::uuid,h.id,original.id,'pending'
FROM aid190_households h JOIN aid190_households original ON original.scenario=h.scenario AND original.n=3
WHERE (h.scenario IN (3,5) AND h.n=7) OR (h.scenario=4 AND h.n=2);
SET LOCAL ROLE service_role;
SELECT is(public.change_beneficiary_status(id,'inactive','a1900000-0000-4000-8000-000000000001')->>'status',
'inactive','B/D/F/G supported deactivation: '||scenario||'/'||n)
FROM aid190_households WHERE (scenario IN (2,7) AND n=7) OR (scenario=4 AND n=1) OR (scenario=6 AND n>=7);
SELECT public.review_duplicate(('a1903000-0000-4000-8000-'||lpad(scenario::text,12,'0'))::uuid,
'confirmed','a1900000-0000-4000-8000-000000000001') FROM aid190_rounds WHERE scenario IN (3,4);
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT is(public.distribution_round_report(round_id)->'stats',
CASE WHEN scenario IN (2,3,7) THEN '{"assigned":10,"completed":6,"pending":3}'::jsonb
WHEN scenario=6 THEN '{"assigned":10,"completed":6,"pending":0}'::jsonb
ELSE '{"assigned":10,"completed":6,"pending":4}'::jsonb END,
'independent eligibility semantics: scenario '||scenario) FROM aid190_rounds WHERE scenario<=7;
RESET ROLE;
SELECT is((SELECT status FROM public.beneficiaries WHERE id=h.id),'duplicate',
'C/D duplicate decision persisted: scenario '||h.scenario) FROM aid190_households h
WHERE (scenario=3 AND n=7) OR (scenario=4 AND n=2);
SELECT is((SELECT status FROM public.beneficiaries WHERE id=h.id),'active','E pending review keeps household active')
FROM aid190_households h WHERE scenario=5 AND n=7;
SET LOCAL ROLE service_role;
SELECT is(public.change_beneficiary_status(id,'active','a1900000-0000-4000-8000-000000000001')->>'status',
'active','G legitimately restore inactive household') FROM aid190_households WHERE scenario=7 AND n=7;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT is(public.distribution_round_report(round_id)->'stats','{"assigned":10,"completed":6,"pending":4}'::jsonb,
'G restoration raises pending without reassigning') FROM aid190_rounds WHERE scenario=7;
RESET ROLE;

-- Refresh scenario 8: complete seventh, reconcile lost response, then explicitly repeat.
SET LOCAL ROLE service_role;
SELECT is(public.verify_pickup(b.qr_token,r.round_id,'a1900000-0000-4000-8000-000000000002',false)->>'result',
'eligible','seventh check') FROM aid190_rounds r JOIN aid190_households h USING(scenario)
JOIN public.beneficiaries b ON b.id=h.id WHERE h.scenario=8 AND h.n=7;
SELECT is(public.verify_pickup(b.qr_token,r.round_id,'a1900000-0000-4000-8000-000000000002',true)->>'result',
'completed','seventh protected pickup') FROM aid190_rounds r JOIN aid190_households h USING(scenario)
JOIN public.beneficiaries b ON b.id=h.id WHERE h.scenario=8 AND h.n=7;
SELECT is(public.read_pickup_status(b.qr_token,r.round_id,'a1900000-0000-4000-8000-000000000002')->>'result',
'completed','lost-response recovery reads existing pickup') FROM aid190_rounds r JOIN aid190_households h USING(scenario)
JOIN public.beneficiaries b ON b.id=h.id WHERE h.scenario=8 AND h.n=7;
SELECT is(public.verify_pickup(b.qr_token,r.round_id,'a1900000-0000-4000-8000-000000000002',true)->>'result',
'already_collected','explicit repeat never records twice') FROM aid190_rounds r JOIN aid190_households h USING(scenario)
JOIN public.beneficiaries b ON b.id=h.id WHERE h.scenario=8 AND h.n=7;
SELECT is(public.verify_pickup('a1909999-0000-4000-8000-000000000099',round_id,
'a1900000-0000-4000-8000-000000000002',true)->>'result','not_found','failed unknown-card confirmation')
FROM aid190_rounds WHERE scenario=8;
SELECT is(public.verify_pickup(b.qr_token,r.round_id,'a1900000-0000-4000-8000-000000000002',true)->>'result',
'ineligible','failed inactive-household confirmation') FROM aid190_rounds r JOIN aid190_households h USING(scenario)
JOIN public.beneficiaries b ON b.id=h.id WHERE h.scenario=2 AND h.n=7;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT is(public.distribution_round_report(round_id)->'stats','{"assigned":10,"completed":7,"pending":3}'::jsonb,
'refreshed report after pickup/recovery/repeat/failure') FROM aid190_rounds WHERE scenario=8;
RESET ROLE;
SELECT is((SELECT count(*) FROM public.pickups p JOIN public.round_beneficiaries rb ON rb.id=p.round_beneficiary_id
WHERE rb.round_id=r.round_id),7::bigint,'exactly seven persisted pickups after repeat and recovery')
FROM aid190_rounds r WHERE scenario=8;

-- All collected through R4, not direct inserts.
SET LOCAL ROLE service_role;
SELECT is(public.verify_pickup(b.qr_token,r.round_id,'a1900000-0000-4000-8000-000000000002',true)->>'result',
'completed','remaining all-collected pickup '||h.n) FROM aid190_rounds r JOIN aid190_households h USING(scenario)
JOIN public.beneficiaries b ON b.id=h.id WHERE h.scenario=9 AND h.n>=7;
SELECT is(public.transition_distribution_round(round_id,'completed','a1900000-0000-4000-8000-000000000001')->'round'->>'status',
'completed','protected completion preserves historical round') FROM aid190_rounds WHERE scenario=4;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT is(public.distribution_round_report(round_id)->'stats','{"assigned":10,"completed":10,"pending":0}'::jsonb,
'all assigned households collected') FROM aid190_rounds WHERE scenario=9;
SELECT is(public.distribution_round_report(round_id)->'stats','{"assigned":10,"completed":6,"pending":4}'::jsonb,
'D historical pickups and pending survive completion') FROM aid190_rounds WHERE scenario=4;
RESET ROLE;

-- Add a protected empty planned round, then cancel it without inventing an edge.
SET LOCAL ROLE service_role;
INSERT INTO aid190_rounds(scenario,receipt) VALUES (10,public.create_distribution_round('AID190 Synthetic empty',
DATE '2026-12-13','{}'::uuid[],'a1900000-0000-4000-8000-000000000001','a1902000-0000-4000-8000-000000000010'));
UPDATE aid190_rounds SET round_id=(receipt->'round'->>'id')::uuid WHERE scenario=10;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT is(public.distribution_round_report(round_id)->'stats','{"assigned":0,"completed":0,"pending":0}'::jsonb,
'existing planned empty round') FROM aid190_rounds WHERE scenario=10;
SELECT is(public.distribution_round_report(round_id)->'round'->>'status','planned','planned metadata')
FROM aid190_rounds WHERE scenario=10;
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT public.transition_distribution_round(round_id,'cancelled','a1900000-0000-4000-8000-000000000001')
FROM aid190_rounds WHERE scenario=10;
RESET ROLE;

-- Snapshot business state after intentional mutations, before report/security probes.
CREATE TEMP TABLE aid190_before_reads AS
SELECT 'pickups' AS label,to_jsonb(p) AS data FROM public.pickups p
UNION ALL SELECT 'assignments',to_jsonb(rb) FROM public.round_beneficiaries rb
UNION ALL SELECT 'rounds',to_jsonb(r) FROM public.distribution_rounds r
UNION ALL SELECT 'households',to_jsonb(b) FROM public.beneficiaries b
UNION ALL SELECT 'users',to_jsonb(u) FROM public.users u
UNION ALL SELECT 'items',to_jsonb(i) FROM public.round_items i
UNION ALL SELECT 'reviews',to_jsonb(d) FROM public.duplicate_reviews d
UNION ALL SELECT 'receipts',to_jsonb(k) FROM private.request_keys k
UNION ALL SELECT 'status_events',to_jsonb(e) FROM private.beneficiary_status_events e;
SET LOCAL ROLE authenticated;
SELECT is(public.distribution_round_report(round_id)->'round'->>'status','cancelled','cancelled report accessible')
FROM aid190_rounds WHERE scenario=10;
SELECT is(public.distribution_round_report(round_id),public.distribution_round_report(round_id),
'repeat read is stable: scenario '||scenario) FROM aid190_rounds;
-- Independent persisted-state oracle: classify each assignment without the stats helper.
SELECT is(public.distribution_round_report(r.round_id)->'stats',
jsonb_build_object('assigned',(SELECT count(*) FROM public.round_beneficiaries rb WHERE rb.round_id=r.round_id),
'completed',(SELECT count(*) FROM public.round_beneficiaries rb WHERE rb.round_id=r.round_id
AND EXISTS (SELECT 1 FROM public.pickups p WHERE p.round_beneficiary_id=rb.id)),
'pending',(SELECT count(*) FROM public.round_beneficiaries rb JOIN public.beneficiaries b ON b.id=rb.beneficiary_id
WHERE rb.round_id=r.round_id AND b.status='active'
AND NOT EXISTS (SELECT 1 FROM public.pickups p WHERE p.round_beneficiary_id=rb.id))),
'report matches independent persisted-record oracle: scenario '||scenario) FROM aid190_rounds r;
SELECT throws_ok($$SELECT public.distribution_round_report('a1909999-0000-4000-8000-000000000099')$$,
'AL404',NULL,'unknown round is not all-zero success');
SELECT throws_ok($$SELECT public.distribution_round_report(NULL)$$,'AL400',NULL,'authorized null input rejected');
SELECT set_config('request.jwt.claim.sub','a1900000-0000-4000-8000-000000000002',true);
SELECT set_config('request.jwt.claims','{"role":"coordinator","app_metadata":{"role":"coordinator"},"user_metadata":{"role":"coordinator"}}',true);
SELECT throws_ok(format('SELECT public.distribution_round_report(%L::uuid)',round_id),'AL403',NULL,
'forged metadata cannot grant report access: scenario '||scenario) FROM aid190_rounds;
SELECT throws_ok($$SELECT public.distribution_round_report(NULL)$$,'AL403',NULL,'volunteer denied before validation');
SELECT throws_ok($$SELECT public.distribution_round_report('a1909999-0000-4000-8000-000000000099')$$,
'AL403',NULL,'volunteer cannot probe existence');
SELECT set_config('request.jwt.claim.sub','a1900000-0000-4000-8000-000000000003',true);
SELECT throws_ok($$SELECT public.distribution_round_report(NULL)$$,'AL403',NULL,'missing profile denied before validation');
SELECT set_config('request.jwt.claim.sub','',true);
SELECT set_config('request.jwt.claims','{}',true);
SELECT throws_ok($$SELECT public.distribution_round_report(NULL)$$,'AL403',NULL,'missing identity denied');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT public.distribution_round_report(NULL)$$,'42501',NULL,'guest has no RPC execution grant');
RESET ROLE;

SELECT results_eq('SELECT * FROM public.round_beneficiaries rb WHERE rb.id IN (SELECT id FROM aid190_assignments) ORDER BY id',
'SELECT * FROM aid190_assignments ORDER BY id','every original assignment identity and timestamp retained');
SELECT results_eq('SELECT * FROM public.pickups p WHERE p.id IN (SELECT id FROM aid190_six_pickups) ORDER BY id',
'SELECT * FROM aid190_six_pickups ORDER BY id','all original pickups unchanged after household/lifecycle changes');
SELECT results_eq($$SELECT 'pickups' AS label,to_jsonb(p) AS data FROM public.pickups p
UNION ALL SELECT 'assignments',to_jsonb(rb) FROM public.round_beneficiaries rb
UNION ALL SELECT 'rounds',to_jsonb(r) FROM public.distribution_rounds r
UNION ALL SELECT 'households',to_jsonb(b) FROM public.beneficiaries b
UNION ALL SELECT 'users',to_jsonb(u) FROM public.users u
UNION ALL SELECT 'items',to_jsonb(i) FROM public.round_items i
UNION ALL SELECT 'reviews',to_jsonb(d) FROM public.duplicate_reviews d
UNION ALL SELECT 'receipts',to_jsonb(k) FROM private.request_keys k
UNION ALL SELECT 'status_events',to_jsonb(e) FROM private.beneficiary_status_events e ORDER BY label,data$$,
'SELECT * FROM aid190_before_reads ORDER BY label,data','reads and denials changed no business or audit rows');
SELECT * FROM finish();
ROLLBACK;
