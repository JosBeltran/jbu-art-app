import {PRINT_SIZE_CATALOG} from './artworkPrintSizes.js'
import {printBorderMm} from './printPresentation.js'
import {PRINT_ASSET_SIZES} from './printAssetPresets.js'

export function canPreparePreview(print,artwork){
  return Boolean(print?.is_active && artwork && artwork.status!=='ARCHIVED' && print.artwork_id===artwork.id &&
    print.edition_type==='OPEN' && print.preview_is_prepared===false && !print.production &&
    print.image_url && print.image_url===artwork.primary_image_url &&
    !print.print_gallery_image_id && !print.print_provenance_image_id &&
    print.border_unit==='percent' && print.border_value>0 && print.border_value<50 &&
    PRINT_ASSET_SIZES[print.size_code]?.orientations?.includes(print.orientation))
}

// The list already has this flag. Validate print geometry only on explicit review.
export function hasPendingPrimaryPreview(print,artwork){
  return Boolean(print?.primary_preview_pending && artwork?.primary_image_url &&
    artwork.status!=='ARCHIVED' && print.artwork_id===artwork.id &&
    !print.print_gallery_image_id && !print.print_provenance_image_id)
}

export function canRefreshPreview(print,artwork){
  if(!print || !artwork?.primary_image_url || artwork.status==='ARCHIVED' ||
    print.artwork_id!==artwork.id || print.print_gallery_image_id || print.print_provenance_image_id)return false
  const preset=Object.hasOwn(PRINT_SIZE_CATALOG,print.size_code) && PRINT_SIZE_CATALOG[print.size_code]
  if(!preset || !['portrait','landscape','square'].includes(print.orientation))return false
  if((preset.mm[0]===preset.mm[1])!==(print.orientation==='square'))return false
  try {printBorderMm(print,print.size_code);return true}catch{return false}
}
