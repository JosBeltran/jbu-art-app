import 'server-only'
import {unstable_cache} from 'next/cache'
import {printArguments,readPrintStage,printWindow} from './printRead'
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

const cacheOptions={tags:['public-print-detail'],revalidate:60}
const readCountries=unstable_cache(()=>readPrintStage('shipping',async()=>{
  const settings=await checked(serviceClient().from('site_settings').select('global_shipping_countries').eq('id',true).single())
  return settings.global_shipping_countries ?? []
}),['print-countries-v1'],cacheOptions)

const pending=new Map()
const readIndex=unstable_cache(async args=>{
  const key=JSON.stringify(args)
  if(!pending.has(key)){
    const deadline=Date.now()+12000
    const task=readPrintStage('print_collection_page',async()=>{
      const {data,error,status}=await serviceClient().rpc('print_collection_page',args)
        .abortSignal(AbortSignal.timeout(Math.max(1,deadline-Date.now())))
      if(error)throw Object.assign(error,{status})
      if(!Array.isArray(data?.items) || data.items.some(item=>!item?.id) ||
        !Array.isArray(data.countries) || !Number.isInteger(data.total) || data.items.length!==data.total || !data.facets)
        throw new Error('Invalid print_collection_page response')
      return data
    })
    pending.set(key,task.finally(()=>pending.delete(key)))
  }
  return pending.get(key)
},['print-collection-index-v2'],{...cacheOptions,revalidate:300})

export async function getPublicPrintCollection(params,currency,locale,offset=0) {
  const country=await requestMarketCountry(params.get('country'))
  const key=collectionQuery(params,country,currency,locale)
  const query=JSON.parse(key)
  const args=printArguments(query,await readCountries(),null)
  const {items,countries,total,facets}=printWindow(await readIndex(args),offset,pageSize)
  const shipping={globalCountries:args._countries}
  const rows=items.length ? await readPrintStage('hydration',()=>hydrateFineArtVariants(
    serviceClient(),shipping,items.map(item=>item.id),{compact:true,onPartialError:error=>{throw error}}
  )) : []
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
