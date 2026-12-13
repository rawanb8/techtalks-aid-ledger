-- AID-152: narrow manual readback, NOT another test suite or fixture setup.
-- Run in the approved synthetic project after each demo checkpoint.
-- Create the demo round with this exact unique name (or edit only the literal).
-- No tokens, household names, phones or QR values are selected.
BEGIN READ ONLY;

-- Missing/ambiguous targets must be resolved before interpreting any counts.
SELECT count(*) AS demo_round_matches,
       CASE count(*) WHEN 1 THEN 'ONE_TARGET' ELSE 'STOP: expected exactly one demo round' END AS target_check
FROM public.distribution_rounds
WHERE name = 'AID152 Synthetic R3 2026-12-13';

WITH target AS (
    SELECT id,name,distribution_date,status FROM public.distribution_rounds
    WHERE name = 'AID152 Synthetic R3 2026-12-13'
), facts AS (
    SELECT r.*,
      (SELECT count(*) FROM public.round_beneficiaries rb WHERE rb.round_id=r.id) AS assigned,
      (SELECT count(DISTINCT rb.beneficiary_id) FROM public.round_beneficiaries rb WHERE rb.round_id=r.id) AS unique_households,
      (SELECT count(*) FROM public.round_beneficiaries rb WHERE rb.round_id=r.id
        AND EXISTS (SELECT 1 FROM public.pickups p WHERE p.round_beneficiary_id=rb.id)) AS completed,
      (SELECT count(*) FROM public.round_beneficiaries rb JOIN public.beneficiaries b ON b.id=rb.beneficiary_id
        WHERE rb.round_id=r.id AND b.status='active'
        AND NOT EXISTS (SELECT 1 FROM public.pickups p WHERE p.round_beneficiary_id=rb.id)) AS pending,
      (SELECT count(*) FROM public.round_items i WHERE i.round_id=r.id) AS item_count,
      (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',i.id,'item_name',i.item_name,
        'quantity_per_family',i.quantity_per_family) ORDER BY i.id),'[]'::jsonb)
        FROM public.round_items i WHERE i.round_id=r.id) AS items,
      (SELECT md5(COALESCE(jsonb_agg(to_jsonb(rb) ORDER BY rb.id)::text,'[]'))
        FROM public.round_beneficiaries rb WHERE rb.round_id=r.id) AS membership_fingerprint,
      (SELECT md5(COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id)::text,'[]'))
        FROM public.pickups p JOIN public.round_beneficiaries rb ON rb.id=p.round_beneficiary_id
        WHERE rb.round_id=r.id) AS pickup_history_fingerprint,
      (SELECT md5(COALESCE(jsonb_agg(to_jsonb(i) ORDER BY i.id)::text,'[]'))
        FROM public.round_items i WHERE i.round_id=r.id) AS item_history_fingerprint
    FROM target r
)
SELECT *, assigned-completed-pending AS ineligible_uncollected,
       assigned=unique_households AS membership_unique,
       completed+pending<=assigned AS count_invariant
FROM facts ORDER BY id;

-- Function existence/catalog readiness only; this does not invoke protected RPCs,
-- impersonate a coordinator or prove their hosted HTTP deployment/grants.
SELECT p.proname,pg_catalog.pg_get_function_identity_arguments(p.oid) AS arguments,
       p.prosecdef AS security_definer,p.provolatile AS volatility
FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN
('create_distribution_round','assign_round_households','transition_distribution_round',
 'manage_round_item','distribution_round_stats','distribution_round_report')
ORDER BY p.proname;
COMMIT;
