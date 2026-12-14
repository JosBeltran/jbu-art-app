begin;
alter table public.artwork_prints add column primary_preview_pending boolean not null default false;

-- A single indexed update for the exact artwork/version. No print-side trigger,
-- file reads, rendering, or catalog scans. Never propagate to sibling versions.
create function public.mark_primary_previews_pending() returns trigger
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  update public.artwork_prints
    set primary_preview_pending=true
    where artwork_id=new.id and not primary_preview_pending
      and print_gallery_image_id is null and print_provenance_image_id is null;
  return new;
end $$;
revoke all on function public.mark_primary_previews_pending() from public,anon,authenticated;
create trigger mark_primary_previews_pending after update of primary_image_url on public.artworks
  for each row when (old.primary_image_url is distinct from new.primary_image_url)
  execute function public.mark_primary_previews_pending();

create function public.refresh_artwork_print_preview(
  _artwork uuid,_print uuid,_size text,_orientation text,_border numeric,_unit text,
  _source text,_expected text,_preview text,_width integer,_height integer,
  _revision uuid,_has_master boolean,_actor uuid,_sha text,_layout jsonb
) returns integer language plpgsql set search_path=public,pg_temp as $$
declare p artwork_prints; g print_asset_generations; updated integer;
begin
  if _actor is null or _sha is null or _sha !~ '^[0-9a-f]{64}$' or _preview is null
    or position('/storage/v1/object/public/artworks/print-previews/'||_artwork::text||'/'||lower(_size)||'/'||_print::text||'/' in _preview)=0
    or _preview !~ '^https://[^/?#]+/[^?#]+/preview[.]webp$' or _width is null or _height is null
    or least(_width,_height)<1 or greatest(_width,_height)<>720 then raise exception 'invalid_preview'; end if;
  perform 1 from artworks where id=_artwork and primary_image_url=_source and status<>'ARCHIVED' for share;
  if not found then raise exception 'preview_changed'; end if;
  select * into p from artwork_prints where id=_print and artwork_id=_artwork
    and image_url is not distinct from _expected and size_code=_size and orientation=_orientation
    and border_unit=_unit and border_value is not distinct from _border
    and print_gallery_image_id is null and print_provenance_image_id is null for update;
  if not found then raise exception 'preview_changed'; end if;
  select * into g from print_asset_generations where print_id=_print and is_current for update;
  if g.revision_id is distinct from _revision or (g.production_file_path is not null) is distinct from _has_master
    or g.production_status='MASTER_GENERATING' or exists(
      select 1 from print_master_jobs where print_id=_print and state in ('queued','running'))
    then raise exception 'preview_changed'; end if;

  -- Serialize the presentation change with revision creation. No other session
  -- sees the intermediate state. Never rewrite purchased geometry or master URLs.
  if g.revision_id is not null then
    update print_asset_generations set is_current=false where revision_id=g.revision_id;
  end if;
  update artwork_prints set image_url=_preview,preview_width_px=_width,preview_height_px=_height,
    preview_is_prepared=true,primary_preview_pending=false where id=p.id;
  if _has_master then
    update print_asset_generations set is_current=true where revision_id=g.revision_id;
  elsif g.revision_id is not null then
    insert into print_asset_generations(request_id,size,artwork_id,print_id,preview_image_url,
      source_image_ref,border_mode,effective_dpi,generated_by,layout,production_status)
    values(gen_random_uuid(),_size,_artwork,_print,_preview,
      jsonb_build_object('kind','primary','url',_source,'sha256',_sha),'margin',
      floor((_layout->>'effectiveDpi')::numeric),_actor,_layout||jsonb_build_object('paperType',p.paper_type),
      'PREVIEW_ONLY');
  end if;
  update wall_art_mockups w set source_url=_preview,border_mm=0
    from product_variants v where v.id=w.variant_id and v.artwork_print_id=_print
      and w.source_url=coalesce(_expected,_source) and w.fit='contain';
  get diagnostics updated=row_count;
  return updated;
end $$;
revoke all on function public.refresh_artwork_print_preview(uuid,uuid,text,text,numeric,text,text,text,text,integer,integer,uuid,boolean,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.refresh_artwork_print_preview(uuid,uuid,text,text,numeric,text,text,text,text,integer,integer,uuid,boolean,uuid,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
