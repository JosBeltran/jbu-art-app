begin;

-- Service-only and invoker: the HTTP handler authenticates the actual Admin first.
-- Serialize lineage edits against every existing creation/publication workflow.
create function public.organize_artwork_versions(
  _id uuid, _target uuid, _mode text, _before uuid, _expected jsonb, _actor uuid
) returns jsonb language plpgsql set search_path = public as $$
declare
  source public.artworks%rowtype; destination public.artworks%rowtype;
  source_root uuid; target_root uuid; branch uuid[]; moved uuid[]; family_ids uuid[];
  source_order uuid[]; target_order uuid[]; insertion uuid[]; new_order uuid[]; changed_edges uuid[];
  actual jsonb; pos integer; r uuid; change_id uuid := gen_random_uuid();
  prior_setting text := current_setting('jbu.artwork_version_write', true);
begin
  if not exists(select 1 from public.user_roles where user_id=_actor and role::text='admin') then
    raise exception 'forbidden';
  end if;
  if _mode is null or _mode not in ('state','branch','family') or _id is null
    or _expected is null or jsonb_typeof(_expected) <> 'array' or jsonb_array_length(_expected)>2000 then
    raise exception 'invalid_version';
  end if;
  -- No new FK references or partial trees can race a move; regular reads stay available.
  lock table public.artworks in share row exclusive mode;
  select * into source from public.artworks where id=_id for update;
  if not found then raise exception 'artwork_not_found'; end if;
  source_root := public.artwork_version_family_root(_id);
  if source_root is null then raise exception 'version_cycle'; end if;
  if _target is not null then
    select * into destination from public.artworks where id=_target for update;
    if not found then raise exception 'artwork_not_found'; end if;
    target_root := public.artwork_version_family_root(_target);
    if target_root is null then raise exception 'version_cycle'; end if;
    if destination.version_kind='SUCCESSOR' and destination.version_published_at is null then
      raise exception 'version_parent_unpublished';
    end if;
  end if;
  if _mode='family' and (_id<>source_root or _target is null or source_root=target_root) then
    raise exception 'invalid_version';
  end if;
  with recursive family as (
    select id from public.artworks where id=source_root or id=target_root
    union select a.id from public.artworks a join family f on a.version_parent_id=f.id
  ) select array_agg(id order by id) into family_ids from family;
  select jsonb_agg(jsonb_build_object('id',a.id,'parent',a.version_parent_id,'kind',a.version_kind,
    'historical',a.is_historical_version,'published',a.version_published_at is not null,
    'position',a.version_display_order) order by a.id) into actual
    from public.artworks a where id=any(family_ids);
  if actual is distinct from _expected then raise exception 'version_order_changed'; end if;
  with recursive subtree as (
    select id from public.artworks where id=_id
    union select a.id from public.artworks a join subtree s on a.version_parent_id=s.id
  ) select array_agg(id order by id) into branch from subtree;
  moved := case when _mode='state' then array[_id] else branch end;
  if _target=any(moved) then raise exception 'version_cycle'; end if;
  if _target is not null and source.artist_profile_id is distinct from destination.artist_profile_id then
    raise exception 'version_artist_mismatch';
  end if;
  if _mode='state' and source.version_parent_id is null and cardinality(branch)>1 then
    raise exception 'version_root_has_children';
  end if;
  -- A final record can become a historical stage only in an explicit family merge,
  -- only if it has no original-sale or authenticity commitments. Prints stay attached.
  if _mode='family' and not source.is_historical_version then
    if source.availability_status::text <> 'NOT_FOR_SALE' or source.accepts_offers is true
      or source.physical_edition_type <> 'UNIQUE' or source.physical_edition_sales_enabled
      or source.status::text not in ('AVAILABLE','DRAFT')
      or source.current_owner_id is not null or source.pending_owner_id is not null
      or source.reserved_order_id is not null or source.claim_token is not null
      or source.certificate_hash is not null or source.certificate_issued_at is not null
      or source.certificate_number is not null or source.physical_edition_sales_activated_at is not null
      or exists(select 1 from public.certificates where artwork_id=_id)
      or exists(select 1 from public.physical_edition_certificates where artwork_id=_id)
      or exists(select 1 from public.order_items where artwork_id=_id)
      or exists(select 1 from public.auctions where artwork_id=_id and status::text in ('UPCOMING','LIVE','SOLD'))
      or exists(select 1 from public.artwork_offers where artwork_id=_id and status::text='ACCEPTED') then
      raise exception 'version_commercially_committed';
    end if;
    if exists(select 1 from public.artworks where id=any(moved) and id<>_id and not is_historical_version) then
      raise exception 'version_current_conflict';
    end if;
  elsif exists(select 1 from public.artworks where id=any(moved) and not is_historical_version) then
    raise exception 'version_current_conflict';
  end if;
  if exists(select 1 from public.artworks where id=any(moved) and artist_profile_id is distinct from source.artist_profile_id) then
    raise exception 'version_artist_mismatch';
  end if;
  if exists(select 1 from public.artworks where id=any(moved) and version_kind='SUCCESSOR' and version_published_at is null) then
    raise exception 'version_parent_unpublished';
  end if;
  source_order := public.artwork_historical_version_ids(source_root);
  target_order := case when target_root is null then array[]::uuid[]
    else public.artwork_historical_version_ids(target_root) end;
  -- Preserve the curated sequence of the transferred states, not their parent depth.
  select coalesce(array_agg(v order by ord),array[]::uuid[]) into insertion
    from unnest(source_order) with ordinality t(v,ord) where v=any(moved);
  if not source.is_historical_version then insertion := array_append(insertion,_id); end if;
  select coalesce(array_agg(v order by ord),array[]::uuid[]) into target_order
    from unnest(target_order) with ordinality t(v,ord) where not(v=any(moved));
  pos := array_position(target_order,_before);
  if _before is not null and pos is null then raise exception 'invalid_version_order'; end if;
  -- Preserve old V labels, but never allocate a future number already in this family.
  insert into public.artwork_version_counters as c(family_id,last_number)
    select coalesce(target_root,_id),max(historical_version_number) from public.artworks
    where id=any(family_ids) and historical_version_number is not null
    having max(historical_version_number) is not null
    on conflict(family_id) do update set last_number=greatest(c.last_number,excluded.last_number);
  changed_edges := array[_id];
  if _mode='state' then
    select array[_id]||coalesce(array_agg(id),array[]::uuid[]) into changed_edges
      from public.artworks where version_parent_id=_id;
  end if;
  perform set_config('jbu.artwork_version_write','allowed',true);
  if _mode='state' then
    update public.artworks set version_parent_id=source.version_parent_id, updated_at=now()
      where version_parent_id=_id;
  end if;
  update public.artworks set version_parent_id=_target,
    version_kind=case when _target is null then null else 'SNAPSHOT' end,
    version_published_at=case when _target is null then null else coalesce(version_published_at,now()) end,
    is_historical_version=true, updated_at=now() where id=_id;
  -- Admin-only audit preserves old provenance notes and genuine historical events.
  perform public.record_provenance(_id,'ARTWORK_VERSION_ORGANIZED','Familia de evolución reorganizada',
    'Reorganización de estados de una misma pieza física.',to_char(now(),'YYYY-MM-DD'),'DAY',
    'ARTWORK',_target::text,'ARTWORK_VERSION_ORGANIZED:'||change_id,'ADMIN_ONLY',
    jsonb_build_object('actor_id',_actor,'mode',_mode,'previous_parent_id',source.version_parent_id,
      'target_parent_id',_target,'moved_ids',moved,'before_id',_before),'SYSTEM');
  -- Retire only the administrative linkage; do not rewrite owner/certificate history.
  update public.provenance_events p set reference_id=a.version_parent_id::text,
    reference_type=case when a.version_parent_id is null then null else 'ARTWORK' end,
    visibility='ADMIN_ONLY',
    metadata=(coalesce(p.metadata,'{}'::jsonb)-'linked_event_id') ||
      jsonb_build_object('previous_linked_event_id',p.metadata->'linked_event_id','organization_change_id',change_id)
    from public.artworks a where p.artwork_id=a.id and a.id=any(changed_edges)
      and p.dedupe_key='ARTWORK_VERSION:'||a.id and p.event_type='ARTWORK_VERSION' and p.source='SYSTEM';
  if _target is not null then
    new_order := case when pos is null then target_order||insertion
      else target_order[:pos-1]||insertion||target_order[pos:] end;
    perform public.reorder_artwork_versions(target_root,public.artwork_historical_version_ids(target_root),new_order);
  else
    perform public.reorder_artwork_versions(_id,public.artwork_historical_version_ids(_id),insertion);
  end if;
  if source_root<>_id and source_root is distinct from target_root then
    select coalesce(array_agg(v order by ord),array[]::uuid[]) into new_order
      from unnest(source_order) with ordinality t(v,ord) where not(v=any(moved));
    perform public.reorder_artwork_versions(source_root,public.artwork_historical_version_ids(source_root),new_order);
  end if;
  perform set_config('jbu.artwork_version_write',coalesce(prior_setting,''),true);
  return jsonb_build_object('id',_id,'moved',moved,'target',_target,'changeId',change_id);
end;
$$;
revoke all on function public.organize_artwork_versions(uuid,uuid,text,uuid,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.organize_artwork_versions(uuid,uuid,text,uuid,jsonb,uuid) to service_role;
commit;
