begin;

create or replace function public.studio_gelato_market_targets(_product uuid, _variants uuid[])
returns table(variant_id uuid, candidate_id uuid, mapping_id uuid, uid text)
language sql stable set search_path=public as $$
  select distinct v.id,c.id,m.id,m.external_variant_id
  from product_variants v
  join products p on p.id=v.product_id and p.status in ('draft','pending_review','approved','published','unpublished') and p.legacy_source is null
  join product_discovery_selections chosen on chosen.product_variant_id=v.id
  join product_discovery_candidates c on c.id=chosen.candidate_id and c.provider_code='gelato'
  join product_discovery_sessions s on s.id=c.session_id and s.state<>'archived'
  join artwork_products rel on rel.product_id=v.product_id and rel.is_primary and rel.artwork_id=s.artwork_id
  join provider_product_mappings m on m.product_variant_id=v.id and m.provider_code=c.provider_code
    and m.external_id=c.external_id and m.external_variant_id=c.external_variant_id
    and m.external_configuration=chosen.configuration and m.validation_status<>'rejected'
  join fulfillment_providers fp on fp.code=m.provider_code and fp.enabled
  where p.id=_product and v.id=any(_variants) and v.status in ('draft','ready','active')
    and c.compatibility->>'status' is distinct from 'incompatible'
    and (v.artwork_print_id is null or exists(select 1 from artwork_prints ap where ap.id=v.artwork_print_id and ap.artwork_id=s.artwork_id and ap.is_active))
$$;

create or replace function public.enable_studio_gelato_market(
  _actor uuid, _product uuid, _variant uuid, _book uuid, _quote uuid, _amount bigint
) returns uuid language plpgsql set search_path=public as $$
declare v product_variants; b price_books; q provider_quotes; entry uuid; destination text;
begin
  if _actor is null or _amount is null or _amount not between 1 and 99999999 then raise exception 'market_price_invalid'; end if;
  perform 1 from products where id=_product and status in ('draft','pending_review','approved','published','unpublished') and legacy_source is null for update;
  if not found then raise exception 'market_variant_unavailable'; end if;
  select * into v from product_variants where id=_variant and product_id=_product and status in ('draft','ready','active') for update;
  if not found then raise exception 'market_variant_unavailable'; end if;
  select * into b from price_books where id=_book and channel='storefront' and segment is null
    and status in ('draft','active') and country is not null and currency in ('MXN','USD')
    and now() >= coalesce(valid_from,'-infinity') and now() < coalesce(valid_to,'infinity') for update;
  if not found then raise exception 'price_book_unavailable'; end if;
  destination:=b.country;

  -- A draft may have no destinations or already list the country without a price.
  if v.status='active' and coalesce(cardinality(v.allowed_countries),0)=0 then
    raise exception 'market_destinations_unspecified';
  end if;
  select e.id into entry from price_book_entries e where e.product_variant_id=v.id and e.price_book_id=b.id
    and e.status='active' and e.provider_quote_id=_quote and e.amount_minor=_amount;
  if found then return entry; end if;
  if exists (
    select 1 from price_book_entries e join price_books other on other.id=e.price_book_id
    where e.product_variant_id=v.id and e.status='active' and other.country=destination
      and other.channel='storefront' and other.segment is null and other.status='active'
      and other.currency=b.currency
      and now() >= coalesce(other.valid_from,'-infinity') and now() < coalesce(other.valid_to,'infinity')
      and now() >= coalesce(e.valid_from,'-infinity') and now() < coalesce(e.valid_to,'infinity')
  ) then raise exception 'market_already_enabled'; end if;

  select * into q from provider_quotes where id=_quote and created_by=_actor and country=destination
    and currency=b.currency and expires_at>now() and shipping_minor is not null and manufacturing_minor is not null
    and options->>'kind'='studio_market' and options->>'variantId'=_variant::text;
  if not found or not exists (
    select 1 from studio_gelato_market_targets(_product,array[_variant]) t
    where t.candidate_id=q.candidate_id and t.mapping_id::text=q.options->>'mappingId' and t.uid=q.options->>'uid'
  ) then raise exception 'market_quote_invalid_or_expired'; end if;

  if not exists (
    select 1 from artwork_products rel join artworks_discoverable a on a.id=rel.artwork_id and a.allows_prints is true
    join site_settings s on s.id=true and destination=any(s.global_shipping_countries)
    join shipping_policies sp on sp.active and sp.method<>'QUOTE_REQUIRED' and cardinality(sp.postal_codes)=0
    where rel.product_id=_product and rel.is_primary
      and (coalesce(cardinality(a.allowed_shipping_countries),0)=0 or destination=any(a.allowed_shipping_countries))
      and (cardinality(sp.countries)=0 or destination=any(sp.countries))
      and case when cardinality(a.shipping_policy_ids)>0 then sp.id=any(a.shipping_policy_ids)
        else coalesce(s.default_shipping_policies->'open_print' ? sp.id::text,false) end
  ) then raise exception 'market_shipping_not_configured'; end if;

  -- Reuse an existing undated draft for this variant and book when present.
  select id into entry from price_book_entries where price_book_id=b.id and product_variant_id=v.id
    and status='draft' and valid_from is null and valid_to is null order by created_at,id limit 1 for update;
  if entry is null then
    insert into price_book_entries(price_book_id,product_variant_id,amount_minor,provider_quote_id)
      values(b.id,v.id,_amount,q.id) returning id into entry;
  else
    update price_book_entries set amount_minor=_amount,provider_quote_id=q.id,compare_at_minor=null,
      proposal_assumptions=null,updated_at=now() where id=entry;
  end if;
  perform approve_catalog_price(_actor,entry);
  if b.status='draft' then
    if exists(select 1 from price_book_entries e where e.price_book_id=b.id and e.status='active' and e.id<>entry)
      then raise exception 'market_activate_book_separately'; end if;
    perform activate_catalog_price_book(_actor,b.id);
  end if;

  if exists (
    select 1 from price_book_entries e join price_books competing on competing.id=e.price_book_id
    where e.product_variant_id=v.id and e.id<>entry and e.status='active'
      and e.amount_minor between 1 and 99999999 and competing.status='active'
      and competing.country=destination and competing.currency=b.currency and competing.channel='storefront'
      and competing.segment is null and competing.priority>=b.priority
      and now() >= coalesce(competing.valid_from,'-infinity') and now() < coalesce(competing.valid_to,'infinity')
      and now() >= coalesce(e.valid_from,'-infinity') and now() < coalesce(e.valid_to,'infinity')
  ) then raise exception 'market_price_book_conflict'; end if;

  update product_variants set allowed_countries=array_append(v.allowed_countries,destination),updated_at=now() where id=v.id
    and not (destination=any(coalesce(v.allowed_countries,array[]::text[])));
  insert into product_catalog_audit(actor_id,operation,subject_id) values(_actor,'enable_studio_gelato_market',v.id);
  return entry;
end $$;

revoke all on function public.studio_gelato_market_targets(uuid,uuid[]),
  public.enable_studio_gelato_market(uuid,uuid,uuid,uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.studio_gelato_market_targets(uuid,uuid[]),
  public.enable_studio_gelato_market(uuid,uuid,uuid,uuid,uuid,bigint) to service_role;


-- Publication is variant-wide. Do not approve unrelated draft prices from other books.
create or replace function public.publish_priced_studio_variants(_actor uuid,_product uuid,_variants uuid[],_book uuid)
returns jsonb language plpgsql set search_path=public as $$
declare target uuid; parent_status text; results jsonb := '[]'; problem_message text; problem_detail text;
begin
  if _actor is null or coalesce(cardinality(_variants),0) not between 1 and 12 then
    raise exception 'publication_transition_invalid';
  end if;
  perform 1 from products where id=_product and legacy_source is null for update;
  if not found or not exists (
    select 1 from wall_art_studio_saves saved join product_discovery_sessions s on s.id=saved.session_id
    where _product=any(saved.product_ids) and s.created_by=_actor
  ) then raise exception 'publication_transition_invalid'; end if;
  foreach target in array _variants loop
    begin
      perform 1 from product_variants v join price_book_entries e on e.product_variant_id=v.id
        join price_books b on b.id=e.price_book_id and b.id=_book
        where v.id=target and v.product_id=_product and v.status in ('draft','ready')
          and b.status='active' and b.channel='storefront' and b.segment is null
          and b.currency in ('MXN','USD') and b.country=any(v.allowed_countries)
          and e.status='active' and e.amount_minor between 1 and 99999999
          and now() >= coalesce(b.valid_from,'-infinity') and now() < coalesce(b.valid_to,'infinity')
          and now() >= coalesce(e.valid_from,'-infinity') and now() < coalesce(e.valid_to,'infinity')
          and exists(select 1 from studio_gelato_market_targets(_product,array[target]))
        for update of v;
      if not found then raise exception 'market_variant_unavailable'; end if;
      select status into parent_status from products where id=_product;
      if parent_status='draft' then
        perform review_catalog_product(_actor,_product);
        parent_status := 'pending_review';
      end if;
      if parent_status='pending_review' then
        perform transition_fine_art_product(_actor,_product,'approve',null);
      end if;
      perform transition_fine_art_product(_actor,_product,'publish',target);
      results := results || jsonb_build_array(jsonb_build_object('variantId',target,'published',true));
    exception when raise_exception or integrity_constraint_violation then
      get stacked diagnostics problem_message=message_text,problem_detail=pg_exception_detail;
      results := results || jsonb_build_array(jsonb_build_object('variantId',target,'published',false,'problems',
        case when problem_message='publication_requirements_missing' then problem_detail::jsonb
          when sqlstate='P0001' then jsonb_build_array(problem_message)
          else jsonb_build_array('invalid_catalog_record') end));
    end;
  end loop;
  return results;
end $$;
revoke all on function public.publish_priced_studio_variants(uuid,uuid,uuid[],uuid) from public,anon,authenticated;
grant execute on function public.publish_priced_studio_variants(uuid,uuid,uuid[],uuid) to service_role;
notify pgrst,'reload schema';
commit;
