import sharp from 'sharp'
import {requireArtistWorkspace,workspaceError} from '@/lib/artistWorkspace.server'
import {HttpError,serviceClient} from '@/lib/certificates/adminAuth.server'
export async function POST(request) {
  try {
    const {user}=await requireArtistWorkspace(request)
    const data=await request.formData(),file=data.get('file')
    if(!(file instanceof File) || file.size===0 || file.size>15*1024*1024)throw new HttpError(400,'invalid_image')
    const bytes=Buffer.from(await file.arrayBuffer())
    const metadata=await sharp(bytes,{limitInputPixels:40000000}).metadata().catch(()=>null)
    if(!metadata || !['jpeg','png','webp'].includes(metadata.format) || (metadata.pages || 1)>1)throw new HttpError(400,'invalid_image')
    const path=`artist-uploads/${user.id}/${crypto.randomUUID()}.${metadata.format==='jpeg'?'jpg':metadata.format}`
    const db=serviceClient(),{error}=await db.storage.from('artworks').upload(path,bytes,{contentType:'image/'+metadata.format,upsert:false})
    if(error)throw new HttpError(503,'upload_unavailable')
    return Response.json({url:db.storage.from('artworks').getPublicUrl(path).data.publicUrl},{headers:{'Cache-Control':'private, no-store'}})
  }catch(error){return workspaceError(error)}
}