-- AID-175 / AID-176, run 2 of 2: read-only check of the committed rows.
-- Changes nothing. Run it as a separate query after run 1.
WITH vol AS (SELECT id FROM auth.users WHERE email = 'test.volunteer@example.org'),
coord AS (SELECT id FROM auth.users WHERE email = 'test.coordinator@example.org'),
h AS (SELECT * FROM public.beneficiaries WHERE family_name::text IN ('Evidence Barakat', 'Evidence Barrakat', 'Evidence Zein')),
r AS (
    SELECT d.*, b.family_name::text AS newer, m.family_name::text AS original
    FROM public.duplicate_reviews d
    JOIN h b ON b.id = d.beneficiary_id
    JOIN h m ON m.id = d.matched_beneficiary_id
),
checks(n, area, check_name, ok, detail) AS (
    SELECT 1, 'AID-175', 'All 3 households saved, none merged or deleted',
           (SELECT count(*) FROM h) = 3, (SELECT count(*) FROM h)::text || ' households'
    UNION ALL SELECT 2, 'AID-175', 'Each has its own system-generated QR token',
           (SELECT count(DISTINCT qr_token) FROM h) = 3, (SELECT count(DISTINCT qr_token) FROM h)::text || ' distinct tokens'
    UNION ALL SELECT 3, 'AID-175', 'registered_by is the signed-in volunteer',
           (SELECT bool_and(registered_by = (SELECT id FROM vol)) FROM h), 'Test Volunteer'
    UNION ALL SELECT 4, 'AID-175', 'Reviews were saved with the registrations',
           (SELECT count(*) FROM r) = 2, (SELECT string_agg(newer || ' vs ' || original || ' [' || array_to_string(match_reasons, ', ') || ']', '; ') FROM r)
    UNION ALL SELECT 5, 'AID-175', 'The invalid registration left nothing behind',
           NOT EXISTS (SELECT 1 FROM public.beneficiaries WHERE family_name::text = 'Evidence !!!'), 'no row'
    UNION ALL SELECT 6, 'AID-176', 'Confirmed review: reviewer and time recorded',
           (SELECT status = 'confirmed' AND reviewed_by = (SELECT id FROM coord) AND reviewed_at IS NOT NULL FROM r WHERE newer = 'Evidence Barrakat'),
           (SELECT status || ' by Test Coordinator at ' || to_char(reviewed_at, 'YYYY-MM-DD HH24:MI') FROM r WHERE newer = 'Evidence Barrakat')
    UNION ALL SELECT 7, 'AID-176', 'Dismissed review: reviewer and time recorded',
           (SELECT status = 'dismissed' AND reviewed_by = (SELECT id FROM coord) AND reviewed_at IS NOT NULL FROM r WHERE newer = 'Evidence Zein'),
           (SELECT status || ' by Test Coordinator at ' || to_char(reviewed_at, 'YYYY-MM-DD HH24:MI') FROM r WHERE newer = 'Evidence Zein')
    UNION ALL SELECT 8, 'AID-176', 'Confirmed newer household marked duplicate',
           (SELECT status = 'duplicate' FROM h WHERE family_name::text = 'Evidence Barrakat'), (SELECT status::text FROM h WHERE family_name::text = 'Evidence Barrakat')
    UNION ALL SELECT 9, 'AID-176', 'Original household unchanged (still active)',
           (SELECT status = 'active' FROM h WHERE family_name::text = 'Evidence Barakat'), (SELECT status::text FROM h WHERE family_name::text = 'Evidence Barakat')
    UNION ALL SELECT 10, 'AID-176', 'Dismissed household unchanged (still active)',
           (SELECT status = 'active' FROM h WHERE family_name::text = 'Evidence Zein'), (SELECT status::text FROM h WHERE family_name::text = 'Evidence Zein')
)
SELECT n, area, check_name, CASE WHEN COALESCE(ok, false) THEN 'PASS' ELSE 'FAIL' END AS result, detail
FROM checks
UNION ALL
SELECT 11, 'TOTAL', count(*) FILTER (WHERE COALESCE(ok, false)) || ' of ' || count(*) || ' checks passed',
       CASE WHEN bool_and(COALESCE(ok, false)) THEN 'PASS' ELSE 'FAIL' END, 'read back from committed rows'
FROM checks
ORDER BY n;
