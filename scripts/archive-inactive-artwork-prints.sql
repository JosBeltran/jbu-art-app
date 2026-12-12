-- One-time maintenance across JBU. Default preview writes no rows.
-- For the approved run set apply_changes to true and run in a transaction
-- with SHARE ROW EXCLUSIVE locks on artwork_prints, products, product_variants.
-- Export results and invalidate public print caches afterwards.
with settings as (select false as apply_changes),
targets as materialized (
  select v.id, v.sku, v.status as previous_status, v.product_id, a.id as print_id
  from public.product_variants v
  join public.artwork_prints a on a.id=coalesce(v.artwork_print_id,v.legacy_print_id)
  join public.products p on p.id=v.product_id
  where a.is_active is false and v.status <> 'archived'
    and p.legacy_source is distinct from 'artwork'
    and (v.legacy_print_id is null or v.artwork_print_id is null or v.legacy_print_id=v.artwork_print_id)
),
parents as materialized (
  select p.id,p.sku,p.status as previous_status
  from public.products p
  where p.status <> 'archived'
    and exists (select 1 from targets t where t.product_id=p.id)
    and not exists (
      select 1 from public.product_variants sibling
      where sibling.product_id=p.id and sibling.status <> 'archived'
        and not exists (select 1 from targets t where t.id=sibling.id)
    )
),
changed_variants as (
  update public.product_variants v set status='archived', updated_at=now()
  from targets t,settings s where s.apply_changes and v.id=t.id
    and v.status=t.previous_status and v.product_id=t.product_id
    and coalesce(v.artwork_print_id,v.legacy_print_id)=t.print_id
  returning v.id
),
changed_parents as (
  update public.products p set status='archived', updated_at=now()
  from parents candidate,settings s
  where s.apply_changes and p.id=candidate.id and p.status=candidate.previous_status
    and not exists (select 1 from targets t where t.product_id=p.id
      and not exists (select 1 from changed_variants c where c.id=t.id))
  returning p.id
)
select 'variant' as kind,t.id,t.sku,t.previous_status,t.product_id,t.print_id,
  c.id is not null as archived_now
from targets t left join changed_variants c on c.id=t.id
union all
select 'parent',p.id,p.sku,p.previous_status,p.id,null,c.id is not null
from parents p left join changed_parents c on c.id=p.id
order by product_id,kind,sku;
