import {useEffect,useMemo,useRef,useState} from 'react'
import {Add,Subtract,FitToScreen,CenterCircle} from '@carbon/icons-react'
import OptimizedImg from '@/components/media/OptimizedImg'
import {evolutionMap} from '@/lib/evolutionMap'
import styles from './Explorer.module.css'

export default function EvolutionMap({rows,current,select,offers,t,immersive}){
  const viewport=useRef(null), drag=useRef(null)
  const [width,setWidth]=useState(640)
  const [zoom,setZoom]=useState(1)
  const [height,setHeight]=useState(800)
  const columns=Math.min(rows.length,width<540 ? 3 : immersive ? Math.ceil(Math.sqrt(rows.length*1.35)) : Math.max(4,Math.floor(width/120)))
  const map=useMemo(()=>evolutionMap(rows,columns),[rows,columns])
  const fit=Math.min(width/map.width,immersive ? 2 : 1.25,(width<540 ? .51 : .66)*height/map.height)
  const scale=zoom*fit
  const active=map.nodes[current]
  useEffect(()=>{
    const observer=new ResizeObserver(([box])=>setWidth(box.contentRect.width || 640))
    observer.observe(viewport.current)
    const resize=()=>setHeight(window.innerHeight)
    resize()
    window.addEventListener("resize",resize)
    return ()=>{observer.disconnect();window.removeEventListener("resize",resize)}
  },[])
  function center(){
    const el=viewport.current
    el.scrollTo({left:active.x*scale-el.clientWidth/2,top:active.y*scale-el.clientHeight/2})
  }
  useEffect(()=>{
    const el=viewport.current
    el.scrollTo({left:active.x*scale-el.clientWidth/2,top:active.y*scale-el.clientHeight/2})
  },[active.x,active.y,scale])
  const control=(label,Icon,action)=><button type="button" title={label} aria-label={label} onClick={action}><Icon size={18}/></button>
  return <div className={styles.map}>
    <div className={styles.tools}>
      <span>● {t('Print disponible','Print available')}</span>
      {immersive && <>
      {control(t('Alejar','Zoom out'),Subtract,()=>setZoom(Math.max(.75,(zoom||1)-.25)))}
      {control(t('Acercar','Zoom in'),Add,()=>setZoom(Math.min(5,(zoom||1)+.25)))}
      {control(t('Ajustar','Fit'),FitToScreen,()=>setZoom(1))}
      <button type="button" onClick={center} aria-label={t('Centrar','Center')} title={t('Centrar','Center')}><CenterCircle size={18}/></button>
      </>}
    </div>
    <div className={styles.viewport} ref={viewport}
      onPointerDown={e=>{
        drag.current=null
        if(e.pointerType==='mouse') drag.current={x:e.clientX,y:e.clientY,left:e.currentTarget.scrollLeft,top:e.currentTarget.scrollTop}
      }}
      onPointerMove={e=>{
        const d=drag.current
        if(!d || !e.buttons)return
        if(Math.hypot(e.clientX-d.x,e.clientY-d.y)>5){
          d.moved=true
          e.currentTarget.setPointerCapture(e.pointerId)
          e.currentTarget.scrollTo(d.left+d.x-e.clientX,d.top+d.y-e.clientY)
        }
      }}
      onKeyDown={e=>{
        const step={ArrowRight:1,ArrowLeft:-1,Home:-current,End:rows.length-1-current}[e.key]
        if(step==null)return
        e.preventDefault()
        const index=Math.max(0,Math.min(rows.length-1,current+step))
        select(index)
        viewport.current.querySelectorAll('button')[index].focus({preventScroll:true})
      }}>
      <div className={styles.canvas} style={{width:map.width*scale,height:map.height*scale}}>
        <svg viewBox={'0 0 '+map.width+' '+map.height} aria-hidden="true">
          {map.paths.map((path,i)=><path key={i} d={path}/>)}
        </svg>
        {map.nodes.map(({row,x,y},i)=><button key={row.id} type="button"
          aria-current={current===i} aria-label={t(row.title,row.title_en||row.title)}
          data-evolution-sku={row.sku} style={{left:x*scale,top:y*scale,'--size':Math.min(280,114*scale)+'px'}}
          onClick={e=>{if(!e.detail || !drag.current?.moved)select(i)}}>
          <OptimizedImg src={row.primary_image_url} variant="thumbnail" sizes={immersive ? "220px" : "144px"} alt=""/>
          <span>{offers?.[row.id] && <b>● </b>}{row.is_historical_version ? (i+1)+' · '+t(row.title,row.title_en||row.title).split(' · ').pop() : t('Obra final','Final work')}</span>
        </button>)}
      </div>
    </div>
  </div>
}
