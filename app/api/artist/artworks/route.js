import {z} from 'zod'
import {requireArtistWorkspace,workspaceRead,workspaceError} from '@/lib/artistWorkspace.server'
import {artistArtworkFields,artistDraftPayload} from '@/lib/artistArtwork'
import {HttpError,serviceClient} from '@/lib/certificates/adminAuth.server'
const fields='id,sku,title,title_en,artwork_kind,year,medium,dimensions,description,base_price_mxn,primary_image_url,status,availability_status'
export async function GET(request) {
  try {
    const {user}=await requireArtistWorkspace(request)
    const params=new URL(request.url).searchParams
    const offset=Number(params.get('offset') || 0),id=params.get('id')
    if(!Number.isSafeInteger(offset) || offset<0 || offset>100000)throw new HttpError(400,'invalid_page')
    let query=serviceClient().from('artworks').select(fields).eq('artist_profile_id',user.id)
    if(id){if(!z.string().uuid().safeParse(id).success)throw new HttpError(400,'invalid_id');query=query.eq('id',id)}
    const rows=await workspaceRead(query.order('created_at',{ascending:false}).order('id').range(offset,offset+24))
    return Response.json({rows,nextOffset:!id && rows.length===25 ? offset+25 : null},{headers:{'Cache-Control':'private, no-store'}})
  }catch(error){return workspaceError(error)}
}
export async function POST(request) {
  try {
    const {user,client}=await requireArtistWorkspace(request)
    const body=await request.json().catch(()=>null),parsed=artistArtworkFields.safeParse(body?.fields)
    if(!parsed.success)throw new HttpError(400,'invalid_artwork')
    if(body.id) {
      if(!z.string().uuid().safeParse(body.id).success)throw new HttpError(400,'invalid_id')
      const saved=await workspaceRead(client.from('artworks').update(parsed.data).eq('id',body.id).eq('artist_profile_id',user.id).select(fields).maybeSingle(),'artwork_missing')
      const row=await workspaceRead(client.from('artworks').select(fields).eq('id',saved.id).eq('artist_profile_id',user.id).single(),'artwork_missing')
      return Response.json({row},{headers:{'Cache-Control':'private, no-store'}})
    }
    let image
    try{image=new URL(body.image)}catch{throw new HttpError(400,'image_required')}
    const origin=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin
    if(image.origin!==origin || !image.pathname.startsWith(`/storage/v1/object/public/artworks/artist-uploads/${user.id}/`) || image.search || image.hash)throw new HttpError(400,'invalid_image')
    const payload={...artistDraftPayload(parsed.data,user.id,image.href),sku:'ART-'+crypto.randomUUID().slice(0,16).toUpperCase()}
    const row=await workspaceRead(client.from('artworks').insert(payload).select(fields).single(),'artwork_missing')
    return Response.json({row},{status:201,headers:{'Cache-Control':'private, no-store'}})
  }catch(error){return workspaceError(error)}
}