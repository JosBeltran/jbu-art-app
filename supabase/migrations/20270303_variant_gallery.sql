begin;
alter table public.product_variant_assets add column if not exists commercial jsonb;

-- Only the authenticated admin handler has a service client. Serialize all edits
-- to one variant, including replacement and primary selection.
create or replace function public.edit_variant_gallery(_actor uuid,_variant uuid,_action text,_data jsonb)
returns jsonb language plpgsql set search_path=public,pg_temp as $$
declare
  v product_variants;
  art uuid;
  target uuid:=nullif(_data->>'asset','')::uuid;
  origin text:=_data->>'origin';
  cfg jsonb;
  identity_data jsonb;
  old_link product_variant_assets;
  new_id uuid;
  position_no integer;
  neighbor uuid;
  make_primary boolean:=coalesce((_data->>'primary')::boolean,false);
begin
  select * into v from product_variants where id=_variant for update;
  if not found or _actor is null or v.status='archived' then raise exception 'variant_locked'; end if;
  select artwork_id into strict art from artwork_products where product_id=v.product_id and is_primary;
  cfg:=fine_art_image_configuration(v.id);
  select jsonb_build_object('art',art,'family',p.family_code,'print',v.artwork_print_id,
    'geometry',jsonb_build_array(m.width_mm,m.height_mm,m.border_mm,m.fit))
    into identity_data from products p left join wall_art_mockups m on m.variant_id=v.id where p.id=v.product_id;
  if _action not in ('add','reset') then
    select * into strict old_link from product_variant_assets where variant_id=v.id and role='gallery' and asset_id=target;
  end if;
  if _action in ('add','replace') then
    if (_data->>'authorized') is distinct from 'true' or origin is null or origin not in ('gelato','prodigi','other','admin','jbu')
      or nullif(_data->>'url','') is null then raise exception 'invalid_image'; end if;
    if origin in ('gelato','prodigi','other') and (not exists(
      select 1 from provider_product_mappings where product_variant_id=v.id and
        case when origin='other' then provider_code not in ('gelato','prodigi') else provider_code=origin end)
      or exists(select 1 from provider_product_mappings where product_variant_id=v.id and
        case when origin='other' then provider_code in ('gelato','prodigi') else provider_code<>origin end))
      then raise exception 'provider_mismatch'; end if;
    if _action='replace' then
      position_no:=old_link.display_order;
      make_primary:=old_link.is_primary or make_primary;
      delete from product_variant_assets where variant_id=v.id and role='gallery' and asset_id=target;
    else
      select coalesce(max(display_order),0)+1 into position_no from product_variant_assets where variant_id=v.id and role='gallery';
    end if;
    insert into art_assets(artwork_id,asset_type,visibility,public_url) values(art,'mockup','public',_data->>'url') returning id into new_id;
    if make_primary then
      update product_variant_assets set is_primary=false where variant_id=v.id and role='gallery' and is_primary;
    end if;
    insert into product_variant_assets(variant_id,asset_id,role,is_primary,display_order,source,configuration_snapshot,alt_es,alt_en,verified_at,verified_by,commercial)
      values(v.id,new_id,'gallery',make_primary,position_no,case when origin in ('admin','jbu') then origin else 'provider' end,
        cfg,_data->>'altEs',_data->>'altEn',now(),_actor,
        jsonb_build_object('identity',identity_data,'origin',origin,'authorized',true,'uploadedAt',now(),'thumb',_data->>'thumb','card',_data->>'card'));
  elsif _action='primary' then
    if old_link.verified_at is null or old_link.configuration_snapshot is distinct from cfg
      or (old_link.commercial is not null and old_link.commercial->'identity' is distinct from identity_data)
      or not exists(select 1 from art_assets where id=target and artwork_id=art and visibility='public'
        and processing_status='ready' and asset_type in ('mockup','lifestyle') and public_url is not null)
      then raise exception 'configuration_changed'; end if;
    update product_variant_assets set is_primary=false where variant_id=v.id and role='gallery' and is_primary;
    update product_variant_assets set is_primary=true where variant_id=v.id and role='gallery' and asset_id=target;
  elsif _action in ('reset','remove') then
    if (_action='reset' or old_link.is_primary) and v.status='active' and not exists(
      select 1 from fine_art_studio_default_mockups(array[v.id]) where variant_id=v.id and source_url is not null)
      then raise exception 'dynamic_unavailable'; end if;
    if _action='reset' then
      update product_variant_assets set is_primary=false where variant_id=v.id and role='gallery' and is_primary;
    else
      delete from product_variant_assets where variant_id=v.id and role='gallery' and asset_id=target;
    end if;
  elsif _action in ('up','down') and not old_link.is_primary then
    with ranks as (select asset_id,row_number() over(order by display_order,asset_id)::int n
      from product_variant_assets where variant_id=v.id and role='gallery' and not is_primary)
    update product_variant_assets l set display_order=r.n from ranks r where l.variant_id=v.id and l.role='gallery' and l.asset_id=r.asset_id;
    select display_order into position_no from product_variant_assets where variant_id=v.id and role='gallery' and asset_id=target;
    select asset_id into neighbor from product_variant_assets where variant_id=v.id and role='gallery' and not is_primary
      and display_order=position_no+case when _action='up' then -1 else 1 end;
    if neighbor is not null then
      update product_variant_assets set display_order=case when asset_id=target then position_no+case when _action='up' then -1 else 1 end else position_no end
        where variant_id=v.id and role='gallery' and asset_id in (neighbor,target);
    end if;
  else raise exception 'invalid_action';
  end if;
  insert into product_catalog_audit(actor_id,operation,subject_id) values(_actor,'gallery_'||_action,v.id);
  return jsonb_build_object('artwork',art,'id',new_id);
end $$;
revoke all on function public.edit_variant_gallery(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.edit_variant_gallery(uuid,uuid,text,jsonb) to service_role;
commit;
