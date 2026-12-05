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
  const rows=[]
  const errors=[]
  for(let offset=0;offset<ids.length;offset+=batchSize*batchConcurrency) {
    const batches=[]
    for(let i=offset;i<Math.min(ids.length,offset+batchSize*batchConcurrency);i+=batchSize) {
      batches.push(readBatch(ids.slice(i,i+batchSize),globalCountries))
    }
    for(const result of await Promise.allSettled(batches)) {
      if(result.status==='fulfilled')rows.push(...result.value)
      else errors.push(result.reason)
    }
  }
  return {rows,error:errors[0]}
})
