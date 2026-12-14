import {PRINT_ASSET_SIZES} from './printAssetPresets.js'

export function canPreparePreview(print,artwork){
  return Boolean(print?.is_active && artwork && artwork.status!=='ARCHIVED' && print.artwork_id===artwork.id &&
    print.edition_type==='OPEN' && print.preview_is_prepared===false && !print.production &&
    print.image_url && print.image_url===artwork.primary_image_url &&
    !print.print_gallery_image_id && !print.print_provenance_image_id &&
    print.border_unit==='percent' && print.border_value>0 && print.border_value<50 &&
    PRINT_ASSET_SIZES[print.size_code]?.orientations?.includes(print.orientation))
}
