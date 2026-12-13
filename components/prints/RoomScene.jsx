'use client'

import {useRef} from 'react'
import StableSceneImage from './StableSceneImage'
import useStageSize from './useStageSize'
import PhysicalSurface from '@/components/prints/PhysicalSurface'
import {mockupAppearance} from '@/lib/productCatalog/configuration'
import {roomPrintMatrix,roomPrintPlacement,visualFrameWidth} from '@/lib/productCatalog/roomScene'
import styles from './RoomScene.module.css'

const base=100

export default function RoomScene({scene,print,source,alt,onImageError}) {
  const ref=useRef(null)
  const size=useStageSize(ref,scene.url)

  return <div ref={ref} className={styles.stage} style={{aspectRatio:scene.width/scene.height}}>
    <StableSceneImage src={scene.url} alt={scene.name} className={styles.background} sizes="(max-width: 700px) 100vw, 55vw" onFinalError={onImageError} />
    {size?.every(n=>n>0) && <PrintLayer source={source} print={print} scene={scene} size={size} alt={alt}
      onImageError={onImageError} />}
  </div>
}

function PrintLayer({scene,print,source,size,alt,onImageError}) {
  const placement=roomPrintPlacement(scene,print)
  const appearance=mockupAppearance(print,print.borderMm,print.framed)
  const frameWidth=print.visual ? 0 : visualFrameWidth(print)
  const frameX=print.framed ? 100*frameWidth/(print.widthMm+2*frameWidth) : 0
  const frameY=print.framed ? 100*frameWidth/(print.heightMm+2*frameWidth) : 0
  const baseHeight=base*(print.heightMm+2*frameWidth)/(print.widthMm+2*frameWidth)
  if (!source || !placement?.fits || !appearance) return null

  return <div className={`${styles.plane} ${styles.visible}`}
    style={{width:base,height:baseHeight,transform:roomPrintMatrix(placement.corners,...size,base,baseHeight),
      background:appearance.frameColor || 'white'}}>
    <PhysicalSurface print={print} appearance={appearance}>
    <div className={styles.paper} style={{inset:`${frameY}% ${frameX}%`}}>
      <div className={styles.art} style={{inset:`${appearance.insetY}% ${appearance.insetX}%`}}>
        <StableSceneImage src={source} alt={alt} sizes="(max-width: 700px) 40vw, 350px" onFinalError={onImageError}
          style={{width:'100%',height:'100%',objectFit:print.fit==='cover' ? 'cover' : 'contain'}} />
      </div>
    </div>
    </PhysicalSurface>
  </div>
}
