import 'server-only'
import {cache} from 'react'
import {loadShippingSettings} from '@/lib/shippingSettings.server'
import {loadFineArtVariants} from '@/lib/productCatalog/commerce.server'
import {catalogMoney,fineArtLineType} from '@/lib/productCatalog/commerce'
import {resolveCartShipping} from '@/lib/shippingPolicies'
import {serviceClient} from '@/lib/offersAuth'
import {shareLanguage,templateMarket} from './shareMarket'

const readShareCatalog=cache(async ids=>{
  const db=serviceClient()
  const shipping=await loadShippingSettings(db)
  const variants=await loadFineArtVariants(db,shipping,{variantIds:ids.split(','),listing:true})
  return {shipping,variants}
})

export async function shareDetails(composition,requestedCountry,requestedLanguage) {
  const lang=shareLanguage(requestedLanguage) || shareLanguage(composition.language) || 'es'
  const rows=composition.items
  const count=rows.length
  const label=count===1 ? '1 fine art print' : count+' fine art prints'
  const prints=lang==='en' ? label : count+(count===1 ? ' print de arte' : ' prints de arte')
  const {shipping,variants}=await readShareCatalog([...new Set(rows.map(row=>row.variantId))].sort().join(','))
  const market=templateMarket(composition,variants,requestedCountry)
  const country=new Intl.DisplayNames([lang],{type:'region'}).of(market.country)
  const index=new Map(variants.map(row=>[row.id,row]))
  let included=false
  if(market.total!==null) {
    try {
      const items=rows.map(row=>({type:fineArtLineType,artwork:index.get(row.variantId)?.artworkShipping,
        allowed_shipping_countries:[market.country],quantity:1}))
      const resolved=resolveCartShipping({...shipping,items,destination:market.country})
      included=resolved.options.some(option=>option.method==='INCLUDED' && option.amountMxnMinor===0)
    } catch { /* Advertise included shipping only when the current policy confirms it. */ }
  }
  const price=market.total===null ? null : catalogMoney(market.total,market.currency,lang==='en'?'en-US':'es-MX')
  const destination=prints+' · '+country
  const shippingLabel=included ? (lang==='en'?'Shipping included':'Envío incluido') : null
  return {lang,country:market.country,destination,price,shippingLabel,currency:market.currency}
}
