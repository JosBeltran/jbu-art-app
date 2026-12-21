'use client'

import {useEffect,useRef,useState} from 'react'
import {ChevronLeft,ChevronRight,Close,Image as ImageIcon,ZoomIn,ZoomOut} from '@carbon/icons-react'
import OptimizedImg from '@/components/media/OptimizedImg'
import ArtworkImage from '@/components/ArtworkImage'
import RoomScene from '@/components/prints/RoomScene'
import styles from './CommercialPresentations.module.css'

export default function PrintPreviewGallery({dialogRef,open,onClose,rooms,source,print,neutral,neutralUrl,neutralThumb,initialView,title,t,photos=[]}) {
  const [index,setIndex]=useState(0)
  const [zoom,setZoom]=useState(false)
  const [failed,setFailed]=useState(null)
  const touch=useRef(null)
  const entries=[{id:'product',name:t('Vista individual','Print view'),url:neutralUrl,thumb:neutralThumb},...photos.map((photo,i)=>({id:photo.id || 'photo-'+i,name:t(`Foto ${i+1}`,`Photo ${i+1}`),url:photo.url,thumb:photo.thumb,photo:true})),...rooms]
  const start=Math.max(0,entries.findIndex(item=>item.id===initialView))
  useEffect(()=>{
    const dialog=dialogRef.current
    if(open && dialog && !dialog.open){setIndex(start);dialog.showModal()}
  },[dialogRef,open,start])
  const position=Math.min(index,entries.length-1)
  const entry=entries[position]
  function select(next) {
    setIndex((next+entries.length)%entries.length)
    setZoom(false)
  }
  function close() {
    select(0)
    setFailed(null)
    onClose()
  }
  return <dialog ref={dialogRef} className={styles.previewDialog} aria-label={t('Vista previa','Preview')}
    onClose={close} onKeyDown={event=>{
      if (event.key==='ArrowLeft' || event.key==='ArrowRight') {
        event.preventDefault()
        select(position+(event.key==='ArrowLeft' ? -1 : 1))
      }
    }}>
    {open && <div className={styles.previewLayout}>
      <header className={styles.previewHeader}>
        <h2><ImageIcon /> {t('Vista previa','Preview')}</h2>
        <div>
          <button type="button" aria-pressed={zoom} onClick={()=>setZoom(value=>!value)}
            aria-label={zoom ? t('Reducir','Zoom out') : t('Ampliar','Zoom in')}>{zoom ? <ZoomOut /> : <ZoomIn />}</button>
          <form method="dialog"><button type="submit" aria-label={t('Cerrar','Close')}><Close /></button></form>
        </div>
      </header>
      <div className={styles.previewContent}>
        <div className={styles.previewViewport} data-zoom={zoom}
          onTouchStart={event=>{touch.current=[event.touches[0]?.clientX,event.touches[0]?.clientY]}}
          onTouchEnd={event=>{
            const start=touch.current
            touch.current=null
            if (!start || zoom || entries.length<2) return
            const delta=event.changedTouches[0].clientX-start[0]
            if (Math.abs(delta)>45 && Math.abs(delta)>Math.abs(event.changedTouches[0].clientY-start[1])) select(position+(delta>0 ? -1 : 1))
          }}>
          <div className={styles.previewMedia} style={{'--preview-ratio':entry.width && entry.height ? entry.width/entry.height : 1.25}}>
            {entry.photo ? <OptimizedImg src={entry.url} alt={entry.name} sizes="85vw" className={styles.previewPhoto} />
              : position>0 && failed!==entry.id
              ? <RoomScene key={entry.id} scene={entry} print={print} source={source} alt={title} onImageError={()=>setFailed(entry.id)} />
              : neutral}
          </div>
          {position>0 && failed===entry.id && <p role="status">{t('No se pudo cargar el ambiente.','The room could not be loaded.')}</p>}
        </div>
        {entries.length>1 && <>
          <button type="button" className={styles.previewPrevious} onClick={()=>select(position-1)} aria-label={t('Anterior','Previous')}><ChevronLeft /></button>
          <button type="button" className={styles.previewNext} onClick={()=>select(position+1)} aria-label={t('Siguiente','Next')}><ChevronRight /></button>
        </>}
      </div>
      <footer className={styles.previewFooter}>
        <p aria-live="polite">{entry.name} · {position+1} / {entries.length}</p>
        {entries.length>1 && <div className={styles.previewThumbnails}>
          {entries.map((item,i)=><button key={item.id} type="button" aria-label={item.name} aria-pressed={i===position} onClick={()=>select(i)}>
            <ArtworkImage primaryUrl={item.thumb || item.url} title={item.name} sizes="80px" />
          </button>)}
        </div>}
      </footer>
    </div>}
  </dialog>
}
