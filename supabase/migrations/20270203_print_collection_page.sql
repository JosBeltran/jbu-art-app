begin;
-- Only return one representative variant per artwork. Keep expensive imagery,
-- supplier snapshots and configuration outside the global sort and filters.
create function public.print_collection_page(_countries text[], _country text, _currency text,
  _filters jsonb, _offset integer)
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
  where attribute_code in ('size','paper','material','frame_color','frame_material','frame','commercial_family','frame_properties')
  group by variant_id
), market as (
  select id,artwork_id,product_id,artwork_print_id,illustration,
    min(amount) filter(where currency=_currency and _country is not null) price
  from eligible where _country is null or country=_country group by 1,2,3,4,5
), variants as (
  select m.id,m.artwork_id,m.price,m.illustration,a.title,a.title_en,a.series,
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
    concat_ws(' ',p.title_es,p.title_en,a.title,a.title_en) search
  from market m join artworks a on a.id=m.artwork_id join products p on p.id=m.product_id
  left join artwork_prints ap on ap.id=m.artwork_print_id and ap.artwork_id=a.id
  left join wall_art_mockups w on w.variant_id=m.id left join attrs on attrs.variant_id=m.id
), filtered as materialized (
  select v.*,array(select k from (values ('size',size),('series',series),('paper',paper),('border',border),
    ('frameColor',color),('framing',framing),('edition','OPEN')) f(k,val)
    where nullif(_filters->>k,'') is not null and val is distinct from _filters->>k) misses
  from variants v where strpos(lower(concat_ws(' ',search,size)),lower(coalesce(_filters->>'q','')))>0
), cards as (
  select artwork_id,(array_agg(id order by case when _filters ?| array['framing','frameColor','border','paper'] then illustration end,id))[1] id,
    min(id::text) ordering,min(price) amount,count(distinct price)>1 or (count(price)>0 and count(price)<count(*)) multiple,
    min(case when _filters->>'lang'='en' then coalesce(nullif(title_en,''),title) else title end) label
  from filtered where cardinality(misses)=0 and (_country is null or price>0 or
    not (_filters ?| array['size','series','paper','border','frameColor','framing','edition']))
  group by artwork_id
), page as (
  select * from cards order by case when _filters->>'sort'='price' then amount end,
    case when _filters->>'sort'='title' then lower(label) end,ordering
  limit 24 offset greatest(_offset,0)
)
select jsonb_build_object('total',(select count(*) from cards),
  'items',coalesce((select jsonb_agg(jsonb_build_object('id',id,'amount',amount,'multiple',multiple)) from page),'[]'),
  'countries',(select coalesce(jsonb_agg(distinct country),'[]') from eligible),
  'facets',(select jsonb_build_object(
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
