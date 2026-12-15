begin;
-- Only return one representative variant per artwork. Keep expensive imagery,
-- supplier snapshots and configuration outside the global sort and filters.
create function public.wall_collection_page(_countries text[], _country text, _currency text,
  _filters jsonb, _offset integer, _reference uuid)
returns jsonb language sql stable set search_path=public,pg_temp as $$
with listed as materialized (
  select v.id,v.product_id,v.allowed_countries,v.artwork_print_id,rel.artwork_id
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
  select l.id,l.artwork_id,l.product_id,l.artwork_print_id,i.illustration,p.country,p.currency,p.amount
  from listed l join prices p using(id) join images i on i.variant_id=l.id join artworks a on a.id=l.artwork_id
  where (coalesce(cardinality(l.allowed_countries),0)=0 or p.country=any(l.allowed_countries))
    and (coalesce(cardinality(a.allowed_shipping_countries),0)=0 or p.country=any(a.allowed_shipping_countries))
), attrs as (
  select variant_id,jsonb_object_agg(attribute_code,coalesce(text_value,enum_value::text,number_value::text,boolean_value::text)) obj
  from product_variant_attribute_values
  where attribute_code in ('size','paper','material','frame_color','frame_material','frame','commercial_family','frame_properties','orientation','framing')
  group by variant_id
), market as (
  select id,artwork_id,product_id,artwork_print_id,illustration,
    min(amount) filter(where currency=_currency and _country is not null) price
  from eligible where country=_country and currency=_currency and artwork_id is distinct from _reference group by 1,2,3,4,5
), spec as (
  select m.id,a.id artwork,a.series_id,coalesce(nullif(s.title,''),a.series) series,
    coalesce(a.version_parent_id,a.id) lineage,
    coalesce(nullif(obj->>'size',''),trim_scale(w.width_mm::numeric)||' × '||trim_scale(w.height_mm::numeric)||' mm') raw_size,
    coalesce(nullif(obj->>'paper',''),nullif(obj->>'material',''),case when p.family_code='canvas' then 'canvas' end) paper,
    case when ap.id is null then trim_scale(w.border_mm::numeric)::text
      when ap.border_unit='none' or ap.border_value=0 then '0'
      else (case when ap.border_unit='percent' then 'percent:' else '' end)||trim_scale(ap.border_value::numeric) end border,
    case when abs(w.width_mm::numeric/w.height_mm-1)<0.01 then 'square'
      when w.width_mm>w.height_mm then 'landscape' else 'portrait' end measured,
    lower(obj->>'orientation') declared,coalesce(obj->>'commercial_family',p.family_code::text) family,
    coalesce(nullif(obj->>'frame_color','none'),'') color,
    coalesce(nullif(obj->>'frame_material','none'),nullif(obj->>'frame','none'),'') material,
    coalesce(obj->>'frame',obj->>'framing') framing,
    regexp_match(coalesce(nullif(obj->>'frame_properties',''),uid.code),'(?:^|_)w([0-9.]+)xt([0-9.]+)-mm(?:_|$)','i') profile
  from market m join artworks a on a.id=m.artwork_id join products p on p.id=m.product_id
  left join series s on s.id=a.series_id
  left join artwork_prints ap on ap.id=m.artwork_print_id and ap.artwork_id=a.id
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
notify pgrst,'reload schema';
commit;
