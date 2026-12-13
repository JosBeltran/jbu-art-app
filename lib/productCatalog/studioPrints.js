import {artworkPrintFormatMatches} from '../artworkPrintSizes.js'
import {printBorderMm,printBorderLabel} from '../printPresentation.js'

// Activation controls which specifications the artist wants to offer. A master is only needed for production.
// Never use these helpers in storefront eligibility or checkout.
export function compatibleStudioPrints(variant, rows, fallbackOrientation=null) {
  if(variant.exclusion)return []
  return rows.filter(row=>{
    if (row.is_active !== true) return false
    const orientation=row.orientation || (!row.image_url && !row.print_gallery_image_id && !row.print_provenance_image_id ? fallbackOrientation : null)
    return row.size_code && orientation && artworkPrintFormatMatches(variant,row,orientation)
  })
}
export function expandStudioPrintPresentations(variants,prints,fallbackOrientation=null) {
  return (Array.isArray(variants)?variants:[variants]).flatMap(variant=>compatibleStudioPrints(variant,prints,fallbackOrientation).map(print=>({
    ...variant,artworkPrintId:print.id,presentationPreview:print.preview_url || print.image_url || null,
    previewIsPrepared:print.preview_is_prepared===true,presentationBorderMm:printBorderMm(print),
    presentationOrientation:print.orientation || fallbackOrientation,
    attributes:{...variant.attributes,jbu_border:printBorderLabel(print)},
  })))
}

export async function searchStudioArtworks(db,query) {
  const term=query.replace(/[%_\\]/g,'').trim()
  if(!term)return []
  const results=await Promise.all(['title','title_en','sku'].map(async column=>{
    const {data,error}=await db.from('artworks').select('id,title,title_en,sku,primary_image_url')
      .ilike(column,'%'+term+'%').order('title').limit(25)
    if(error)throw error
    return data
  }))
  return [...new Map(results.flat().map(row=>[row.id,row])).values()].slice(0,25)
}
