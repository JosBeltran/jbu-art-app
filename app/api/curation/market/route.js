import {getPrintCommercial} from '@/lib/publicPrintDetail.server'
import {serviceClient} from '@/lib/offersAuth'
import {loadShippingSettings} from '@/lib/shippingSettings.server'
import {fineArtPublic,loadFineArtVariants} from '@/lib/productCatalog/commerce.server'
import {isCommerceId} from '@/lib/productCatalog/commerce'
import {maxWallItems} from '@/lib/productCatalog/wallSpace'

export async function GET(request) {
  const ids=new URL(request.url).searchParams.get('artworks')?.split(',') || []
  if(!ids.length || ids.length>maxWallItems || ids.some(id=>!isCommerceId(id)))
    return Response.json({error:'invalid_artworks'},{status:400})
  try {
    if(ids.length===1){
      const {variants,partial}=await getPrintCommercial(ids[0])
      if(partial)throw new Error('partial_market')
      // Room scenes load independently. Only the primary gallery image is used here.
      const rows=variants.map(row=>({...row,description:undefined,descriptionEn:undefined,
        gallery:row.gallery.filter(image=>image.primary).slice(0,1),
        previewGeometry:row.previewGeometry && {...row.previewGeometry,scenes:undefined}}))
      return Response.json({variants:rows},{headers:{'Cache-Control':'no-store'}})
    }
    const db=serviceClient()
    const shipping=await loadShippingSettings(db)
    const variants=await loadFineArtVariants(db,shipping,{artworkIds:[...new Set(ids)],listing:true})
    return Response.json({variants:variants.map(fineArtPublic)},{headers:{'Cache-Control':'no-store'}})
  } catch {
    return Response.json({error:'market_unavailable'},{status:503,headers:{'Cache-Control':'no-store'}})
  }
}
