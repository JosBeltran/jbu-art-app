import {createHash} from 'node:crypto'
import {PrintAssetError} from './printAssetLayout.js'

// Domain separation binds the two confirmations to the same reviewed source
// and revision without adding mutable state alongside the queue lease.
export function queuedReviewKey(key,actor,acceptLowDpi){
  return createHash('sha256').update(JSON.stringify(['master-review-v1',key,actor,acceptLowDpi===true])).digest('hex')
}

export function verifyReview(options,key,actor,dpi,errors,allowReview=true){
  const blocking=errors.find(code=>code!=='insufficient_resolution')
  if(blocking)throw new PrintAssetError(blocking,422)
  if(!Number.isFinite(dpi) || dpi<=0)throw new PrintAssetError('invalid_layout',422)
  const low=allowReview && dpi<150
  if(!low && errors.length)throw new PrintAssetError(errors[0],422)
  if(options.confirm!==true)throw new PrintAssetError('preview_changed',409)
  // Previously queued raw keys remain valid only above the minimum.
  if(!low && options.key===key)return {}
  if(low && (options.key===key || options.key===queuedReviewKey(key,actor,false)))
    throw new PrintAssetError('insufficient_resolution',422)
  if(options.key!==queuedReviewKey(key,actor,low))throw new PrintAssetError('preview_changed',409)
  return low ? {lowDpiApproval:{by:actor,sourceDpi:dpi,threshold:150,reviewKey:key}} : {}
}
