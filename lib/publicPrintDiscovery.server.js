import 'server-only'
import {marketVariant} from './productCatalog/commerce'
import {unstable_cache} from 'next/cache'
import {printArguments,readPrintStage,printWindow} from './printRead.js'
import { requestMarketCountry } from '@/lib/market.server'
import { withShippingCountries } from '@/lib/shippingSettings.server'
import { validateShippingCountries } from './shippingCountries.js'
import { supabase } from '@/lib/supabaseClient'
import { serviceClient } from '@/lib/offersAuth'
import { checked } from './productCatalog/service'
import { hydrateFineArtVariants } from './productCatalog/commerce.server'
import { customerPrintChoices } from '@/lib/productCatalog/customerPrintConfiguration'
import { collectionParams, pageSize } from './printPage.js'

const batchSize = 200
const concurrency = 3

// Preserve batch order and limit both active queries and queued promises.
async function readBatches(ids, read) {
  const rows = []
  for (let start = 0; start < ids.length; start += batchSize * concurrency) {
    const batch = []
    for (let i = start; i < ids.length && batch.length < concurrency; i += batchSize) {
      batch.push(read(ids.slice(i, i + batchSize)))
    }
    for (const result of await Promise.all(batch)) rows.push(...(result || []))
  }
  return rows
}

async function readCountries(db) {
  const settings = await checked(db.from('site_settings')
    .select('global_shipping_countries').eq('id', true).single())
  return {globalCountries: validateShippingCountries(settings.global_shipping_countries) || []}
}

// Both artwork reads must use the anonymous client, including during checkout.
export async function getPublicPrintArtworks(ids) {
  if (!ids.length) return []
  const artworks = await readBatches(ids, _ids => checked(supabase.rpc('public_print_artworks', {_ids})))
  if (!artworks.length) return []

  const visibleIds = [...new Set(artworks.map(row => row.id))]
  const [config, metadata] = await Promise.all([
    readCountries(serviceClient()),
    readBatches(visibleIds, batch => checked(supabase.from('artworks')
      .select('id,series,allowed_shipping_countries,shipping_policy_ids').in('id', batch))),
  ])
  const parents = new Map(metadata.map(row => [row.id, row]))
  return artworks.map(row => withShippingCountries({...row, ...parents.get(row.id)}, config))
}

let pendingCountries
const cachedCountries=unstable_cache(()=>{
  pendingCountries ??= readPrintStage('shipping',()=>readCountries(serviceClient()))
    .finally(()=>{pendingCountries=undefined})
  return pendingCountries
},
  ['print-countries-v2'],{tags:['public-print-detail'],revalidate:300})

const pending=new Map()
const readIndex=unstable_cache(async args=>{
  const key=JSON.stringify(args)
  if(!pending.has(key)){
    const deadline=Date.now()+16000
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
},['print-collection-index-v5'],{tags:['public-print-detail'],revalidate:1800})

// Only coalesce public listing reads. Never retain prices after a request settles.
const inFlight = new Map()

export async function getPublicPrintCollection(params, currency, locale, offset = 0) {
  const db = serviceClient()
  const [country, shipping] = await Promise.all([
    requestMarketCountry(params.get('country')),
    cachedCountries(),
  ])
  const query = collectionParams(params, country, currency, locale)
  const key = JSON.stringify(query)
  const requestId = JSON.stringify([key, offset, shipping.globalCountries])
  if (inFlight.has(requestId)) return inFlight.get(requestId)
  const pending = readCollectionPage(db, shipping, query, key, offset)
    .finally(() => inFlight.delete(requestId))
  inFlight.set(requestId, pending)
  return pending
}

async function readCollectionPage(db, shipping, query, key, offset) {
  const args=printArguments(query,shipping.globalCountries,null)
  const {items,countries,total,facets}=printWindow(await readIndex(args),offset,pageSize)
  const ids=items.map(item=>item.id)
  const rows=ids.length ? await readPrintStage('hydration',()=>hydrateFineArtVariants(
    db,shipping,ids,{compact:true,onPartialError:error=>{throw error}}
  )) : []
  const byId = new Map(rows.map(row => [row.id, row]))
  const records = []
  for (const item of items) {
    const row = byId.get(item.id)
    const image = row?.gallery?.[0]
    if (!image?.url) continue
    const {frame, framing, frame_color: frameColor} = customerPrintChoices(row)
    records.push({
      id: row.id, artworkSku: row.artworkSku, artworkTitle: row.artworkTitle,
      artworkTitleEn: row.artworkTitleEn, commercialFamily: row.commercialFamily,
      editions: ['OPEN'], startingPrice: item.amount == null ? null : item.amount / 100,
      multiplePrices: item.multiple, image: image.url, frame, framing, frameColor,
      illustration: image.illustration === true, previewGeometry: row.previewGeometry,
    })
  }
  return {
    key, offset, records, countries, total, facets, partial: records.length !== items.length,
    next: items.length && offset + pageSize < total ? offset + pageSize : null,
  }
}



// Restrict the cached catalog representatives before loading assets and prices.
export async function evolutionOffers(ids,country,currency) {
  if (!ids.length) return {}
  const shipping=await cachedCountries()
  if (!shipping.globalCountries.includes(country)) return {}
  const db=serviceClient()
  const {items}=await readIndex(printArguments({country,currency,filters:{edition:'OPEN'}},shipping.globalCountries,null))
  // The card id represents a presentation. The minimum may belong to a different variant.
  const minimum=new Map(items.filter(item=>item.amount>0).map(item=>[item.id,item.amount]))
  const candidates=[...minimum.keys()]
  const matches=await readBatches(candidates,batch=>checked(db.from('product_variants')
    .select('id,products!inner(artwork_products!inner(artwork_id,is_primary))')
    .in('id',batch).eq('products.artwork_products.is_primary',true)
    .in('products.artwork_products.artwork_id',ids)))
  const rows=await readBatches(matches.map(row=>row.id),batch=>hydrateFineArtVariants(
    db,shipping,batch,{compact:true,includePrices:true}))
  const result={}
  for(const row of rows){
    const price=marketVariant(row,country,currency)
    if(!ids.includes(row.artworkId) || !price?.amountMinor || !row.gallery?.[0]?.url) continue
    const {paper,material}=customerPrintChoices(row)
    result[row.artworkId]={amount:Math.min(minimum.get(row.id),price.amountMinor),
      presentation:row.commercialFamily,material:paper || material || null}
  }
  return result
}
