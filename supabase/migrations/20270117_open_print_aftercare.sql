begin;

alter table public.order_items add column print_options_snapshot jsonb, add column commercial_kind text
  check (commercial_kind in ('ORIGINAL','OPEN_EDITION','LIMITED_EDITION','PRINT','OTHER'));
alter table public.catalog_fulfillment_jobs add column public_shipments jsonb not null default '[]'::jsonb
  check (jsonb_typeof(public_shipments)='array' and octet_length(public_shipments::text)<=16384);
alter table public.orders add column stripe_customer_id text;

create function public.snapshot_order_item_commercial_kind() returns trigger
language plpgsql set search_path=public as $$
declare edition text; print_options jsonb;
begin
  if tg_op='UPDATE' then
    if new.commercial_kind is distinct from old.commercial_kind or new.print_options_snapshot is distinct from old.print_options_snapshot then
      raise exception 'immutable_order_item_kind';
    end if;
    return new;
  end if;
  if new.print_variant_id is not null then
    select edition_type::text, jsonb_strip_nulls(jsonb_build_object(
      'paper',to_jsonb(p)->>'paper_type', 'frame',to_jsonb(p)->>'framing',
      'border', case when to_jsonb(p)->>'border_unit'='percent' then (to_jsonb(p)->>'border_value') || '%'
                     when to_jsonb(p)->>'border_unit'='mm' then (to_jsonb(p)->>'border_value') || ' mm'
                     else null end))
    into edition,print_options from artwork_prints p where id=new.print_variant_id;
    new.print_options_snapshot:=print_options;
  end if;
  new.commercial_kind := case
    when new.physical_edition_unit_id is not null then 'LIMITED_EDITION'
    when new.product_type_snapshot='OPEN_PRINT' then 'OPEN_EDITION'
    when new.catalog_configuration_snapshot is not null then
      case when new.catalog_configuration_snapshot->>'editionType'='LIMITED' then 'LIMITED_EDITION' else 'OPEN_EDITION' end
    when new.product_type_snapshot='PRINT' then
      case edition when 'OPEN' then 'OPEN_EDITION' when 'LIMITED' then 'LIMITED_EDITION' else 'PRINT' end
    when new.product_type_snapshot='ORIGINAL' then 'ORIGINAL'
    when new.product_type_snapshot is not null then 'OTHER'
    else null end;
  return new;
end $$;
create trigger snapshot_order_item_commercial_kind
before insert or update of commercial_kind,print_options_snapshot on public.order_items
for each row execute function public.snapshot_order_item_commercial_kind();

create table public.order_tracking_attempts (
  bucket text primary key, window_start timestamptz not null, attempts integer not null
);
alter table public.order_tracking_attempts enable row level security;
revoke all on public.order_tracking_attempts from public, anon, authenticated;

create function public.consume_order_tracking_attempt(_bucket text)
returns boolean language plpgsql security definer set search_path=public as $$
declare count integer;
begin
  if _bucket is null or _bucket !~ '^[a-f0-9]{64}$' then return false; end if;
  delete from order_tracking_attempts where window_start < now()-interval '1 day';
  insert into order_tracking_attempts values (_bucket,now(),1)
  on conflict (bucket) do update set
    attempts=case when order_tracking_attempts.window_start < now()-interval '15 minutes' then 1
                  else least(order_tracking_attempts.attempts+1,11) end,
    window_start=case when order_tracking_attempts.window_start < now()-interval '15 minutes'
                      then now() else order_tracking_attempts.window_start end
  returning attempts into count;
  return count <= 10;
end $$;
revoke all on function public.consume_order_tracking_attempt(text) from public, anon, authenticated;
grant execute on function public.consume_order_tracking_attempt(text) to service_role;

create table public.order_print_notifications (
  order_id uuid references public.orders(id) on delete cascade,
  event_key text not null, lease_until timestamptz not null, sent_at timestamptz,
  primary key(order_id,event_key)
);
alter table public.order_print_notifications enable row level security;
revoke all on public.order_print_notifications from public, anon, authenticated;
grant select,insert,update on public.order_print_notifications to service_role;

insert into public.order_print_notifications(order_id,event_key,lease_until,sent_at)
select order_id,'paid',coalesce(email_sent_at,now()),coalesce(email_sent_at,now())
from public.guest_open_print_checkouts where order_id is not null and email_state='SENT'
on conflict do nothing;

create index if not exists orders_tracking_reference_idx
on public.orders (left(id::text,8), lower(btrim(buyer_email)));

create function public.find_order_tracking_reference(_reference text, _email text)
returns uuid language sql stable security definer set search_path=public as $$
  select case when count(*)=1 then min(id::text)::uuid end
  from orders
  where left(id::text,8)=lower(_reference) and lower(btrim(buyer_email))=_email;
$$;
revoke all on function public.find_order_tracking_reference(text,text) from public, anon, authenticated;
grant execute on function public.find_order_tracking_reference(text,text) to service_role;

create function public.claim_order_print_notification(_order uuid, _event text)
returns boolean language sql security definer set search_path=public as $$
  with claimed as (
    insert into order_print_notifications(order_id,event_key,lease_until)
    values(_order,_event,now()+interval '5 minutes')
    on conflict (order_id,event_key) do update set lease_until=excluded.lease_until
      where order_print_notifications.sent_at is null and order_print_notifications.lease_until <= now()
    returning 1
  )
  select exists(select 1 from claimed);
$$;
revoke all on function public.claim_order_print_notification(uuid,text) from public, anon, authenticated;
grant execute on function public.claim_order_print_notification(uuid,text) to service_role;
create or replace function public.prepare_catalog_fulfillment(_actor uuid,_item uuid,_mapping uuid)
returns uuid language plpgsql security definer set search_path=public as $$
declare job uuid; existing_mapping uuid;
begin
  if _actor is null then raise exception 'actor_required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(_item::text,0));
  select id,mapping_id into job,existing_mapping from catalog_fulfillment_jobs where order_item_id=_item;
  if found then
    if existing_mapping is distinct from _mapping then raise exception 'fulfillment_already_claimed'; end if;
    return job;
  end if;

  insert into catalog_fulfillment_jobs(order_item_id,order_id,mapping_id,provider_code,production_asset_id,country,snapshot,created_by)
  select i.id,o.id,m.id,m.provider_code,a.id,o.shipping_address->>'country',
    jsonb_build_object('productId',p.id,'productSku',p.sku,'variantId',v.id,'variantSku',v.sku,'configuration',m.external_configuration,
      'externalVariantId',m.external_variant_id,'quantity',i.quantity,'unitMxn',i.unit_price_mxn,
      'title',i.title_snapshot,'revisionId',g.revision_id,'chargedCurrency',o.charged_currency),_actor
  from order_items i
  join orders o on o.id=i.order_id
  join product_variants v on (
    (i.catalog_configuration_snapshot is null and v.legacy_print_id=i.print_variant_id)
    or v.id::text=i.catalog_configuration_snapshot->>'variantId'
  )
  join products p on p.id=v.product_id
  join provider_product_mappings m on m.product_variant_id=v.id
  join product_variant_assets pv on pv.variant_id=v.id and pv.asset_id=m.production_asset_id and pv.role='production'
  join art_assets a on a.id=pv.asset_id
  left join print_order_preparations prepared on prepared.item_id=i.id and prepared.state='READY'
  join print_asset_generations g on g.production_file_path=a.storage_path and (
    (i.catalog_configuration_snapshot is null and g.revision_id=prepared.revision_id)
    or (i.catalog_configuration_snapshot is not null and g.print_id=v.artwork_print_id
        and g.production_status='MASTER_READY' and g.master_approved_at is not null)
  )
  join fulfillment_providers fp on fp.code=m.provider_code and fp.enabled
  where i.id=_item and m.id=_mapping and m.enabled and m.validation_status='validated'
    and (i.catalog_configuration_snapshot is null or
      (coalesce(i.catalog_configuration_snapshot->'supplierConfiguration','[]'::jsonb) @>
        jsonb_build_array(jsonb_build_object('provider',m.provider_code,'variant',m.external_variant_id,
          'configuration',m.external_configuration))))
    and o.stripe_session_id is not null and o.payment_method::text='stripe' and o.payment_status::text='PAID'
    and o.status::text not in ('CANCELLED','SHIPPED','DELIVERED')
    and a.storage_bucket='print-masters' and a.visibility='private' and a.asset_type='production_derivative'
    and a.processing_status='ready'
    and nullif(o.shipping_address->>'country','') is not null
    and (coalesce(cardinality(m.allowed_countries),0)=0 or o.shipping_address->>'country'=any(m.allowed_countries))
  returning id into job;
  if not found then raise exception 'fulfillment_not_eligible'; end if;
  insert into product_catalog_audit(actor_id,operation,subject_id) values(_actor,'prepare_fulfillment',job);
  return job;
end $$;

create or replace function public.claim_catalog_fulfillment(_actor uuid,_job uuid)
returns jsonb language plpgsql set search_path=public as $$
declare job catalog_fulfillment_jobs; paid orders; master art_assets; quote_currency text;
begin
  if _actor is null then raise exception 'actor_required'; end if;
  select * into job from catalog_fulfillment_jobs where id=_job for update;
  if not found or job.state<>'approved' then raise exception 'fulfillment_already_claimed'; end if;
  select * into paid from orders where id=job.order_id and payment_status::text='PAID' and payment_method::text='stripe'
    and stripe_session_id is not null and status::text not in ('CANCELLED','SHIPPED','DELIVERED') for share;
  if not found or paid.shipping_address->>'country' is distinct from job.country then raise exception 'fulfillment_not_eligible'; end if;
  select currency into quote_currency from provider_quotes where id=job.approved_quote_id and expires_at>now()
    and options->>'fulfillmentJobId'=job.id::text
    and options->>'destinationVersion'=md5(paid.shipping_address::text) for share;
  if not found then
    raise exception 'quote_expired_or_mismatched'; end if;
  if not exists(select 1 from provider_product_mappings m join fulfillment_providers fp on fp.code=m.provider_code and fp.enabled
      where m.id=job.mapping_id and m.enabled and m.validation_status='validated'
      and (coalesce(cardinality(m.allowed_countries),0)=0 or job.country=any(m.allowed_countries)) and m.production_asset_id=job.production_asset_id
      and m.external_variant_id=job.snapshot->>'externalVariantId'
      and m.external_configuration=job.snapshot->'configuration' for share of m,fp) then
    raise exception 'fulfillment_not_eligible'; end if;
  select * into master from art_assets where id=job.production_asset_id and visibility='private'
    and storage_bucket='print-masters' and processing_status='ready' for share;
  if not found or not exists(
    select 1 from order_items i
    join print_asset_generations g on g.revision_id::text=job.snapshot->>'revisionId'
      and g.production_file_path=master.storage_path
    left join print_order_preparations prepared on prepared.item_id=i.id and prepared.state='READY'
    left join product_variants v on v.id::text=i.catalog_configuration_snapshot->>'variantId'
    left join product_variant_assets link on link.variant_id=v.id and link.asset_id=master.id and link.role='production'
    where i.id=job.order_item_id and (
      (i.catalog_configuration_snapshot is null and prepared.revision_id=g.revision_id)
      or (link.asset_id is not null and g.print_id=v.artwork_print_id
        and g.production_status='MASTER_READY' and g.master_approved_at is not null)
    )) then raise exception 'fulfillment_not_eligible'; end if;
  update catalog_fulfillment_jobs set state='submitting',claimed_at=now() where id=_job;
  insert into product_catalog_audit(actor_id,operation,subject_id) values(_actor,'claim_fulfillment',_job);
  return jsonb_build_object('provider',job.provider_code,'snapshot',job.snapshot,'shippingMethod',job.shipping_method,'quoteCurrency',quote_currency,'address',paid.shipping_address,
    'name',paid.buyer_name,'email',paid.buyer_email,'phone',paid.buyer_phone,'storagePath',master.storage_path);
end $$;

notify pgrst, 'reload schema';
commit;
