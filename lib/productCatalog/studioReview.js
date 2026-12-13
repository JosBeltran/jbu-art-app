// Keep market separate from manufacturing identity. Different Artwork Prints can
// legitimately share the same UID, including different margins at one size.
export function studioIdentity(row) {
  return JSON.stringify([row.artworkPrintId,row.provider,row.externalId,row.variantId,
    Object.entries(row.configuration || {}).sort(([a],[b])=>a<b?-1:a>b?1:0)])
}

export function reviewStudioRows(rows,prints,variants,country,owner=null) {
  const active=new Set(prints.filter(p=>p.is_active).map(p=>p.id))
  const index=new Map()
  for(const v of variants){
    if(v.status==='archived'||!v.products||v.products.status==='archived')continue
    for(const m of v.provider_product_mappings || []){
      const key=studioIdentity({artworkPrintId:v.artwork_print_id,provider:m.provider_code,
        externalId:m.external_id,variantId:m.external_variant_id,configuration:m.external_configuration})
      const attrs=new Set(v.product_variant_attribute_values.map(a=>a.attribute_code))
      const priced=v.price_book_entries.some(e=>e.status==='active' && e.price_books?.status==='active' &&
        e.price_books.channel==='storefront' && !e.price_books.segment && e.price_books.country===country)
      const match=owner && v.products.artist_profile_id!==owner ? {restricted:true} :
        {productId:v.product_id,variantId:v.id,sku:v.sku,title:v.products.title_es,
          missingMarket:!v.allowed_countries?.includes(country),missingPrice:!priced,
          missingSize:!attrs.has('size'),missingFamily:!attrs.has('commercial_family'),draft:v.status==='draft' && v.products.status==='draft'}
      if(!index.has(key))index.set(key,[])
      index.get(key).push(match)
    }
  }
  const seen=new Set()
  return rows.map(row=>{
    if(!active.has(row.artworkPrintId))return {status:'inactive',matches:[]}
    const key=studioIdentity(row),matches=index.get(key)||[]
    if(seen.has(key))return {status:'repeated',matches}
    seen.add(key)
    if(matches.length>1 || matches[0]?.restricted)return {status:'conflict',matches:matches.filter(m=>!m.restricted)}
    const match=matches[0]
    return {status:!match?'new':match.missingSize||match.missingPrice||match.missingMarket||match.missingFamily?'incomplete':'existing',matches}
  })
}
