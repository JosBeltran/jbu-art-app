import 'server-only'
import {cache} from 'react'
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

async function compactBatch(ids,globalCountries,includePrices=false){
  const shipping={globalCountries}
  const excluded=[]
  const rows=await hydrateFineArtVariants(serviceClient(),shipping,ids,{
    compact:true,includePrices,deferPriceValidity:true,onPartialError:error=>{throw error},
    onExcluded:(row,reason)=>excluded.push({id:row.id,sku:row.sku,title:row.products?.title_es,reason}),
  })
  const byId=new Map(rows.map(row=>[row.id,row]))
  const variants=ids.flatMap(id=>{
    const row=byId.get(id)
    if(!row)return []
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
const readBatch=cachePrintDetail('listed-variant-batch-v4',compactBatch)

// Cache only the ordered page and facets. Recheck market eligibility on each response.
const wallPageIds=unstable_cache(async (globalCountries,country,currency,filters,offset,reference)=>
  checked(serviceClient().rpc('wall_collection_page',{
    _countries:globalCountries,_country:country,_currency:currency,_filters:filters,_offset:offset,_reference:reference,
  })),['wall-page-ids-v1'],{tags:['public-print-detail'],revalidate:60})

export async function readWallPage(filters,reference,country,currency,offset){
  const {globalCountries}=await getPrintCatalogShipping()
  const page=await wallPageIds(globalCountries,country,currency,filters,offset,reference)
  const {ids,total}=page
  const facets={...page.facets}
  const {variants}=ids.length ? await compactBatch(ids,globalCountries,true) : {variants:[]}
  facets.frame=(facets.frame || []).map(frame=>Array.isArray(frame)?JSON.stringify(frame):frame)
  return {variants,facets,nextOffset:ids.length && offset+ids.length<total?offset+ids.length:null}
}

export const readPublicPrintCatalog=cache(async()=>{
  const [ids,{globalCountries}]=await Promise.all([readIds(),getPrintCatalogShipping()])
  const batchCount=Math.ceil(ids.length/batchSize)
  const batches=new Array(batchCount)
  let nextBatch=0

  async function readNextBatch() {
    while (nextBatch<batchCount) {
      const index=nextBatch++
      const start=index*batchSize
      try {
        batches[index]=await readBatch(ids.slice(start,start+batchSize),globalCountries)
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
