begin;

-- Keep one default for a specific target, but allow each scene to be assigned
-- once to the global catalog.
create unique index print_room_scene_unique_specific_target
  on public.print_room_scene_targets (artwork_id, product_id, family_code)
  nulls not distinct
  where num_nonnulls(artwork_id,product_id,family_code) = 1;

create unique index print_room_scene_unique_global_scene
  on public.print_room_scene_targets (scene_id)
  where artwork_id is null and product_id is null and family_code is null;

do $$
declare old_constraint name;
begin
  select conname into strict old_constraint
  from pg_constraint
  where conrelid = 'public.print_room_scene_targets'::regclass
    and contype = 'u'
    and pg_get_constraintdef(oid) =
      'UNIQUE NULLS NOT DISTINCT (artwork_id, product_id, family_code)';
  execute format('alter table public.print_room_scene_targets drop constraint %I', old_constraint);
end $$;

commit;
