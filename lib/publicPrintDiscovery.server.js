import 'server-only'
import { requestMarketCountry } from '@/lib/market.server'
import { loadShippingSettings, withShippingCountries } from '@/lib/shippingSettings.server'
import { supabase } from '@/lib/supabaseClient'
import { serviceClient } from '@/lib/offersAuth'
import {checked} from './productCatalog/service'
import {hydrateFineArtVariants} from './productCatalog/commerce.server'
import {collectionQuery,pageSize} from './printPage'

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

export async function getPublicPrintCollection(params,currency,locale,offset=0) {
  const country=await requestMarketCountry(params.get('country'))
  const key=collectionQuery(params,country,currency,locale)
  const query=JSON.parse(key)
  const db=serviceClient()
  const settings=await checked(db.from('site_settings').select('global_shipping_countries').eq('id',true).single())
  const shipping={globalCountries:settings.global_shipping_countries || []}
  const {items,countries,total,facets}=await checked(db.rpc('print_collection_page',{
    _countries:shipping.globalCountries,_country:country,_currency:query.currency,_filters:query.filters,_offset:offset,
  }))
  const rows=items.length ? await hydrateFineArtVariants(db,shipping,items.map(item=>item.id),{compact:true}) : []
  const byId=new Map(rows.map(row=>[row.id,row]))
  const records=items.flatMap(item=>{
    const row=byId.get(item.id)
    if(!row)return []
    const {frame,framing,frame_color}=customerPrintChoices(row)
    return [{id:row.id,artworkSku:row.artworkSku,artworkTitle:row.artworkTitle,artworkTitleEn:row.artworkTitleEn,
      commercialFamily:row.commercialFamily,editions:['OPEN'],startingPrice:item.amount==null?null:item.amount/100,
      multiplePrices:item.multiple,image:row.gallery[0].url,frame,framing,frameColor:frame_color,
      illustration:row.gallery[0].illustration===true,previewGeometry:row.previewGeometry}]
  })
  return {key,offset,records,countries,total,facets,partial:records.length!==items.length,
    next:items.length && offset+pageSize<total ? offset+pageSize : null}
}
