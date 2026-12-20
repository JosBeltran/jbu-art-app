-- Opt in a reviewed Studio configuration and reusable market quotation explicitly.
-- No new public listings, no activation of a draft book or provider mapping.
create table public.curation_rates(
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.product_variants,
  signature jsonb not null,
  quote_id uuid not null references public.provider_quotes,
  margin_bps int not null check(margin_bps between 0 and 9999),
  authorized_by uuid not null,
  enabled boolean not null default false,
  unique(source_id,quote_id)
);
create table public.curation_offers(
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.product_variants,
  rate_id uuid not null references public.curation_rates,
  artwork_id uuid not null references public.artworks,
  signature jsonb not null,
  source_url text not null,
  generated boolean not null,
  private_print boolean not null,
  unique(variant_id,rate_id)
);
create table public.curation_budget(
  bucket text primary key, window_start timestamptz not null, used integer not null
);
alter table public.curation_rates enable row level security;
alter table public.curation_offers enable row level security;
alter table public.curation_budget enable row level security;
revoke all on public.curation_rates,public.curation_offers,public.curation_budget from public,anon,authenticated;
grant select on public.curation_rates to service_role;
grant select,insert on public.curation_offers to service_role;
grant select,insert,update on public.curation_budget to service_role;

-- Relational identity: no customer-supplied configuration, artwork, price or UID.
create view public.curation_specs with (security_invoker=true) as
select v.id,v.product_id,r.artwork_id,v.artwork_print_id,v.status,p.status parent_status,p.family_code,
 v.allowed_countries,m.allowed_countries provider_countries,ap.is_active,ap.orientation,ap.size_code,ap.border_unit,ap.border_value,
 w.width_mm,w.height_mm,w.source_url,w.fit,w.scenes,w.primary_scene,
 m.provider_code,m.external_id,m.external_variant_id,m.external_configuration,m.id mapping_id,c.id candidate_id,
 jsonb_build_array(p.family_code,c.catalog_snapshot->>'catalogId',m.provider_code,m.external_id,m.external_variant_id,m.external_configuration,
   ap.size_code,ap.orientation,case when ap.border_value=0 then 'none' else ap.border_unit end,ap.border_value,
   w.width_mm,w.height_mm,w.fit,
   (select jsonb_object_agg(attribute_code,coalesce(text_value,enum_value::text,number_value::text,boolean_value::text))
    from product_variant_attribute_values where variant_id=v.id and attribute_code not in ('jbu_border','size','orientation'))) signature
from public.product_variants v
join public.products p on p.id=v.product_id and p.legacy_source is null
join public.artwork_products r on r.product_id=p.id and r.is_primary
join public.artworks_discoverable a on a.id=r.artwork_id and a.allows_prints
 and (a.version_kind is distinct from 'SUCCESSOR' or a.version_published_at is not null)
join public.artwork_prints ap on ap.id=v.artwork_print_id and ap.artwork_id=a.id and ap.edition_type='OPEN'
join public.artwork_print_sizes sz on sz.code=ap.size_code
join public.wall_art_mockups w on w.variant_id=v.id
join public.product_discovery_selections d on d.product_variant_id=v.id and d.artwork_print_id=ap.id
join public.product_discovery_candidates c on c.id=d.candidate_id
join public.product_discovery_sessions ds on ds.id=c.session_id and ds.artwork_id=a.id and ds.state<>'archived'
join public.provider_product_mappings m on m.product_variant_id=v.id and m.provider_code=c.provider_code
 and m.external_id=c.external_id and m.external_variant_id=c.external_variant_id and m.external_configuration=d.configuration
join public.fulfillment_providers fp on fp.code=m.provider_code and fp.enabled
where ap.finish='FINE_ART' and v.inventory_policy='made_to_order' and v.fulfillment_type='provider'
 and m.provider_code='gelato' and m.validation_status<>'rejected'
 and c.compatibility->>'status' is distinct from 'incompatible'
 and p.family_code in ('fine_art_print','framed_print','canvas','acrylic','metal')
 and abs(least(w.width_mm,w.height_mm)-sz.width_mm)<=1
 and abs(greatest(w.width_mm,w.height_mm)-sz.height_mm)<=1
 and ap.orientation=case when w.width_mm=w.height_mm then 'square' when w.width_mm>w.height_mm then 'landscape' else 'portrait' end;

create view public.curation_live_rates with (security_invoker=true) as
select r.id,r.source_id,r.authorized_by,q.country,q.currency,q.expires_at,
 ceil((q.manufacturing_minor+q.shipping_minor+q.tax_minor)::numeric*10000/(10000-r.margin_bps))::bigint amount
from public.curation_rates r join public.provider_quotes q on q.id=r.quote_id
join public.curation_specs s on s.id=r.source_id and s.candidate_id=q.candidate_id and s.signature=r.signature
where r.enabled and (q.options->>'mappingId' is null or q.options->>'mappingId'=s.mapping_id::text) and q.expires_at>now() and q.quoted_at<=now() and q.tax_minor is not null
 and q.manufacturing_minor>0 and q.shipping_minor is not null
 and s.is_active and s.status='active' and s.parent_status='published'
 and (s.provider_countries is null or q.country=any(s.provider_countries))
 and s.fit='contain' and q.country=any(s.allowed_countries)
 and (q.options->>'variantId' is null or q.options->>'variantId'=s.id::text)
 and q.currency in ('MXN','USD') and (q.options->>'uid' is null or q.options->>'uid'=s.external_variant_id)
 and not (s.external_configuration::text ~* '(https?:|print-masters|asset_id|source_url|production_file)')
 and exists(select 1 from public.price_book_entries e join public.price_books b on b.id=e.price_book_id
   where e.product_variant_id=s.id and e.status='active' and b.status='active'
     and b.country=q.country and b.currency=q.currency and b.channel='storefront' and b.segment is null
     and coalesce(e.valid_from,'-infinity')<=now() and coalesce(e.valid_to,'infinity')>now()
     and coalesce(b.valid_from,'-infinity')<=now() and coalesce(b.valid_to,'infinity')>now());

create function public.curation_destination(_art uuid,_country text) returns boolean
language sql stable set search_path=public,pg_temp as $$
select exists(select 1 from artworks a join site_settings s on s.id and _country=any(s.global_shipping_countries)
 join shipping_policies sp on sp.active and sp.method<>'QUOTE_REQUIRED' and cardinality(sp.postal_codes)=0
 where a.id=_art and (coalesce(cardinality(a.allowed_shipping_countries),0)=0 or _country=any(a.allowed_shipping_countries))
   and (cardinality(sp.countries)=0 or _country=any(sp.countries))
   and case when cardinality(a.shipping_policy_ids)>0 then sp.id=any(a.shipping_policy_ids)
     else coalesce(s.default_shipping_policies->'open_print' ? sp.id::text,false) end)
$$;

-- Explicit ID lookup only. Revalidate identity, visibility, costs and expiry on every read.
create function public.curation_purchase_ids(_variants uuid[],_artworks uuid[] default null)
returns table(id uuid, offers jsonb) language plpgsql stable set search_path=public,pg_temp as $$
#variable_conflict use_column
begin
 if not exists(select 1 from curation_offers where variant_id=any(_variants)) then
   return query select f.id,null::jsonb from public_fine_art_variant_ids(_artworks,_variants) f where f.id=any(_variants);
   return;
 end if;
 return query
with regular as materialized (
 select id from public_fine_art_variant_ids(_artworks,_variants) where id=any(_variants)
), private as (
 select distinct on (o.variant_id,q.country,q.currency) o.variant_id,q.country,q.currency,q.amount,
   o.id entry,q.id book,q.expires_at,o.private_print,o.generated
 from curation_offers o join curation_live_rates q on q.id=o.rate_id
 join curation_specs s on s.id=q.source_id and s.signature=o.signature
 join curation_specs v on v.id=o.variant_id and v.signature=o.signature and v.artwork_id=o.artwork_id
 join artworks a on a.id=v.artwork_id
 where o.variant_id=any(_variants) and (_artworks is null or v.artwork_id=any(_artworks))
   and (v.is_active or o.private_print) and (o.generated or q.country=any(v.allowed_countries)) and (v.provider_countries is null or q.country=any(v.provider_countries)) and v.source_url=o.source_url
   and (not o.generated or a.primary_image_url=o.source_url or exists(
     select 1 from artwork_prints ap where ap.id=v.artwork_print_id and ap.image_url=o.source_url))
   and ((o.generated and v.status='ready' and v.parent_status in ('ready','published'))
     or (not o.generated and v.id in (select id from regular)))
   and q.amount between 1 and 99999999 and curation_destination(v.artwork_id,q.country)
   and not exists (select 1 from price_book_entries e join price_books b on b.id=e.price_book_id
     where e.product_variant_id=v.id and b.country=q.country and b.currency=q.currency and b.channel='storefront'
      and b.segment is null and e.status='active' and b.status='active'
      and coalesce(e.valid_from,'-infinity')<=now() and coalesce(e.valid_to,'infinity')>now()
      and coalesce(b.valid_from,'-infinity')<=now() and coalesce(b.valid_to,'infinity')>now())
 order by o.variant_id,q.country,q.currency,q.expires_at desc,o.id
)
select ids.id,(select jsonb_agg(to_jsonb(x)) from private x where x.variant_id=ids.id)
from (select id from regular union select variant_id from private) ids;
end
$$;

-- Work is grouped by destination artwork, never by wall position.
create type public.curation_plan as (
  art uuid, title text, title_en text, preview text, prepared boolean,
  print_id uuid, parent_id uuid, variant_id uuid, session_id uuid, candidate_id uuid,
  make_print boolean, make_parent boolean, make_variant boolean, private_print boolean,
  generated boolean, outcome text
);

create function public.match_curation(_source uuid,_targets uuid[],_country text,_currency text,_bucket text)
returns table(artwork uuid, resolved uuid, outcome text)
language plpgsql set search_path=public,pg_temp set statement_timeout='8s' set jbu.private_curation='on' as $$
declare
 src curation_specs%rowtype;
 rate curation_live_rates%rowtype;
 plans curation_plan[];
 arts uuid[];
 approved uuid[];
 donor uuid:=_source;
 spec jsonb;
 margin_mm numeric;
begin
 if coalesce(cardinality(_targets),0) not between 1 and 20 or _source is null
    or _country !~ '^[A-Z]{2}$' or _currency not in ('MXN','USD') or length(_bucket)<>64
    then raise exception 'invalid_request'; end if;
 -- Fixed number of buckets; no unbounded IP log. Sorted locks serialize only overlapping artwork.
 insert into curation_budget as b values(left(_bucket,4),date_trunc('minute',now()),1)
 on conflict(bucket) do update set used=case when b.window_start=excluded.window_start then b.used+1 else 1 end,
 window_start=excluded.window_start where b.window_start<>excluded.window_start or b.used<12;
 if not found then raise exception 'curation_rate_limit'; end if;

 if exists(select 1 from curation_offers where variant_id=_source and generated) then
   select q.source_id into donor from curation_purchase_ids(array[_source]) p
   cross join lateral jsonb_array_elements(p.offers) e
   join curation_live_rates q on q.id=(e->>'book')::uuid
   where q.country=_country and q.currency=_currency limit 1;
 end if;
 select s.* into src from curation_specs s
 join public_fine_art_variant_ids(null,array[donor]) a on a.id=s.id
 where s.id=donor and s.is_active and s.status='active' and s.parent_status='published'
   and _country=any(s.allowed_countries) and curation_destination(s.artwork_id,_country)
   and exists(select 1 from price_book_entries e join price_books b on b.id=e.price_book_id
     where e.product_variant_id=s.id and b.country=_country and b.currency=_currency
       and e.status='active' and b.status='active' and b.channel='storefront' and b.segment is null
       and coalesce(e.valid_from,'-infinity')<=now() and coalesce(e.valid_to,'infinity')>now()
       and coalesce(b.valid_from,'-infinity')<=now() and coalesce(b.valid_to,'infinity')>now());
 if not found then raise exception 'source_unavailable'; end if;
 select * into rate from curation_live_rates where source_id=src.id and country=_country and currency=_currency
   and amount between 1 and 99999999 order by expires_at desc,id limit 1;
 select catalog_snapshot into spec from product_discovery_candidates where id=src.candidate_id;
 margin_mm:=case src.border_unit when 'percent' then least(src.width_mm,src.height_mm)*src.border_value/100
   when 'mm' then src.border_value else 0 end;
 -- Public target IDs are only identity seeds. Paid output is revalidated separately.
 select array_agg(f.id) into approved from public_listed_fine_art_variant_ids(null,_targets) f;
 if exists(select 1 from curation_offers where variant_id=any(_targets) and generated) then
   select approved || array_agg(f.id) into approved from curation_purchase_ids(array(
     select distinct variant_id from curation_offers where variant_id=any(_targets) and generated
   )) f where f.offers is not null;
 end if;
 select array_agg(distinct r.artwork_id order by r.artwork_id) into arts
 from artwork_products r join product_variants v on v.product_id=r.product_id

 join artwork_prints ap on ap.id=v.artwork_print_id and ap.artwork_id=r.artwork_id
 where r.is_primary and v.id=any(approved) and ap.edition_type='OPEN' and (ap.is_active or v.status='ready');
 if arts is null then return; end if;
 perform pg_advisory_xact_lock(hashtextextended(t.id::text,6721)) from unnest(arts) t(id) order by t.id;
 -- Recheck after acquiring locks. Do not publish other people's drafts or replace an inactive spec.
 with seeds as materialized (
  select distinct on(r.artwork_id) r.artwork_id art,a.title,a.title_en,a.primary_image_url,
    ap.orientation,w.width_mm,w.height_mm
  from artwork_products r join artworks a on a.id=r.artwork_id
  join product_variants v on v.product_id=r.product_id

  join artwork_prints ap on ap.id=v.artwork_print_id and ap.artwork_id=r.artwork_id and ap.edition_type='OPEN' and (ap.is_active or v.status='ready')
  join wall_art_mockups w on w.variant_id=v.id
  where r.is_primary and r.artwork_id=any(arts) and v.id=any(approved) and ((v.status='active' and ap.is_active) or v.status='ready')
  order by r.artwork_id,v.id
 ), exact as materialized (
  select s.* from curation_specs s where s.artwork_id=any(arts) and s.signature=src.signature
   and s.status<>'archived' and s.parent_status<>'archived'
 ), priced as materialized (
  select distinct e.product_variant_id id from price_book_entries e join price_books b on b.id=e.price_book_id
  where e.product_variant_id in (select id from exact) and b.country=_country and b.currency=_currency
   and b.status='active' and e.status='active' and b.channel='storefront' and b.segment is null
   and coalesce(e.valid_from,'-infinity')<=now() and coalesce(e.valid_to,'infinity')>now()
   and coalesce(b.valid_from,'-infinity')<=now() and coalesce(b.valid_to,'infinity')>now()
 ), matches as (
  select distinct on (x.artwork_id) x.artwork_id,x.id,x.product_id,x.artwork_print_id,x.source_url,
   x.status,x.parent_status,x.provider_countries,p.id is not null priced,_country=any(x.allowed_countries) allowed
  from exact x left join priced p on p.id=x.id
  order by x.artwork_id,(x.status='active' and p.id is not null and _country=any(x.allowed_countries)) desc nulls last,
    (x.status='active') desc,x.id
 ), prints as (
  select distinct on (p.artwork_id) p.* from artwork_prints p
  where p.artwork_id=any(arts) and p.size_code=src.size_code and p.orientation=src.orientation
   and p.border_value=src.border_value and (p.border_unit=src.border_unit or p.border_value=0)
   and p.edition_type='OPEN' and p.finish='FINE_ART' order by p.artwork_id,p.is_active desc,p.id
 ), parents as (
  select distinct on(r.artwork_id) r.artwork_id,p.id from artwork_products r join products p on p.id=r.product_id
  where r.is_primary and r.artwork_id=any(arts) and p.family_code=src.family_code and p.legacy_source is null
    and (p.status='published' or (p.status='ready' and p.sku like 'CUR-%'))
  order by r.artwork_id,(p.status='published') desc,p.id
 ), resolved_rows as (
  select a.art,a.title,a.title_en,coalesce(m.source_url,nullif(p.image_url,''),a.primary_image_url) preview,
   coalesce(p.preview_is_prepared,false) prepared,coalesce(m.artwork_print_id,p.id,gen_random_uuid()) print_id,
   coalesce(m.product_id,parent.id,gen_random_uuid()) parent_id,coalesce(m.id,gen_random_uuid()) variant_id,
   gen_random_uuid() session_id,gen_random_uuid() candidate_id,
   m.id is null and p.id is null make_print,m.id is null and parent.id is null make_parent,m.id is null make_variant,
   coalesce(old.private_print,pp.private_print,p.id is null) private_print,coalesce(old.generated,m.id is null) generated,
   case
    when not curation_destination(a.art,_country) then 'unavailable'
    when m.provider_countries is not null and not (_country=any(m.provider_countries)) then 'unavailable'
    when m.priced and m.allowed and m.status='active' and m.parent_status='published' then 'existing'
    -- Match the Studio uniqueness guard even if a draft has incomplete attributes.
    when m.id is null and p.id is not null and exists (
      select 1 from product_variants other join products par on par.id=other.product_id
      join provider_product_mappings pm on pm.product_variant_id=other.id
      where other.artwork_print_id=p.id and other.status<>'archived' and par.status<>'archived'
       and pm.provider_code=src.provider_code and pm.external_id=src.external_id
       and pm.external_variant_id=src.external_variant_id and pm.external_configuration=src.external_configuration
    ) then 'unavailable'
    when m.id is null and nullif(btrim(a.title),'') is null then 'unknown'
    when m.id is null and (a.orientation is distinct from src.orientation or
      abs(a.width_mm::numeric*src.height_mm/nullif(a.height_mm*src.width_mm,0)-1)>0.015) and p.id is null then 'incompatible'
    when m.id is null and (margin_mm*2>=least(src.width_mm,src.height_mm) or a.width_mm is null or a.height_mm is null or
      (p.preview_is_prepared and nullif(p.image_url,'') is null) or p.print_gallery_image_id is not null
       or p.print_provenance_image_id is not null) then 'unknown'
    when m.id is null and p.id is not null and not p.is_active and pp.private_print is not true then 'unavailable'
    when m.id is not null and old.variant_id is null and (m.status<>'active' or m.parent_status<>'published') then 'unavailable'
    when (m.id is not null and m.status='active' and m.allowed is not true) or m.priced or rate.id is null or src.fit<>'contain' then 'unavailable'
    when old.variant_id is not null and old.rate_id=rate.id then 'reused'
    when m.id is not null then 'market'
    else 'generated' end outcome
  from seeds a left join matches m on m.artwork_id=a.art
  left join prints p on p.artwork_id=a.art left join parents parent on parent.artwork_id=a.art
  left join lateral (select o.* from curation_offers o where o.variant_id=m.id order by (o.rate_id=rate.id) desc limit 1) old on true
  left join lateral (select true private_print from product_variants v join curation_offers o on o.variant_id=v.id
    where v.artwork_print_id=p.id and o.private_print limit 1) pp on true
 )
 select array_agg(row(z.art,z.title,z.title_en,z.preview,z.prepared,z.print_id,z.parent_id,z.variant_id,z.session_id,z.candidate_id,
   z.make_print,z.make_parent,z.make_variant,z.private_print,z.generated,
   case when z.preview is null or z.preview !~ '^(https://|/(images|assets|assets-optimized)/)'
    or z.preview ~* '/(print-masters|object/sign|object/authenticated)/' then 'unknown' else z.outcome end)::curation_plan)
 into plans from resolved_rows z;

 if exists(select 1 from unnest(plans) t where t.outcome='generated') then
  insert into artwork_prints(id,artwork_id,title,size,size_code,orientation,border_unit,border_value,edition_type,finish,
    currency,is_active,is_available,preview_is_prepared)
  select t.print_id,t.art,left(t.title,190),src.size_code,src.size_code,src.orientation,src.border_unit,src.border_value,
    'OPEN','FINE_ART','MXN',false,false,false from unnest(plans) t where t.outcome='generated' and t.make_print;
  insert into products(id,sku,family_code,title_es,title_en,status,created_by)
  select t.parent_id,'CUR-'||t.parent_id,src.family_code,left(t.title,240),left(t.title_en,240),'ready',rate.authorized_by
  from unnest(plans) t where t.outcome='generated' and t.make_parent;
  insert into artwork_products(artwork_id,product_id,relationship_type,is_primary)
  select t.art,t.parent_id,'derived',true from unnest(plans) t where t.outcome='generated' and t.make_parent;
  insert into product_variants(id,sku,product_id,artwork_print_id,status,inventory_policy,fulfillment_type,allowed_countries)
  select t.variant_id,'CUR-'||t.variant_id,t.parent_id,t.print_id,'ready','made_to_order','provider',array[_country]
  from unnest(plans) t where t.outcome='generated';
  insert into product_discovery_sessions(id,artwork_id,state,criteria,created_by)
  select t.session_id,t.art,'drafted',jsonb_build_object('workflow','wall_art','countries',array[_country],'curation',true,'previewImage',jsonb_build_object('url',t.preview)),rate.authorized_by
  from unnest(plans) t where t.outcome='generated';
  insert into product_discovery_candidates(id,session_id,provider_code,external_id,external_variant_id,catalog_snapshot)
  select t.candidate_id,t.session_id,src.provider_code,src.external_id,src.external_variant_id,
    jsonb_build_object('catalogId',spec->'catalogId','variant',jsonb_build_object('widthMm',src.width_mm,'heightMm',src.height_mm,'externalVariantId',src.external_variant_id))
  from unnest(plans) t where t.outcome='generated';
  insert into product_discovery_selections(candidate_id,configuration,product_variant_id,approved_by,artwork_print_id)
  select t.candidate_id,src.external_configuration,t.variant_id,rate.authorized_by,t.print_id
  from unnest(plans) t where t.outcome='generated' order by t.print_id;
  insert into provider_product_mappings(product_variant_id,provider_code,external_id,external_variant_id,external_configuration)
  select t.variant_id,src.provider_code,src.external_id,src.external_variant_id,src.external_configuration
  from unnest(plans) t where t.outcome='generated';
  insert into product_variant_attribute_values(variant_id,attribute_code,text_value,enum_value,number_value,boolean_value)
  select t.variant_id,av.attribute_code,av.text_value,av.enum_value,av.number_value,av.boolean_value
  from unnest(plans) t cross join product_variant_attribute_values av where av.variant_id=src.id and t.outcome='generated';
  insert into wall_art_mockups(variant_id,source_url,scenes,primary_scene,fit,width_mm,height_mm,border_mm)
  select t.variant_id,t.preview,src.scenes,src.primary_scene,'contain',src.width_mm,src.height_mm,
    case when t.prepared then 0 else margin_mm end from unnest(plans) t where t.outcome='generated';
 end if;
 insert into curation_offers(variant_id,artwork_id,rate_id,source_url,signature,private_print,generated)
 select t.variant_id,t.art,rate.id,t.preview,src.signature,t.private_print,t.generated from unnest(plans) t
 where t.outcome in ('generated','market') on conflict(variant_id,rate_id) do nothing;
 return query select t.art,case when t.outcome in ('generated','market','existing','reused') then t.variant_id end,t.outcome
   from unnest(plans) t;
end $$;
revoke all on public.curation_specs,public.curation_live_rates from public,anon,authenticated;
grant select on public.curation_specs,public.curation_live_rates to service_role;
revoke all on function public.curation_destination(uuid,text),public.curation_purchase_ids(uuid[],uuid[]),
 public.match_curation(uuid,uuid[],text,text,text) from public,anon,authenticated;
grant execute on function public.curation_destination(uuid,text),public.curation_purchase_ids(uuid[],uuid[]),
 public.match_curation(uuid,uuid[],text,text,text) to service_role;
-- The materialized view starts with active variants only. This transaction
-- only inserts ready variants. Later publication still marks the index dirty.
create or replace function jbu_print_index.mark_dirty() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if tg_op='INSERT' and current_setting('jbu.private_curation',true)='on'
     and current_setting('role',true)='service_role' then return null; end if;
  insert into jbu_print_index.pending values (txid_current()) on conflict do nothing;
  return null;
end $$;
notify pgrst,'reload schema';
