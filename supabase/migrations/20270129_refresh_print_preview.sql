begin;

-- Replace only the original-image placeholder on this exact print.
create or replace function public.prepare_missing_print_preview(
  _artwork uuid, _print uuid, _size text, _orientation text, _border numeric,
  _source text, _preview text, _width integer, _height integer
) returns integer language plpgsql set search_path=public as $$
declare updated integer;
begin
  if _preview is null or position('/storage/v1/object/public/artworks/print-previews/'||_artwork::text||'/'||lower(_size)||'/'||_print::text||'/' in _preview)=0
    or _preview !~ '^https://[^/?#]+/[^?#]+/preview[.]webp$' or _width is null or _height is null
    or least(_width,_height)<1 or greatest(_width,_height)<>720 then raise exception 'invalid_preview'; end if;
  perform 1 from artworks where id=_artwork and primary_image_url=_source and status<>'ARCHIVED' for share;
  if not found then raise exception 'preview_changed'; end if;
  perform 1 from artwork_prints where id=_print and artwork_id=_artwork and is_active
    and edition_type='OPEN' and image_url=_source and preview_is_prepared is false
    and print_gallery_image_id is null and print_provenance_image_id is null
    and orientation=_orientation and size_code=_size and border_unit='percent'
    and border_value=_border and _border>0 and _border<50 for update;
  if not found or exists(select 1 from print_asset_generations where print_id=_print)
    then raise exception 'preview_changed'; end if;

  -- Repoint only automatic views that still use the old source. Do not stack margins.
  update wall_art_mockups w set source_url=_preview,border_mm=0
    from product_variants v where v.id=w.variant_id and v.artwork_print_id=_print
      and w.source_url=_source and w.fit='contain' and w.border_mm>0;
  get diagnostics updated=row_count;
  update artwork_prints set image_url=_preview,preview_width_px=_width,preview_height_px=_height,
    preview_is_prepared=true where id=_print;
  return updated;
end $$;
revoke all on function public.prepare_missing_print_preview(uuid,uuid,text,text,numeric,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.prepare_missing_print_preview(uuid,uuid,text,text,numeric,text,text,integer,integer) to service_role;
commit;
