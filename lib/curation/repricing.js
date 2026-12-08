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
  const byArtwork=new Map()
  for(const row of variants) {
    const price=marketVariant(row,country,currency)
    if(!price || !row.previewGeometry)continue
    const options=byArtwork.get(row.artworkId) || []
    options.push({variant:row,price,configuration:curationConfiguration(row)})
    byArtwork.set(row.artworkId,options)
  }
  const items=rows.map(row=>{
    const available=byArtwork.get(row.artworkId) || []
    const original=row.variant?.id || row.unavailableVariantId
    const configuration=row.savedConfiguration || curationConfiguration(row.variant)
    const matches=item=>item.configuration && Object.keys(configuration).every(key=>configuration[key]===item.configuration[key])
    const exact=available.find(item=>item.variant.id===original && (!configuration || matches(item)))
    const same=configuration && available.filter(matches)
    const equivalent=same && same.find(item=>item.variant.artworkPrintId && item.variant.artworkPrintId===(row.variant?.artworkPrintId || row.savedArtworkPrintId))
    const offer=exact || equivalent || (same?.length===1 ? same[0] : null)
    return {offer,options:available.map(item=>item.variant)}
  })
  return {items,total:items.every(item=>item.offer) ? items.reduce((sum,item)=>sum+item.offer.price.amountMinor,0) : null}
}

export function curationCurrencies(variants,country) {
  const defaultCurrency=marketCurrency(country)
  const available=fineArtCurrencies.filter(currency=>variants.some(row=>marketVariant(row,country,currency)))
  return available.includes(defaultCurrency) || !available.length
    ? [...new Set([defaultCurrency,...available])] : available
}
