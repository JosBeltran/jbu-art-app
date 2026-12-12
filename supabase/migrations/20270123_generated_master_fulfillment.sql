begin;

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

create or replace function public.link_paid_catalog_master(_actor uuid,_item uuid,_mapping uuid)
returns void language plpgsql set search_path=public as $$
declare mapping provider_product_mappings; variant product_variants; master print_asset_generations;
  resolution record; asset uuid;
begin
  if _actor is null then raise exception 'actor_required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(_item::text,0));
  if exists(select 1 from catalog_fulfillment_jobs where order_item_id=_item) then
    raise exception 'fulfillment_already_claimed'; end if;
  select m.* into mapping from provider_product_mappings m
  join fulfillment_providers fp on fp.code=m.provider_code and fp.enabled
  join order_items i on i.id=_item
  join orders o on o.id=i.order_id
  where m.id=_mapping and m.provider_code='gelato' and m.validation_status<>'rejected'
    and m.product_variant_id::text=i.catalog_configuration_snapshot->>'variantId'
    and i.catalog_configuration_snapshot->'supplierConfiguration' @>
      jsonb_build_array(jsonb_build_object('provider',m.provider_code,'variant',m.external_variant_id,
        'configuration',m.external_configuration))
    and o.payment_status::text='PAID' and o.payment_method::text='stripe' and o.stripe_session_id is not null
    and o.status::text not in ('CANCELLED','SHIPPED','DELIVERED')
    and nullif(o.shipping_address->>'country','') is not null
    and (coalesce(cardinality(m.allowed_countries),0)=0 or o.shipping_address->>'country'=any(m.allowed_countries))
  for update of m;
  if not found then raise exception 'fulfillment_not_eligible'; end if;
  select * into variant from product_variants where id=mapping.product_variant_id;
  select * into resolution from studio_print_master_resolution(variant.id);
  select * into master from print_asset_generations where revision_id=resolution.revision_id
    and print_id=variant.artwork_print_id and production_status='MASTER_READY' and master_approved_at is not null for share;
  if not found or resolution.status is distinct from 'available' then
    raise exception 'fulfillment_master_pending' using detail=coalesce(resolution.status,'missing'); end if;
  insert into art_assets(artwork_id,storage_bucket,storage_path,asset_type,visibility,width_px,height_px,dpi)
    values(master.artwork_id,'print-masters',master.production_file_path,'production_derivative','private',
    (master.layout->>'width')::int,(master.layout->>'height')::int,floor(resolution.effective_dpi))
    on conflict (storage_bucket,storage_path,version) do nothing;
  select id into asset from art_assets where artwork_id=master.artwork_id and storage_bucket='print-masters'
    and storage_path=master.production_file_path and asset_type='production_derivative'
    and visibility='private' and processing_status='ready' order by version desc limit 1;
  if asset is null then raise exception 'fulfillment_master_pending'; end if;
  perform enable_catalog_provider_mapping(_actor,_mapping,asset,mapping.allowed_countries);
  -- Run the same immutable paid-line validation and prepare it atomically.
  perform prepare_catalog_fulfillment(_actor,_item,_mapping);
end $$;

notify pgrst, 'reload schema';
commit;
