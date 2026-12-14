begin;
-- One supplier reference per paid order. Jobs remain unique per purchased item.
create table public.gelato_groups (
  order_id uuid primary key references public.orders(id),
  provider_order_id text unique,
  state text not null default 'quoted' check(state in ('quoted','creating','draft','updating','submitted')),
  quote jsonb not null,
  attempted_at timestamptz,
  shipping_method text,
  updated_at timestamptz not null default now()
);
alter table public.gelato_groups enable row level security;
revoke all on public.gelato_groups from public,anon,authenticated;
grant select,insert,update on public.gelato_groups to service_role;

-- Claim before any POST. Unknown outcomes stay reserved until an exact remote lookup.
create function public.claim_gelato_group(_actor uuid,_order uuid,_quote uuid,_method text,_update boolean,
  _lines jsonb,_address jsonb)
returns jsonb language plpgsql set search_path=public as $$
declare grp gelato_groups; paid orders; files jsonb; line jsonb; path text;
begin
  select * into grp from gelato_groups where order_id=_order for update;
  if not found or _actor is null or grp.state<>(case when _update then 'draft' else 'quoted' end)
     or (not _update and (grp.attempted_at is not null or grp.provider_order_id is not null))
     or (_update and grp.provider_order_id is null) then raise exception 'fulfillment_already_claimed'; end if;
  select * into paid from orders where id=_order and payment_status::text='PAID' and payment_method::text='stripe'
    and status::text not in ('CANCELLED','SHIPPED','DELIVERED') and stripe_session_id is not null for share;
  if not found or paid.shipping_address is distinct from _address or grp.quote->>'id' is distinct from _quote::text
    or grp.quote->>'currency' is distinct from paid.charged_currency
    or (grp.quote->>'expiresAt')::timestamptz<=now()
    or not exists(select 1 from jsonb_array_elements(grp.quote->'options') x where x->>'method'=_method)
    then raise exception 'quote_expired_or_mismatched'; end if;
  if coalesce(jsonb_array_length(_lines),0)=0 or
    (select count(*) from catalog_fulfillment_jobs where order_id=_order and provider_code='gelato')<>jsonb_array_length(_lines)
    then raise exception 'fulfillment_not_eligible'; end if;
  files:='{}';
  for line in select * from jsonb_array_elements(_lines) loop
    select a.storage_path into path from catalog_fulfillment_jobs j
    join order_items i on i.id=j.order_item_id and i.order_id=j.order_id
    join provider_product_mappings m on m.id=j.mapping_id and m.provider_code='gelato'
    join fulfillment_providers fp on fp.code=m.provider_code and fp.enabled
    join product_variants v on v.id=m.product_variant_id
    join product_variant_assets link on link.variant_id=v.id and link.asset_id=j.production_asset_id and link.role='production'
    join art_assets a on a.id=j.production_asset_id and a.visibility='private' and a.storage_bucket='print-masters'
      and a.processing_status='ready' and a.asset_type='production_derivative'
    join print_asset_generations g on g.revision_id::text=j.snapshot->>'revisionId' and g.production_file_path=a.storage_path
    where j.order_id=_order and j.provider_code='gelato' and j.state in ('pending_review','approved')
      and j.provider_order_id is null and j.gelato_create_attempted_at is null
      and i.id::text=line->>'itemReferenceId' and i.quantity=(line->>'quantity')::int
      and j.snapshot->'quantity'=line->'quantity' and j.country=paid.shipping_address->>'country'
      and m.enabled and m.validation_status='validated' and m.production_asset_id=a.id
      and (coalesce(cardinality(m.allowed_countries),0)=0 or j.country=any(m.allowed_countries))
      and m.external_variant_id=line->>'productUid' and m.external_variant_id=j.snapshot->>'externalVariantId'
      and m.external_configuration=j.snapshot->'configuration' and m.external_configuration=line->'configuration'
      and ((i.catalog_configuration_snapshot is not null and i.catalog_configuration_snapshot->>'variantId'=v.id::text
        and g.print_id=v.artwork_print_id and g.production_status='MASTER_READY' and g.master_approved_at is not null)
        or (i.catalog_configuration_snapshot is null and i.print_variant_id=v.legacy_print_id and exists(
          select 1 from print_order_preparations pp where pp.item_id=i.id and pp.state='READY' and pp.revision_id=g.revision_id)))
    for share of j,i,m,fp,a,g;
    if not found or path is null or files ? (line->>'itemReferenceId') then raise exception 'fulfillment_not_eligible'; end if;
    files:=files||jsonb_build_object(line->>'itemReferenceId',path);
  end loop;
  update gelato_groups set state=case when _update then 'updating' else 'creating' end,
    attempted_at=now(),updated_at=now(),shipping_method=_method where order_id=_order;
  insert into product_catalog_audit(actor_id,operation,subject_id) values(_actor,'claim_gelato_group',_order);
  return files;
end $$;
revoke all on function public.claim_gelato_group(uuid,uuid,uuid,text,boolean,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.claim_gelato_group(uuid,uuid,uuid,text,boolean,jsonb,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
