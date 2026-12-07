import {marketVariant} from '../productCatalog/commerce.js'
import {marketCurrency} from '../market.js'
import {selectedCountry} from '../countryAvailability.js'
import {templatePath} from './template.js'

export const shareLanguage=value=>value==='es' || value==='en' ? value : null
export const shareCountry=selectedCountry

export function sharedTemplatePath(id,country,language) {
  const params=new URLSearchParams()
  if(shareCountry(country))params.set('country',country)
  if(shareLanguage(language))params.set('lang',language)
  return templatePath(id)+(params.size ? '?'+params : '')
}

export function templateMarket(composition,variants,requested,preferred) {
  const rows=composition?.items || []
  const index=new Map(variants.map(row=>[row.id,row]))
  const countries=[...new Set(variants.flatMap(row=>row.countries))]
  function quote(country) {
    const currency=marketCurrency(country)
    const prices=rows.map(item=>{
      const row=index.get(item.variantId)
      return row?.artworkId===item.artworkId && marketVariant(row,country,currency)
    })
    return {country,currency,total:prices.length && prices.every(Boolean)
      ? prices.reduce((amount,price)=>amount+price.amountMinor,0) : null}
  }
  const fixed=shareCountry(requested) || shareCountry(composition?.country)
  if(fixed)return quote(fixed)
  return [...new Set([shareCountry(preferred),'MX',...countries].filter(Boolean))]
    .map(quote).find(row=>row.total!==null) || quote(shareCountry(preferred) || countries[0] || 'MX')
}
