-- AID-211: missing API-07/09 mutation boundaries. Existing RLS/grants are unchanged.
-- Actors are supplied only by the trusted Edge after Auth verification, as in API-05/08.
CREATE FUNCTION public.transition_distribution_round(p_round_id uuid, p_status text, p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_round public.distribution_rounds%ROWTYPE;
BEGIN
    IF p_actor IS NULL OR private.staff_role_of(p_actor) IS DISTINCT FROM 'coordinator' THEN
        RAISE EXCEPTION 'Coordinator required' USING ERRCODE = 'AL403';
    END IF;
    IF p_round_id IS NULL OR p_status IS NULL OR p_status NOT IN ('planned','active','completed','cancelled') THEN
        RAISE EXCEPTION 'Invalid transition input' USING ERRCODE = 'AL400';
    END IF;
    -- Same first lock as assignment; conflicts with R4's round FOR SHARE lock.
    SELECT * INTO v_round FROM public.distribution_rounds WHERE id = p_round_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Round not found' USING ERRCODE = 'AL404'; END IF;
    IF NOT ((v_round.status = 'planned' AND p_status IN ('active','cancelled'))
        OR (v_round.status = 'active' AND p_status = 'completed')) THEN
        RAISE EXCEPTION 'Transition not allowed' USING ERRCODE = 'AL409', DETAIL = '{"reason":"transition_not_allowed"}';
    END IF;
    UPDATE public.distribution_rounds SET status = p_status WHERE id = p_round_id RETURNING * INTO v_round;
    RETURN jsonb_build_object('round', jsonb_build_object('id',v_round.id,'name',v_round.name,
        'distribution_date',v_round.distribution_date,'status',v_round.status));
END $$;
REVOKE ALL ON FUNCTION public.transition_distribution_round(uuid,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transition_distribution_round(uuid,text,uuid) TO service_role;

CREATE FUNCTION public.manage_round_item(
    p_round_id uuid, p_action text, p_item_id uuid, p_item_name text,
    p_quantity_per_family numeric, p_actor uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_round public.distribution_rounds%ROWTYPE; v_item public.round_items%ROWTYPE;
BEGIN
    IF p_actor IS NULL OR private.staff_role_of(p_actor) IS DISTINCT FROM 'coordinator' THEN
        RAISE EXCEPTION 'Coordinator required' USING ERRCODE = 'AL403';
    END IF;
    IF p_round_id IS NULL OR p_action IS NULL OR p_action NOT IN ('create','update','delete')
       OR (p_action = 'create' AND p_item_id IS NOT NULL)
       OR (p_action <> 'create' AND p_item_id IS NULL) THEN
        RAISE EXCEPTION 'Invalid item operation' USING ERRCODE = 'AL400';
    END IF;
    IF p_action = 'delete' THEN
        IF p_item_name IS NOT NULL OR p_quantity_per_family IS NOT NULL THEN
            RAISE EXCEPTION 'Unexpected deletion values' USING ERRCODE = 'AL400';
        END IF;
    ELSE
        -- Numeric input avoids rounding fractional RPC input to INTEGER before validation.
        IF p_item_name IS NULL OR char_length(p_item_name) > 100 OR btrim(p_item_name) = ''
           OR p_item_name ~ '[[:cntrl:]]'
           OR p_quantity_per_family IS NULL OR p_quantity_per_family < 1
           OR p_quantity_per_family > 2147483647
           OR p_quantity_per_family <> trunc(p_quantity_per_family) THEN
            RAISE EXCEPTION 'Valid name and positive integer quantity required' USING ERRCODE = 'AL400';
        END IF;
    END IF;
    -- The planned check happens AFTER acquiring the lock, inside the mutation transaction.
    SELECT * INTO v_round FROM public.distribution_rounds WHERE id = p_round_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Round not found' USING ERRCODE = 'AL404'; END IF;
    IF v_round.status <> 'planned' THEN
        RAISE EXCEPTION 'Items are frozen' USING ERRCODE = 'AL409', DETAIL = '{"reason":"items_locked"}';
    END IF;
    IF p_action = 'create' THEN
        INSERT INTO public.round_items(round_id,item_name,quantity_per_family)
        VALUES (p_round_id,btrim(p_item_name),p_quantity_per_family::integer) RETURNING * INTO v_item;
    ELSIF p_action = 'update' THEN
        UPDATE public.round_items SET item_name = btrim(p_item_name), quantity_per_family = p_quantity_per_family::integer
        WHERE id = p_item_id AND round_id = p_round_id RETURNING * INTO v_item;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Item not found' USING ERRCODE = 'AL404', DETAIL = '{"reason":"item_not_found"}';
        END IF;
    ELSE
        DELETE FROM public.round_items WHERE id = p_item_id AND round_id = p_round_id RETURNING * INTO v_item;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Item not found' USING ERRCODE = 'AL404', DETAIL = '{"reason":"item_not_found"}';
        END IF;
        RETURN jsonb_build_object('round',jsonb_build_object('id',v_round.id,'name',v_round.name,
            'distribution_date',v_round.distribution_date,'status',v_round.status),'removed_item_id',v_item.id);
    END IF;
    RETURN jsonb_build_object('round',jsonb_build_object('id',v_round.id,'name',v_round.name,
        'distribution_date',v_round.distribution_date,'status',v_round.status),
        'item',jsonb_build_object('id',v_item.id,'round_id',v_item.round_id,'item_name',v_item.item_name,
            'quantity_per_family',v_item.quantity_per_family));
END $$;
REVOKE ALL ON FUNCTION public.manage_round_item(uuid,text,uuid,text,numeric,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.manage_round_item(uuid,text,uuid,text,numeric,uuid) TO service_role;
