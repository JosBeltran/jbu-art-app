-- Optional, single-draft repair. No backfill. Only service role after admin confirmation.
begin;
create or replace function public.complete_studio_draft_attributes(_actor uuid,_variant uuid)
returns integer language plpgsql set search_path=public as $$
declare source jsonb; added integer;
begin
  if _actor is null then raise exception 'product_reference_only'; end if;
  select c.catalog_snapshot#>'{variant,attributes}' into source
  from product_variants v join products p on p.id=v.product_id
  join product_discovery_selections s on s.product_variant_id=v.id and s.artwork_print_id=v.artwork_print_id
  join product_discovery_candidates c on c.id=s.candidate_id and c.provider_code='gelato'
  join provider_product_mappings m on m.product_variant_id=v.id and m.provider_code=c.provider_code
    and m.external_id=c.external_id and m.external_variant_id=c.external_variant_id and m.external_configuration=s.configuration
  join artwork_prints ap on ap.id=v.artwork_print_id and ap.is_active
  join product_discovery_sessions ds on ds.id=c.session_id and ds.artwork_id=ap.artwork_id
  where v.id=_variant and p.status='draft' and p.legacy_source is null and v.status='draft'
    and not exists(select 1 from price_book_entries e where e.product_variant_id=v.id and (e.approved_by is not null or e.status='active'))
  for update of p,v;
  if source is null then raise exception 'product_reference_only'; end if;
  insert into product_variant_attribute_values(variant_id,attribute_code,text_value)
  select _variant,a.code,source->>k from (values
    ('frame_material','FrameMaterial'),('frame_color','FrameColor'),('frame_properties','FrameProperties'),
    ('paper','PaperType'),('material','CanvasMaterial'),('metallic_properties','MetallicProperties'),
    ('metallic_grain_direction','MetallicGrainDirection')) fields(code,k)
  join product_attributes a on a.code=fields.code and a.value_type='string'
  where jsonb_typeof(source->k)='string' and length(trim(source->>k)) between 1 and 240 and length(source->>k)<=240
  on conflict(variant_id,attribute_code) do nothing;
  get diagnostics added=row_count;
  if added>0 then insert into product_catalog_audit(actor_id,operation,subject_id) values(_actor,'complete_studio_draft_attributes',_variant); end if;
  return added;
end $$;
revoke all on function public.complete_studio_draft_attributes(uuid,uuid) from public,anon,authenticated;
grant execute on function public.complete_studio_draft_attributes(uuid,uuid) to service_role;
commit;
