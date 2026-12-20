-- Run only in a disposable synthetic database after ordered migrations.
BEGIN;
SELECT no_plan();
INSERT INTO auth.users(id,email) VALUES
 ('a2150000-0000-4000-8000-000000000001','aid215-vol@example.test'),
 ('a2150000-0000-4000-8000-000000000002','aid215-coord@example.test');
INSERT INTO public.users(id,full_name,role) VALUES
 ('a2150000-0000-4000-8000-000000000001','Synthetic Volunteer','volunteer'),
 ('a2150000-0000-4000-8000-000000000002','Synthetic Coordinator','coordinator');
CREATE TEMP TABLE receipts(label text PRIMARY KEY, data jsonb);
INSERT INTO receipts VALUES ('first',public.register_beneficiary_keyed('Recovery Family', '+96170123456', 'Tyre','a2150000-0000-4000-8000-000000000001','a2151000-0000-4000-8000-000000000001'));
INSERT INTO receipts VALUES ('similar',public.register_beneficiary_keyed('Recovery Family', '+96170123456', 'Tyre','a2150000-0000-4000-8000-000000000001','a2151000-0000-4000-8000-000000000002'));
SELECT ok(jsonb_array_length((SELECT data FROM receipts WHERE label='similar')->'possible_duplicates') > 0,'different logical key preserves duplicate warning');
SELECT is(public.register_beneficiary_keyed(' Recovery   Family ', '+96170123456', ' Tyre ','a2150000-0000-4000-8000-000000000001','a2151000-0000-4000-8000-000000000002'), (SELECT data || '{"replayed":true}' FROM receipts WHERE label='similar'), 'normalized replay preserves QR and warnings');
SELECT is((SELECT count(*) FROM public.beneficiaries WHERE registered_by='a2150000-0000-4000-8000-000000000001'),2::bigint,'one household per logical key');
SELECT is((SELECT count(*) FROM public.duplicate_reviews WHERE beneficiary_id=(SELECT (data->>'id')::uuid FROM receipts WHERE label='similar') AND matched_beneficiary_id=(SELECT (data->>'id')::uuid FROM receipts WHERE label='first')),1::bigint,'replay does not duplicate reviews');
SELECT throws_ok($$SELECT public.register_beneficiary_keyed('Changed Family', '+96170123456', 'Tyre','a2150000-0000-4000-8000-000000000001','a2151000-0000-4000-8000-000000000002')$$,'AL409',NULL,'changed payload conflicts');
SELECT is(public.recover_registration_receipt('a2150000-0000-4000-8000-000000000002','a2151000-0000-4000-8000-000000000002'),NULL::jsonb,'another actor cannot recover receipt');
INSERT INTO receipts VALUES ('other',public.register_beneficiary_keyed('Recovery Family', '+96170123456', 'Tyre','a2150000-0000-4000-8000-000000000002','a2151000-0000-4000-8000-000000000002'));
SELECT isnt((SELECT data->>'id' FROM receipts WHERE label='other'),(SELECT data->>'id' FROM receipts WHERE label='similar'),'same UUID isolated by actor');
SELECT is(public.recover_registration_receipt('a2150000-0000-4000-8000-000000000002','a2151000-0000-4000-8000-000000000002'),(SELECT data - 'replayed' FROM receipts WHERE label='other'),'coordinator recovers own QR');
SELECT throws_ok($$SELECT public.register_beneficiary_keyed('!',NULL,'Tyre','a2150000-0000-4000-8000-000000000001','a2151000-0000-4000-8000-000000000003')$$,'AL400',NULL,'invalid request fails');
SELECT is(public.recover_registration_receipt('a2150000-0000-4000-8000-000000000001','a2151000-0000-4000-8000-000000000003'),NULL::jsonb,'failed claim rolled back');
SELECT ok(NOT has_function_privilege('authenticated','public.register_beneficiary_keyed(text,text,text,uuid,uuid)','EXECUTE'),'browser cannot register directly');
SELECT ok(NOT has_function_privilege('authenticated','public.recover_registration_receipt(uuid,uuid)','EXECUTE'),'browser cannot recover directly');
SELECT ok(NOT has_table_privilege('authenticated','private.registration_request_keys','SELECT'),'browser cannot read receipt table');
SELECT * FROM finish();
ROLLBACK;
