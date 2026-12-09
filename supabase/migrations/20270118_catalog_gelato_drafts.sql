begin;

alter table public.catalog_fulfillment_jobs
  add column gelato_create_attempted_at timestamptz;

-- Reserve the only POST before making the external call. The regular claim
-- validates the paid order, destination version, quote and approved master.
create function public.reserve_gelato_draft(_actor uuid,_job uuid)
returns jsonb language plpgsql set search_path=public as $$
declare context jsonb;
begin
  perform 1 from catalog_fulfillment_jobs where id=_job and provider_code='gelato'
    and provider_order_id is null and gelato_create_attempted_at is null for update;
  if not found then raise exception 'fulfillment_already_claimed'; end if;
  context := claim_catalog_fulfillment(_actor,_job);
  update catalog_fulfillment_jobs set state='approved',gelato_create_attempted_at=now() where id=_job;
  return context;
end $$;

revoke all on function public.reserve_gelato_draft(uuid,uuid) from public,anon,authenticated;
grant execute on function public.reserve_gelato_draft(uuid,uuid) to service_role;
-- Validate and bind an existing Artwork Print master to the exact paid configuration.
create function public.link_paid_catalog_master(_actor uuid,_item uuid,_mapping uuid)
returns void language plpgsql set search_path=public as $$
declare mapping provider_product_mappings; variant product_variants; master print_asset_generations;
  resolution record; asset uuid;
begin
  if _actor is null then raise exception 'actor_required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(_item::text,0));
  if exists(select 1 from catalog_fulfillment_jobs where order_item_id=_item) then
    raise exception 'fulfillment_already_claimed'; end if;
  select m.* into mapping from provider_product_mappings m
  join fulfillment_providers fp on fp.code=m.provider_code and fp.enabled
  join order_items i on i.id=_item
  join orders o on o.id=i.order_id
  where m.id=_mapping and m.provider_code='gelato' and m.validation_status<>'rejected'
    and m.product_variant_id::text=i.catalog_configuration_snapshot->>'variantId'
    and i.catalog_configuration_snapshot->'supplierConfiguration' @>
      jsonb_build_array(jsonb_build_object('provider',m.provider_code,'variant',m.external_variant_id,
        'configuration',m.external_configuration))
    and o.payment_status::text='PAID' and o.payment_method::text='stripe' and o.stripe_session_id is not null
    and o.status::text not in ('CANCELLED','SHIPPED','DELIVERED')
    and nullif(o.shipping_address->>'country','') is not null
    and (coalesce(cardinality(m.allowed_countries),0)=0 or o.shipping_address->>'country'=any(m.allowed_countries))
  for update of m;
  if not found then raise exception 'fulfillment_not_eligible'; end if;
  select * into variant from product_variants where id=mapping.product_variant_id;
  select * into resolution from studio_print_master_resolution(variant.id);
  select * into master from print_asset_generations where revision_id=resolution.revision_id
    and print_id=variant.artwork_print_id and production_status='MASTER_READY' and master_approved_at is not null for share;
  if not found or resolution.status is distinct from 'available' then
    raise exception 'fulfillment_master_pending'; end if;
  insert into art_assets(artwork_id,storage_bucket,storage_path,asset_type,visibility,width_px,height_px,dpi)
    values(master.artwork_id,'print-masters',master.production_file_path,'production_derivative','private',
    (master.layout->>'width')::int,(master.layout->>'height')::int,floor(resolution.effective_dpi))
    on conflict (storage_bucket,storage_path,version) do nothing;
  select id into asset from art_assets where artwork_id=master.artwork_id and storage_bucket='print-masters'
    and storage_path=master.production_file_path and asset_type='production_derivative'
    and visibility='private' and processing_status='ready' order by version desc limit 1;
  if asset is null then raise exception 'fulfillment_master_pending'; end if;
  perform enable_catalog_provider_mapping(_actor,_mapping,asset,mapping.allowed_countries);
  -- Run the same immutable paid-line validation and prepare it atomically.
  perform prepare_catalog_fulfillment(_actor,_item,_mapping);
end $$;
revoke all on function public.link_paid_catalog_master(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.link_paid_catalog_master(uuid,uuid,uuid) to service_role;

notify pgrst, 'reload schema';
commit;
