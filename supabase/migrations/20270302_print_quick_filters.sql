-- Apply before the storefront release. Both paths keep their existing ACLs.
-- Limit hash/merge preference to the indexed RPC. The live path needs indexed
-- nested loops for its lateral discovery lookups during background refresh.
begin;
CREATE OR REPLACE FUNCTION jbu_print_index.live_page(_countries text[], _country text, _currency text, _filters jsonb, _offset integer)
 RETURNS jsonb
 LANGUAGE sql
 SET enable_nestloop TO on
 STABLE
 SET search_path TO 'public', 'pg_temp'
 SET work_mem TO '8MB'
AS $function$
with listed as not materialized (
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
), candidate_ids as materialized (
  select distinct id from country_eligible where _country is null or country=_country
), images as materialized (
  select variant_id,true illustration from fine_art_studio_default_mockups(array(select id from candidate_ids))
  union
  select g.variant_id,false from candidate_ids k join product_variant_assets g on g.variant_id=k.id join art_assets a on a.id=g.asset_id
  where g.role='gallery' and g.is_primary and g.verified_at is not null
    and a.visibility='public' and a.processing_status='ready' and a.asset_type in ('mockup','lifestyle')
    and nullif(a.public_url,'') is not null
), eligible as (
  select e.*,e.id in (select variant_id from images where illustration) illustration
  from country_eligible e
  where (_country is null or e.country=_country)
    and (e.id in (select variant_id from images)) is true
), market as materialized (
  select id,artwork_id,product_id,illustration,max(created_at) created_at,
    min(amount) filter(where currency=_currency and _country is not null) price
  from eligible group by 1,2,3,4
), variants as (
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
    print_variant_border_key(obj->>'jbu_border',w.border_mm::numeric) border,
    concat_ws(' ',p.title_es,p.title_en,a.title,a.title_en,a.medium,a.medium_en,a.series,search_series.title) search
  from market m join artworks a on a.id=m.artwork_id join products p on p.id=m.product_id
  left join series search_series on search_series.id=a.series_id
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
), classified as materialized (
  select id,artwork_id,price,illustration,title,title_en,series,created_at,print_type,size,paper,color,framing,border,case
    when print_type='canvas' then case when framing='framed' then 'framedCanvas' else 'canvas' end
    when print_type in ('poster','fineArt') then framing
    when print_type in ('metal','acrylic') then print_type
    else 'other' end presentation
  from variants v
  where (_country is null or price>0)
    and (not (_filters ? 'q') or strpos(lower(concat_ws(' ',search,size)),lower(_filters->>'q'))>0)
), preferred as (
  select coalesce(bool_or(presentation='framed'),false) has_frame,
    bool_or(color='black') has_black,
    bool_or(border='percent:10') has_margin,
    bool_or(color='black' and border='percent:10') has_both
  from classified where _filters->>'initial'='1' and presentation='framed'
), resolved as materialized (
  select case when has_frame then jsonb_strip_nulls(jsonb_build_object(
    'presentation','framed','frameColor',case when has_black then 'black' end,
    'border',case when has_both or (not coalesce(has_black,false) and has_margin) then 'percent:10' end))
    else _filters - 'initial' end f from preferred
), filtered as materialized (
  select id,artwork_id,price,illustration,title,title_en,series,created_at,print_type,size,paper,color,framing,border,presentation,array_remove(array[
    case when f ? 'presentation' and presentation is distinct from f->>'presentation' then 'presentation' end,
    case when f ? 'type' and print_type is distinct from f->>'type' then 'type' end,
    case when f ? 'size' and size is distinct from f->>'size' then 'size' end,
    case when f ? 'series' and series is distinct from f->>'series' then 'series' end,
    case when f ? 'paper' and paper is distinct from f->>'paper' then 'paper' end,
    case when f ? 'border' and border is distinct from f->>'border' then 'border' end,
    case when f ? 'frameColor' and color is distinct from f->>'frameColor' then 'frameColor' end,
    case when f ? 'framing' and framing is distinct from f->>'framing' then 'framing' end,
    case when f ? 'edition' and f->>'edition'<>'OPEN' then 'edition' end
  ],null) misses
  from classified v cross join resolved
), cards as (
  select artwork_id,(array_agg(id order by price nulls last,illustration,id))[1] id,
    max(created_at) newest,min(id::text) ordering,min(price) amount,count(distinct price)>1 or (count(price)>0 and count(price)<count(*)) multiple,
    min(case when _filters->>'lang'='en' then coalesce(nullif(title_en,''),title) else title end) label
  from filtered where cardinality(misses)=0 group by artwork_id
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
    'resolved',(select f from resolved),
    'choices',(select jsonb_agg(jsonb_build_array(print_type,presentation,color,borders) order by print_type,presentation,color)
      from (select print_type,presentation,color,array_agg(distinct border order by border) borders from filtered where misses <@ array['presentation','frameColor','border','framing','type'] group by 1,2,3) combos),
    'type',array_agg(distinct print_type order by print_type) filter(where misses <@ array['type']),
    'size',array_agg(distinct size order by size) filter(where size<>'' and misses <@ array['size']),
    'series',array_agg(distinct series order by series) filter(where series<>'' and misses <@ array['series']),
    'paper',array_agg(distinct paper order by paper) filter(where paper<>'' and misses <@ array['paper'])
  ) from filtered where _country is null or price>0))
$function$;

CREATE OR REPLACE FUNCTION public.print_collection_page(_countries text[], _country text, _currency text, _filters jsonb, _offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET enable_nestloop TO off
 SET jit TO off
 STABLE
 SET search_path TO 'public', 'pg_temp'
 SET work_mem TO '8MB'
AS $function$
begin
  if exists(select 1 from jbu_print_index.pending) then
    return jbu_print_index.live_page(_countries,_country,_currency,_filters,_offset);
  end if;
  return (
with listed as not materialized (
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
), market as (
  select id,artwork_id,product_id,created_at,amount price from country_eligible
    where country=_country and currency=_currency and amount>0
  union all
  select distinct id,artwork_id,product_id,created_at,null::bigint from country_eligible where _country is null
), variants as (
  select m.id,m.artwork_id,m.price,x.illustration,a.title,a.title_en,a.series,m.created_at,
    x.print_type,x.size,x.paper,x.color,x.framing,x.border,
    concat_ws(' ',p.title_es,p.title_en,a.title,a.title_en,a.medium,a.medium_en,a.series,search_series.title) search
  from market m join artworks a on a.id=m.artwork_id join products p on p.id=m.product_id
  left join series search_series on search_series.id=a.series_id
  join jbu_print_index.variant_features x on x.id=m.id
), classified as materialized (
  select id,artwork_id,price,illustration,title,title_en,series,created_at,print_type,size,paper,color,framing,border,case
    when print_type='canvas' then case when framing='framed' then 'framedCanvas' else 'canvas' end
    when print_type in ('poster','fineArt') then framing
    when print_type in ('metal','acrylic') then print_type
    else 'other' end presentation
  from variants v
  where (_country is null or price>0)
    and (not (_filters ? 'q') or strpos(lower(concat_ws(' ',search,size)),lower(_filters->>'q'))>0)
), preferred as (
  select coalesce(bool_or(presentation='framed'),false) has_frame,
    bool_or(color='black') has_black,
    bool_or(border='percent:10') has_margin,
    bool_or(color='black' and border='percent:10') has_both
  from classified where _filters->>'initial'='1' and presentation='framed'
), resolved as materialized (
  select case when has_frame then jsonb_strip_nulls(jsonb_build_object(
    'presentation','framed','frameColor',case when has_black then 'black' end,
    'border',case when has_both or (not coalesce(has_black,false) and has_margin) then 'percent:10' end))
    else _filters - 'initial' end f from preferred
), filtered as materialized (
  select id,artwork_id,price,illustration,title,title_en,series,created_at,print_type,size,paper,color,framing,border,presentation,array_remove(array[
    case when f ? 'presentation' and presentation is distinct from f->>'presentation' then 'presentation' end,
    case when f ? 'type' and print_type is distinct from f->>'type' then 'type' end,
    case when f ? 'size' and size is distinct from f->>'size' then 'size' end,
    case when f ? 'series' and series is distinct from f->>'series' then 'series' end,
    case when f ? 'paper' and paper is distinct from f->>'paper' then 'paper' end,
    case when f ? 'border' and border is distinct from f->>'border' then 'border' end,
    case when f ? 'frameColor' and color is distinct from f->>'frameColor' then 'frameColor' end,
    case when f ? 'framing' and framing is distinct from f->>'framing' then 'framing' end,
    case when f ? 'edition' and f->>'edition'<>'OPEN' then 'edition' end
  ],null) misses
  from classified v cross join resolved
), cards as (
  select artwork_id,(array_agg(id order by price nulls last,illustration,id))[1] id,
    max(created_at) newest,min(id::text) ordering,min(price) amount,count(distinct price)>1 or (count(price)>0 and count(price)<count(*)) multiple,
    min(case when _filters->>'lang'='en' then coalesce(nullif(title_en,''),title) else title end) label
  from filtered where cardinality(misses)=0 group by artwork_id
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
    'resolved',(select f from resolved),
    'choices',(select jsonb_agg(jsonb_build_array(print_type,presentation,color,borders) order by print_type,presentation,color)
      from (select print_type,presentation,color,array_agg(distinct border order by border) borders from filtered where misses <@ array['presentation','frameColor','border','framing','type'] group by 1,2,3) combos),
    'type',array_agg(distinct print_type order by print_type) filter(where misses <@ array['type']),
    'size',array_agg(distinct size order by size) filter(where size<>'' and misses <@ array['size']),
    'series',array_agg(distinct series order by series) filter(where series<>'' and misses <@ array['series']),
    'paper',array_agg(distinct paper order by paper) filter(where paper<>'' and misses <@ array['paper'])
  ) from filtered where _country is null or price>0))

  );
end
$function$;
commit;

