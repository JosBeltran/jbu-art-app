import 'server-only'
import { requestMarketCountry } from '@/lib/market.server'
import { loadShippingSettings, withShippingCountries } from '@/lib/shippingSettings.server'
import { supabase } from '@/lib/supabaseClient'
import { serviceClient } from '@/lib/offersAuth'
import { fineArtCurrencies, marketVariant } from '@/lib/productCatalog/commerce'
import { readPublicPrintCatalog } from '@/lib/publicPrintCatalog.server'
import { customerPrintChoices } from '@/lib/productCatalog/customerPrintConfiguration'

const batchSize = 200

// Use the anonymous client so the lookup honors public RLS even during checkout.
export async function getPublicPrintArtworks(ids) {
  const artworks = []
  for (let start = 0; start < ids.length; start += batchSize) {
    const { data, error } = await supabase.rpc('public_print_artworks', {
      _ids: ids.slice(start, start + batchSize),
    })
    if (error) throw error
    artworks.push(...(data || []))
  }
  if (!artworks.length) return artworks
  const config = await loadShippingSettings(serviceClient())
  for (let start=0;start<artworks.length;start+=batchSize) {
    const result=await supabase.from('artworks').select('id,series,allowed_shipping_countries,shipping_policy_ids').in('id',artworks.slice(start,start+batchSize).map(a=>a.id))
    if(result.error)throw result.error
    const parents=new Map((result.data||[]).map(a=>[a.id,a]))
    for(let i=start;i<Math.min(start+batchSize,artworks.length);i++) artworks[i]=withShippingCountries({...artworks[i],...parents.get(artworks[i].id)},config)
  }
  return artworks
}

export async function getPublicPrintCollection(requestedCountry = null) {
  const country = await requestMarketCountry(requestedCountry)
  try {
    const {rows, error:partialError}=await readPublicPrintCatalog()
    const independent=rows.flatMap(row=>{
      const markets=country ? [country] : row.countries
      const prices=Object.fromEntries(markets.flatMap(destination=>{
        const amounts=Object.fromEntries(fineArtCurrencies.flatMap(currency=>{
          const quote=marketVariant(row,destination,currency)
          return quote ? [[currency,quote.amountMinor]] : []
        }))
        return Object.keys(amounts).length ? [[destination,amounts]] : []
      }))
      if(!Object.keys(prices).length)return []
      const {id,artworkSku,artworkTitle,artworkTitleEn,title,titleEn,size,series,gallery}=row
      const { frame, framing, frame_color: frameColor, border, paper } = customerPrintChoices(row)
      return [{id,artworkSku,artworkTitle,artworkTitleEn,title,titleEn,size,series,prices,
        commercialFamily:row.commercialFamily,edition:'OPEN',border,paper,image:gallery[0].url,commercial:true,frame,framing,illustration:gallery[0].illustration === true,previewGeometry:row.previewGeometry,frameColor:frameColor.toLowerCase().replace(/[-_]+/g,' ')}]
    })
    if (partialError && !independent.length) throw partialError
    if (partialError) console.error('[prints] Some collection options could not load:',partialError.code || partialError.message)
    const countries=[...new Set(rows.flatMap(row=>row.countries))].sort()
    return {options:independent,countries,partial:Boolean(partialError)}
  } catch (error) {
    console.error('[prints] Public print discovery failed:', error?.code || error?.message)
    return { options: [], countries: [], loadFailed:true }
  }
}
