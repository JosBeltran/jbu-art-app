import 'server-only'
import { supabase } from './supabaseClient.js'
import { serviceClient } from './offersAuth'
import { loadShippingSettings } from './shippingSettings.server'
import { getUsdPerMxn } from './fxRate.server'
import { readPublicPrintCatalog } from './publicPrintCatalog.server.js'
import { FEED_ARTWORK_FIELDS, buildMerchantFeed } from './googleMerchant.js'
import { marketFeed, marketFor } from './merchantMarkets.js'
import { isPhysicalEdition } from './physicalEdition.js'

async function checked(query) {
  const {data,error}=await query
  if(error || !data)throw error || new Error('merchant_missing_data')
  return data
}

async function pages(query) {
  const rows=[]
  for(let start=0;;start+=500){
    const page=await checked(query().range(start,start+499))
    rows.push(...page)
    if(page.length<500)return rows
  }
}

async function loadInputs(){
  const db=serviceClient()
  const [visible,series,shipping,catalog]=await Promise.all([
    pages(()=>supabase.from('artworks_discoverable').select('id').order('id')),
    pages(()=>supabase.from('series').select('id,title,editorial_status,auto_launch,launch_date').order('id')),
    loadShippingSettings(db),
    readPublicPrintCatalog({includePrices:true,checkPurchase:true}),
  ])
  if(catalog.error)throw catalog.error
  const artworks=[],images=new Map(),counts=new Map()
  const fields=FEED_ARTWORK_FIELDS+',allowed_shipping_countries,shipping_policy_ids,physical_edition_type,physical_edition_size,allows_prints,version_parent_id,is_historical_version,version_kind,version_published_at,reserved_order_id'
  for(let offset=0;offset<visible.length;offset+=100){
    const ids=visible.slice(offset,offset+100).map(row=>row.id)
    const batch=await checked(db.from('artworks').select(fields).in('id',ids).order('id'))
    if(batch.length!==ids.length)throw new Error('merchant_incomplete_works')
    const originals=batch.filter(a=>!a.is_historical_version)
    const editions=originals.filter(isPhysicalEdition).map(a=>a.id)
    const keys=originals.map(a=>a.id)
    const [auctions,offers,stock,media]=await Promise.all([
      keys.length ? checked(db.from('auctions').select('artwork_id').in('artwork_id',keys)
        .or('status.in.(UPCOMING,LIVE),and(status.eq.SOLD,payment_status.eq.PENDING)')) : [],
      keys.length ? checked(db.from('artwork_offers').select('artwork_id').in('artwork_id',keys)
        .eq('status','ACCEPTED').eq('payment_status','PENDING').gt('payment_due_at',new Date().toISOString())) : [],
      editions.length ? checked(db.rpc('physical_edition_counts_batch',{_ids:editions})) : [],
      originals.length ? pages(()=>supabase.from('artwork_images')
        .select('artwork_id,image_url,media_type,display_order').in('artwork_id',originals.map(a=>a.id))
        .not('is_print_image','is',true).order('id')) : [],
    ])
    const blocked=new Set([...auctions,...offers].map(row=>row.artwork_id))
    artworks.push(...batch.map(art=>({...art,committed:blocked.has(art.id)})))
    for(const record of stock)counts.set(record.artwork_id,record)
    for(const image of media){
      if(!images.has(image.artwork_id))images.set(image.artwork_id,[])
      images.get(image.artwork_id).push(image)
    }
  }
  return {artworks,images,series,counts,shipping,catalog}
}

// Coalesce concurrent refreshes across markets. Only the public response is cached.
let pending
export async function getMerchantFeedData(code='MX'){
  const market=marketFor(code)
  if(!market)throw new Error('merchant_unknown_market')
  const start=Date.now()
  pending ??=loadInputs().finally(()=>{pending=undefined})
  const [inputs,fx]=await Promise.all([pending,market.currency==='USD' ? getUsdPerMxn() : null])
  if(market.currency==='USD' && !fx?.usdPerMxn)throw new Error('merchant_checkout_currency_unavailable')
  const result=marketFeed({...inputs,market,usdPerMxn:fx?.usdPerMxn})
  result.summary.durationMs=Date.now()-start
  console.info('[merchant]',result.summary)
  return result
}

export async function merchantResponse(code){
  const errors={'Cache-Control':'no-store'}
  if(!marketFor(code))return new Response(null,{status:404,headers:errors})
  try {
    const {items,summary}=await getMerchantFeedData(code)
    if(!items.length)return Response.json(summary,{status:422,headers:errors})
    return new Response(buildMerchantFeed(items),{headers:{
      'Content-Type':'application/xml; charset=utf-8',
      'Cache-Control':'public, max-age=0, s-maxage=300',
      'X-Merchant-Summary':JSON.stringify(summary),
    }})
  }catch(error){
    console.error('[merchant]',code,error.code || error.message)
    return new Response(null,{status:503,headers:{...errors,'Retry-After':'120'}})
  }
}
