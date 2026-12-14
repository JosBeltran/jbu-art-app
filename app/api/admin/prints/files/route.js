import {queuedReviewKey} from '@/lib/masterApproval.server'
import {after} from 'next/server'
import {masterContext,readMasterState,runMasterJob} from '@/lib/printMasterJobs.server'
import { invalidatePrintDetail } from '@/lib/printDetailCache.server'
import {requireCertificateAdmin,serviceClient,HttpError} from '@/lib/certificates/adminAuth.server'
import {isPrintId} from '@/lib/printManager'
import {PRINT_MASTER_BUCKET} from '@/lib/printAssetPresets'
import {printUploadPolicy} from '@/lib/printUploadPolicy.server'
import {PrintAssetError} from '@/lib/printAssetLayout'
import {artworkPrintPrimaryMaster} from '@/lib/artworkPrintPrimaryMaster.server'
import {loadPreparedFiles} from '@/lib/preparedPrintFiles.server'
import {removeFiles,printStagingPath} from '@/lib/printAssetGeneration.server'

export const runtime='nodejs'
export const maxDuration=120
async function execute(request,action) {
  try {
    const {user}=await requireCertificateAdmin(request)
    return Response.json(await action(serviceClient(),user.id),{headers:{'Cache-Control':'no-store'}})
  } catch(error) {
    if(error instanceof HttpError || error instanceof PrintAssetError)
      return Response.json({error:error.code},{status:error.status,headers:{'Cache-Control':'no-store'}})
    if(['layout_changed','print_specs_locked','master_already_exists','master_busy','print_identity_locked'].includes(error?.message))
      return Response.json({error:error.message},{status:409,headers:{'Cache-Control':'no-store'}})
    console.error('[prepared print files]',error?.code || error?.name)
    return Response.json({error:'storage_failed'},{status:503,headers:{'Cache-Control':'no-store'}})
  }
}
async function context(db,id) {
  if(!isPrintId(id))throw new HttpError(400,'invalid_print')
  return masterContext(db,id)
}
export function GET(request) {
  return execute(request,async db=>{
    const {print,current}=await context(db,new URL(request.url).searchParams.get('id'))
    if(new URL(request.url).searchParams.has('download')) {
      if(!current?.production_file_path)throw new HttpError(404,'master_not_found')
      const extension={jpeg:'jpg',png:'png',webp:'webp',tiff:'tif'}[current.layout?.fileFormat] || 'jpg'
      const {data,error}=await db.storage.from(PRINT_MASTER_BUCKET).createSignedUrl(current.production_file_path,300,{download:'JBU-'+print.size_code+'-master.'+extension})
      if(error || !data?.signedUrl)throw new HttpError(503,'storage_failed')
      return {url:data.signedUrl}
    }
    const job=await readMasterState(db,print.id,current)
    const status={job,externalWorker:process.env.PRINT_MASTER_EXTERNAL_WORKER==='true',revisionId:current?.revision_id || null,hasMaster:Boolean(current?.production_file_path),
      masterApproved:Boolean(current?.master_approved_at)}
    if(new URL(request.url).searchParams.has('status')) return status
    return {...status,print,hasPreview:Boolean(print.image_url),uploadPolicy:await printUploadPolicy(db)}
  })
}
export function POST(request) {
  return execute(request,async(db,admin)=>{
    const input=await request.json().catch(()=>null)
    const approving=input?.action==='approve_master'
    const fromPrimary = ['inspect_primary','generate'].includes(input?.action)
    if(!input || (!fromPrimary && !approving && (!['inspect','save'].includes(input.action) ||
      (!input.previewUploadId && !input.masterUploadId) ||
      [input.previewUploadId,input.masterUploadId].some(id=>id!=null && !isPrintId(id)))))
      throw new HttpError(400,'invalid_upload')
    const {print,current}=await context(db,input.printId)
    if(approving) {
      if(input.confirm!==true || !isPrintId(input.revisionId))throw new HttpError(400,'approval_required')
      if(current?.revision_id!==input.revisionId)throw new HttpError(409,'layout_changed')
      if(current.production_status!=='MASTER_READY' || !current.production_file_path)
        throw new HttpError(409,'master_not_found')
      if(current.master_approved_at)return {saved:true}
      const file=await db.storage.from(PRINT_MASTER_BUCKET).info(current.production_file_path)
      if(file.error || !file.data)throw new HttpError(409,'master_not_found')
      const result=await db.from('print_asset_generations').update({master_approved_at:new Date().toISOString()})
        .eq('revision_id',current.revision_id).eq('print_id',print.id).eq('is_current',true)
        .eq('production_status','MASTER_READY').eq('production_file_path',current.production_file_path)
        .select('revision_id').maybeSingle()
      if(result.error)throw result.error
      if(!result.data)throw new HttpError(409,'layout_changed')
      invalidatePrintDetail()
      return {saved:true}
    }
    if(current?.production_file_path) {
      if(input.action==='save' && current.master_source_ref?.uploadId===input.masterUploadId)return {saved:true}
      throw new HttpError(409,'master_already_exists')
    }
    if((current?.revision_id || null)!==(input.revisionId || null))throw new HttpError(409,'layout_changed')
    const config={supabaseUrl:process.env.NEXT_PUBLIC_SUPABASE_URL,siteUrl:process.env.NEXT_PUBLIC_SITE_URL}
    if(fromPrimary) {
      if(input.action==='inspect_primary') return artworkPrintPrimaryMaster(db,print,current,admin,input,config)
      if(input.confirm!==true || typeof input.key!=='string' || !/^[a-f0-9]{64}$/.test(input.key))
        throw new HttpError(409,'preview_changed')
      const {data:state,error}=await db.rpc('enqueue_print_master',{
        _print:print.id,_actor:admin,_revision:current?.revision_id || null,_key:queuedReviewKey(input.key,admin,input.acceptLowDpi),
      })
      if(error) throw error
      if(state==='queued' && process.env.PRINT_MASTER_EXTERNAL_WORKER!=='true') {
        after(async()=>{
          try {
            if(await runMasterJob(db,config,print.id)) invalidatePrintDetail()
          } catch(err) {console.error('[print-master] Queue unavailable',err.code || err.name)}
        })
      }
      return {job:{state}}
    }
    if(input.action==='save' && ['queued','running'].includes((await readMasterState(db,print.id,current)).state))
      throw new HttpError(409,'master_busy')
    const plan=await loadPreparedFiles(db,print,current,admin,input,config)
    if(input.action==='inspect')return {key:plan.key,image:'data:image/webp;base64,'+plan.inspectPreview.toString('base64'),
      width:plan.masterMeta?.width || plan.previewMeta.width,height:plan.masterMeta?.height || plan.previewMeta.height,
      orientation:plan.orientation,dpi:plan.dpi,marginsMm:plan.layout.marginsMm,hasMaster:Boolean(input.masterUploadId)}
    if(input.confirm!==true || plan.key!==input.key)throw new HttpError(409,'preview_changed')
    const requestId=input.previewUploadId || input.masterUploadId
    const previewPath='print-previews/'+print.artwork_id+'/prepared/'+print.id+'/'+requestId+'/preview.webp'
    const masterPath=input.masterUploadId ? 'attached/'+print.artwork_id+'/'+print.id+'/'+input.masterUploadId+'/master' : null
    const masters=db.storage.from(PRINT_MASTER_BUCKET),previews=db.storage.from('artworks')
    let commitSent=false
    try {
      if(masterPath) {
        const copied=await masters.copy(printStagingPath(print.artwork_id,admin,input.masterUploadId),masterPath)
        if(copied.error && !['Duplicate','KeyAlreadyExists','ResourceAlreadyExists'].includes(copied.error.code) && Number(copied.error.statusCode)!==409)
          throw new HttpError(503,'storage_master_copy_failed')
      }
      const uploaded=await previews.upload(previewPath,plan.publicPreview,{contentType:'image/webp',upsert:false,cacheControl:'31536000'})
      if(uploaded.error && !['Duplicate','KeyAlreadyExists','ResourceAlreadyExists'].includes(uploaded.error.code) && Number(uploaded.error.statusCode)!==409)
        throw new HttpError(503,'storage_preview_failed')
      const previewUrl=previews.getPublicUrl(previewPath).data.publicUrl
      commitSent=true
      const result=await db.rpc('commit_prepared_print_files',{_print:print.id,_expected:current?.revision_id || null,
        _request:requestId,_by:admin,_preview:previewUrl,_master:masterPath,_layout:plan.layout,
        _source:{kind:'prepared_files',previewSha:plan.previewSha,sha256:plan.masterSha || plan.previewSha,
          uploadId:input.masterUploadId || null,effectiveDpi:plan.dpi},
        _new_preview:Boolean(input.previewUploadId),_preview_width:plan.previewMeta?.width || plan.masterMeta.width,
        _preview_height:plan.previewMeta?.height || plan.masterMeta.height})
      if(result.error) {
        commitSent=!/^[0-9A-Z]{5}$/.test(result.error.code || '')
        throw result.error
      }
      if(!result.data?.revisionId)throw new HttpError(503,'storage_failed')
      invalidatePrintDetail()
      for(const id of [input.previewUploadId,input.masterUploadId].filter(Boolean))
        await removeFiles(masters,[printStagingPath(print.artwork_id,admin,id)])
      if(result.data.preview!==previewUrl)await removeFiles(previews,[previewPath])
      return {saved:true,printId:print.id,revisionId:result.data.revisionId}
    } finally {
      if(!commitSent) {
        await removeFiles(previews,[previewPath])
        if(masterPath)await removeFiles(masters,[masterPath])
      }
    }
  })
}
