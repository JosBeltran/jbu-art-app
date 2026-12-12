begin;

-- Mockups preserve the calculated margin. The selected print continues to own
-- the original unit and value used by its approved production layout.
do $$
declare legacy_check name;
begin
  for legacy_check in
    select conname
    from pg_constraint
    where conrelid = 'public.wall_art_mockups'::regclass
      and contype = 'c'
      and (
        conname = 'wall_art_mockups_border_mm_check'
        or (
          pg_get_constraintdef(oid) ~* '\yborder_mm\y'
          and regexp_replace(pg_get_constraintdef(oid), '[[:space:]]', '', 'g')
            ~ '0,5,10,15,20,30'
        )
      )
  loop
    execute format('alter table public.wall_art_mockups drop constraint %I', legacy_check);
  end loop;
end $$;

alter table public.wall_art_mockups
  alter column border_mm type numeric,
  add constraint wall_art_mockups_border_mm_check check (
    border_mm between 0 and 500 and
    (border_mm = 0 or (width_mm is not null and height_mm is not null and least(width_mm, height_mm) > 2 * border_mm))
  );

create or replace function public.save_wall_art_studio_core(_actor uuid,_session uuid,_products jsonb)
returns uuid[] language plpgsql set search_path=public as $$
declare workspace product_discovery_sessions; saved uuid[]; p jsonb; v jsonb; price jsonb;
  candidate product_discovery_candidates; spec jsonb; product_id uuid; variant_id uuid; book price_books; source_url text; source_print artwork_prints; source_size artwork_print_sizes;
begin
  select * into workspace from product_discovery_sessions where id=_session for update;
  if _actor is null or not found or workspace.created_by<>_actor or workspace.artwork_id is null
    or workspace.state='archived' then
    raise exception 'wall_art_session_invalid';
  end if;
  select s.product_ids into saved from wall_art_studio_saves s where session_id=_session;
  if found then return saved; end if;

  source_url:=nullif(workspace.criteria#>>'{previewImage,url}','');
  if source_url is null then select primary_image_url into source_url from artworks where id=workspace.artwork_id; end if;
  if nullif(trim(source_url),'') is null then raise exception 'public_image_required'; end if;
  saved:=array[]::uuid[];
  for p in select value from jsonb_array_elements(_products) loop
    product_id:=gen_random_uuid();
    insert into products(id,sku,family_code,title_es,title_en,description_es,description_en,created_by)
    values(product_id,'WALL-'||upper(product_id::text),p->>'family',p->>'titleEs',p->>'titleEn',p->>'descriptionEs',p->>'descriptionEn',_actor);
    insert into artwork_products(artwork_id,product_id,relationship_type,is_primary)
    values(workspace.artwork_id,product_id,'derived',true);
    saved:=array_append(saved,product_id);

    for v in select value from jsonb_array_elements(p->'variants') loop
      select * into candidate from product_discovery_candidates c
        where c.id=(v->>'candidateId')::uuid and c.session_id=_session and coalesce(workspace.criteria->'providers','["gelato"]') ? c.provider_code
          and c.compatibility->>'status' is distinct from 'incompatible';
      if not found then raise exception 'wall_art_candidate_invalid'; end if;
      if v ? 'sourceSnapshot' and candidate.catalog_snapshot is distinct from v->'sourceSnapshot' then raise exception 'candidate_revision_changed'; end if;

      select coalesce(candidate.catalog_snapshot->'variant',specification) into spec from provider_catalog_variants
        where provider_code=candidate.provider_code and external_id=candidate.external_id and external_variant_id=candidate.external_variant_id;
      select * into source_print from artwork_prints
        where id=(v->>'artworkPrintId')::uuid and artwork_id=workspace.artwork_id and is_active for share;
      if not found or source_print.size_code is null then raise exception 'studio_artwork_print_required'; end if;
      if workspace.criteria ? 'matrixSelections' and not exists(select 1 from jsonb_array_elements(coalesce(workspace.criteria->'matrixSelections','[]')) entry
        where entry->>'candidateId'=candidate.id::text and entry->'configuration'=coalesce(v->'configuration','{}')
          and entry->>'artworkPrintId'=source_print.id::text)
        then raise exception 'studio_artwork_print_required'; end if;
      if source_print.orientation is not null and v->'attributes'->>'orientation' is not null and source_print.orientation is distinct from
        (case lower(v->'attributes'->>'orientation') when 'hor' then 'landscape' when 'ver' then 'portrait' else lower(v->'attributes'->>'orientation') end)
        then raise exception 'studio_orientation_conflict'; end if;
      select * into source_size from artwork_print_sizes where code=source_print.size_code;
      if jsonb_typeof(spec->'widthMm') is distinct from 'number' or jsonb_typeof(spec->'heightMm') is distinct from 'number'
        or abs(least((spec->>'widthMm')::numeric,(spec->>'heightMm')::numeric)-source_size.width_mm)>1
        or abs(greatest((spec->>'widthMm')::numeric,(spec->>'heightMm')::numeric)-source_size.height_mm)>1
      then raise exception 'studio_artwork_print_required'; end if;
      variant_id:=gen_random_uuid();
      insert into product_variants(id,product_id,sku,title,fulfillment_type,inventory_policy,artwork_print_id,allowed_countries)
      values(variant_id,product_id,'WALL-'||upper(variant_id::text),left(coalesce(v->>'title',spec->>'title'),240),'provider','made_to_order',source_print.id,
        case when jsonb_array_length(v->'prices')>0 then
          array(select distinct b.country from jsonb_array_elements(v->'prices') entry join price_books b on b.id=(entry->>'bookId')::uuid where b.country is not null)
        else array(select country from (select workspace.criteria->'countries'->>0 country) chosen where country is not null) end);
      insert into provider_product_mappings(product_variant_id,provider_code,external_id,external_variant_id,external_configuration,production_asset_id)
      values(variant_id,candidate.provider_code,candidate.external_id,candidate.external_variant_id,coalesce(v->'configuration','{}'),
        (select id from art_assets where id=workspace.source_asset_id and artwork_id=workspace.artwork_id
          and visibility='private' and asset_type='production_derivative' and processing_status='ready' and source_print.id is null
          and coalesce((v->>'borderMm')::numeric,0)=0));
      -- Preserve the selected ready private asset without certifying supplier mapping.
      insert into product_variant_assets(variant_id,asset_id,role)
      select variant_id,a.id,'production' from art_assets a
      where a.id=workspace.source_asset_id and a.artwork_id=workspace.artwork_id
        and a.visibility='private' and a.asset_type='production_derivative' and a.processing_status='ready' and source_print.id is null
        and coalesce((v->>'borderMm')::numeric,0)=0;
      insert into product_discovery_selections(candidate_id,configuration,product_variant_id,approved_by,artwork_print_id)
      values(candidate.id,coalesce(v->'configuration','{}'),variant_id,_actor,source_print.id);
      insert into product_variant_attribute_values(variant_id,attribute_code,text_value)
      select variant_id,pa.code,left(attr.value,240)
      from jsonb_each_text(coalesce(v->'attributes','{}')) attr
      join product_attributes pa on pa.code=case attr.key when 'mount' then 'mat' else attr.key end and pa.value_type='string'
      where nullif(trim(attr.value),'') is not null on conflict do nothing;
      insert into product_variant_attribute_values(variant_id,attribute_code,enum_value)
      select variant_id,'orientation',o.code from product_attribute_values o
      where o.attribute_code='orientation' and o.code=case lower(v->'attributes'->>'orientation')
        when 'hor' then 'landscape' when 'ver' then 'portrait' else lower(v->'attributes'->>'orientation') end
      on conflict do nothing;
      insert into wall_art_mockups(variant_id,source_url,scenes,primary_scene,fit,width_mm,height_mm,border_mm)
      values(variant_id,coalesce(nullif(source_print.image_url,''),(select image_url from artwork_images where id=source_print.print_gallery_image_id and artwork_id=workspace.artwork_id),(select image_url from provenance_event_images_public where id=source_print.print_provenance_image_id and artwork_id=workspace.artwork_id),(select preview_image_url from print_asset_generations where print_id=source_print.id and is_current),source_url),array(select jsonb_array_elements_text(v->'scenes')),v->>'primaryScene','contain',
        case when jsonb_typeof(spec->'widthMm')='number' and (spec->>'widthMm')::numeric>0 then (spec->>'widthMm')::numeric end,
        case when jsonb_typeof(spec->'heightMm')='number' and (spec->>'heightMm')::numeric>0 then (spec->>'heightMm')::numeric end,case when source_print.preview_is_prepared then 0 when source_print.border_unit='percent' then least(source_size.width_mm,source_size.height_mm)*source_print.border_value/100 when source_print.border_unit='mm' then source_print.border_value else 0 end);

      for price in select value from jsonb_array_elements(v->'prices') loop
        select * into book from price_books where id=(price->>'bookId')::uuid
          and country is not null and status in ('active','draft') for share;
        if not found then raise exception 'price_book_unavailable'; end if;
        insert into price_book_entries(price_book_id,product_variant_id,amount_minor)
        values(book.id,variant_id,(price->>'amountMinor')::bigint);
      end loop;
    end loop;
    insert into product_catalog_audit(actor_id,operation,subject_id) values(_actor,'create_wall_art_draft',product_id);
  end loop;

  insert into wall_art_studio_saves values(_session,saved);
  update product_discovery_sessions set state='drafted' where id=_session;
  return saved;
end $$;

commit;
