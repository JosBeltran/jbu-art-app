begin;
-- Only return one representative variant per artwork. Keep expensive imagery,
-- supplier snapshots and configuration outside the global sort and filters.
create or replace function public.print_collection_page(_countries text[], _country text, _currency text,
  _filters jsonb, _offset integer)
returns jsonb language sql stable set search_path=public,pg_temp as $$
with listed as materialized (
  select v.id,v.created_at,v.product_id,v.allowed_countries,v.artwork_print_id,rel.artwork_id
  from public_listed_fine_art_variant_ids(null,null) ids
  join product_variants v on v.id=ids.id
  join artwork_products rel on rel.product_id=v.product_id and rel.is_primary
  left join artwork_prints ap on ap.id=v.artwork_print_id
  where v.artwork_print_id is null or ap.is_active
), images as materialized (
  select variant_id,true illustration from fine_art_studio_default_mockups(array(select id from listed))
  union
  select g.variant_id,false from product_variant_assets g join art_assets a on a.id=g.asset_id
  where g.role='gallery' and g.is_primary and g.verified_at is not null
    and a.visibility='public' and a.processing_status='ready' and a.asset_type in ('mockup','lifestyle')
    and nullif(a.public_url,'') is not null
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
), eligible as materialized (
  select l.id,l.created_at,l.artwork_id,l.product_id,l.artwork_print_id,i.illustration,p.country,p.currency,p.amount
  from listed l join prices p using(id) join images i on i.variant_id=l.id join artworks a on a.id=l.artwork_id
  where (coalesce(cardinality(l.allowed_countries),0)=0 or p.country=any(l.allowed_countries))
    and (coalesce(cardinality(a.allowed_shipping_countries),0)=0 or p.country=any(a.allowed_shipping_countries))
), attrs as (
  select variant_id,jsonb_object_agg(attribute_code,coalesce(text_value,enum_value::text,number_value::text,boolean_value::text)) obj
  from product_variant_attribute_values
  where attribute_code in ('size','paper','material','frame_color','frame_material','frame','commercial_family','frame_properties')
  group by variant_id
), market as (
  select id,artwork_id,product_id,artwork_print_id,illustration,max(created_at) created_at,
    min(amount) filter(where currency=_currency and _country is not null) price
  from eligible where _country is null or country=_country group by 1,2,3,4,5
), legacy as (
  -- Use the matching discovery snapshot for older rows without a commercial family.
  select distinct on (m.product_variant_id) m.product_variant_id,
    c.catalog_snapshot->>'catalogId' catalog,m.external_variant_id uid
  from provider_product_mappings m
  left join product_discovery_selections sel on sel.product_variant_id=m.product_variant_id
  left join product_discovery_candidates c on c.id=sel.candidate_id and c.provider_code=m.provider_code
    and c.external_variant_id=m.external_variant_id
  where m.provider_code='gelato'
  order by m.product_variant_id,c.id nulls last,m.external_variant_id
), variants as materialized (
  select m.id,m.artwork_id,m.price,m.illustration,a.title,a.title_en,a.series,m.created_at,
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
    case when ap.id is null then trim_scale(w.border_mm::numeric)::text
      when ap.border_unit='none' or ap.border_value=0 then '0'
      else (case when ap.border_unit='percent' then 'percent:' else '' end)||trim_scale(ap.border_value::numeric) end border,
    concat_ws(' ',p.title_es,p.title_en,a.title,a.title_en,a.medium,a.medium_en,a.series,search_series.title) search
  from market m join artworks a on a.id=m.artwork_id join products p on p.id=m.product_id
  left join series search_series on search_series.id=a.series_id
  left join artwork_prints ap on ap.id=m.artwork_print_id and ap.artwork_id=a.id
  left join wall_art_mockups w on w.variant_id=m.id left join attrs on attrs.variant_id=m.id
  left join legacy on legacy.product_variant_id=m.id and nullif(obj->>'commercial_family','') is null
  cross join lateral (select coalesce(nullif(obj->>'commercial_family',''),case
    when catalog in ('fine-art','fine-art-framed-poster','mounted-fine-art') then 'fine_art_print'
    when catalog in ('posters','framed-posters','mounted-framed-posters') then 'poster'
    when catalog in ('canvas','framed-canvas') then 'canvas'
    when catalog in ('metallic','metal','aluminium') then 'metal'
    when catalog in ('acrylic','wood') then catalog
    when uid ~ '^framed_fine_arts?_poster' then 'fine_art_print'
    when uid ~ '^(flat_product_pf_|posters?_|frame_and_poster)' then 'poster'
    end,p.family_code::text) family) resolved
), filtered as materialized (
  select v.*,array_remove(array[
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
  limit 24 offset greatest(_offset,0)
)
select jsonb_build_object('total',(select count(*) from cards),
  'items',coalesce((select jsonb_agg(jsonb_build_object('id',id,'amount',amount,'multiple',multiple)) from page),'[]'),
  'countries',(select coalesce(jsonb_agg(distinct country),'[]') from eligible),
  'facets',(select jsonb_build_object(
    'type',array_agg(distinct print_type order by print_type) filter(where misses <@ array['type']),
    'size',array_agg(distinct size order by size) filter(where size<>'' and misses <@ array['size']),
    'series',array_agg(distinct series order by series) filter(where series<>'' and misses <@ array['series']),
    'frameColor',array_agg(distinct color order by color) filter(where color<>'' and misses <@ array['frameColor']),
    'paper',array_agg(distinct paper order by paper) filter(where paper<>'' and misses <@ array['paper']),
    'border',array_agg(distinct border order by border) filter(where border<>'' and misses <@ array['border'])
  ) from filtered where _country is null or price>0))
$$;
revoke all on function public.print_collection_page(text[],text,text,jsonb,integer) from public,anon,authenticated;
grant execute on function public.print_collection_page(text[],text,text,jsonb,integer) to service_role;
notify pgrst,'reload schema';
commit;
