import { buildFeedItem, buildPrintFeedData, feedExclusionReason } from './googleMerchant.js'
import { editionAvailability, isPhysicalEdition } from './physicalEdition.js'
import { resolveCartShipping } from './shippingPolicies.js'
import { marketCurrency } from './market.js'
import { fineArtLineType } from './productCatalog/commerce.js'
import { SITE_URL } from './seo.js'

// Candidate markets only. A global destination and actual offers are also mandatory.
export const markets = Object.freeze(Object.fromEntries(['MX','US','CA'].map(country=>[
  country,{country,currency:marketCurrency(country),lang:country==='MX'?'es':'en'},
])))

export function marketFor(code) {
  return Object.hasOwn(markets,code) ? markets[code] : null
}

export function merchantDelivery(item, config, market, usdPerMxn) {
  const {country,currency,lang}=market
  if(!config.globalCountries.includes(country))return null
  try {
    const {options}=resolveCartShipping({
      ...config,globalCountries:[country],items:[item],destination:country,locale:lang,
      charge:{currency,usdPerMxn},
    })
    const best=options.filter(o=>o.currency===currency.toLowerCase() && o.displayName &&
      Number.isSafeInteger(o.amount) && (o.method==='INCLUDED' && o.amount===0 ||
        o.method==='FIXED_RATE' && o.amount>0)).sort((a,b)=>a.amount-b.amount)[0]
    return best ? {country,service:best.displayName,price:(best.amount/100).toFixed(2)+' '+currency} : null
  } catch(error) {
    if(!error.message.startsWith('shipping_'))throw error
    return null
  }
}

export function originalReason(art, series, market, counts) {
  if(art.is_historical_version || art.version_kind==='SUCCESSOR' && !art.version_published_at)return 'HISTORICAL'
  if(art.reserved_order_id || art.committed)return 'RESERVED'
  const reason=feedExclusionReason(art,series)
  if(reason)return reason
  if(isPhysicalEdition(art) && (art.status!=='AVAILABLE' ||
    !['available','limited'].includes(editionAvailability(counts))))return 'EDITION_UNAVAILABLE'
  const checkoutAmount=Number(art.base_price_mxn || art.calculated_price_mxn)
  const displayed=Number(isPhysicalEdition(art) ? checkoutAmount : art.calculated_price_mxn ?? art.base_price_mxn)
  if(!Number.isFinite(displayed) || checkoutAmount!==displayed)return 'CHECKOUT_PRICE_MISMATCH'
  // Originals have an MXN price, not a persisted USD market offer.
  return market.currency==='MXN' ? null : 'NO_PRICE'
}

export function marketFeed({market,artworks,series,images,counts,catalog,shipping,usdPerMxn}) {
  const {country,currency,lang}=market
  const items=[], excluded=catalog.excluded.map(row=>({...row,kind:'print',
    reason:row.reason==='PRINT_MX_UNAVAILABLE'?'MARKET_UNAVAILABLE':row.reason}))
  const ids=new Set()
  const parents=new Map(artworks.map(a=>[a.id,a]))
  // Resolve the public ancestor chain once per work, never by variant or by RPC.
  const missing=new Set()
  for(const id of new Set(catalog.rows.map(row=>row.artworkId))){
    let art=parents.get(id)
    if(!art?.allows_prints || (art.version_kind==='SUCCESSOR' && !art.version_published_at)){
      missing.add(id)
      continue
    }
    const seen=new Set()
    while(art?.is_historical_version && !seen.has(art.id)){
      seen.add(art.id)
      art=parents.get(art.version_parent_id)
    }
    if(!art || art.is_historical_version)missing.add(id)
  }
  const prints=buildPrintFeedData(catalog.rows,missing,market)
  for(const record of prints.excluded)excluded.push({...record,kind:'print'})
  const accept=(item,source,kind,shippingItem)=>{
    const fail=reason=>excluded.push({kind,id:item.id,sku:source.sku || source.artworkSku,title:item.title,reason})
    const url=new URL(item.link)
    if(url.origin!==SITE_URL || !item.title || !item.description || !item.id || item.id.length>50 ||
      !/^\/(artwork|prints)\/[^/]+$/.test(url.pathname) || /%2f|%5c/i.test(url.pathname))return fail('NO_PUBLIC_PAGE')
    if(!/^\d+\.\d{2} [A-Z]{3}$/.test(item.price) || item.price.slice(-3)!==currency)return fail('CURRENCY_MISMATCH')
    if(ids.has(item.id))return fail('DUPLICATE_ID')
    const delivery=merchantDelivery(shippingItem,shipping,market,usdPerMxn)
    if(!delivery)return fail('NO_SHIPPING')
    ids.add(item.id)
    items.push({...item,shipping:delivery})
  }
  for(const art of artworks){
    const reason=originalReason(art,series,market,counts.get(art.id))
    if(reason){
      excluded.push({kind:'original',id:art.id,sku:art.sku,title:art.title,reason})
      continue
    }
    const item=buildFeedItem(art,series,images.get(art.id))
    item.link+='?'+new URLSearchParams({country,lang,merchant:'1',currency})
    item.title=(lang==='es' && art.title || item.title).slice(0,150)
    item.description=(lang==='es' && art.description || item.description).slice(0,5000)
    item.additional_image_links=item.additional_image_links.slice(0,10)
    accept(item,art,'original',{...art,type:'ORIGINAL'})
  }
  const variants=new Map(catalog.rows.map(row=>['print-'+row.id,row]))
  for(const item of prints.items){
    const row=variants.get(item.id)
    accept(item,row,'print',{type:fineArtLineType,allowed_shipping_countries:row.countries,artwork:parents.get(row.artworkId)})
  }
  const reasons={}
  for(const {reason} of excluded)reasons[reason]=(reasons[reason]||0)+1
  return {items,excluded,summary:{country,currency,lang,evaluated:items.length+excluded.length,
    included:items.length,excluded:excluded.length,reasons}}
}

export function merchantProduct(item){
  const [price,priceCurrency]=item.price.split(' ')
  return {
    '@context':'https://schema.org','@type':'Product',sku:item.id,
    name:item.title,image:item.image_link,description:item.description,url:item.link,
    brand:{'@type':'Brand',name:item.brand},
    offers:{'@type':'Offer',url:item.link,price,priceCurrency,
      availability:'https://schema.org/InStock',itemCondition:'https://schema.org/NewCondition'},
  }
}
