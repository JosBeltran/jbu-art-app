-- Run after migration as owner. A dirty index would test the fallback twice.
begin;
do $$
begin
  if exists(select 1 from jbu_print_index.pending) then
    raise exception 'Wait for the scheduled rebuild before testing the index';
  end if;
  if exists (
with cases(country,currency,filters,off) as (values ('MX','MXN','{}'::jsonb,null::int),('MX','MXN','{"type":"canvas","sort":"price"}',0),('US','USD','{"sort":"title","lang":"en"}',24)), results as materialized (select country,filters,jbu_print_index.live_page(global_shipping_countries,country,currency,filters,off) old,public.print_collection_page(global_shipping_countries,country,currency,filters,off) new_result from cases, site_settings where id) select 1 from results where old is distinct from new_result
  ) then raise exception 'Print index mismatch'; end if;
end $$;
rollback;
