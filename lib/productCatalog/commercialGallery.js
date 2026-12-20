// Compare the saved visual identity with the current joined row. No provider calls.
function sameFields(a,b){
  return a.length===b.length && JSON.stringify(a.map(x=>JSON.stringify(x)).sort())===JSON.stringify(b.map(x=>JSON.stringify(x)).sort())
}

export function compatible(link,row){
  const snapshot=link.configuration_snapshot
  const meta=link.commercial
  if(!snapshot || !link.verified_at)return false
  const art=row.products.artwork_products[0]?.artworks?.id
  if(link.art_assets?.artwork_id!==art)return false
  const wall=row.wall_art_mockups
  if(meta){
    const id=meta.identity
    if(!meta.authorized || !id || id.art!==art || id.family!==row.products.family_code || id.print!==row.artwork_print_id ||
      JSON.stringify(id.geometry)!==JSON.stringify([wall?.width_mm,wall?.height_mm,wall?.border_mm,wall?.fit]))return false
  }
  return sameFields((snapshot.attributes||[]).map(x=>[x.code,x.value]),
    row.product_variant_attribute_values.map(x=>[x.attribute_code,x.text_value??x.number_value??x.boolean_value??x.enum_value])) &&
    sameFields((snapshot.providerMappings||[]).map(x=>[x.provider,x.variant]),
      row.provider_product_mappings.map(x=>[x.provider_code,x.external_variant_id]))
}

export function verifiedGallery(row,compact=false){
  const links=row.product_variant_assets.filter(link=>link.art_assets?.visibility==='public' &&
    link.art_assets.processing_status==='ready' && ['mockup','lifestyle'].includes(link.art_assets.asset_type) &&
    link.art_assets.public_url && compatible(link,row))
  return links.sort((a,b)=>Number(b.is_primary)-Number(a.is_primary)||a.display_order-b.display_order||a.asset_id.localeCompare(b.asset_id))
    .map(link=>({
      url:(compact && link.commercial?.card)||link.art_assets.public_url,
      ...(link.commercial?.thumb && !compact ? {thumb:link.commercial.thumb,card:link.commercial.card}:{}),
      altEs:link.alt_es,altEn:link.alt_en,primary:link.is_primary,
    }))
}
