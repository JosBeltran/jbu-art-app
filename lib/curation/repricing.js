import {marketVariant,fineArtCurrencies} from '../productCatalog/commerce.js'
import {customerPrintChoices} from '../productCatalog/customerPrintConfiguration.js'
import {selectedCountry} from '../countryAvailability.js'
import {marketCurrency} from '../market.js'

export function curationCountry({preferred,requested,detected,origin,enabled=[]}) {
  return [preferred,requested,detected,origin].find(code=>selectedCountry(code) &&
    (!enabled.length || enabled.includes(code))) || (enabled.includes('MX') ? 'MX' : enabled[0]) || 'MX'
}

export function curationConfiguration(variant) {
  if(!variant?.previewGeometry)return null
  const {paper,frame,orientation,border}=customerPrintChoices(variant)
  const {widthMm,heightMm,fit}=variant.previewGeometry
  if(!paper || !frame || !orientation || border==='')return null
  const standard=new Set(['paper','material','frame','framing','frame_material','frame_color','size','orientation','border','jbu_border'])
  const extras=JSON.stringify((variant.attributes || []).filter(({code})=>!standard.has(code))
    .map(({code,value})=>[code,value]).sort(([a],[b])=>a.localeCompare(b)))
  return {extras,family:variant.productFamily,paper,frame,orientation,border,widthMm:Number(widthMm),heightMm:Number(heightMm),fit:fit || 'contain'}
}

export function quoteCuration(rows,variants,country,currency) {
  return matchCuration(rows,indexMarket(variants,country,currency))
}

export function indexMarket(variants,country,currency) {
  const byArtwork=new Map()
  for(const row of variants) {
    const price=marketVariant(row,country,currency)
    if(!price || !row.previewGeometry)continue
    const options=byArtwork.get(row.artworkId) || []
    options.push({variant:row,price,configuration:curationConfiguration(row)})
    byArtwork.set(row.artworkId,options)
  }
  for(const options of byArtwork.values()) {
    const byId=new Map(options.map(item=>[item.variant.id,item]))
    byArtwork.set(options[0].variant.artworkId,{options:options.map(item=>item.variant),byId,offers:options})
  }
  return byArtwork
}

// A drag replaces the wall row, but none of its commercial inputs.
export function createQuoteSelector(index){
  let previous,quote
  return rows=>{
    if(previous?.length===rows.length && rows.every((row,i)=>{
      const prior=previous[i]
      return prior.artworkId===row.artworkId && prior.variant===row.variant &&
        prior.unavailableVariantId===row.unavailableVariantId && prior.savedConfiguration===row.savedConfiguration &&
        prior.savedArtworkPrintId===row.savedArtworkPrintId
    }))return quote
    quote=matchCuration(rows,index)
    previous=rows
    return quote
  }
}

export function matchCuration(rows,byArtwork) {
  const items=rows.map(row=>{
    const group=byArtwork.get(row.artworkId)
    if(!group)return {offer:null,options:[]}
    const original=row.variant?.id || row.unavailableVariantId
    const configuration=row.savedConfiguration || curationConfiguration(row.variant)
    const matches=item=>item.configuration && Object.keys(configuration).every(key=>configuration[key]===item.configuration[key])
    const exact=group.byId.get(original)
    if(exact && (!configuration || matches(exact)))return {offer:exact,options:group.options}
    const same=configuration && group.offers.filter(matches)
    const equivalent=same && same.find(item=>item.variant.artworkPrintId && item.variant.artworkPrintId===(row.variant?.artworkPrintId || row.savedArtworkPrintId))
    const offer=equivalent || (same?.length===1 ? same[0] : null)
    return {offer,options:group.options}
  })
  return {items,total:items.every(item=>item.offer) ? items.reduce((sum,item)=>sum+item.offer.price.amountMinor,0) : null}
}

export function curationCurrencies(variants,country) {
  const defaultCurrency=marketCurrency(country)
  const available=fineArtCurrencies.filter(currency=>variants.some(row=>marketVariant(row,country,currency)))
  return available.includes(defaultCurrency) || !available.length
    ? [...new Set([defaultCurrency,...available])] : available
}

// Only a freshly selected catalog card can bridge the options request.
// Never substitute a saved configuration or override a completed market read.
export function catalogCardOffer(row,country,currency) {
  const {variant,cardMarket}=row
  if(!variant || !cardMarket || cardMarket.country!==country || cardMarket.currency!==currency ||
    cardMarket.variantId!==variant.id || variant.artworkId!==row.artworkId || row.savedConfiguration ||
    !variant.previewGeometry || !variant.entries || !variant.priceBooks || !variant.countries)return null
  const price=marketVariant(variant,country,currency)
  return price && Number.isSafeInteger(price.amountMinor) && price.amountMinor>0 ? {variant,price} : null
}
