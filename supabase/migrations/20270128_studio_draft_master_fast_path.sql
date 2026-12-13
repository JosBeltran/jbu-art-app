begin;

create or replace function public.link_studio_print_master_on_save()
returns trigger language plpgsql set search_path=public as $$
begin
  with unlinked as (
    update provider_product_mappings m set production_asset_id=null
    from art_assets a, product_discovery_selections chosen
    join product_discovery_candidates c on c.id=chosen.candidate_id
    join product_discovery_sessions s on s.id=c.session_id
    where m.product_variant_id=new.variant_id and chosen.product_variant_id=new.variant_id
      and not m.enabled and m.production_asset_id=a.id and a.id=s.source_asset_id
      and a.storage_bucket='print-masters' and exists (
        select 1 from print_asset_generations g where g.artwork_id=a.artwork_id and g.production_file_path=a.storage_path
      )
    returning a.id
  )
  delete from product_variant_assets asset using unlinked
  where asset.variant_id=new.variant_id and asset.asset_id=unlinked.id and asset.role='production';
  -- With an explicit print, the resolver can only use revisions of that print.
  -- Legacy mappings without a print still need the full artwork-level lookup.
  if exists (
    select 1 from product_variants v
    where v.id=new.variant_id and v.status='draft' and v.artwork_print_id is not null
      and not exists (
        select 1 from print_asset_generations g where g.print_id=v.artwork_print_id
      )
  ) then return new; end if;
  perform link_studio_print_master(new.variant_id);
  return new;
end $$;

commit;
