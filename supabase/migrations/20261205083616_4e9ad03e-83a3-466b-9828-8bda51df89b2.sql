-- Draft discovery is independent of the public Artwork Print activation flag.
-- Preserve the deployed routines, signatures, ownership and execute grants.
do $migration$
declare signature text; definition text; old_predicate text; new_predicate text;
begin
  foreach signature in array array[
    'public.set_studio_print_selection(uuid,uuid,uuid,jsonb,uuid)',
    'public.save_wall_art_studio_core(uuid,uuid,jsonb)'
  ] loop
    definition := pg_get_functiondef(signature::regprocedure);
    old_predicate := 'and is_active';
    new_predicate := '';
    if position(old_predicate in definition)>0 then
      if (length(definition)-length(replace(definition,old_predicate,'')))/length(old_predicate)<>1 then
        raise exception 'Unexpected Studio predicate count: %',signature;
      end if;
      execute replace(definition,old_predicate,new_predicate);
    elsif position('artwork_id=workspace.artwork_id' in definition)=0 then
      raise exception 'Unexpected Studio definition: %',signature;
    end if;
  end loop;
end $migration$;