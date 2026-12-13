import {surfaceBox} from '@/lib/productCatalog/physicalView'
import styles from './PhysicalSurface.module.css'

export default function PhysicalSurface({print,appearance,children}) {
  const v=print.visual
  if (!v || !appearance) return children
  const box=surfaceBox(print)
  const framed=v.family==='framed_canvas'
  const side=framed ? appearance.frameColor : v.side
  return <span className={styles.surface} data-material={v.family} data-matte={v.matte}
    data-grain={v.brushed ? v.grain : undefined}
    style={{'--edge-x':box.edgeX,'--edge-y':box.edgeY,
      '--return':side==='black'?'#292826':side==='white'?'#f8f7f3':framed?appearance.frameColor:undefined,
      backgroundColor:framed?appearance.frameColor:undefined}}>
    {framed && <span className={styles.reveal} style={{inset:box.rimInset}}/>}
    <span className={styles.face} style={{inset:box.faceInset}}>
      {children}
      <span aria-hidden="true" className={styles.finish}/>
    </span>
  </span>
}
