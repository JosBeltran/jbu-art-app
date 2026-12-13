-- Read only. Never use the result as a blind UPDATE.
with source as (
  select p.id product_id,v.id variant_id,v.sku,v.status,p.family_code technical,
    a.text_value current_commercial,m.external_variant_id product_uid,c.catalog_snapshot->>'catalogId' catalog
  from provider_product_mappings m
  join product_variants v on v.id=m.product_variant_id
  join products p on p.id=v.product_id
  left join product_discovery_selections s on s.product_variant_id=v.id
  left join product_discovery_candidates c on c.id=s.candidate_id and c.provider_code=m.provider_code
    and c.external_variant_id=m.external_variant_id
  left join product_variant_attribute_values a on a.variant_id=v.id and a.attribute_code='commercial_family'
  where m.provider_code='gelato'
), audit as (
  select *, case catalog when 'fine-art' then 'fine_art_print' when 'posters' then 'poster'
    when 'fine-art-framed-poster' then 'framed_fine_art' when 'framed-posters' then 'framed_poster'
    when 'mounted-framed-posters' then 'mounted_framed_poster'
    when 'framed-canvas' then 'framed_canvas' when 'canvas' then 'canvas'
    when 'acrylic' then 'acrylic' when 'metallic' then 'metal' end proposed
  from source
)
select *,case when proposed is null or (current_commercial is not null and current_commercial<>proposed)
  then 'manual' else 'high' end confidence from audit;
