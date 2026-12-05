CREATE OR REPLACE FUNCTION public.artist_prepare_print_sizes(_actor uuid,_artwork uuid,_codes text[],_orientation text)
RETURNS uuid[] LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE selected_code text; existing_id uuid; result uuid[]:=ARRAY[]::uuid[]; owner_id uuid;
BEGIN
  IF _actor IS NULL OR NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id=_actor AND r.role::text IN ('artist','admin'))
    OR NOT EXISTS (SELECT 1 FROM public.artist_profiles p WHERE p.profile_id=_actor AND p.is_active AND p.approved_at IS NOT NULL)
  THEN RAISE EXCEPTION 'artist_access_required' USING ERRCODE='42501'; END IF;
  SELECT a.artist_profile_id INTO owner_id FROM public.artworks a WHERE a.id=_artwork FOR UPDATE;
  IF NOT FOUND OR owner_id IS DISTINCT FROM _actor THEN RAISE EXCEPTION 'artist_artwork_required' USING ERRCODE='42501'; END IF;
  IF _orientation IS NULL OR _orientation NOT IN ('portrait','landscape') OR _codes IS NULL OR cardinality(_codes) NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'invalid_print_sizes'; END IF;
  FOR selected_code IN SELECT DISTINCT unnest(_codes) LOOP
    IF NOT EXISTS(SELECT 1 FROM public.artwork_print_sizes s WHERE s.code=selected_code) THEN RAISE EXCEPTION 'invalid_print_sizes'; END IF;
    SELECT p.id INTO existing_id FROM public.artwork_prints p WHERE p.artwork_id=_artwork AND p.size_code=selected_code AND p.orientation=_orientation ORDER BY p.id LIMIT 1;
    IF NOT FOUND THEN
      INSERT INTO public.artwork_prints(artwork_id,size,size_code,orientation,is_active,is_available,price,edition_type)
      VALUES(_artwork,selected_code,selected_code,_orientation,false,false,0,'OPEN') RETURNING id INTO existing_id;
    END IF;
    result:=array_append(result,existing_id);
  END LOOP;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.artist_prepare_print_sizes(uuid,uuid,text[],text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.artist_prepare_print_sizes(uuid,uuid,text[],text) TO service_role;