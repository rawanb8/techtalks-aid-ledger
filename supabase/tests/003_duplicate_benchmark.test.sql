-- AID-95 / PRD R2 / TDD T-02: 500 synthetic records (400 distinct households
-- + 100 known duplicates with realistic spelling and format changes).
-- Target: at least 90% of known duplicates detected. All data is fictional.
BEGIN;
SELECT plan(3);

INSERT INTO auth.users (id, email) VALUES ('22222222-2222-2222-2222-222222222222', 'volunteer@example.org');
INSERT INTO public.users (id, full_name, role) VALUES ('22222222-2222-2222-2222-222222222222', 'Test Volunteer', 'volunteer');

CREATE TEMP TABLE names (n int, name text);
INSERT INTO names SELECT row_number() OVER (), x FROM unnest(ARRAY[
    'Haddad','Khoury','Mansour','Daher','Saleh','Nassar','Haidar','Hamdan','Abou Khalil','Chahine',
    'Qassem','Farhat','Karam','Najjar','Tannous','Sabbagh','Rizk','Bitar','Azar','Gemayel',
    'Moussa','Yammine','Fakhoury','Sleiman','Ghanem','Hojeij','Zein','Barakat','Chamoun','Hayek',
    'Matar','Aoun','Frangieh','Kassab','Maalouf','Nehme','Rahal','Salameh','Tabbara','Wehbe',
    'Zogheib','Baalbaki','Dagher','Issa','Jaber','Khalife','Mrad','Obeid','Sfeir','Tohme'
]) AS x;
CREATE TEMP TABLE areas (a int, area text);
INSERT INTO areas SELECT row_number() OVER (), x FROM unnest(ARRAY[
    'Beirut','Tripoli','Saida','Tyre','Zahle','Baalbek','Jounieh','Nabatieh'
]) AS x;

-- 400 distinct households: every name in every area, unique phone numbers.
CREATE TEMP TABLE originals AS
SELECT gen_random_uuid() AS id, n.name, a.area,
       '+9617' || lpad(((n.n * 8 + a.a) * 7919 % 10000000)::text, 7, '0') AS phone,
       (n.n * 8 + a.a) AS k
FROM names n CROSS JOIN areas a;

INSERT INTO public.beneficiaries (id, family_name, phone, area, registered_by)
SELECT id, name, phone, area, '22222222-2222-2222-2222-222222222222' FROM originals;

-- 100 known duplicates: every 4th household, re-entered with one of 10 variations.
CREATE TEMP TABLE dups AS
SELECT o.id AS original_id, v.kind,
       CASE v.kind
           WHEN 0 THEN 'Al ' || o.name                              -- article added
           WHEN 1 THEN o.name || ' Family'                          -- extra word
           WHEN 2 THEN replace(replace(o.name, 'ou', 'u'), 'y', 'i')  -- ou/u, y/i
           WHEN 3 THEN regexp_replace(o.name, '([a-z])\1', '\1')    -- double letter dropped
           WHEN 4 THEN upper(o.name)                                -- capitals
           WHEN 5 THEN regexp_replace(o.name, 'a', 'e')             -- one vowel changed
           WHEN 6 THEN o.name                                       -- same name, phone formatted
           WHEN 7 THEN left(o.name, length(o.name) - 1)             -- last letter missing (typo)
           WHEN 8 THEN replace(o.name, ' ', '')                     -- spaces removed
           ELSE 'El-' || lower(o.name)                              -- hyphenated article
       END AS name,
       CASE WHEN v.kind = 6 THEN '0' || substr(o.phone, 5, 1) || ' ' || substr(o.phone, 6, 3) || ' ' || substr(o.phone, 9)
            WHEN v.kind IN (2, 5) THEN o.phone                      -- some keep the phone
            ELSE NULL END AS phone,
       CASE WHEN v.kind = 9 THEN lower(o.area) ELSE o.area END AS area
FROM originals o
CROSS JOIN LATERAL (SELECT (o.k / 4) % 10 AS kind) v
WHERE o.k % 4 = 0;

SELECT is((SELECT count(*) FROM public.beneficiaries) + (SELECT count(*) FROM dups), 500::bigint, 'benchmark uses 500 records');

-- Detection: the duplicate's candidates include its original household.
CREATE TEMP TABLE results AS
SELECT d.kind, d.name, EXISTS (
           SELECT 1 FROM private.find_duplicate_candidates(d.name, d.phone, d.area, NULL, 10) c
           WHERE c.beneficiary_id = d.original_id
       ) AS detected
FROM dups d;

-- False alarms: distinct households that match a different distinct household.
CREATE TEMP TABLE false_alarms AS
SELECT o.id FROM originals o
WHERE EXISTS (SELECT 1 FROM private.find_duplicate_candidates(o.name, o.phone, o.area, o.id, 10));

SELECT diag('Detected ' || (SELECT count(*) FILTER (WHERE detected) FROM results) || ' of '
            || (SELECT count(*) FROM results) || ' known duplicates; '
            || (SELECT count(*) FROM false_alarms) || ' of 400 distinct households raised a false alarm');
SELECT diag('Missed: ' || COALESCE((SELECT string_agg(name, ', ') FROM results WHERE NOT detected), 'none'));

SELECT cmp_ok((SELECT avg(detected::int) FROM results), '>=', 0.9, 'at least 90% of known duplicates are detected (PRD R2)');
SELECT cmp_ok((SELECT count(*) FROM false_alarms), '<=', 20::bigint, 'false alarms stay at or below 5% of distinct households');

SELECT * FROM finish();
ROLLBACK;
