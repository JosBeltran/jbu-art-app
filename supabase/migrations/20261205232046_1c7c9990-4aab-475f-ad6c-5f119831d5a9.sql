CREATE OR REPLACE FUNCTION public.artist_save_wall_art_studio(_actor uuid, _session uuid, _products jsonb)
RETURNS uuid[] LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE source_id uuid; ids uuid[]; source_owner uuid;
BEGIN
  IF _actor IS NULL OR NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id=_actor AND r.role::text IN ('artist','admin'))
    OR NOT EXISTS (SELECT 1 FROM public.artist_profiles p WHERE p.profile_id=_actor AND p.is_active AND p.approved_at IS NOT NULL)
  THEN RAISE EXCEPTION 'artist_access_required' USING ERRCODE='42501'; END IF;
  SELECT s.artwork_id INTO source_id FROM public.product_discovery_sessions s WHERE s.id=_session AND s.created_by=_actor AND s.state<>'archived' FOR UPDATE;
  IF NOT FOUND OR source_id IS NULL THEN RAISE EXCEPTION 'wall_art_session_invalid'; END IF;
  SELECT a.artist_profile_id INTO source_owner FROM public.artworks a WHERE a.id=source_id FOR SHARE;
  IF source_owner IS DISTINCT FROM _actor THEN RAISE EXCEPTION 'artist_artwork_required' USING ERRCODE='42501'; END IF;
  IF jsonb_typeof(_products) IS DISTINCT FROM 'array' OR jsonb_array_length(_products) NOT BETWEEN 1 AND 6 THEN RAISE EXCEPTION 'wall_art_selection_invalid'; END IF;
  ids:=public.save_wall_art_studio(_actor,_session,_products);
  IF ids IS NULL OR cardinality(ids)=0 OR EXISTS (
    SELECT 1 FROM unnest(ids) id LEFT JOIN public.products p ON p.id=id
    WHERE p.id IS NULL OR p.created_by IS DISTINCT FROM _actor OR (p.artist_profile_id IS NOT NULL AND p.artist_profile_id<>_actor)
      OR NOT EXISTS (SELECT 1 FROM public.artwork_products ap WHERE ap.product_id=id AND ap.artwork_id=source_id)
      OR EXISTS (SELECT 1 FROM public.artwork_products ap JOIN public.artworks a ON a.id=ap.artwork_id WHERE ap.product_id=id AND a.artist_profile_id IS DISTINCT FROM _actor)
  ) THEN RAISE EXCEPTION 'artist_product_mismatch' USING ERRCODE='42501'; END IF;
  UPDATE public.products p SET artist_profile_id=_actor WHERE p.id=ANY(ids) AND p.created_by=_actor;
  RETURN ids;
END $$;
REVOKE ALL ON FUNCTION public.artist_save_wall_art_studio(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.artist_save_wall_art_studio(uuid,uuid,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.artist_prepare_print_sizes(_actor uuid,_artwork uuid,_codes text[],_orientation text)
RETURNS uuid[] LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE code text; existing_id uuid; result uuid[]:=ARRAY[]::uuid[]; owner_id uuid;
BEGIN
  IF _actor IS NULL OR NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id=_actor AND r.role::text IN ('artist','admin'))
    OR NOT EXISTS (SELECT 1 FROM public.artist_profiles p WHERE p.profile_id=_actor AND p.is_active AND p.approved_at IS NOT NULL)
  THEN RAISE EXCEPTION 'artist_access_required' USING ERRCODE='42501'; END IF;
  SELECT a.artist_profile_id INTO owner_id FROM public.artworks a WHERE a.id=_artwork FOR UPDATE;
  IF NOT FOUND OR owner_id IS DISTINCT FROM _actor THEN RAISE EXCEPTION 'artist_artwork_required' USING ERRCODE='42501'; END IF;
  IF _orientation IS NULL OR _orientation NOT IN ('portrait','landscape') OR _codes IS NULL OR cardinality(_codes) NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'invalid_print_sizes'; END IF;
  FOR code IN SELECT DISTINCT unnest(_codes) LOOP
    IF NOT EXISTS(SELECT 1 FROM public.artwork_print_sizes s WHERE s.code=code) THEN RAISE EXCEPTION 'invalid_print_sizes'; END IF;
    SELECT p.id INTO existing_id FROM public.artwork_prints p WHERE p.artwork_id=_artwork AND p.size_code=code AND p.orientation=_orientation ORDER BY p.id LIMIT 1;
    IF NOT FOUND THEN
      INSERT INTO public.artwork_prints(artwork_id,size,size_code,orientation,is_active,is_available,price,edition_type)
      VALUES(_artwork,code,code,_orientation,false,false,0,'OPEN') RETURNING id INTO existing_id;
    END IF;
    result:=array_append(result,existing_id);
  END LOOP;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.artist_prepare_print_sizes(uuid,uuid,text[],text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.artist_prepare_print_sizes(uuid,uuid,text[],text) TO service_role;