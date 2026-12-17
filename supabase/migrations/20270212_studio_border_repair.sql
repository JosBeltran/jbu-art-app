-- One-time repair of the missing Studio specification. Do not overwrite edits.
insert into public.product_variant_attribute_values(variant_id,attribute_code,text_value)
select v.id,'jbu_border',trim_scale(p.border_value::numeric)::text || ' mm'
from public.product_variants v
join public.artwork_products r on r.product_id=v.product_id and r.is_primary
join public.artwork_prints p on p.id=v.artwork_print_id and p.artwork_id=r.artwork_id
where v.id='2d93406d-446b-4479-94d8-3a2c14cc74e2' and p.is_active
  and p.border_unit='mm' and p.border_value between 0 and 500
on conflict (variant_id,attribute_code) do nothing;
