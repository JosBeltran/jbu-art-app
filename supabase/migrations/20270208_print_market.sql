begin;
-- Existing PKs start with variant_id (attributes) and product_variant_id
-- (selections). The mappings unique index starts with variant and provider.

-- Preserve source decisions for existing listed variants before replacing the
-- validator. A changed URL or artwork must pass the new checks independently.
create table public.print_source_decisions (
  variant_id uuid primary key references public.product_variants(id) on delete cascade,
  artwork_id uuid not null,
  source_hash bytea not null,
  approved boolean not null
);
alter table public.print_source_decisions enable row level security;
revoke all on public.print_source_decisions from public,anon,authenticated;
grant select on public.print_source_decisions to service_role;

with listed as materialized (select id from public_listed_fine_art_variant_ids(null,null)),
approved as materialized (
  select variant_id from fine_art_studio_default_mockups(array(select id from listed))
)
insert into public.print_source_decisions
select v.id,r.artwork_id,sha256(convert_to(w.source_url,'UTF8')),ok.variant_id is not null
from listed l join product_variants v on v.id=l.id
join artwork_products r on r.product_id=v.product_id and r.is_primary
join wall_art_mockups w on w.variant_id=v.id
left join approved ok on ok.variant_id=v.id
where w.source_url is not null and not exists (
  select 1 from product_variant_assets g where g.variant_id=v.id and g.role='gallery' and g.is_primary
);

create or replace function public.fine_art_studio_default_mockups(_variants uuid[])
returns table(variant_id uuid,source_url text) language sql stable set search_path=public as $$
  select distinct v.id,w.source_url
  from product_variants v
  join products p on p.id=v.product_id and p.legacy_source is null
  join wall_art_mockups w on w.variant_id=v.id
  join artwork_products rel on rel.product_id=p.id and rel.is_primary
  join artworks a on a.id=rel.artwork_id
  join product_discovery_selections chosen on chosen.product_variant_id=v.id
  join product_discovery_candidates c on c.id=chosen.candidate_id
  join product_discovery_sessions s on s.id=c.session_id and s.artwork_id=a.id
  left join print_source_decisions prior on prior.variant_id=v.id and prior.artwork_id=a.id
    and prior.source_hash=sha256(convert_to(w.source_url,'UTF8'))
  where v.id=any(_variants) and p.family_code in ('fine_art_print','framed_print','canvas','acrylic','metal','merchandise')
    -- An explicitly selected gallery primary keeps its own verification rules.
    and not exists(select 1 from product_variant_assets g where g.variant_id=v.id and g.role='gallery' and g.is_primary)
    and w.width_mm>0 and w.height_mm>0 and w.fit in ('contain','cover')
    and w.border_mm>=0 and w.border_mm*2<least(w.width_mm,w.height_mm)
    and w.primary_scene=any(w.scenes) and w.primary_scene in ('gallery','wall')
    and nullif(btrim(w.source_url),'') is not null
    and (w.source_url ~ '^https://' or w.source_url ~ '^/(assets(-optimized)?|images)/')
    and w.source_url not like '%/print-masters/%'
    and w.source_url not like '%/object/sign/%' and w.source_url not like '%/object/authenticated/%'
    and exists(select 1 from provider_product_mappings m where m.product_variant_id=v.id
      and m.provider_code=c.provider_code and m.external_id=c.external_id and m.external_variant_id=c.external_variant_id
      and m.external_configuration=chosen.configuration)
    and coalesce(prior.approved,w.source_url=coalesce(s.criteria#>>'{previewImage,url}',a.primary_image_url)
      or (split_part(w.source_url,'/print-previews/',2) like a.id::text || '/%'
        and w.source_url ~ '^https://[a-z0-9-]+[.]supabase[.]co/storage/v1/object/public/artworks/print-previews/([a-zA-Z0-9_-]+/)+preview[.]webp$')
      or exists(select 1 from artwork_images i where i.artwork_id=a.id and i.image_url=w.source_url)
      or exists(select 1 from provenance_event_images_public i where i.artwork_id=a.id and i.image_url=w.source_url))
$$;

-- Only return one representative variant per artwork. Keep expensive imagery,
-- supplier snapshots and configuration outside the global sort and filters.
create or replace function public.wall_collection_page(_countries text[], _country text, _currency text,
  _filters jsonb, _offset integer, _reference uuid)
returns jsonb language sql stable set search_path=public,pg_temp as $$
with listed as materialized (
  select v.id,v.product_id,v.allowed_countries,rel.artwork_id
  from public_listed_fine_art_variant_ids(null,null) ids
  join product_variants v on v.id=ids.id
  join artwork_products rel on rel.product_id=v.product_id and rel.is_primary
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
  select l.id,l.artwork_id,l.product_id,i.illustration,p.country,p.currency,p.amount
  from listed l join prices p using(id) join images i on i.variant_id=l.id join artworks a on a.id=l.artwork_id
  where (coalesce(cardinality(l.allowed_countries),0)=0 or p.country=any(l.allowed_countries))
    and (coalesce(cardinality(a.allowed_shipping_countries),0)=0 or p.country=any(a.allowed_shipping_countries))
), attrs as (
  select variant_id,jsonb_object_agg(attribute_code,coalesce(text_value,enum_value::text,number_value::text,boolean_value::text)) obj
  from product_variant_attribute_values
  where attribute_code in ('size','paper','material','frame_color','frame_material','frame','commercial_family','frame_properties','orientation','framing')
  group by variant_id
), market as (
  select id,artwork_id,product_id,illustration,
    min(amount) filter(where currency=_currency and _country is not null) price
  from eligible where country=_country and currency=_currency and artwork_id is distinct from _reference group by 1,2,3,4
), spec as (
  select m.id,a.id artwork,a.series_id,coalesce(nullif(s.title,''),a.series) series,
    coalesce(a.version_parent_id,a.id) lineage,
    coalesce(nullif(obj->>'size',''),trim_scale(w.width_mm::numeric)||' × '||trim_scale(w.height_mm::numeric)||' mm') raw_size,
    coalesce(nullif(obj->>'paper',''),nullif(obj->>'material',''),case when p.family_code='canvas' then 'canvas' end) paper,
    trim_scale(w.border_mm::numeric)::text border,
    case when abs(w.width_mm::numeric/w.height_mm-1)<0.01 then 'square'
      when w.width_mm>w.height_mm then 'landscape' else 'portrait' end measured,
    lower(obj->>'orientation') declared,coalesce(obj->>'commercial_family',p.family_code::text) family,
    coalesce(nullif(obj->>'frame_color','none'),'') color,
    coalesce(nullif(obj->>'frame_material','none'),nullif(obj->>'frame','none'),'') material,
    coalesce(obj->>'frame',obj->>'framing') framing,
    regexp_match(coalesce(nullif(obj->>'frame_properties',''),uid.code),'(?:^|_)w([0-9.]+)xt([0-9.]+)-mm(?:_|$)','i') profile
  from market m join artworks a on a.id=m.artwork_id join products p on p.id=m.product_id
  left join series s on s.id=a.series_id
  join wall_art_mockups w on w.variant_id=m.id and w.width_mm>0 and w.height_mm>0
  left join attrs on attrs.variant_id=m.id
  left join (select product_variant_id,min(external_variant_id) code from provider_product_mappings
    where provider_code='gelato' group by product_variant_id) uid on uid.product_variant_id=m.id
), choices as materialized (
  select id,artwork,lineage,series_id,series,paper,border,
    case when raw_size ~* '^a[0-9]+$' then upper(raw_size) else raw_size end size,
    case when measured='landscape' and declared in ('ver','vertical','portrait') or
      measured='portrait' and declared in ('hor','horizontal','landscape') then null else measured end orientation,
    case when family like 'framed%' or profile is not null or color<>'' or material not in ('','unframed')
      then jsonb_build_array(color,material,profile[1]::numeric,profile[2]::numeric)
      when family in ('poster','fine_art_print','canvas') or framing in ('none','unframed','sin marco')
      then '"unframed"'::jsonb end frame
  from spec
), ref as (
  select coalesce(a.version_parent_id,a.id) root,a.series_id sid,coalesce(nullif(s.title,''),a.series) name
  from artworks_discoverable a left join series s on s.id=a.series_id where a.id=_reference
), ranked_art as (
  select distinct on (artwork) artwork,id,
    case when series_id is not null and sid is not null then series_id=sid
      else nullif(upper(trim(series)),'')=upper(trim(name)) end same_series,lineage=root same_root
  from choices left join ref on true
  where (not (_filters ? 'frame') or frame=_filters->'frame')
    and (not (_filters ? 'size') or size=_filters->>'size')
    and (not (_filters ? 'paper') or paper=_filters->>'paper')
    and (not (_filters ? 'border') or border=_filters->>'border')
    and (not (_filters ? 'orientation') or orientation=_filters->>'orientation')
    and (not (_filters ? 'series') or series=_filters->>'series')
  order by artwork,id
), page as (
  select * from ranked_art order by coalesce(same_series,false) desc,coalesce(same_root,false) desc,artwork
  limit 24 offset greatest(_offset,0)
)
select jsonb_build_object('ids',array(select id from page),'total',(select count(*) from ranked_art),
  'facets',(select jsonb_build_object(
    'series',array_agg(distinct series) filter(where series<>''),
    'size',array_agg(distinct size) filter(where size<>''),
    'paper',array_agg(distinct paper) filter(where paper<>''),
    'frame',array_agg(distinct frame) filter(where frame is not null),
    'orientation',array_agg(distinct orientation) filter(where orientation is not null),
    'border',array_agg(distinct border) filter(where border is not null)
  ) from choices))
$$;
revoke all on function public.wall_collection_page(text[],text,text,jsonb,integer,uuid) from public,anon,authenticated;
grant execute on function public.wall_collection_page(text[],text,text,jsonb,integer,uuid) to service_role;


-- Only return one representative variant per artwork. Keep expensive imagery,
-- supplier snapshots and configuration outside the global sort and filters.
create or replace function public.print_collection_page(_countries text[], _country text, _currency text,
  _filters jsonb, _offset integer)
returns jsonb language sql stable set search_path=public,pg_temp set work_mem='8MB' as $$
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
    trim_scale(w.border_mm::numeric)::text border,
    concat_ws(' ',p.title_es,p.title_en,a.title,a.title_en,a.medium,a.medium_en,a.series,search_series.title) search
  from market m join artworks a on a.id=m.artwork_id join products p on p.id=m.product_id
  left join series search_series on search_series.id=a.series_id
  left join wall_art_mockups w on w.variant_id=m.id
  left join lateral (
    select m.id market_id,jsonb_object_agg(attribute_code,coalesce(text_value,enum_value::text,number_value::text,boolean_value::text)) obj
    from product_variant_attribute_values av
    where av.variant_id=m.id and attribute_code in ('size','paper','material','frame_color','frame_material','frame','commercial_family','frame_properties')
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
  limit 24 offset greatest(_offset,0)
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
$$;
revoke all on function public.print_collection_page(text[],text,text,jsonb,integer) from public,anon,authenticated;
grant execute on function public.print_collection_page(text[],text,text,jsonb,integer) to service_role;
notify pgrst,'reload schema';
commit;
