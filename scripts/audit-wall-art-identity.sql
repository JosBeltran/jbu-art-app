-- Read only. Never use the result as a blind UPDATE.
with source as (
  select p.id product_id,v.id variant_id,v.artwork_print_id,
    m.external_id,m.external_configuration,p.status parent_status,
    c.catalog_snapshot #> '{variant,attributes}' attrs,v.sku,v.status,p.family_code technical,
    a.text_value current_commercial,m.external_variant_id product_uid,c.catalog_snapshot->>'catalogId' catalog
  from provider_product_mappings m
  join product_variants v on v.id=m.product_variant_id
  join products p on p.id=v.product_id
  left join product_discovery_selections s on s.product_variant_id=v.id
  left join product_discovery_candidates c on c.id=s.candidate_id and c.provider_code=m.provider_code
    and c.external_variant_id=m.external_variant_id and c.external_id=m.external_id
  left join product_variant_attribute_values a on a.variant_id=v.id and a.attribute_code='commercial_family'
  where m.provider_code='gelato'
), audit as (
  select *, case catalog when 'fine-art' then 'fine_art_print' when 'posters' then 'poster'
    when 'fine-art-framed-poster' then 'framed_fine_art' when 'framed-posters' then 'framed_poster'
    when 'mounted-framed-posters' then 'mounted_framed_poster'
    when 'framed-canvas' then 'framed_canvas' when 'canvas' then 'canvas'
    when 'acrylic' then 'acrylic' when 'metallic' then 'metal' end proposed
  from source
), conflicts as (
  select artwork_print_id,external_id,product_uid,external_configuration,count(*) copies
  from audit
  where artwork_print_id is not null and status<>'archived' and parent_status<>'archived'
  group by 1,2,3,4 having count(*)>1
), reviewed as (
  select a.*,coalesce(c.copies,0) identity_matches,
    case when proposed is null or (current_commercial is not null and current_commercial<>proposed)
      or (proposed='framed_fine_art' and (
        product_uid !~ '^framed_fine_arts?_poster_' or nullif(attrs->>'FrameMaterial','') is null
        or nullif(attrs->>'FrameProperties','') is null
        or nullif(coalesce(attrs->>'UnifiedPaperType',attrs->>'PaperType'),'') is null)) then 'manual'
      when status='archived' or parent_status='archived' then 'archive_keep'
      when c.copies>1 then 'identity_review'
      when current_commercial=proposed or technical=proposed then 'unchanged'
      else 'candidate' end disposition
  from audit a left join conflicts c using(artwork_print_id,external_id,product_uid,external_configuration)
)
select product_id,variant_id,sku,status,parent_status,technical,current_commercial,proposed,catalog,product_uid,
  artwork_print_id,identity_matches,disposition,
  case when disposition='manual' then 'manual' else 'high' end confidence,
  attrs->>'FrameMaterial' frame_material,attrs->>'FrameProperties' profile,attrs->>'FrameColor' color,
  coalesce(attrs->>'UnifiedPaperType',attrs->>'PaperType') paper,attrs->>'Orientation' orientation
from reviewed;
