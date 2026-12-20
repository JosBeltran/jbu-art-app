import {loadShippingSettings} from '@/lib/shippingSettings.server'
import {fineArtPublic,loadFineArtVariants} from '@/lib/productCatalog/commerce.server'
import {loadPrintRoomScenes} from '@/lib/productCatalog/roomScene.server'
import {isCommerceId} from '@/lib/productCatalog/commerce'
import {maxWallItems} from '@/lib/productCatalog/wallSpace'
import {resolveMediaUrl} from '@/lib/artworkMedia'


export async function loadSpace(db,data,{allowPartial=false}={}) {
    const {sourceArtworkId,items}=data.composition
    if(!isCommerceId(sourceArtworkId) || !Array.isArray(items) || items.length>maxWallItems ||
      items.some(item=>!isCommerceId(item?.artworkId) || (item.variantId && !isCommerceId(item.variantId))))
      throw new Error('invalid_composition')
    const artworkIds=[...new Set([sourceArtworkId,...items.map(item=>item.artworkId)])]
    let partial=false
    function recover(error) {
      if(!allowPartial)throw error
      partial=true
      console.warn('[saved curated space catalog]',error?.code || error?.message)
      return []
    }
    const [variants,artworks]=await Promise.all([
      loadShippingSettings(db).then(async shipping=>{
        const variantIds=[...new Set(items.filter(item=>item.onDemand && item.variantId).map(item=>item.variantId))]
        const opts=allowPartial ? {onPartialError:recover} : {}
        const [listed,selected]=await Promise.all([
          loadFineArtVariants(db,shipping,{artworkIds,listing:true,...opts}),
          variantIds.length ? loadFineArtVariants(db,shipping,{artworkIds,variantIds,...opts}) : [],
        ])
        return [...new Map([...listed,...selected].map(row=>[row.id,row])).values()]
      }).catch(recover),
      Promise.resolve(db.from('artworks_discoverable').select('id,title,title_en,primary_image_url').in('id',artworkIds))
        .then(({data,error})=>error ? recover(error) : data).catch(recover),
    ])
    const publicVariants=variants.map(fineArtPublic)
    const rooms=await Promise.all(artworks.map(artwork=>loadPrintRoomScenes(
      db,artwork.id,publicVariants.filter(row=>row.artworkId===artwork.id),artwork.primary_image_url,
    ).catch(()=>({scenes:[],sources:{}}))))
    return {saved:data,partial,variants:publicVariants,artworks:artworks.map(row=>({
      id:row.id,title:row.title,titleEn:row.title_en,image:resolveMediaUrl(row.primary_image_url),
    })),roomScenes:{scenes:rooms.flatMap(room=>room.scenes),sources:Object.assign({},...rooms.map(room=>room.sources))}}
}
