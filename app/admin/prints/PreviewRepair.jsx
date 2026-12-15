'use client'

/* eslint-disable @next/next/no-img-element -- Show the exact reviewed WebP and current public source. */
import {useEffect,useRef,useState} from 'react'
import {InlineLoading,InlineNotification,Modal} from '@carbon/react'
import {useI18n} from '@/components/I18nProvider'
import {authHeaders} from '@/lib/authHeaders'
import {printBorderLabel} from '@/lib/printPresentation'
import styles from './PrintManager.module.css'

async function request(row,previewKey,signal){
  const response=await fetch('/api/admin/artworks/'+row.artwork_id+'/print-assets',{
    method:'POST',signal,headers:{...await authHeaders(),'Content-Type':'application/json'},
    body:JSON.stringify({printId:row.id,previewKey,action:previewKey?'save_missing_preview':'review_missing_preview'}),
  })
  const data=await response.json()
  if(!response.ok)throw new Error(data.error)
  return data
}

export default function PreviewRepair({row,title,onClose,onSaved}){
  const {t}=useI18n()
  const [review,setReview]=useState(null)
  const [loaded,setLoaded]=useState(false)
  const [error,setError]=useState('')
  const [saving,setSaving]=useState(false)
  const lock=useRef(false)
  useEffect(()=>{
    const controller=new AbortController()
    request(row,null,controller.signal).then(data=>{
      if(!controller.signal.aborted)setReview(data)
    }).catch(e=>{if(!controller.signal.aborted)setError(e.message)})
    return ()=>controller.abort()
  },[row])
  async function save(){
    if(!loaded || !review?.previewKey || error || lock.current)return
    lock.current=true
    setSaving(true)
    try{
      const result=await request(row,review.previewKey)
      if(result.printId!==row.id || !result.url)throw new Error('invalid_preview')
      onSaved(result)
    }catch(e){setError(e.message);setSaving(false);lock.current=false}
  }
  return <Modal open modalHeading={t('Actualizar vista previa','Update preview')}
    modalLabel={title+' · '+row.size_code+' · '+printBorderLabel(row)}
    primaryButtonText={t('Guardar vista previa','Save preview')} secondaryButtonText={t('Cancelar','Cancel')}
    primaryButtonDisabled={!loaded || saving || !!error} onRequestSubmit={save}
    onRequestClose={()=>{if(!lock.current)onClose()}}>
    {error ? <InlineNotification kind="error" hideCloseButton title={error==='preview_changed'?
      t('La imagen o la ficha cambió. Recarga el listado.','The source or record changed. Reload the list.'):
      t('No se pudo confirmar la vista previa. Recarga el listado antes de reintentar.','Could not confirm the preview. Reload the list before retrying.')} /> :
      !review ? <InlineLoading description={t('Preparando imagen…','Preparing image…')}/> :
      <div className={styles.previewCompare}>
        <figure><figcaption>{t('Actual','Current')}</figcaption><img src={row.image_url || row.thumbnail} alt={title}/></figure>
        <figure><figcaption>{t('Nueva vista previa','New preview')}</figcaption><img src={review.image} alt={title}
          onLoad={()=>setLoaded(true)} onError={()=>setError('invalid_preview')}/></figure>
      </div>}
    <p>{t('Se actualizará este Artwork Print y las vistas automáticas vinculadas que usan la imagen original. Se conservan el maestro, los SKU y los precios.','Updates this Artwork Print and linked automatic views using the original. The master, SKUs and prices stay unchanged.')}</p>
    {review?.hasMaster && <InlineNotification kind="warning" hideCloseButton
      title={t('El maestro existente seguirá en uso. Comprueba que coincida con la nueva imagen antes de fabricar.',
        'The existing master stays in use. Check it matches the new image before production.')} />}
    {saving && <InlineLoading description={t('Guardando…','Saving…')}/>}
  </Modal>
}
