import 'server-only'
import {cache} from 'react'
import {pageSize} from './printPage'
import {printArguments,readPrintStage} from './printRead'
import {unstable_cache} from 'next/cache'
import {resolveMediaUrl} from './artworkMedia'
import {serviceClient} from './offersAuth'
import {cachePrintDetail} from './printDetailCache.server'
import {loadShippingSettings} from './shippingSettings.server'
import {checked} from './productCatalog/service'
import {hydrateFineArtVariants} from './productCatalog/commerce.server'

const getPrintCatalogShipping=cachePrintDetail('listing-shipping',()=>loadShippingSettings(serviceClient()))
const batchSize=80
const batchConcurrency=3

const readIds=cachePrintDetail('listed-variant-ids',async()=>{
  const db=serviceClient()
  const ids=[]
  for(let start=0;;start+=1000) {
    const rows=await checked(db.rpc('public_listed_fine_art_variant_ids',{_artworks:null,_variants:null}).range(start,start+999))
    ids.push(...rows.map(row=>row.id))
    if(rows.length<1000)return ids
  }
})

async function compactBatch(ids,globalCountries,includePrices=false,checkPurchase=false){
  const shipping={globalCountries}
  const excluded=[]
  const rows=await hydrateFineArtVariants(serviceClient(),shipping,ids,{
    compact:true,includePrices,purchase:checkPurchase,deferPriceValidity:true,onPartialError:error=>{throw error},
    onExcluded:(row,reason)=>excluded.push({id:row.id,sku:row.sku,title:row.products?.title_es,reason}),
  })
  const byId=new Map(rows.map(row=>[row.id,row]))
  const skipped=new Set(excluded.map(row=>row.id))
  const variants=ids.flatMap(id=>{
    const row=byId.get(id)
    if(!row){
      if(checkPurchase && !skipped.has(id))excluded.push({id,reason:'PRINT_NO_PUBLIC_PAGE'})
      return []
    }
    const {artworkShipping:art,id:variantId,artworkId,artworkSku,artworkTitle,artworkTitleEn,
      productId,productFamily,commercialFamily,title,titleEn,size,attributes,countries,priceBooks,entries,
      presentationBorder,frameProfile,previewGeometry,gallery}=row
    return [{id:variantId,artworkId,artworkSku,artworkTitle,artworkTitleEn,productId,productFamily,commercialFamily,title,titleEn,
      size,attributes,countries,priceBooks,entries,presentationBorder,frameProfile,previewGeometry,
      series:art.series,seriesId:art.series_id,lineage:art.version_parent_id || artworkId,
      historical:art.is_historical_version,
      spaceImage:resolveMediaUrl(art.primary_image_url),gallery:gallery.slice(0,1)}]
  })
  return {variants,excluded}
}
// Revalidate only compact batches containing the edited variant.
const readBatch=(ids,countries,prices,checkPurchase)=>unstable_cache(compactBatch,['listed-variant-batch-v6'],{
  tags:['public-print-detail',...ids.map(id=>'commercial-variant-'+id)],revalidate:86_400,
})(ids,countries,prices,checkPurchase)

// Share only public IDs and facets. The reference determines exclusion and order.
const pendingWalls=new Map()
const wallIndex=unstable_cache(async args=>{
  const key=JSON.stringify(args)
  if(!pendingWalls.has(key)){
    const deadline=Date.now()+15000
    const task=readPrintStage('wall_collection_page',async()=>{
      const {data,error,status}=await serviceClient().rpc('wall_collection_page',args)
        .abortSignal(AbortSignal.timeout(Math.max(1,deadline-Date.now())))
      if(error)throw Object.assign(error,{status})
      if(!Array.isArray(data?.ids) || data.ids.length!==data.total || !data.facets)
        throw new Error('Invalid wall_collection_page response')
      return data
    })
    pendingWalls.set(key,task.finally(()=>pendingWalls.delete(key)))
  }
  return pendingWalls.get(key)
},['wall-collection-index-v2'],{tags:['public-print-detail'],revalidate:300})

export async function readWallPage(filters,reference,country,currency,offset){
  const {globalCountries}=await readPrintStage('wall_shipping',getPrintCatalogShipping)
  const args=printArguments({country,currency,filters},globalCountries,null)
  const index=await wallIndex({...args,_reference:reference ?? null})
  const ids=index.ids.slice(offset,offset+pageSize)
  const {total}=index
  const facets={...index.facets}
  const {variants}=ids.length ? await readPrintStage('wall_hydration',()=>compactBatch(ids,args._countries,true)) : {variants:[]}
  facets.frame=(facets.frame || []).map(frame=>Array.isArray(frame)?JSON.stringify(frame):frame)
  return {variants,facets,nextOffset:ids.length && offset+ids.length<total?offset+ids.length:null}
}

export const readPublicPrintCatalog=cache(async({includePrices=false,checkPurchase=false}={})=>{
  const [ids,{globalCountries}]=await Promise.all([readIds(),getPrintCatalogShipping()])
  // A feed amortizes more rows per request while staying below the 128 tag limit.
  const limit=checkPurchase ? 100 : batchSize
  const batchCount=Math.ceil(ids.length/limit)
  const batches=new Array(batchCount)
  let nextBatch=0

  async function readNextBatch() {
    while (nextBatch<batchCount) {
      const index=nextBatch++
      const start=index*limit
      try {
        batches[index]=await readBatch(ids.slice(start,start+limit),globalCountries,includePrices,checkPurchase)
      } catch (error) {
        batches[index]={error}
      }
    }
  }

  // Keep all slots busy without changing the catalog's order or read limit.
  await Promise.all(Array.from({length:Math.min(batchCount,batchConcurrency)},readNextBatch))
  return {rows:batches.flatMap(batch=>batch.variants || []),
    excluded:batches.flatMap(batch=>batch.excluded || []),
    error:batches.find(batch=>'error' in batch)?.error}
})
