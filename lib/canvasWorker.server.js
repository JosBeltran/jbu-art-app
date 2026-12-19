import sharp from 'sharp'

function invalid(code){throw Object.assign(new Error(code),{canvasError:code})}
async function read(query){
  const {data,error}=await query
  if(error)throw error
  return data
}

export async function wrapFront(bytes,layout,plan){
  const front=sharp(bytes,{limitInputPixels:160000000})
  const {width,height,orientation}=await front.metadata()
  if(layout?.paperWidthMm!==plan.width || layout.paperHeightMm!==plan.height ||
    (orientation && orientation!==1) || Math.abs(width*plan.height/height/plan.width-1)>0.001)
    invalid('front_dimensions')
  const dx=Math.round(width*(plan.fileWidth/plan.width-1))
  const dy=Math.round(height*(plan.fileHeight/plan.height-1))
  if(dx<1 || dy<1 || (width+dx)*(height+dy)>200000000)invalid('file_dimensions')
  const left=Math.floor(dx/2),top=Math.floor(dy/2)

  const extension=plan.edge==='mirror' ? {extendWith:'mirror'} : {background:'#fff'}
  const output=await front.extend({left,right:dx-left,top,bottom:dy-top,...extension})
    .flatten({background:'#fff'}).withIccProfile('srgb')
    .jpeg({quality:97,chromaSubsampling:'4:4:4',optimiseCoding:false,progressive:false}).toBuffer()
  if(output.length>50*1024*1024)invalid('file_too_large')
  return output
}

export async function runCanvasJob(db){
  const [task]=await read(db.rpc('claim_canvas_file'))
  if(!task)return false
  const bucket=db.storage.from('print-masters')
  const finish=patch=>read(db.from('gelato_canvas_files').update(patch).eq('file_key',task.file_key)
    .eq('attempt',task.attempt).eq('state','running').select('file_key').single())
  try{
    const [job,master]=await Promise.all([
      read(db.from('catalog_fulfillment_jobs').select('snapshot').eq('id',task.job_id).eq('provider_code','gelato').single()),
      read(db.from('print_asset_generations').select('layout,production_file_path,master_approved_at,effective_dpi')
        .eq('revision_id',task.revision_id).eq('production_status','MASTER_READY').single())
    ])
    if(job.snapshot.revisionId!==task.revision_id || job.snapshot.externalVariantId!==task.uid ||
      !master.master_approved_at || !master.production_file_path)invalid('master_changed')
    if(/^framed[_-]canvas/.test(task.uid)){
      if(!task.plan?.verifiedAt || !['mirror','white'].includes(task.plan.edge) ||
        !Number.isInteger(task.plan.minSourceDpi) || task.plan.minSourceDpi<1)invalid('unverified')
      if(!(Number(master.effective_dpi)>=task.plan.minSourceDpi))invalid('resolution')
    }
    const source=master.production_file_path
    const blob=await read(bucket.download(source))
    const file=await wrapFront(Buffer.from(await blob.arrayBuffer()),master.layout,task.plan)
    const path='canvas-wrap/'+task.file_key+'/'+task.attempt+'.jpg'
    await read(bucket.upload(path,file,{contentType:'image/jpeg',upsert:false}))
    await finish({state:'ready',source_path:source,storage_path:path})
  }catch(error){
    await finish({state:'failed',error_code:error.canvasError || 'processing_failed'})
  }
  return true
}
