-- Run ONLY on a disposable database after all migrations. Synthetic fixtures,
-- rolled back. This suite is not a substitute for executing the real stack.
BEGIN;
SELECT plan(12);

INSERT INTO auth.users (id, email) VALUES
    ('55555555-1111-4111-8111-111111111111', 'integration-coordinator@example.test');
INSERT INTO public.users (id, full_name, role) VALUES
    ('55555555-1111-4111-8111-111111111111', 'Synthetic Coordinator', 'coordinator');
INSERT INTO public.beneficiaries (id, family_name, area, registered_by) VALUES
    ('55555555-2222-4222-8222-222222222221', 'Synthetic Original', 'Beirut', '55555555-1111-4111-8111-111111111111'),
    ('55555555-2222-4222-8222-222222222222', 'Synthetic Newer', 'Beirut', '55555555-1111-4111-8111-111111111111'),
    ('55555555-2222-4222-8222-222222222223', 'Synthetic Other', 'Beirut', '55555555-1111-4111-8111-111111111111');
INSERT INTO public.duplicate_reviews (id, beneficiary_id, matched_beneficiary_id, match_score, match_reasons) VALUES
    ('55555555-3333-4333-8333-333333333331', '55555555-2222-4222-8222-222222222222', '55555555-2222-4222-8222-222222222221', 0.6, '{same_name,same_area}'),
    ('55555555-3333-4333-8333-333333333332', '55555555-2222-4222-8222-222222222222', '55555555-2222-4222-8222-222222222223', 0.5, '{same_phone}');
INSERT INTO public.distribution_rounds (id, name, distribution_date, status, created_by) VALUES
    ('55555555-4444-4444-8444-444444444444', 'Synthetic Historical Round', '2026-11-01', 'completed', '55555555-1111-4111-8111-111111111111');
INSERT INTO public.round_beneficiaries (id, round_id, beneficiary_id) VALUES
    ('55555555-5555-4555-8555-555555555555', '55555555-4444-4444-8444-444444444444', '55555555-2222-4222-8222-222222222222');
INSERT INTO public.pickups (id, round_beneficiary_id, verified_by, picked_up_at) VALUES
    ('55555555-6666-4666-8666-666666666666', '55555555-5555-4555-8555-555555555555', '55555555-1111-4111-8111-111111111111', '2026-11-01T12:00:00Z');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"55555555-1111-4111-8111-111111111111"}', true);
SELECT is((SELECT count(*) FROM public.duplicate_review_details WHERE beneficiary_id = '55555555-2222-4222-8222-222222222222' AND review_status = 'pending'), 2::bigint,
    'coordinator read model exposes both pending pairs');
RESET ROLE;

SELECT is(public.review_duplicate('55555555-3333-4333-8333-333333333331', 'confirmed', '55555555-1111-4111-8111-111111111111') ->> 'beneficiary_status', 'duplicate',
    'confirmation returns the persisted duplicate status');
SELECT is((SELECT status::text FROM public.beneficiaries WHERE id = '55555555-2222-4222-8222-222222222222'), 'duplicate', 'newer status is persisted');
SELECT is((SELECT status::text FROM public.beneficiaries WHERE id = '55555555-2222-4222-8222-222222222221'), 'active', 'original status is unchanged');
SELECT is((SELECT status::text FROM public.duplicate_reviews WHERE id = '55555555-3333-4333-8333-333333333332'), 'pending', 'other warning for the same household remains pending');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"55555555-1111-4111-8111-111111111111"}', true);
SELECT is((SELECT beneficiary_status::text || '/' || matched_status::text FROM public.duplicate_review_details WHERE review_id = '55555555-3333-4333-8333-333333333332'), 'duplicate/active',
    'remaining queue row reflects authoritative household statuses');
RESET ROLE;

SELECT throws_ok($$SELECT public.review_duplicate('55555555-3333-4333-8333-333333333331', 'dismissed', '55555555-1111-4111-8111-111111111111')$$,
    'AL409', NULL, 'a repeated decision conflicts');
SELECT is(public.review_duplicate('55555555-3333-4333-8333-333333333332', 'dismissed', '55555555-1111-4111-8111-111111111111') ->> 'beneficiary_status', 'duplicate',
    'dismissing another warning does not reactivate a confirmed duplicate');
SELECT is((SELECT count(*) FROM public.beneficiaries WHERE id IN ('55555555-2222-4222-8222-222222222221', '55555555-2222-4222-8222-222222222222', '55555555-2222-4222-8222-222222222223')), 3::bigint, 'households are retained without merging or deletion');
SELECT is((SELECT beneficiary_id FROM public.round_beneficiaries WHERE id = '55555555-5555-4555-8555-555555555555'), '55555555-2222-4222-8222-222222222222'::uuid,
    'historical assignment remains attached to the same household');
SELECT is((SELECT picked_up_at FROM public.pickups WHERE id = '55555555-6666-4666-8666-666666666666'), '2026-11-01T12:00:00Z'::timestamptz, 'pickup history is preserved');
SELECT is((SELECT status::text FROM public.beneficiaries WHERE id = '55555555-2222-4222-8222-222222222223'), 'active', 'dismissal leaves the other matched household unchanged');

SELECT * FROM finish();
ROLLBACK;
