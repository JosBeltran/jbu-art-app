import {z} from 'zod'
import {ARTWORK_KINDS} from './artworkIdentity'
export const artistArtworkFields=z.object({
  title:z.string().trim().min(1).max(240),title_en:z.string().trim().max(240).default(''),
  artwork_kind:z.enum(ARTWORK_KINDS),year:z.number().int().min(1000).max(9999),
  medium:z.string().trim().max(240).default(''),dimensions:z.string().trim().max(240).default(''),
  description:z.string().trim().max(4000).default(''),base_price_mxn:z.number().finite().min(0).max(999999999),
}).strict()
export function artistDraftPayload(fields,userId,imageUrl) {
  return {...fields,artist_profile_id:userId,primary_image_url:imageUrl,calculated_price_mxn:fields.base_price_mxn,
    status:'DRAFT',ownership_status:'AVAILABLE',availability_status:'AVAILABLE',accepts_offers:false,allows_prints:false,
    physical_edition_type:'UNIQUE',physical_edition_sales_enabled:false}
}