import {createHash} from 'node:crypto'
import {checked} from './service.js'

// Gelato front-only artwork. Wrap and bleed are additional on EACH side.
// https://support.gelato.com/en/articles/8996347-how-do-i-upload-my-design-for-a-canvas
export function canvasPlan(uid,templates=process.env.GELATO_CANVAS_TEMPLATES || '{}'){
  const match=/^canvas_.*?(\d+)x(\d+)-mm.*_(ver|hor)$/.exec(uid)
  if(!match)return null
  let [,w,h,orientation]=match
  const [short,long]=[Math.min(w,h),Math.max(w,h)]
  const [width,height]=orientation==='ver'?[short,long]:[long,short]
  let override
  try {override=JSON.parse(templates)[uid]}catch{return null}
  const extra=/_wood-fsc-(slim|2-cm)_/.test(uid)?49:/_wood-fsc-(thick|4-cm)_/.test(uid)?55:null
  if(override===undefined && !extra)return null
  const fileWidth=override===undefined?width+2*extra:override?.widthMm
  const fileHeight=override===undefined?height+2*extra:override?.heightMm
  if(!Number.isFinite(fileWidth)||!Number.isFinite(fileHeight)||fileWidth<=width||fileHeight<=height||
    fileWidth-width>300||fileHeight-height>300)return null
  return {width,height,fileWidth,fileHeight}
}

export function canvasRequest(line){
  if(line.job?.provider_code!=='gelato'||line.family?.includes('framed'))return null
  const uid=line.mappings.find(m=>m.id===line.job.mapping_id)?.uid
  if(!uid || /^framed[_-]canvas/.test(uid) || (line.family!=='canvas' && !uid.startsWith('canvas_')))return null
  const plan=canvasPlan(uid)
  if(!plan || !line.masterRevision)return {state:'unverified'}
  const request={job_id:line.job.id,revision_id:line.masterRevision,uid,plan}
  return {...request,file_key:createHash('sha256').update('white-v1'+JSON.stringify(request)).digest('hex')}
}

export async function canvasFiles(db,lines,enqueue=false){
  const entries=lines.map(line=>[line,canvasRequest(line)]).filter(([,req])=>req)
  const requests=entries.map(([,req])=>req).filter(req=>req.file_key)
  const table=()=>db.from('gelato_canvas_files')
  if(enqueue && requests.length){
    await checked(table().upsert(requests,{onConflict:'file_key',ignoreDuplicates:true}))
    await checked(table().update({state:'queued',error_code:null}).eq('state','failed').in('file_key',requests.map(r=>r.file_key)))
  }
  const rows=requests.length?await checked(table().select('file_key,state,source_path,storage_path,error_code')
    .in('file_key',requests.map(r=>r.file_key))):[]
  const files=new Map()
  for(const [line,req] of entries){
    const row=rows.find(r=>r.file_key===req.file_key)
    line.canvas={state:row?.state || req.state || 'pending',plan:req.plan,error:row?.error_code}
    files.set(line.id,row || line.canvas)
  }
  return files
}
