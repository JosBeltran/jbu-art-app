CREATE FUNCTION public.artwork_version_organization_blocker(_id uuid)
RETURNS text LANGUAGE plpgsql STABLE SET search_path=public AS $$
DECLARE a public.artworks%rowtype;
BEGIN
  SELECT * INTO a FROM public.artworks WHERE id=_id;
  IF NOT FOUND THEN RETURN 'artwork_not_found'; END IF;
  IF a.physical_edition_type IS DISTINCT FROM 'UNIQUE' THEN RETURN 'version_edition_configuration'; END IF;
  IF a.current_owner_id IS NOT NULL OR a.pending_owner_id IS NOT NULL OR a.reserved_order_id IS NOT NULL
    OR a.pending_claim_group_id IS NOT NULL OR a.pending_claim_source IS NOT NULL
    OR a.certificate_hash IS NOT NULL OR a.certificate_issued_at IS NOT NULL OR a.certificate_number IS NOT NULL
    OR EXISTS(SELECT 1 FROM public.certificates WHERE artwork_id=_id)
    OR EXISTS(SELECT 1 FROM public.physical_edition_certificates WHERE artwork_id=_id)
    OR EXISTS(SELECT 1 FROM public.order_items WHERE artwork_id=_id AND print_variant_id IS NULL)
    OR EXISTS(SELECT 1 FROM public.physical_edition_checkout_holds WHERE artwork_id=_id AND status IN ('HELD','PAID'))
    OR EXISTS(SELECT 1 FROM public.artwork_edition_units WHERE artwork_id=_id AND
      (status <> 'AVAILABLE' OR order_item_id IS NOT NULL OR certificate_id IS NOT NULL OR physical_certificate_id IS NOT NULL OR reserved_at IS NOT NULL OR sold_at IS NOT NULL))
    OR EXISTS(SELECT 1 FROM public.auctions WHERE artwork_id=_id AND status::text IN ('UPCOMING','LIVE','SOLD'))
    OR EXISTS(SELECT 1 FROM public.artwork_offers WHERE artwork_id=_id AND status::text='ACCEPTED')
  THEN RETURN 'version_commercially_committed'; END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.artwork_version_organization_blocker(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.artwork_version_organization_blocker(uuid) TO service_role;

DO $patch$
DECLARE body text; original text; old_guard text; new_guard text; old_update text; new_update text;
BEGIN
  SELECT pg_get_functiondef('public.organize_artwork_versions(uuid,uuid,text,uuid,jsonb,uuid)'::regprocedure) INTO body;
  original:=body;
  old_guard := $old$    if source.availability_status::text <> 'NOT_FOR_SALE' or source.accepts_offers is true
      or source.physical_edition_type <> 'UNIQUE' or source.physical_edition_sales_enabled
      or source.status::text not in ('AVAILABLE','DRAFT')
      or source.current_owner_id is not null or source.pending_owner_id is not null
      or source.reserved_order_id is not null or source.claim_token is not null
      or source.certificate_hash is not null or source.certificate_issued_at is not null
      or source.certificate_number is not null or source.physical_edition_sales_activated_at is not null
      or exists(select 1 from public.certificates where artwork_id=_id)
      or exists(select 1 from public.physical_edition_certificates where artwork_id=_id)
      or exists(select 1 from public.order_items where artwork_id=_id)
      or exists(select 1 from public.auctions where artwork_id=_id and status::text in ('UPCOMING','LIVE','SOLD'))
      or exists(select 1 from public.artwork_offers where artwork_id=_id and status::text='ACCEPTED') then
      raise exception 'version_commercially_committed';
    end if;$old$;
  new_guard := $new$    -- Manual catalog/ownership labels are not evidence of a real original sale.
    -- A print order stays on its own record and does not prohibit editorial conversion.
    if public.artwork_version_organization_blocker(_id) is not null then
      raise exception '%', public.artwork_version_organization_blocker(_id);
    end if;$new$;
  IF strpos(body,old_guard)=0 THEN RAISE EXCEPTION 'organization_guard_definition_mismatch'; END IF;
  body:=replace(body,old_guard,new_guard);
  old_update := $old$  update public.artworks set version_parent_id=_target,$old$;
  new_update := $new$  if _mode='family' and not source.is_historical_version then
    -- Historical rows cannot offer the physical original. No actual ownership exists here.
    -- Preserve catalog status, prices and every print; retire only orphan sale/claim flags.
    update public.artworks set availability_status='NOT_FOR_SALE', accepts_offers=false,
      ownership_status='AVAILABLE', claim_token=null, updated_at=now() where id=_id;
  end if;
  update public.artworks set version_parent_id=_target,$new$;
  IF strpos(body,old_update)=0 THEN RAISE EXCEPTION 'organization_update_definition_mismatch'; END IF;
  body:=replace(body,old_update,new_update);
  IF strpos(body,$old$'target_parent_id',_target,'moved_ids',moved,'before_id',_before)$old$)=0 THEN RAISE EXCEPTION 'organization_audit_definition_mismatch'; END IF;
  body:=replace(body,$old$'target_parent_id',_target,'moved_ids',moved,'before_id',_before)$old$,
    $new$'target_parent_id',_target,'moved_ids',moved,'before_id',_before,
      'converted_current_record',not source.is_historical_version,
      'previous_catalog_status',source.status,'previous_availability',source.availability_status,
      'previous_ownership_status',source.ownership_status,'retired_unbound_claim',source.claim_token is not null)$new$);
  IF body=original THEN RAISE EXCEPTION 'organization_patch_not_applied'; END IF;
  EXECUTE body;
END $patch$;