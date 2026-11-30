begin;

alter table public.artworks add column version_display_order integer check (version_display_order > 0);

create function public.artwork_historical_version_ids(_root uuid)
returns uuid[] language sql stable set search_path = public as $$
  with recursive family as (
    select a.id,0 depth from public.artworks a where a.id=_root
    union all
    select a.id,p.depth+1 from public.artworks a join family p on a.version_parent_id=p.id
  )
  select coalesce(array_agg(a.id order by a.version_display_order nulls last,p.depth desc,a.created_at desc,a.id),array[]::uuid[])
  from family p join public.artworks a using(id)
  where a.is_historical_version;
$$;

create function public.reorder_artwork_versions(_root uuid, _expected uuid[], _ordered uuid[])
returns void language plpgsql set search_path = public as $$
declare current_order uuid[];
begin
  perform 1 from public.artworks where id=_root and version_parent_id is null for update;
  if not found then raise exception 'artwork_not_found'; end if;
  current_order := public.artwork_historical_version_ids(_root);
  if current_order is distinct from _ordered and current_order is distinct from _expected then raise exception 'version_order_changed'; end if;
  if _ordered is null or cardinality(_ordered) <> cardinality(current_order)
    or not (_ordered @> current_order and current_order @> _ordered) then
    raise exception 'invalid_version_order';
  end if;
  update public.artworks a set version_display_order = ranked.position::integer
  from unnest(_ordered) with ordinality as ranked(id,position) where a.id=ranked.id;
end;
$$;

create function public.create_positioned_artwork_snapshot(
  _parent uuid, _id uuid, _title text, _image text, _note text, _event uuid, _before uuid
) returns jsonb language plpgsql set search_path = public as $$
declare root_id uuid; current_order uuid[]; remaining uuid[]; new_order uuid[];
  position integer; result jsonb;
begin
  root_id := public.artwork_version_family_root(_parent);
  perform 1 from public.artworks where id=root_id for update;
  if not found then raise exception 'artwork_not_found'; end if;
  if nullif(btrim(_image),'') is null then raise exception 'version_image_required'; end if;
  if exists(select 1 from public.artworks where id=_id) then
    return public.create_artwork_version(_parent,_id,'SNAPSHOT',_title,_image,_note,_event);
  end if;
  remaining := array_remove(public.artwork_historical_version_ids(root_id),_id);
  position := array_position(remaining,_before);
  if _before is not null and position is null then raise exception 'version_order_changed'; end if;
  result := public.create_artwork_version(_parent,_id,'SNAPSHOT',_title,_image,_note,_event);
  current_order := public.artwork_historical_version_ids(root_id);
  new_order := case when position is null then array_append(remaining,_id)
    else remaining[:position-1] || array[_id] || remaining[position:] end;
  perform public.reorder_artwork_versions(root_id,current_order,new_order);
  return result;
end;
$$;

revoke all on function public.artwork_historical_version_ids(uuid) from public, anon, authenticated;
revoke all on function public.reorder_artwork_versions(uuid,uuid[],uuid[]) from public, anon, authenticated;
revoke all on function public.create_positioned_artwork_snapshot(uuid,uuid,text,text,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.artwork_historical_version_ids(uuid) to service_role;
grant execute on function public.reorder_artwork_versions(uuid,uuid[],uuid[]) to service_role;
grant execute on function public.create_positioned_artwork_snapshot(uuid,uuid,text,text,text,uuid,uuid) to service_role;

create or replace function public.public_artwork_versions(_artwork uuid)
returns table (id uuid, version_parent_id uuid, depth int, title text, title_en text,
  sku text, primary_image_url text, is_historical_version boolean, allows_prints boolean)
language sql stable set search_path = public as $$
  with recursive ancestors as (
    select a.id,a.version_parent_id,0 distance
    from public.artworks_discoverable a where a.id=_artwork
    union all
    select a.id,a.version_parent_id,p.distance+1
    from public.artworks_discoverable a join ancestors p on a.id=p.version_parent_id
  ), tree as (
    select p.id,p.version_parent_id,0 depth from (select * from ancestors order by distance desc limit 1) p
    union all
    select a.id,a.version_parent_id,p.depth+1
    from public.artworks_discoverable a join tree p on a.version_parent_id=p.id
  )
  select a.id,a.version_parent_id,p.depth,a.title::text,a.title_en::text,a.sku::text,
    a.primary_image_url::text,a.is_historical_version,
    a.allows_prints and exists (select 1 from public.artwork_prints v where v.artwork_id=a.id and v.is_active
      and v.is_available is distinct from false and v.price>0)
  from tree p join public.artworks_discoverable a using (id)
  left join public.artworks ordering on ordering.id=a.id
  where exists (select 1 from tree t join public.artworks_discoverable current_art using (id)
    where not current_art.is_historical_version)
  order by a.is_historical_version, ordering.version_display_order nulls last,p.depth desc,a.created_at desc,a.id;
$$;

notify pgrst, 'reload schema';
commit;
