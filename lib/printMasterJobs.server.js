import { artworkPrintPrimaryMaster } from './artworkPrintPrimaryMaster.server.js'
import { PrintAssetError } from './printAssetLayout.js'

async function checked(query) {
  const {data,error}=await query
  if(error) throw error
  return data
}

export async function masterContext(db,id) {
  const [print,current]=await Promise.all([
    checked(db.from('artwork_prints')
      .select('id,artwork_id,title,size,size_code,paper_type,image_url,orientation,border_unit,border_value,preview_is_prepared')
      .eq('id',id).maybeSingle()),
    checked(db.from('print_asset_generations').select('*').eq('print_id',id).eq('is_current',true).maybeSingle()),
  ])
  if(!print) throw new PrintAssetError('print_not_found',404)
  return {print,current}
}

export function masterState(current,job,now=Date.now()) {
  if(current?.production_file_path) return {state:'done'}
  if(job?.state==='queued' && Date.parse(job.queued_at)+1800000<=now)
    return {state:'failed',error:'master_interrupted'}
  if(job?.state==='queued') return {state:'queued',since:job.queued_at}
  if(job?.state==='running' && Date.parse(job.expires_at)>now) return {state:'running',since:job.started_at}
  if(current?.production_status==='MASTER_GENERATING' && Date.parse(current.master_lease_until)>now)
    return {state:'running'}
  if(job && job.revision_id===(current?.revision_id ?? null) && job.state==='failed')
    return {state:'failed',error:job.error_code}
  if(job?.state==='running' || current?.production_status==='MASTER_GENERATING')
    return {state:'failed',error:'master_interrupted'}
  if(current?.production_status==='MASTER_FAILED') return {state:'failed',error:current.master_error || 'master_failed'}
  return {state:'idle'}
}

export async function readMasterState(db,id,current) {
  if(current?.production_file_path) return {state:'done'}
  const job=await checked(db.from('print_master_jobs')
    .select('state,revision_id,queued_at,started_at,expires_at,error_code').eq('print_id',id).maybeSingle())
  return masterState(current,job)
}

export async function runMasterJob(db,config,only=null,generate=artworkPrintPrimaryMaster) {
  const [job]=await checked(db.rpc('next_print_master_job',{_only:only}))
  if(!job) return false
  const runner=only?'web':'worker'
  const start=Date.now()
  console.info('[print-master] start',runner,job.attempt,job.print_id)
  const update=values=>checked(db.from('print_master_jobs').update(values)
    .eq('print_id',job.print_id).eq('attempt',job.attempt).eq('state','running'))
  let failure=null
  try {
    const {print,current}=await masterContext(db,job.print_id)
    if(!current?.production_file_path) {
      if((current?.revision_id ?? null)!==job.revision_id) throw new PrintAssetError('layout_changed',409)
      await generate(db,print,current,job.requested_by,{
        action:'generate',confirm:true,key:job.preview_key,revisionId:job.revision_id,
      },config)
    }
  } catch(error) {
    // Log identifiers and codes only. Never persist signed URLs or image data.
    failure=error instanceof PrintAssetError ? error.code :
      ['layout_changed','master_busy','print_specs_locked','master_already_exists'].includes(error.message) ? error.message : 'master_failed'
    console.error('[print-master]',job.attempt,job.print_id,failure,error.code || error.name)
  }
  await update({state:failure?'failed':'done',error_code:failure,finished_at:new Date().toISOString()})
  console.info('[print-master] finish',runner,job.attempt,job.print_id,failure || 'done',Date.now()-start,'ms')
  return true
}
