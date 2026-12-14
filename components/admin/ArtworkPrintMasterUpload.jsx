'use client'

import {useEffect,useRef,useState} from 'react'
import {Button,Checkbox,FileUploaderDropContainer,InlineLoading,InlineNotification,Tile} from '@carbon/react'
import {useI18n} from '@/components/I18nProvider'
import {authHeaders} from '@/lib/authHeaders'
import {supabase} from '@/lib/supabaseClient'
import {PRINT_SOURCE_TYPES} from '@/lib/printAssetPresets'
import {uploadPrintSource} from '@/lib/printSourceUpload'

async function requestMaster(printId,body,statusOnly=false) {
  const response=await fetch('/api/admin/prints/files'+(body ? '' : '?id='+encodeURIComponent(printId)+(statusOnly?'&status=1':'')),{
    method:body ? 'POST' : 'GET',cache:'no-store',
    headers:{...await authHeaders(),...(body ? {'Content-Type':'application/json'} : {})},
    body:body ? JSON.stringify({...body,printId}) : undefined,
  })
  const data=await response.json()
  if(!response.ok)throw Object.assign(new Error(data.error || 'storage_failed'),{http:response.status})
  return data
}

export default function ArtworkPrintMasterUpload({printId,onChange}) {
  const {t}=useI18n()
  const [data,setData]=useState(null),[file,setFile]=useState(null),[check,setCheck]=useState(null)
  const [previewFile,setPreviewFile]=useState(null)
  const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const low=check?.fromPrimary && check.allowResolutionReview!==false && check.effectiveDpi<150 && check.errors?.length===1 && check.errors[0]==='insufficient_resolution'
  const blocked=low ? !check.acceptLowDpi : Boolean(check?.errors?.length)
  const [primaryStep,setPrimaryStep]=useState('')
  const [progress,setProgress]=useState(null)
  const staged=useRef({}),locked=useRef(false)
  useEffect(()=>{
    let alive=true
    requestMaster(printId).then(value=>{if(alive)setData(value)}).catch(err=>{if(alive)setError(err.message)})
    return ()=>{alive=false}
  },[printId])
  const pending=['queued','running','checking'].includes(data?.job?.state)
  const notify=useRef(onChange)
  useEffect(()=>{notify.current=onChange},[onChange])
  useEffect(()=>{
    if(!pending)return
    let alive=true,timer
    async function poll() {
      try {
        const result=await requestMaster(printId,null,true)
        if(!alive)return
        setError('')
        setData(previous=>({...previous,...result}))
        if(result.hasMaster) {
          setCheck(null);setConfirmed(false);setFile(null);setPreviewFile(null);staged.current={}
          notify.current?.()
          return
        }
        if(!['queued','running'].includes(result.job.state)) {
          if(result.job.state==='idle')setError('master_unconfirmed')
          return
        }
      } catch {
        if(alive)setError('master_connection')
      }
      if(alive)timer=setTimeout(poll,5000)
    }
    timer=setTimeout(poll,5000)
    return ()=>{alive=false;clearTimeout(timer)}
  },[pending,printId])
  const messages={
    master_unconfirmed:t('No se confirmó el guardado. Revisa la vista previa y vuelve a intentarlo.','Save unconfirmed. Check the preview and retry.'),
    master_connection:t('No se pudo consultar el estado. Reconectando…','Unable to check status. Reconnecting…'),
    master_interrupted:t('La preparación se interrumpió. Puedes volver a generar el maestro.','Preparation was interrupted. You can generate the master again.'),
    master_failed:t('Falló la generación. Revisa la imagen y vuelve a intentarlo.','Generation failed. Check the image and retry.'),
    storage_failed:t('No se pudo guardar el archivo. Revisa el almacenamiento.','Could not save the file. Check storage.'),
    invalid_print_size:t('Guarda un tamaño normalizado en este Artwork Print antes de cargar el maestro.','Save a normalized size on this Artwork Print before uploading the master.'),
    source_missing:t('La obra no tiene imagen principal. Agrega una o carga un maestro preparado.','This artwork has no primary image. Add one or upload a prepared master.'),
    source_unavailable:t('No se pudo leer la imagen principal. Revisa el archivo o carga un maestro preparado.','The primary image could not be read. Check the file or upload a prepared master.'),
    unsupported_source_location:t('La imagen principal no está en una ubicación admitida.','The primary image is not in a supported location.'),
    unsupported_source:t('La imagen principal no tiene un formato admitido.','The primary image is not in a supported format.'),
    invalid_layout:t('Revisa el tamaño, la orientación y el borde guardados.','Check the saved size, orientation, and border.'),
    invalid_print_border:t('El borde guardado no cabe en el tamaño del papel.','The saved border does not fit this paper size.'),
    source_too_large:t('El archivo supera el límite efectivo del proyecto o del bucket privado.','The file exceeds the effective project or private bucket limit.'),
    invalid_upload:t('Selecciona JPG, PNG, WebP o TIFF.','Choose JPG, PNG, WebP or TIFF.'),
    insufficient_resolution:t('El archivo no alcanza la resolución mínima para este tamaño.','The file does not meet the minimum resolution for this size.'),
    border_mismatch:t('El borde blanco medido no corresponde al borde minimo declarado.','The measured white border does not match the declared minimum border.'),
    storage_master_copy_failed:t('Fallo al guardar el maestro en el bucket privado.','Could not save the master in the private bucket.'),
    storage_preview_failed:t('Fallo al guardar la vista previa.','Could not save the preview.'),
    aspect_mismatch:t('El formato o la orientación no coincide con el tamaño del Artwork Print.','The format or orientation does not match the Artwork Print size.'),
    framing_mismatch:t('El archivo difiere de la vista previa aprobada. Revisa sus bordes y composición.','The file differs from the approved preview. Check its borders and composition.'),
    preview_changed:t('El archivo o la revisión cambió. Vuelve a validar.','The file or revision changed. Validate again.'),
    layout_changed:t('El Artwork Print cambió. Cierra y vuelve a abrir su edición.','The Artwork Print changed. Close and reopen its editor.'),
    upload_incomplete:t('La carga no terminó correctamente. Vuelve a intentar.','The upload did not complete correctly. Try again.'),
    master_already_exists:t('Este Artwork Print ya tiene maestro. Actualiza la ficha.','This Artwork Print already has a master. Refresh its details.'),
    master_not_found:t('No se pudo verificar el archivo en el almacenamiento privado.','The file could not be verified in private storage.'),
    master_busy:t('Hay otra preparación en curso. Vuelve a intentar después.','Another preparation is in progress. Try again later.'),
  }
  async function run(attach=false) {
    if(locked.current || !data || (!file && !previewFile) || attach && (!confirmed || !check))return
    locked.current=true;setBusy(true);setError('')
    try {
      for(const [kind,source] of [['master',file],['preview',previewFile]]) {
        if(!source || staged.current[kind])continue
        const uploadId=await uploadPrintSource({file:source,policy:data.uploadPolicy,storage:supabase.storage,
          projectUrl:process.env.NEXT_PUBLIC_SUPABASE_URL,onProgress:setProgress,
          request:async body=>{
            const response=await fetch('/api/admin/artworks/'+data.print.artwork_id+'/print-assets',{
              method:'POST',headers:{...await authHeaders(),'Content-Type':'application/json'},body:JSON.stringify(body),
            })
            const result=await response.json()
            if(!response.ok)throw new Error(result.error || 'storage_failed')
            return result
          }})
        staged.current[kind]=uploadId
      }
      const result=await requestMaster(printId,{action:attach ? 'save' : 'inspect',masterUploadId:staged.current.master,previewUploadId:staged.current.preview,
        revisionId:data.revisionId,key:check?.key,confirm:confirmed})
      if(attach) {
        setCheck(null);setFile(null);setPreviewFile(null);setConfirmed(false);staged.current={}
        setData(await requestMaster(printId))
        onChange?.()
      } else {setCheck(result);setConfirmed(false)}
    } catch(err) {
      setError(err.message)
      if(['source_unavailable','upload_incomplete'].includes(err.message))staged.current={}
    } finally {setBusy(false);setProgress(null);locked.current=false}
  }
  async function generate(save=false,force=false) {
    if(locked.current || !data?.print.size_code || data.hasMaster || (save && (!confirmed || !check?.fromPrimary || blocked)))return
    locked.current=true;setBusy(true);setError('')
    setPrimaryStep(save?'queue':'inspect')
    if(!save){setCheck(null);setConfirmed(false)}
    try {
      const result=await requestMaster(printId,{forceInspection:force || data.job?.error==='preview_changed',action:save ? 'generate' : 'inspect_primary',
        revisionId:data.revisionId,key:save ? check.key : undefined,acceptLowDpi:Boolean(save && low && check.acceptLowDpi),confirm:save && confirmed})
      if(save && result.job && result.job.state!=='done') {
        setCheck(null)
        setData(previous=>({...previous,job:result.job}))
        setConfirmed(false)
      } else if(save || result.production?.hasMaster) {
        setCheck(null);setConfirmed(false);setFile(null);setPreviewFile(null);staged.current={}
        setData(await requestMaster(printId))
        onChange?.()
      } else {
        setConfirmed(false)
        setData(previous=>({...previous,job:{state:'idle'}}))
        setCheck({...result,fromPrimary:true})
      }
    } catch(err) {
      if(save && (!err.http || err.http>=500 || ['master_busy','master_already_exists'].includes(err.message))) {
        setData(previous=>({...previous,job:{state:'checking'}}))
      } else setError(err.message)
    }
    finally {setPrimaryStep('');setBusy(false);locked.current=false}
  }
  async function approve() {
    if(locked.current || !confirmed || !data?.hasMaster || data.masterApproved)return
    locked.current=true;setBusy(true);setError('')
    try {
      await requestMaster(printId,{action:'approve_master',revisionId:data.revisionId,confirm:true})
      setData(await requestMaster(printId))
      setConfirmed(false)
      onChange?.()
    } catch(err) {setError(err.message)}
    finally {setBusy(false);locked.current=false}
  }

  async function download() {
    try {
      const response=await fetch('/api/admin/prints/files?id='+encodeURIComponent(printId)+'&download',{headers:await authHeaders()})
      const result=await response.json()
      if(!response.ok)throw new Error(result.error)
      const link=document.createElement('a');link.href=result.url;link.rel='noreferrer';link.click()
    } catch(err) {setError(err.message)}
  }
  return <Tile className="mt-4 grid gap-3">
    <h3>{t('Preview y maestro de esta presentacion','Preview and master for this presentation')}</h3>
    <p>{t('El maestro se asocia a este mismo registro. Su ID y las referencias del discovery se conservan.','The master is attached to this same record. Its ID and discovery references are preserved.')}</p>
    {error && <InlineNotification kind="error" lowContrast title={messages[error] || t('No se pudo completar la operación. Vuelve a intentar.','The operation could not be completed. Try again.')} onClose={()=>setError('')} />}
    {!data && !error && <InlineLoading />}
    {data && !data.hasMaster && <small>{data.externalWorker
      ? t('Generación configurada en worker externo','Generation configured for external worker')
      : t('Generación configurada en el servidor web','Generation configured on the web server')}</small>}
    {pending ? <div role="status" aria-live="polite">
      <InlineLoading description={data.job.state==='queued' ? t('Maestro en cola…','Master queued…')
        : data.job.state==='checking' ? t('Verificando el guardado…','Checking save status…')
        : t('Generando y guardando el maestro…','Generating and saving the master…')} />
      <p>{t('Puedes continuar con otra obra. El estado se actualiza cada 5 segundos.','You can work on another artwork. Status updates every 5 seconds.')}</p>
    </div> : data?.hasMaster ? <>
      <p>{data.masterApproved ? t('Maestro aprobado para producción.','Master approved for production.')
        : t('Maestro disponible. Pendiente de aprobación para producción.','Master available. Production approval is pending.')}</p>
      <Button kind="secondary" size="sm" onClick={download}>{t('Descargar maestro','Download master')}</Button>
      {!data.masterApproved && <>
        <Checkbox id={'approve-master-'+printId} checked={confirmed} disabled={busy}
          labelText={t('Revisé el archivo maestro y confirmo que es el correcto para esta presentación.',
            'I reviewed the master file and confirm it is correct for this presentation.')}
          onChange={(_,value)=>setConfirmed(value.checked)} />
        <Button size="sm" disabled={busy || !confirmed} onClick={approve}>
          {t('Aprobar maestro para producción','Approve master for production')}
        </Button>
      </>}

    </> : data && <>
      {!error && data.job?.state==='failed' && <InlineNotification kind="warning" lowContrast hideCloseButton
        title={messages[data.job.error] || messages.master_failed} />}
      {!data.print.size_code && <p>{messages.invalid_print_size}</p>}
      <p>{t('Genera el maestro con la imagen principal de la obra y el tamaño, la orientación y el borde guardados. Revisa el resultado antes de guardarlo.','Generate the master from the artwork’s primary image and its saved size, orientation, and border. Review the result before saving.')}</p>
      <Button size="sm" disabled={busy || !data.print.size_code} onClick={()=>generate()}>
        {t('Generar desde la imagen principal','Generate from primary image')}
      </Button>
      <p>{t('Carga el archivo final al tamaño del papel, incluidos los bordes que deba llevar.','Upload the final file at the paper size, including any required borders.')}</p>
      <FileUploaderDropContainer name={'preview-'+printId} accept={PRINT_SOURCE_TYPES} multiple={false} disabled={busy || !data.print.size_code}
        labelText={t('Selecciona tu preview preparado (opcional)','Choose your prepared preview (optional)')}
        onAddFiles={(_,value)=>{setPreviewFile(value.addedFiles?.[0] || null);setCheck(null);setConfirmed(false);staged.current={}}} />
      {previewFile && <p>{previewFile.name}</p>}
      <FileUploaderDropContainer name={'master-'+printId} accept={PRINT_SOURCE_TYPES} multiple={false} disabled={busy || !data.print.size_code}
        labelText={t('Selecciona un maestro de hasta','Choose a master up to')+' '+(data.uploadPolicy.maxBytes/1024/1024)+' MB'}
        onAddFiles={(_,value)=>{setFile(value.addedFiles?.[0] || null);setCheck(null);setConfirmed(false);staged.current={}}} />
      {file && <p>{file.name}</p>}
      <Button kind="secondary" size="sm" disabled={busy || (!file && !previewFile) || !data.print.size_code} onClick={()=>run()}>{t('Cargar y validar archivos','Upload and validate files')}</Button>
      {check && <>
        {/* eslint-disable-next-line @next/next/no-img-element -- Bounded authenticated thumbnail. */}
        <img key={check.key} src={check.image}
          onLoad={()=>{if(check.savedPreview)setCheck(previous=>previous===check?{...previous,loaded:true}:previous)}}
          onError={()=>{if(check.savedPreview)void generate(false,true)}} alt={t('Maestro propuesto','Proposed master')} className="max-h-64 max-w-full object-contain" />
        <p>{check.width} × {check.height} px · {check.fromPrimary ? Math.round(check.effectiveDpi)+' '+t('DPI efectivos de origen','effective source DPI') : check.dpi==null ? t('Maestro pendiente','Master pending') : Math.round(check.dpi)+' DPI'}</p>
        {check.marginsMm && <p>{t('Bordes blancos aproximados (mm):','Estimated white borders (mm):')} {Object.values(check.marginsMm).map(value=>Math.round(value*10)/10).join(' / ')}</p>}
        {check.fromPrimary && <p>{check.effectiveDpi>=240 ? t('Calidad óptima','Optimal resolution') :
          check.effectiveDpi>=150 ? t('Calidad aceptable','Acceptable resolution') :
          check.effectiveDpi>=100 ? t('Resolución baja','Low resolution') : t('Resolución crítica','Critically low resolution')}</p>}
        {low && <>
          <InlineNotification kind={check.effectiveDpi<100?'error':'warning'} lowContrast hideCloseButton
            title={t('Por debajo de 150 DPI. La impresión puede perder detalle o verse pixelada.',
              'Below 150 DPI. The print may lose detail or look pixelated.')} />
          <Checkbox id={'low-dpi-'+printId} checked={Boolean(check.acceptLowDpi)} disabled={busy || (check.savedPreview && !check.loaded)}
            labelText={t('Revisé la calidad y autorizo generar este maestro con baja resolución.',
              'I reviewed the quality and authorize generating this low-resolution master.')}
            onChange={(_,value)=>{setConfirmed(false);setCheck({...check,acceptLowDpi:value.checked})}} />
        </>}
        {!low && check.errors?.map(code=><InlineNotification key={code} kind="warning" lowContrast hideCloseButton
          title={messages[code] || messages.invalid_layout} />)}
        <Checkbox id={'confirm-master-'+printId} checked={confirmed} disabled={busy || (check.savedPreview && !check.loaded) || blocked}
          labelText={t('Confirmo que este es el archivo final correcto para este Artwork Print.','I confirm this is the correct final file for this Artwork Print.')}
          onChange={(_,value)=>setConfirmed(value.checked)} />
        <Button size="sm" disabled={busy || !confirmed || (check.savedPreview && !check.loaded) || blocked} onClick={()=>check.fromPrimary ? generate(true) : run(true)}>
          {check.fromPrimary ? t('Guardar maestro generado','Save generated master') : t('Guardar archivos en este Artwork Print','Save files on this Artwork Print')}
        </Button>
      </>}
    </>}
    {busy && <InlineLoading description={primaryStep==='inspect' ? t('Preparando vista previa…','Preparing preview…')
      : primaryStep==='queue' ? t('Encolando maestro…','Queuing master…') : t('Procesando archivo…','Processing file…')} />}
    {progress!==null && <div role="status" aria-live="polite"><progress max="100" value={progress} aria-label={t('Carga del maestro','Master upload')} /> {progress}%</div>}
  </Tile>
}
