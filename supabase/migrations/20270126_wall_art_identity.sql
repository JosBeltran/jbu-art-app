begin;
insert into public.product_families(code,label_es,label_en) values ('metal','Metal','Metal') on conflict(code) do nothing;
insert into public.product_family_attributes(family_code,attribute_code,display_order)
select 'metal',attribute_code,display_order from public.product_family_attributes where family_code='acrylic' and attribute_code in ('size','material','finish','orientation','width','height') on conflict do nothing;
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
  left join artwork_prints source on source.id=v.artwork_print_id and source.artwork_id=a.id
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
    and (case when v.artwork_print_id is not null then source.id is not null and (
      w.source_url=source.image_url
      or exists(select 1 from artwork_images i where i.id=source.print_gallery_image_id and i.artwork_id=a.id and i.image_url=w.source_url)
      or exists(select 1 from provenance_event_images_public i where i.id=source.print_provenance_image_id and i.artwork_id=a.id and i.image_url=w.source_url)
      or (source.image_url is null and source.print_gallery_image_id is null and source.print_provenance_image_id is null
        and w.source_url=coalesce(s.criteria#>>'{previewImage,url}',a.primary_image_url)))
    else w.source_url=coalesce(s.criteria#>>'{previewImage,url}',a.primary_image_url) end)
$$;

-- Same-session retries are resolved by save_wall_art_studio before this insert.
-- Serialize competing sessions by print, independent of the discovery UUID.
create function public.guard_studio_variant() returns trigger language plpgsql set search_path=public as $$
begin
  if new.artwork_print_id is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.artwork_print_id::text, 42));
  if exists (
    select 1 from product_discovery_candidates c
    join provider_product_mappings m on m.provider_code=c.provider_code
      and m.external_id=c.external_id and m.external_variant_id=c.external_variant_id
      and m.external_configuration=new.configuration
    join product_variants v on v.id=m.product_variant_id
    join products p on p.id=v.product_id
    where c.id=new.candidate_id and v.artwork_print_id=new.artwork_print_id
      and v.id<>new.product_variant_id and v.status<>'archived' and p.status<>'archived'
  ) then raise exception 'studio_variant_exists'; end if;
  return new;
end $$;
create trigger guard_studio_variant before insert on public.product_discovery_selections
for each row execute function public.guard_studio_variant();


-- Generated paper has exact pixel geometry. Older generated files recorded white edges
-- sampled at 512 px and DPI recalculated after canvas rounding.
create or replace function public.studio_print_master_resolution(_variant uuid)
returns table(status text, revision_id uuid, effective_dpi numeric) language sql stable set search_path=public as $$
  with configuration as (
    select session.artwork_id, v.artwork_print_id, w.*, upper(trim(a.text_value)) target_size, orientation.enum_value target_orientation,
      coalesce(c.catalog_snapshot->'variant', supplier.specification) spec
    from product_variants v
    join wall_art_mockups w on w.variant_id=v.id
    join product_discovery_selections chosen on chosen.product_variant_id=v.id
    join product_discovery_candidates c on c.id=chosen.candidate_id
    join product_discovery_sessions session on session.id=c.session_id
    join artwork_products rel on rel.product_id=v.product_id and rel.artwork_id=session.artwork_id and rel.is_primary
    left join provider_catalog_variants supplier on supplier.provider_code=c.provider_code
      and supplier.external_id=c.external_id and supplier.external_variant_id=c.external_variant_id
    left join product_variant_attribute_values a on a.variant_id=v.id and a.attribute_code='size'
    left join product_variant_attribute_values orientation on orientation.variant_id=v.id and orientation.attribute_code='orientation'
    where v.id=_variant
  ), revisions as (
    select g.*, config.width_mm, config.height_mm, config.border_mm, config.fit, config.spec, config.target_orientation,
      case when generated.primary_master and g.layout->>'outputDpi' ~ '^[1-9][0-9]{0,3}$'
        and g.layout->>'width' ~ '^[1-9][0-9]{0,8}$' and g.layout->>'height' ~ '^[1-9][0-9]{0,8}$'
        and jsonb_typeof(g.layout->'paperWidthMm')='number' and jsonb_typeof(g.layout->'paperHeightMm')='number'
        and (g.layout->>'width')::numeric=round((g.layout->>'paperWidthMm')::numeric*(g.layout->>'outputDpi')::numeric/25.4)
        and (g.layout->>'height')::numeric=round((g.layout->>'paperHeightMm')::numeric*(g.layout->>'outputDpi')::numeric/25.4)
        then (g.layout->>'outputDpi')::numeric
        else coalesce(assessment.dpi,g.effective_dpi) end as assessed_dpi,
      generated.primary_master,
      g.production_status='MASTER_READY' and nullif(btrim(g.production_file_path),'') is not null and
      (g.master_approved_at is not null or assessment.dpi>0 or validated.reused) as validated
    from configuration config
    join artwork_prints p on p.artwork_id=config.artwork_id and (config.artwork_print_id is null or p.id=config.artwork_print_id)
    left join print_asset_generations g on g.print_id=p.id and g.artwork_id=p.artwork_id
      and (p.size_code=upper(btrim(g.size)) or upper(btrim(p.size))=upper(btrim(g.size)) or
        substring(upper(btrim(p.size)) from '^(A[0-9]+)(?:[^A-Z0-9]|$)')=upper(btrim(g.size)))
    cross join lateral (select coalesce(g.layout->>'algorithmVersion'='3'
      and g.master_source_ref->>'kind'='primary'
      and g.master_source_ref->>'sourceSha256' ~ '^[a-f0-9]{64}$'
      and jsonb_typeof(g.master_source_ref->'sourceEffectiveDpi')='number',false) primary_master) generated
    -- Deferred masters store the checked replacement-source DPI on completion.
    cross join lateral (select case
      when jsonb_typeof(g.master_source_ref->'effectiveDpi')='number'
      then (g.master_source_ref->>'effectiveDpi')::numeric end dpi) assessment
    cross join lateral (select exists (
      select 1 from art_assets asset join provider_product_mappings m on m.production_asset_id=asset.id
      where asset.artwork_id=config.artwork_id and asset.storage_bucket='print-masters'
        and asset.storage_path=g.production_file_path and asset.asset_type='production_derivative'
        and asset.visibility='private' and asset.processing_status='ready'
        and m.validation_status='validated' and m.enabled
    ) reused) validated
    where (g.is_current or validated.reused or g.revision_id is null)
      and (config.target_size is null or config.target_size !~ '^A[0-9]+$'
        or coalesce(p.size_code,substring(upper(btrim(p.size)) from '^(A[0-9]+)(?:[^A-Z0-9]|$)'))=config.target_size)
  ), geometry as (
    select r.*, (select min((r.layout->'marginsMm'->>edge)::numeric)
      from unnest(array['top','right','bottom','left']) edge
      where jsonb_typeof(r.layout->'marginsMm'->edge)='number'
      having count(*)=4) embedded_border_mm,
      case when jsonb_typeof(r.layout->'paperWidthMm')='number'
        then (r.layout->>'paperWidthMm')::numeric end paper_width,
      case when jsonb_typeof(r.layout->'paperHeightMm')='number'
        then (r.layout->>'paperHeightMm')::numeric end paper_height,
      case when r.primary_master and r.layout->>'borderValidation'='estimated-white-edges'
        and jsonb_typeof(r.layout#>'{borderSpec,value}')='number' then
        case r.layout#>>'{borderSpec,unit}'
          when 'percent' then least((r.layout->>'paperWidthMm')::numeric,(r.layout->>'paperHeightMm')::numeric)
            * (r.layout#>>'{borderSpec,value}')::numeric / 100
          when 'mm' then (r.layout#>>'{borderSpec,value}')::numeric
        end end legacy_generated_border_mm,
      requirements.*
    from revisions r
    cross join lateral (
      select count(*) required_areas,
        max(case when jsonb_typeof(area->'recommendedDpi')='number' then (area->>'recommendedDpi')::numeric end) required_dpi,
        bool_or(case when jsonb_typeof(area->'widthMm')='number' and jsonb_typeof(area->'heightMm')='number'
          then abs((area->>'widthMm')::numeric-r.width_mm)>1 or abs((area->>'heightMm')::numeric-r.height_mm)>1
          else false end) has_different_area
      from jsonb_array_elements(case when jsonb_typeof(r.spec->'printAreas')='array'
        then r.spec->'printAreas' else '[]'::jsonb end) area where area->'required'='true'::jsonb
    ) requirements where r.validated
  ), evaluated as (
    select g.*, case
      when width_mm is null or height_mm is null or paper_width is null or paper_height is null then 'dimensions'
      when (target_orientation='portrait' and width_mm>=height_mm) or
           (target_orientation='landscape' and width_mm<=height_mm) or
           (abs(paper_width-width_mm)>1 and abs(paper_height-height_mm)>1
              and abs(paper_width-height_mm)<=1 and abs(paper_height-width_mm)<=1) then 'orientation'
      when abs(paper_width-width_mm)>1 or abs(paper_height-height_mm)>1 then 'dimensions'
      when not coalesce(case when (layout->>'width') ~ '^[1-9][0-9]{0,8}$'
          and (layout->>'height') ~ '^[1-9][0-9]{0,8}$'
        then abs((layout->>'width')::numeric/(layout->>'height')::numeric
          / (width_mm/nullif(height_mm,0))-1)<=0.01 end,false) then 'canvas_aspect'
      when coalesce(assessed_dpi,0)<=0 or assessed_dpi<required_dpi then 'resolution'
      -- A front format never certifies the file or side coverage.
      when spec#>'{physical,front}' is not null and (
        required_areas<>1 or not exists (
          select 1 from jsonb_array_elements(case when jsonb_typeof(spec->'printAreas')='array'
            then spec->'printAreas' else '[]'::jsonb end) area
          where area->'required'='true'::jsonb and jsonb_typeof(area->'widthMm')='number'
            and jsonb_typeof(area->'heightMm')='number'
        )) then 'supplier_areas'
      when required_areas>1 then 'supplier_areas'
      when has_different_area then 'supplier_area_geometry'
      -- A zero Studio border retains the original contain composition. A different
      -- target border needs a derivative, even though the source passed the checks above.
      when border_mm>0 and (fit<>'contain' or embedded_border_mm is null
        or (abs(embedded_border_mm-border_mm)>0.15 and not coalesce(
          abs(legacy_generated_border_mm-border_mm)<=0.15 and
          abs(embedded_border_mm-legacy_generated_border_mm)<=2*greatest(paper_width,paper_height)/512,
          false))) then 'derived_border'
      when fit='cover' and (embedded_border_mm>0 or layout->>'fitStrategy'='contain') then 'derived_fit'
      else 'available' end eligibility
    from geometry g
  ), best as (
    select e.* from evaluated e
    order by case e.eligibility when 'available' then 0 when 'derived_border' then 1 when 'derived_fit' then 1 else 2 end,
      e.is_current desc, e.assessed_dpi desc, e.generated_at desc,e.revision_id limit 1
  )
  select coalesce((select b.eligibility from best b),
    case when exists(select 1 from revisions) then 'needs_validation' else 'missing' end),
    (select b.revision_id from best b where b.eligibility='available'),
    (select b.assessed_dpi from best b where b.eligibility='available');
$$;

commit;
