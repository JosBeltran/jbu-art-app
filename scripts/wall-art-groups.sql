-- Read-only, one record per mapping. Opaque fingerprints avoid exporting private paths.
with base as (
 select v.id,v.product_id, v.sku, v.status,p.status parent,ap.id print,ap.artwork_id art,a.sku artwork_sku,
   ap.size_code,ap.border_unit,ap.border_value,ap.is_active,ap.edition_type,
   m.provider_code,m.external_variant_id uid,m.external_id,m.external_configuration,
   dense_rank() over(partition by m.provider_code order by ap.id,m.external_id,m.external_variant_id,m.external_configuration) grp,
   count(*) over(partition by ap.id,m.provider_code,m.external_id,m.external_variant_id,m.external_configuration) copies,
   v.allowed_countries,m.allowed_countries supplier_countries,m.enabled,m.validation_status,m.production_asset_id,
   c.catalog_snapshot->>'catalogId' catalog,c.catalog_snapshot#>'{variant,attributes}' attrs
 from provider_product_mappings m join product_variants v on v.id=m.product_variant_id
 join products p on p.id=v.product_id join artwork_prints ap on ap.id=v.artwork_print_id
 join artworks a on a.id=ap.artwork_id
 left join product_discovery_selections s on s.product_variant_id=v.id
 left join product_discovery_candidates c on c.id=s.candidate_id and c.external_variant_id=m.external_variant_id and c.provider_code=m.provider_code
 where m.provider_code='gelato' and p.status<>'archived' and v.status<>'archived'
), prices as (
 select e.product_variant_id id,jsonb_agg(jsonb_build_array(b.country,b.currency,e.amount_minor,e.status,b.status,
   e.approved_by is not null,e.valid_from,e.valid_to) order by b.country,b.currency,e.amount_minor,e.status) rates
 from price_book_entries e join price_books b on b.id=e.price_book_id where b.channel='storefront' and b.segment is null group by 1
), refs as (
 select catalog_configuration_snapshot->>'variantId' id,'order' kind from order_items
 union all select l->>'variantId','checkout' from fine_art_checkouts x cross join lateral jsonb_array_elements(x.lines) l
 union all select l->>'variantId','saved' from saved_curated_spaces x cross join lateral jsonb_array_elements(x.composition->'items') l
 union all select l->>'variantId','template' from curation_templates x cross join lateral jsonb_array_elements(x.composition->'items') l
), masters as (
 select print_id,string_agg(revision_id::text||'/'||production_status,',' order by revision_id) revisions
 from print_asset_generations where is_current group by 1
), assets as (
 select variant_id,md5(string_agg(asset_id::text||role||is_primary::text,',' order by asset_id,role)) media
 from product_variant_assets group by 1
)
select b.grp,b.id,b.art,b.artwork_sku,b.print,b.size_code,b.border_unit,b.border_value,b.is_active,b.edition_type,
 b.parent,b.allowed_countries,b.supplier_countries,b.enabled,b.validation_status,b.production_asset_id,
 b.attrs->>'FrameMaterial' frame,b.attrs->>'FrameProperties' profile,b.attrs->>'FrameColor' color,
 coalesce(b.attrs->>'UnifiedPaperType',b.attrs->>'PaperType') paper,b.attrs->>'Orientation' orientation,
 prices.rates,masters.revisions,assets.media,
 md5((to_jsonb(w)-'variant_id'-'created_at'-'updated_at')::text) mockup,
 (select string_agg(kind,',' order by kind) from refs where refs.id=b.id::text) links,
 b.product_id,b.sku,b.status,b.catalog,b.uid,b.provider_code,b.external_configuration,b.external_id
from base b left join prices using(id) left join masters on masters.print_id=b.print
 left join assets on assets.variant_id=b.id left join wall_art_mockups w on w.variant_id=b.id
where copies>1 order by grp,b.id;
