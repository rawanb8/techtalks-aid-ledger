-- AID-129: assignment only. AID-128 supplies bounded IDs, eligibility locks and stats.
-- Removal remains a separate follow-up: no remove RPC or pickup mutation is added.
CREATE OR REPLACE FUNCTION public.assign_round_households(p_round_id uuid,p_beneficiary_ids uuid[],p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_round public.distribution_rounds%ROWTYPE; v_ids uuid[]; v_result jsonb;
BEGIN
    IF p_actor IS NULL OR private.staff_role_of(p_actor) IS DISTINCT FROM 'coordinator' THEN
        RAISE EXCEPTION 'Coordinator required' USING ERRCODE='AL403';
    END IF;
    IF p_round_id IS NULL THEN RAISE EXCEPTION 'Round required' USING ERRCODE='AL400'; END IF;
    v_ids := private.distribution_ids(p_beneficiary_ids,false);
    SELECT * INTO v_round FROM public.distribution_rounds WHERE id=p_round_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Round not found' USING ERRCODE='AL404'; END IF;
    IF v_round.status NOT IN ('planned','active') THEN
        RAISE EXCEPTION 'Round does not accept assignments' USING ERRCODE='AL409', DETAIL='{"reason":"round_not_assignable"}';
    END IF;
    v_result := private.add_round_assignments(p_round_id,v_ids);
    RETURN v_result || jsonb_build_object('round',jsonb_build_object('id',v_round.id,'name',v_round.name,'distribution_date',v_round.distribution_date,'status',v_round.status),'stats',private.round_stats(p_round_id));
END $$;
REVOKE ALL ON FUNCTION public.assign_round_households(uuid,uuid[],uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.assign_round_households(uuid,uuid[],uuid) TO service_role;

-- Narrow read integration needed by the live assignment interface. Runs with the
-- caller's existing SELECT grants/RLS, never service credentials or definer rights.
CREATE FUNCTION public.distribution_assignment_candidates(p_round_id uuid, p_query jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    v_round public.distribution_rounds%ROWTYPE;
    v_page int; v_size int; v_ids uuid[]; v_result jsonb;
BEGIN
    IF NOT private.is_coordinator() THEN RAISE EXCEPTION 'Coordinator required' USING ERRCODE='AL403'; END IF;
    IF p_round_id IS NULL OR p_query IS NULL OR jsonb_typeof(p_query)<>'object' THEN
        RAISE EXCEPTION 'Invalid query' USING ERRCODE='AL400';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_query) k WHERE k NOT IN ('search','area','eligibility','status','duplicateReview','assignment','selectedOnly','sort','page','pageSize','selected_ids')) THEN
        RAISE EXCEPTION 'Unexpected query field' USING ERRCODE='AL400';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_each(p_query) e WHERE e.key IN ('search','area','eligibility','status','duplicateReview','assignment','sort') AND jsonb_typeof(e.value)<>'string')
       OR char_length(COALESCE(p_query->>'search',''))>500 OR char_length(COALESCE(p_query->>'area',''))>100
       OR COALESCE(p_query->>'eligibility','all') NOT IN ('all','eligible','ineligible')
       OR COALESCE(p_query->>'status','all') NOT IN ('all','active','inactive','duplicate')
       OR COALESCE(p_query->>'duplicateReview','all') NOT IN ('all','none','pending','confirmed')
       OR COALESCE(p_query->>'assignment','all') NOT IN ('all','assigned','unassigned')
       OR COALESCE(p_query->>'sort','name-asc') NOT IN ('name-asc','name-desc','area-asc','area-desc','newest','oldest')
       OR (p_query ? 'selectedOnly' AND jsonb_typeof(p_query->'selectedOnly')<>'boolean') THEN
        RAISE EXCEPTION 'Invalid query values' USING ERRCODE='AL400';
    END IF;
    IF (p_query ? 'page' AND (jsonb_typeof(p_query->'page')<>'number' OR (p_query->>'page') !~ '^[1-9][0-9]{0,6}$'))
       OR (p_query ? 'pageSize' AND (jsonb_typeof(p_query->'pageSize')<>'number' OR (p_query->>'pageSize') NOT IN ('25','50','100'))) THEN
        RAISE EXCEPTION 'Invalid pagination' USING ERRCODE='AL400';
    END IF;
    IF p_query ? 'selected_ids' THEN
        IF jsonb_typeof(p_query->'selected_ids')<>'array' THEN RAISE EXCEPTION 'Invalid selection' USING ERRCODE='AL400'; END IF;
        IF jsonb_array_length(p_query->'selected_ids')>1000 OR EXISTS (
            SELECT 1 FROM jsonb_array_elements(p_query->'selected_ids') x
            WHERE jsonb_typeof(x)<>'string' OR (x #>> '{}') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        ) THEN RAISE EXCEPTION 'Invalid selection' USING ERRCODE='AL400'; END IF;
    END IF;
    SELECT COALESCE(array_agg(DISTINCT x::uuid),'{}'::uuid[]) INTO v_ids FROM jsonb_array_elements_text(COALESCE(p_query->'selected_ids','[]'::jsonb)) x;
    v_page := COALESCE((p_query->>'page')::int,1); v_size := COALESCE((p_query->>'pageSize')::int,25);
    SELECT * INTO v_round FROM public.distribution_rounds WHERE id=p_round_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Round not found' USING ERRCODE='AL404'; END IF;
    WITH candidates AS MATERIALIZED (
        SELECT b.id,b.family_name,b.area,b.status,b.created_at,
            EXISTS (SELECT 1 FROM public.duplicate_reviews d WHERE d.status='pending' AND (d.beneficiary_id=b.id OR d.matched_beneficiary_id=b.id)) AS pending,
            EXISTS (SELECT 1 FROM public.round_beneficiaries rb WHERE rb.round_id=p_round_id AND rb.beneficiary_id=b.id) AS assigned
        FROM public.beneficiaries b
    ), projected AS (
        SELECT *, status='active' AND NOT assigned AND v_round.status IN ('planned','active') AS eligible FROM candidates
    ), filtered AS MATERIALIZED (
        SELECT * FROM projected c WHERE
          NOT EXISTS (SELECT 1 FROM regexp_split_to_table(lower(btrim(COALESCE(p_query->>'search',''))),'\s+') w WHERE w<>'' AND position(w IN lower(c.family_name||' '||c.id::text||' '||c.area))=0)
          AND (COALESCE(p_query->>'area','')='' OR c.area=p_query->>'area')
          AND (COALESCE(p_query->>'status','all')='all' OR c.status=p_query->>'status')
          AND (COALESCE(p_query->>'eligibility','all')='all' OR c.eligible=((p_query->>'eligibility')='eligible'))
          AND (COALESCE(p_query->>'assignment','all')='all' OR c.assigned=((p_query->>'assignment')='assigned'))
          AND (COALESCE(p_query->>'duplicateReview','all')='all'
             OR (p_query->>'duplicateReview'='confirmed' AND c.status='duplicate')
             OR (p_query->>'duplicateReview'='pending' AND c.pending AND c.status<>'duplicate')
             OR (p_query->>'duplicateReview'='none' AND NOT c.pending AND c.status<>'duplicate'))
          AND (NOT COALESCE((p_query->>'selectedOnly')::boolean,false) OR c.id=ANY(v_ids))
    ), totals AS (
        SELECT count(*) AS total,count(*) FILTER (WHERE eligible) AS eligible FROM filtered
    ), paging AS (
        SELECT *,greatest(1,ceil(total::numeric/v_size)::int) AS pages FROM totals
    ), ordered AS (
        SELECT *,row_number() OVER (ORDER BY
          CASE WHEN COALESCE(p_query->>'sort','name-asc')='name-asc' THEN lower(family_name) END COLLATE "C" ASC,
          CASE WHEN p_query->>'sort'='name-desc' THEN lower(family_name) END COLLATE "C" DESC,
          CASE WHEN p_query->>'sort'='area-asc' THEN lower(area) END COLLATE "C" ASC,
          CASE WHEN p_query->>'sort'='area-desc' THEN lower(area) END COLLATE "C" DESC,
          CASE WHEN p_query->>'sort' IN ('area-asc','area-desc') THEN lower(family_name) END COLLATE "C" ASC,
          CASE WHEN p_query->>'sort'='newest' THEN created_at END DESC,
          CASE WHEN p_query->>'sort'='oldest' THEN created_at END ASC,id) AS ordinal
        FROM filtered
    ) SELECT jsonb_build_object(
        'round',jsonb_build_object('id',v_round.id,'name',v_round.name,'distribution_date',v_round.distribution_date,'status',v_round.status),
        'stats',(SELECT jsonb_build_object('assigned',count(rb.id),'completed',count(p.id),'pending',count(rb.id)-count(p.id)) FROM public.round_beneficiaries rb LEFT JOIN public.pickups p ON p.round_beneficiary_id=rb.id WHERE rb.round_id=p_round_id),
        'items',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'family_name',family_name,'area',area,'status',status,'created_at',created_at,'pendingDuplicateReview',pending,'assignedToRound',assigned,'eligible',eligible) ORDER BY ordinal)
            FROM ordered WHERE ordinal>(least(v_page,pg.pages)-1)*v_size AND ordinal<=least(v_page,pg.pages)*v_size),'[]'::jsonb),
        'total',pg.total,'eligibleTotal',pg.eligible,'page',least(v_page,pg.pages),'pageSize',v_size,'pageCount',pg.pages,
        'areas',COALESCE((SELECT jsonb_agg(area ORDER BY area) FROM (SELECT DISTINCT area FROM candidates) a),'[]'::jsonb)
    ) INTO v_result FROM paging pg;
    RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.distribution_assignment_candidates(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.distribution_assignment_candidates(uuid,jsonb) TO authenticated;
