'use client'

/* eslint-disable @next/next/no-img-element -- Exact prepared previews must not be replaced by derived assets or hidden transition layers. */
import {surfaceBox} from '@/lib/productCatalog/physicalView'
import {useState} from 'react'
import {useI18n} from '@/components/I18nProvider'
import PhysicalSurface from '@/components/prints/PhysicalSurface'
import {mockupAppearance} from '@/lib/productCatalog/configuration'
import styles from './WallArtStudio.module.css'
import gallery from './GalleryFrame.module.css'

function frameFinish(color) {
  const value = String(color || '').trim().toLowerCase().replace(/[-_]+/g,' ')
  if (['white','ivory','off white','bone','hueso','blanco'].includes(value)) return 'ivory'
  if (['wood','natural','natural wood','oak','madera'].includes(value)) return 'wood'
  return value
}

function MockupImage({image,alt,fit,sizes,onFailure,loading,allowRetry}) {
  const {t}=useI18n()
  const [failed,setFailed]=useState(false)
  const [attempt,setAttempt]=useState(0)
  if(!image || failed)return <div role="status" style={{fontSize:'.75rem',padding:'.25rem',overflowWrap:'anywhere',color:'#161616',background:'#fff',position:'absolute',inset:0,overflow:'auto'}}>
    {t('No se pudo mostrar la vista previa.','Preview could not be displayed.')}
    {image && allowRetry && <button type="button" onClick={()=>{setFailed(false);setAttempt(value=>value+1)}}>{t('Reintentar imagen','Retry image')}</button>}
  </div>
  return <img key={attempt} src={image} alt={alt} sizes={sizes} loading={loading} decoding="async"
    style={{position:'absolute',inset:0,width:'100%',height:'100%',display:'block',objectFit:fit || 'contain'}}
    onError={()=>{if(onFailure)onFailure();else setFailed(true)}} />
}

export default function WallArtMockup(props) {
  return <Mockup key={JSON.stringify([props.image,props.fallbackImage])} {...props} />
}

function Mockup({ image, fallbackImage, fallbackBorderMm, alt, variant, fit, borderMm = 0, scene = 'gallery', framed = false, galleryFrame = false, glass = false, previewWidth = 55, displayWidth, galleryBackground, backlight = false, fitStageToPrint = false, loading = "eager", allowRetry = true, imageSizes = "(max-width: 660px) 50vw, 230px" }) {
  const [primaryFailed,setPrimaryFailed]=useState(false)
  const useFallback=(!image || primaryFailed) && Boolean(fallbackImage)
  const source=useFallback ? fallbackImage : image
  const appearance = mockupAppearance(variant,useFallback ? fallbackBorderMm ?? borderMm : borderMm,framed)
  if (!appearance) return <div className={styles.gallery}><span aria-hidden="true">—</span></div>
  const ratio=variant.visual ? surfaceBox(variant).ratio : appearance.ratio
  const {frameColor,frameWidth,insetX,insetY} = appearance
  const sculpted = galleryFrame && framed && !variant.visual && scene === 'gallery'
  const finish = sculpted ? frameFinish(variant.attributes?.frame_color) : undefined
  const frameShadow = frameColor && !variant.visual ? `0 0 0 ${frameWidth} ${frameColor}` : null
  const glow = scene==='gallery' && backlight
  const shadow = glow ? [frameShadow,'var(--jbu-print-backlight)'].filter(Boolean).join(', ')
    : frameShadow ? frameShadow + ', 4px 6px 10px #23211b55' : undefined
  return <div className={sculpted ? gallery.stage : scene === 'wall' ? styles.wall : styles.gallery}
    style={!sculpted && scene === 'gallery' ? {background:galleryBackground,
      ...(fitStageToPrint ? {aspectRatio:ratio,padding:0,minHeight:0,overflow:'visible'} : {}),
    } : undefined}>
    <div className={sculpted ? gallery.frame : styles.print} data-finish={finish} data-glass={sculpted && glass ? true : undefined}
      style={{aspectRatio:ratio,width:`${displayWidth ?? previewWidth*Math.min(1,ratio)}%`,
        ...(sculpted ? {'--profile':frameWidth,'--profile-color':frameColor}
          : {boxShadow:variant.visual && !glow ? "none" : shadow})}}>
      <PhysicalSurface print={variant} appearance={appearance}>
      <div className={styles.printImage} style={{inset:`${insetY}% ${insetX}%`}}>
        <MockupImage key={source || "missing"} image={source} alt={alt} sizes={imageSizes} fit={fit} loading={loading} allowRetry={allowRetry}
          onFailure={!useFallback && fallbackImage && fallbackImage!==image ? ()=>setPrimaryFailed(true) : null} />
      </div>
      </PhysicalSurface>
    </div>
  </div>
}
