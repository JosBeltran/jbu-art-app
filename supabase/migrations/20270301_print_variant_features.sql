begin;
-- Run as the database owner in one transaction. Keep the existing service-only
-- RPC signature and privileges. Build before taking trigger locks.
create extension if not exists pg_cron;
create schema jbu_print_index;
revoke all on schema jbu_print_index from public, anon, authenticated;
grant usage on schema jbu_print_index to service_role;

-- Only static facets + image eligibility. No URLs, prices or customer data.
create materialized view jbu_print_index.variant_features as
with candidate_ids as materialized (
  select id,product_id from public.product_variants where status='active'
), images as materialized (
  select variant_id,true illustration from fine_art_studio_default_mockups(array(select id from candidate_ids))
  union
  select g.variant_id,false from candidate_ids k join product_variant_assets g on g.variant_id=k.id join art_assets a on a.id=g.asset_id
  where g.role='gallery' and g.is_primary and g.verified_at is not null
    and a.visibility='public' and a.processing_status='ready' and a.asset_type in ('mockup','lifestyle')
    and nullif(a.public_url,'') is not null

)
select m.id, i.illustration,
    case
      when family in ('poster','framed_poster','mounted_framed_poster','framed_print') then 'poster'
      when family in ('fine_art_print','framed_fine_art','mounted_fine_art','mounted_framed_fine_art') then 'fineArt'
      when family in ('canvas','framed_canvas') then 'canvas'
      when family in ('acrylic','metal','wood') then family
      else 'other' end print_type,
    coalesce(nullif(obj->>'size',''),trim_scale(w.width_mm::numeric)||' × '||trim_scale(w.height_mm::numeric)||' mm') as size,
    coalesce(nullif(obj->>'paper',''),obj->>'material',case when p.family_code='canvas' then 'canvas' end) paper,
    lower(regexp_replace(obj->>'frame_color','[-_]+',' ','g')) color,
    case when coalesce(obj->>'commercial_family',p.family_code::text) like 'framed%'
      or nullif(obj->>'frame_material','none') is not null or nullif(obj->>'frame_color','none') is not null
      or coalesce(obj->>'frame','none') not in ('none','unframed','') or obj->>'frame_properties' like 'w%xt%'
      then 'framed' else 'unframed' end framing,
    print_variant_border_key(obj->>'jbu_border',w.border_mm::numeric) border
from candidate_ids m join images i on i.variant_id=m.id
join public.products p on p.id=m.product_id
  left join wall_art_mockups w on w.variant_id=m.id
  left join lateral (
    select m.id market_id,jsonb_object_agg(attribute_code,coalesce(text_value,enum_value::text,number_value::text,boolean_value::text)) obj
    from product_variant_attribute_values av
    where av.variant_id=m.id and attribute_code in ('jbu_border','size','paper','material','frame_color','frame_material','frame','commercial_family','frame_properties')
  ) attrs on true
  left join lateral (
    select c.catalog_snapshot->>'catalogId' catalog,m.external_variant_id uid
    from provider_product_mappings m
    left join product_discovery_selections sel on sel.product_variant_id=m.product_variant_id
    left join product_discovery_candidates c on c.id=sel.candidate_id and c.provider_code=m.provider_code
      and c.external_variant_id=m.external_variant_id
    where m.provider_code='gelato' and m.product_variant_id=attrs.market_id
      and nullif(attrs.obj->>'commercial_family','') is null
    order by c.id nulls last,m.external_variant_id limit 1
  ) legacy on true
  cross join lateral (select coalesce(nullif(obj->>'commercial_family',''),case
    when catalog in ('fine-art','fine-art-framed-poster','mounted-fine-art') then 'fine_art_print'
    when catalog in ('posters','framed-posters','mounted-framed-posters') then 'poster'
    when catalog in ('canvas','framed-canvas') then 'canvas'
    when catalog in ('metallic','metal','aluminium') then 'metal'
    when catalog in ('acrylic','wood') then catalog
    when uid ~ '^framed_fine_arts?_poster' then 'fine_art_print'
    when uid ~ '^(flat_product_pf_|posters?_|frame_and_poster)' then 'poster'
    end,p.family_code::text) family) resolved
;
create unique index variant_features_id on jbu_print_index.variant_features(id);
analyze jbu_print_index.variant_features;

-- One marker per writing transaction. Refresh consumes only committed markers.
-- A concurrent writer cannot lose its notification, even on refresh failure.
create table jbu_print_index.pending (writer bigint primary key);
revoke all on all tables in schema jbu_print_index from public, anon, authenticated;
grant select on jbu_print_index.pending, jbu_print_index.variant_features to service_role;

create function jbu_print_index.mark_dirty() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  insert into jbu_print_index.pending values (txid_current()) on conflict do nothing;
  return null;
end $$;

create function jbu_print_index.refresh_dirty() returns void
language plpgsql set search_path=pg_catalog as $$
begin
  if not pg_try_advisory_xact_lock(42017,202) then return; end if;
  delete from jbu_print_index.pending;
  if found then
    refresh materialized view concurrently jbu_print_index.variant_features;
    analyze jbu_print_index.variant_features;
  end if;
end $$;
revoke all on all functions in schema jbu_print_index from public, anon, authenticated;

-- Preserve the previous implementation for reads during a rebuild.
do $$
declare
  src text := pg_get_functiondef('public.print_collection_page(text[],text,text,jsonb,integer)'::regprocedure);
begin
  if position('fine_art_studio_default_mockups' in src)=0 or position('print_variant_border_key' in src)=0 then
    raise exception 'Unexpected print_collection_page definition';
  end if;
  execute replace(src,'FUNCTION public.print_collection_page(', 'FUNCTION jbu_print_index.live_page(');
end $$;
revoke all on function jbu_print_index.live_page(text[],text,text,jsonb,integer) from public,anon,authenticated;
grant execute on function jbu_print_index.live_page(text[],text,text,jsonb,integer) to service_role;

CREATE OR REPLACE FUNCTION public.print_collection_page(_countries text[], _country text, _currency text, _filters jsonb, _offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
 SET work_mem TO '8MB'
AS $function$
begin
  if exists(select 1 from jbu_print_index.pending) then
    return jbu_print_index.live_page(_countries,_country,_currency,_filters,_offset);
  end if;
  return (
with listed as materialized (
  select v.id,v.created_at,v.product_id,v.allowed_countries,rel.artwork_id
  from public_listed_fine_art_variant_ids(null,null) ids
  join product_variants v on v.id=ids.id
  join artwork_products rel on rel.product_id=v.product_id and rel.is_primary
), ranked as (
  select e.product_variant_id id,b.country,b.currency,e.amount_minor,
    rank() over(partition by e.product_variant_id,b.country,b.currency order by b.priority desc) r
  from price_book_entries e join price_books b on b.id=e.price_book_id
  where e.status='active' and b.status='active' and b.channel='storefront' and nullif(b.segment::text,'') is null
    and b.currency in ('USD','MXN') and b.country=any(_countries)
    and e.amount_minor<=99999999
    and (e.valid_from is null or e.valid_from<=now()) and (e.valid_to is null or e.valid_to>now())
    and (b.valid_from is null or b.valid_from<=now()) and (b.valid_to is null or b.valid_to>now())
), prices as (
  select id,country,currency,min(amount_minor) amount from ranked where r=1
  group by id,country,currency having count(*)=1
), country_eligible as materialized (
  select l.id,l.created_at,l.artwork_id,l.product_id,p.country,p.currency,p.amount
  from listed l join prices p using(id) join artworks a on a.id=l.artwork_id
  where (coalesce(cardinality(l.allowed_countries),0)=0 or p.country=any(l.allowed_countries))
    and (coalesce(cardinality(a.allowed_shipping_countries),0)=0 or p.country=any(a.allowed_shipping_countries))
), market as materialized (
  select e.id,e.artwork_id,e.product_id,max(e.created_at) created_at,
    min(e.amount) filter(where e.currency=_currency and _country is not null) price
  from country_eligible e
  where _country is null or e.country=_country
  group by 1,2,3
), variants as (
  select m.id,m.artwork_id,m.price,x.illustration,a.title,a.title_en,a.series,m.created_at,
    x.print_type,x.size,x.paper,x.color,x.framing,x.border,
    concat_ws(' ',p.title_es,p.title_en,a.title,a.title_en,a.medium,a.medium_en,a.series,search_series.title) search
  from market m join artworks a on a.id=m.artwork_id join products p on p.id=m.product_id
  left join series search_series on search_series.id=a.series_id
  join jbu_print_index.variant_features x on x.id=m.id
), filtered as materialized (
  select id,artwork_id,price,illustration,title,title_en,series,created_at,print_type,size,paper,color,framing,border,array_remove(array[
    case when _filters ? 'type' and print_type is distinct from _filters->>'type' then 'type' end,
    case when _filters ? 'size' and size is distinct from _filters->>'size' then 'size' end,
    case when _filters ? 'series' and series is distinct from _filters->>'series' then 'series' end,
    case when _filters ? 'paper' and paper is distinct from _filters->>'paper' then 'paper' end,
    case when _filters ? 'border' and border is distinct from _filters->>'border' then 'border' end,
    case when _filters ? 'frameColor' and color is distinct from _filters->>'frameColor' then 'frameColor' end,
    case when _filters ? 'framing' and framing is distinct from _filters->>'framing' then 'framing' end,
    case when _filters ? 'edition' and _filters->>'edition'<>'OPEN' then 'edition' end
  ],null) misses
  from variants v where not (_filters ? 'q') or strpos(lower(concat_ws(' ',search,size)),lower(_filters->>'q'))>0
), cards as (
  select artwork_id,(array_agg(id order by case when _filters ?| array['framing','frameColor','border','paper'] then illustration end,id))[1] id,
    max(created_at) newest,min(id::text) ordering,min(price) amount,count(distinct price)>1 or (count(price)>0 and count(price)<count(*)) multiple,
    min(case when _filters->>'lang'='en' then coalesce(nullif(title_en,''),title) else title end) label
  from filtered where cardinality(misses)=0 and (_country is null or price>0 or
    not (_filters ?| array['type','size','series','paper','border','frameColor','framing','edition']))
  group by artwork_id
), page as (
  -- Resolve series only after grouping. Sort the small artwork set, never hydrated variants.
  select cards.* from cards join artworks a on a.id=cards.artwork_id
  left join series s on s.id=a.series_id
  order by case when coalesce(_filters->>'sort','') not in ('price','title','recent')
      then lower(coalesce(nullif(trim(s.title),''),nullif(trim(a.series),''))) end nulls last,
    case when _filters->>'sort'='recent' then newest end desc nulls last,
    case when _filters->>'sort'='price' then amount end,
    case when _filters->>'sort'='title' then lower(label) end,ordering
  limit case when _offset is not null then 24 end offset greatest(_offset,0)
)
select jsonb_build_object('total',(select count(*) from cards),
  'items',coalesce((select jsonb_agg(jsonb_build_object('id',id,'amount',amount,'multiple',multiple)) from page),'[]'),
  'countries',(select coalesce(jsonb_agg(distinct country),'[]') from country_eligible),
  'facets',(select jsonb_build_object(
    'type',array_agg(distinct print_type order by print_type) filter(where misses <@ array['type']),
    'size',array_agg(distinct size order by size) filter(where size<>'' and misses <@ array['size']),
    'series',array_agg(distinct series order by series) filter(where series<>'' and misses <@ array['series']),
    'frameColor',array_agg(distinct color order by color) filter(where color<>'' and misses <@ array['frameColor']),
    'paper',array_agg(distinct paper order by paper) filter(where paper<>'' and misses <@ array['paper']),
    'border',array_agg(distinct border order by border) filter(where border<>'' and misses <@ array['border'])
  ) from filtered where _country is null or price>0))

  );
end
$function$;
revoke all on function public.print_collection_page(text[],text,text,jsonb,integer) from public,anon,authenticated;
grant execute on function public.print_collection_page(text[],text,text,jsonb,integer) to service_role;

select cron.schedule('jbu-refresh-print-features','* * * * *',
  'select jbu_print_index.refresh_dirty()');

do $$
declare source_table text;
begin
  foreach source_table in array array[
    'product_variants','products','wall_art_mockups','artwork_products','artworks',
    'product_discovery_selections','product_discovery_candidates','product_discovery_sessions',
    'print_source_decisions','product_variant_assets','art_assets','provider_product_mappings',
    'artwork_images','provenance_event_images','provenance_events','product_variant_attribute_values'
  ] loop
    execute format('create trigger jbu_print_features_dirty after insert or update or delete or truncate on public.%I for each statement execute function jbu_print_index.mark_dirty()',source_table);
  end loop;
  -- Cover writes between the initial build and trigger installation.
  insert into jbu_print_index.pending values(txid_current()) on conflict do nothing;
end $$;

commit;
