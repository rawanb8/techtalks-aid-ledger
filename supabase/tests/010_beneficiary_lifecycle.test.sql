-- AID-212. Synthetic rows, rolled back after the assertions.
BEGIN;
SELECT plan(14);

INSERT INTO auth.users(id,email) VALUES
('a2120000-0000-4000-8000-000000000001','aid212-coordinator@example.test'),
('a2120000-0000-4000-8000-000000000002','aid212-volunteer@example.test');
INSERT INTO public.users(id,full_name,role) VALUES
('a2120000-0000-4000-8000-000000000001','Synthetic Coordinator','coordinator'),
('a2120000-0000-4000-8000-000000000002','Synthetic Volunteer','volunteer');
INSERT INTO public.beneficiaries(id,family_name,area,registered_by,status) VALUES
('a2121000-0000-4000-8000-000000000001','Synthetic Cedar','Test area','a2120000-0000-4000-8000-000000000001','active'),
('a2121000-0000-4000-8000-000000000002','Synthetic Pine','Test area','a2120000-0000-4000-8000-000000000001','duplicate');
INSERT INTO public.distribution_rounds(id,name,distribution_date,status,created_by) VALUES
('a2122000-0000-4000-8000-000000000001','Synthetic completed round','2026-12-13','completed','a2120000-0000-4000-8000-000000000001'),
('a2122000-0000-4000-8000-000000000002','Synthetic active round','2026-12-13','active','a2120000-0000-4000-8000-000000000001');
INSERT INTO public.round_beneficiaries(id,round_id,beneficiary_id) VALUES
('a2123000-0000-4000-8000-000000000001','a2122000-0000-4000-8000-000000000001','a2121000-0000-4000-8000-000000000001');
INSERT INTO public.pickups(id,round_beneficiary_id,verified_by,picked_up_at) VALUES
('a2124000-0000-4000-8000-000000000001','a2123000-0000-4000-8000-000000000001','a2120000-0000-4000-8000-000000000002','2026-12-13T10:00:00Z');

SELECT ok(NOT has_function_privilege('anon','public.change_beneficiary_status(uuid,text,uuid)','EXECUTE'),
  'anonymous callers cannot execute lifecycle RPC');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a2120000-0000-4000-8000-000000000001',true);
SELECT throws_ok($$SELECT public.change_beneficiary_status('a2121000-0000-4000-8000-000000000001','inactive','a2120000-0000-4000-8000-000000000001')$$,'42501',NULL,'browser cannot execute privileged RPC');
SELECT throws_ok($$UPDATE public.beneficiaries SET status='inactive'$$,'42501',NULL,'browser cannot bypass the lifecycle RPC');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT throws_ok($$SELECT public.change_beneficiary_status('a2121000-0000-4000-8000-000000000001','inactive','a2120000-0000-4000-8000-000000000002')$$,'AL403',NULL,'trusted call with a volunteer actor is denied');
SELECT throws_ok($$SELECT public.change_beneficiary_status('a2121000-0000-4000-8000-000000000001','duplicate','a2120000-0000-4000-8000-000000000001')$$,'AL400',NULL,'lifecycle cannot create duplicate status');
SELECT throws_ok($$SELECT public.change_beneficiary_status('a2121000-0000-4000-8000-000000000002','active','a2120000-0000-4000-8000-000000000001')$$,'AL409',NULL,'cannot reactivate a confirmed duplicate');
SELECT throws_ok($$SELECT public.change_beneficiary_status('a2121000-0000-4000-8000-000000000099','active','a2120000-0000-4000-8000-000000000001')$$,'AL404',NULL,'missing household rejected');
SELECT is(public.change_beneficiary_status('a2121000-0000-4000-8000-000000000001','inactive','a2120000-0000-4000-8000-000000000001')->>'status','inactive','coordinator can deactivate');
SELECT throws_ok($$SELECT public.change_beneficiary_status('a2121000-0000-4000-8000-000000000001','inactive','a2120000-0000-4000-8000-000000000001')$$,'AL409',NULL,'repeat transition is rejected');
SELECT throws_ok($$SELECT public.assign_round_households('a2122000-0000-4000-8000-000000000002',ARRAY['a2121000-0000-4000-8000-000000000001']::uuid[],'a2120000-0000-4000-8000-000000000001')$$,'AL409',NULL,'inactive household cannot receive new assignment');
SELECT is(public.change_beneficiary_status('a2121000-0000-4000-8000-000000000001','active','a2120000-0000-4000-8000-000000000001')->>'status','active','coordinator can reactivate');
SELECT is(public.assign_round_households('a2122000-0000-4000-8000-000000000002',ARRAY['a2121000-0000-4000-8000-000000000001']::uuid[],'a2120000-0000-4000-8000-000000000001')->>'added_count','1','reactivation restores assignment eligibility');
RESET ROLE;
SELECT is((SELECT picked_up_at FROM public.pickups WHERE id='a2124000-0000-4000-8000-000000000001' AND round_beneficiary_id='a2123000-0000-4000-8000-000000000001' AND verified_by='a2120000-0000-4000-8000-000000000002'),'2026-12-13T10:00:00Z'::timestamptz,'pickup identity, verifier and timestamp are preserved');
SELECT is((SELECT array_agg(from_status || '->' || to_status ORDER BY changed_at)
 FROM private.beneficiary_status_events WHERE beneficiary_id='a2121000-0000-4000-8000-000000000001'
 AND changed_by='a2120000-0000-4000-8000-000000000001'),
 ARRAY['active->inactive','inactive->active'],'only successful transitions are audited against the trusted actor');
SELECT * FROM finish();
ROLLBACK;
