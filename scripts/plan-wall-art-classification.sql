-- Dry run only. Emit missing commercial_family values without touching any row.
-- A match by UID does not authorize consolidation or changes to technical families.
with evidence as (
 select v.id variant_id,p.id product_id,v.sku,v.artwork_print_id,v.status,p.status parent_status,
   m.external_id,m.external_variant_id uid,m.external_configuration,
   c.catalog_snapshot->>'catalogId' catalog,c.catalog_snapshot#>'{variant,attributes}' attrs,
   p.family_code technical,ap.is_active,ap.artwork_id,
   exists(select 1 from artwork_products link where link.product_id=p.id and link.artwork_id=ap.artwork_id and link.is_primary) linked,
   count(*) over(partition by v.id) mappings,
   count(*) filter(where p.status<>'archived' and v.status<>'archived')
     over(partition by v.artwork_print_id,m.external_id,m.external_variant_id,m.external_configuration) copies
 from provider_product_mappings m join product_variants v on v.id=m.product_variant_id
 join products p on p.id=v.product_id
 left join artwork_prints ap on ap.id=v.artwork_print_id
 left join product_discovery_selections s on s.product_variant_id=v.id and s.artwork_print_id=ap.id
   and s.configuration=m.external_configuration
 left join product_discovery_candidates c on c.id=s.candidate_id and c.external_id=m.external_id
   and c.external_variant_id=m.external_variant_id and c.provider_code=m.provider_code
 where m.provider_code='gelato'
), proposed as (
 select *,case
   when catalog='posters' and technical='fine_art_print' and uid~'^(flat_product|posters|large-posters)_pf_'
     and nullif(coalesce(attrs->>'PaperType',attrs->>'UnifiedPaperType'),'') is not null then 'poster'
   when catalog='fine-art-framed-poster' and technical='framed_print' and uid~'^framed_fine_arts?_poster_' then 'framed_fine_art'
   when catalog='framed-posters' and technical='framed_print' and uid~'^(frame_and_poster|framed_poster)_' then 'framed_poster'
 end family
 from evidence
)
select variant_id,product_id,sku,uid,'commercial_family' attribute_code,family text_value
from proposed x
where family is not null and mappings=1 and copies=1 and linked and is_active
 and status<>'archived' and parent_status<>'archived'
 and (family='poster' or (nullif(attrs->>'FrameMaterial','') is not null and nullif(attrs->>'FrameProperties','') is not null
   and nullif(coalesce(attrs->>'PaperType',attrs->>'UnifiedPaperType'),'') is not null))
 and not exists(select 1 from product_variant_attribute_values a where a.variant_id=x.variant_id and a.attribute_code='commercial_family')
order by variant_id;
