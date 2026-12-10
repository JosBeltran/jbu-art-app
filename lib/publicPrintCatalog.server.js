import 'server-only'
import {cache} from 'react'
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

const readBatch=cachePrintDetail('listed-variant-batch-v1',async (ids,globalCountries)=>{
  const shipping={globalCountries}
  const rows=await hydrateFineArtVariants(serviceClient(),shipping,ids,{
    compact:true,deferPriceValidity:true,onPartialError:error=>{throw error},
  })
  const byId=new Map(rows.map(row=>[row.id,row]))
  return ids.flatMap(id=>{
    const row=byId.get(id)
    if(!row)return []
    const {artworkShipping:art,id:variantId,artworkId,artworkSku,artworkTitle,artworkTitleEn,
      productId,productFamily,title,titleEn,size,attributes,countries,priceBooks,entries,
      presentationBorder,frameProfile,previewGeometry,gallery}=row
    return [{id:variantId,artworkId,artworkSku,artworkTitle,artworkTitleEn,productId,productFamily,title,titleEn,
      size,attributes,countries,priceBooks,entries,presentationBorder,frameProfile,previewGeometry,
      series:art.series,seriesId:art.series_id,lineage:art.version_parent_id || artworkId,
      spaceImage:resolveMediaUrl(art.primary_image_url),gallery:gallery.slice(0,1)}]
  })
})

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
        batches[index]={rows:await readBatch(ids.slice(start,start+batchSize),globalCountries)}
      } catch (error) {
        batches[index]={error}
      }
    }
  }

  // Keep all slots busy without changing the catalog's order or read limit.
  await Promise.all(Array.from({length:Math.min(batchCount,batchConcurrency)},readNextBatch))
  return {rows:batches.flatMap(batch=>batch.rows || []),
    error:batches.find(batch=>'error' in batch)?.error}
})

