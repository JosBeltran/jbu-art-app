import {isCommerceId} from '../productCatalog/commerce.js'
import {maxWallItems} from '../productCatalog/wallSpace.js'

export const templatePath=id=>'/curation/'+encodeURIComponent(id)
export function validComposition(value) {
  return value?.version===1 && isCommerceId(value.sourceArtworkId) &&
    Array.isArray(value.items) && value.items.length>0 && value.items.length<=maxWallItems &&
    value.items.every(item=>isCommerceId(item?.artworkId) && isCommerceId(item.variantId) &&
      item.geometry?.widthMm>0 && item.geometry?.heightMm>0 &&
      (item.center===null || (Array.isArray(item.center) && item.center.length===2 &&
        item.center.every(n=>Number.isFinite(n) && n>=0 && n<=1))))
}
export function editableTemplate(template) {
  // Never let an editor upsert the public template ID or source owner's ID.
  const {name,composition,photo_data}=template
  return {saved:{name,composition:structuredClone(composition),photo_data},isTemplate:true}
}
export function shareLayout(width,height,targetWidth=1200,targetHeight=630) {
  if(!(width>0 && height>0))throw new Error('invalid_scene_size')
  const scale=Math.min(targetWidth/width,targetHeight/height)
  return {width:width*scale,height:height*scale,x:(targetWidth-width*scale)/2,y:(targetHeight-height*scale)/2}
}
