import {loadShippingSettings} from '@/lib/shippingSettings.server'
import {fineArtPublic,loadFineArtVariants} from '@/lib/productCatalog/commerce.server'
import {loadPrintRoomScenes} from '@/lib/productCatalog/roomScene.server'
import {isCommerceId} from '@/lib/productCatalog/commerce'
import {maxWallItems} from '@/lib/productCatalog/wallSpace'
import {resolveMediaUrl} from '@/lib/artworkMedia'


export async function loadSpace(db,data) {
    const {sourceArtworkId,items}=data.composition
    if(!isCommerceId(sourceArtworkId) || !Array.isArray(items) || items.length>maxWallItems ||
      items.some(item=>!isCommerceId(item?.artworkId) || (item.variantId && !isCommerceId(item.variantId))))
      throw new Error('invalid_composition')
    const artworkIds=[...new Set([sourceArtworkId,...items.map(item=>item.artworkId)])]
    const shipping=await loadShippingSettings(db)
    const [variants,artworks]=await Promise.all([
      loadFineArtVariants(db,shipping,{artworkIds,listing:true}),
      db.from('artworks_discoverable').select('id,title,title_en,primary_image_url').in('id',artworkIds),
    ])
    if(artworks.error)throw artworks.error
    const publicVariants=variants.map(fineArtPublic)
    const rooms=await Promise.all(artworks.data.map(artwork=>loadPrintRoomScenes(
      db,artwork.id,publicVariants.filter(row=>row.artworkId===artwork.id),artwork.primary_image_url,
    ).catch(()=>({scenes:[],sources:{}}))))
    return {saved:data,variants:publicVariants,artworks:artworks.data.map(row=>({
      id:row.id,title:row.title,titleEn:row.title_en,image:resolveMediaUrl(row.primary_image_url),
    })),roomScenes:{scenes:rooms.flatMap(room=>room.scenes),sources:Object.assign({},...rooms.map(room=>room.sources))}}
}
