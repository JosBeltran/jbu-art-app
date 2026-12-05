import {z} from 'zod'
import {requireArtistWorkspace,workspaceRead,workspaceError,ownArtwork} from '@/lib/artistWorkspace.server'
import {HttpError,serviceClient} from '@/lib/certificates/adminAuth.server'
export async function GET(request){
  try{
    const {user}=await requireArtistWorkspace(request),id=new URL(request.url).searchParams.get('artwork')
    const db=serviceClient()
    if(!z.string().uuid().safeParse(id).success)throw new HttpError(400,'invalid_id')
    await ownArtwork(db,user.id,id)
    const [sizes,prints]=await Promise.all([
      workspaceRead(db.from('artwork_print_sizes').select('code,width_mm,height_mm').order('width_mm')),
      workspaceRead(db.from('artwork_prints').select('id,size_code,orientation,is_active').eq('artwork_id',id).not('size_code','is',null).order('id')),
    ])
    return Response.json({sizes,prints},{headers:{'Cache-Control':'private, no-store'}})
  }catch(error){return workspaceError(error)}
}
export async function POST(request){
  try{
    const {user}=await requireArtistWorkspace(request)
    const parsed=z.object({artwork:z.string().uuid(),codes:z.array(z.string().min(1).max(80)).min(1).max(20),orientation:z.enum(['portrait','landscape'])}).strict().safeParse(await request.json().catch(()=>null))
    if(!parsed.success)throw new HttpError(400,'invalid_print_sizes')
    const ids=await workspaceRead(serviceClient().rpc('artist_prepare_print_sizes',{_actor:user.id,_artwork:parsed.data.artwork,_codes:parsed.data.codes,_orientation:parsed.data.orientation}))
    return Response.json({ids},{headers:{'Cache-Control':'private, no-store'}})
  }catch(error){return workspaceError(error)}
}