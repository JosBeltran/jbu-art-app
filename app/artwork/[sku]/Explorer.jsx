'use client'

import {useCallback,useEffect,useRef,useState} from 'react'
import {useRouter,useSearchParams} from 'next/navigation'
import {ArrowLeft,ArrowRight,ZoomIn} from '@carbon/icons-react'
import {useI18n} from '@/components/I18nProvider'
import {useCurrency} from '@/components/CurrencyProvider'
import OptimizedImg from '@/components/media/OptimizedImg'
import WallSpaceLauncher from '@/components/prints/space/WallSpaceLauncher'
import {originalWallGeometry} from '@/lib/productCatalog/wallSpace'
import {buildArtworkMedia} from '@/lib/artworkMedia'
import {catalogMoney,isCommerceId} from '@/lib/productCatalog/commerce'
import {printType,printTypeNames} from '@/lib/productCatalog/printTypes'
import {customerPrintLabel} from '@/lib/productCatalog/customerPrintConfiguration'
import {publicStatusLabel} from '@/lib/artworkStatus'
import {artworkPrintHref} from '@/lib/printRoutes'
import EvolutionMap from './EvolutionMap'
import styles from './Explorer.module.css'

function useRead(url,retain=false){
  const [result,setResult]=useState({})
  const cached=retain && result[url]?.data
  const [attempt,retry]=useState(0)
  const cache=useRef(new Map())
  const start=useCallback((key,signal)=>{
    const requests=cache.current
    if(requests.has(key))return requests.get(key)
    const task=fetch(key,{signal}).then(response=>{
      if(!response.ok)throw Error('unavailable')
      return response.json()
    })
    if(retain){
      requests.set(key,task)
      task.catch(()=>requests.delete(key))
    }
    return task
  },[retain])
  useEffect(()=>{
    if(!url || cached)return
    const controller=new AbortController()
    const task=start(url,controller.signal)
    let active=true
    task.then(data=>{
      if(active || retain)setResult(previous=>({...(retain ? previous : {}),[url]:{data}}))
    }).catch(()=>{
      if(active)setResult(previous=>({...(retain ? previous : {}),[url]:{error:true}}))
    })
    return ()=>{active=false;if(!retain)controller.abort()}
  },[url,attempt,retain,cached,start])
  return {...result[url],start,retry:()=>retry(n=>n+1)}
}

function Gallery({items,title,t,open}){
  const [i,set]=useState(0)
  const [expanded,expand]=useState(false)
  const dialog=useRef(null)
  const item=items[i] || items[0]
  if(!item)return null
  return <>
    {item.type==='video' ? <video controls src={item.url} preload="metadata"/> :
      <button className={styles.hero} onClick={()=>{if(open)return open(i);expand(true);dialog.current.showModal()}} aria-label={t('Ampliar','Zoom')}>
        <OptimizedImg key={item.url} src={item.url} alt={title} variant="large" sizes="(max-width:780px) 96vw, 60vw" priority/><ZoomIn size={20}/>
      </button>}
    <dialog ref={dialog} onClick={()=>dialog.current.close()} aria-label={title}>
      <button aria-label={t('Cerrar','Close')}>×</button>
      {expanded && item.type!=="video" && <OptimizedImg key={item.url} src={item.url} alt={title} variant="large"/>}
    </dialog>
    {items.length>1 && <div className={styles.actions}>{items.map((m,j)=>
      <button key={m.url} aria-pressed={i===j} onClick={()=>set(j)}>{m.type==='video'?'▷ ':''}{j+1}</button>)}</div>}
  </>
}

export default function Explorer({rows,entry,media,artist,series,country,open,purchase,history,ownership,related,momentum,sharing,discuss}){
  const {t,lang,locale}=useI18n()
  const {chargeCurrency}=useCurrency()
  const params=useSearchParams()
  const from=params.get('fromPrint')
  const current=rows.findIndex(row=>row.id===entry.id)
  const selected=rows.findIndex(item=>item.is_historical_version && item.sku===params.get('state'))
  const index=selected<0 ? Math.max(0,current) : selected
  const immersive=params.get('view')==='evolution'
  const router=useRouter()
  const source=rows.find(item=>item.sku===params.get('source')) || entry
  function navigate(next,map=immersive){
    const url=new URL(window.location.href)
    const target=rows[next]
    if(!target)return
    if(map)url.searchParams.set('view','evolution')
    else url.searchParams.delete('view')
    url.searchParams.delete('state')
    url.searchParams.delete('discussion')
    url.hash=''
    if(target.id!==entry.id){
      if(!target.is_historical_version){
        // Physical actions require the authoritative original and its user context.
        if(isCommerceId(from))url.searchParams.set('source',source.sku)
        router.push('/artwork/'+encodeURIComponent(target.sku)+url.search,{scroll:false})
        return
      }
      // Overlap the selected state's request with the Next history update.
      detail.start(api+target.id)
      url.searchParams.set('state',target.sku)
    }
    if(url.href!==window.location.href)window.history.pushState(null,'',url)
    if(!map && next!==index){
      const stage=document.getElementById('artwork-versions')
      if(stage?.getBoundingClientRect().top<0)stage.scrollIntoView({block:'start'})
    }
  }
  const [community,setCommunity]=useState(null)
  const [copied,setCopied]=useState('')
  const row=rows[index], final=rows.at(-1)
  const here=row.id===entry.id
  const api='/api/artwork/evolution?id='
  const detail=useRead(here ? null : api+row.id,true)
  const market=useRead(country && chargeCurrency ? api+final.id+'&country='+country+'&currency='+chargeCurrency : null)
  const offer=market.data?.[row.id]
  const data=here ? entry : detail.data
  const original=entry.is_historical_version ? entry.evolution_original : entry
  const label=item=>t(item.title,item.title_en || item.title)
  const query=new URLSearchParams({lang,...(country ? {country} : {})})
  const href='/artwork/'+encodeURIComponent(row.sku)+'?'+query
  const items=here ? media : buildArtworkMedia(data||row,data?.media||[],t)
  const geometry=originalWallGeometry(data?.dimensions)
  const events=here ? entry.provenance_events : data?.events
  const parent=rows.find(other=>other.id===row.version_parent_id)
  async function share(){
    const url=new URL(href,window.location.origin).href
    try{
      if(navigator.share)await navigator.share({title:label(row),url})
      else {await navigator.clipboard.writeText(url);setCopied(row.id)}
    }catch(error){if(error.name!=='AbortError')window.prompt(t('Copiar enlace','Copy link'),url)}
  }
  const links=rows.filter(item=>item.id===row.version_parent_id || item.version_parent_id===row.id)
  const map=<EvolutionMap rows={rows} current={index} select={next=>navigate(next)}
    offers={market.data} t={t} immersive={immersive}/>
  const description=lang==='en' ? data?.description_en || data?.description : data?.description
  const medium=(lang==='en' && (data?.technique_en || data?.medium_en)) || data?.medium
  const presentation=offer && printType({commercialFamily:offer.presentation})
  const showRecord=here && (!row.is_historical_version || entry.physical_edition_size>1)
  return <section id="artwork-versions" className={styles.explorer} data-selected={row.sku}>
    <div className={styles.head}>
      <div>
        <small>{t('Evolución de la obra','Artwork Evolution')}</small>
        <h1>{label(final)}</h1>
        <p>{artist?.slug ? <a href={'/artist/'+artist.slug}>{artist.display_name}</a> : artist?.display_name}
          {' · '}{[series,original?.year,original && publicStatusLabel(original,t)].filter(Boolean).join(' · ')}</p>
      </div>
      <div>
        {isCommerceId(from) && <a href={artworkPrintHref(source.sku,{variant:from,country,lang})}>← {t('Volver al print','Back to print')}</a>}
        <div className={styles.modes}>
          <button aria-pressed={!immersive} onClick={()=>navigate(index,false)}>{t('Explorar','Explore')}</button>
          <button data-map-mode aria-pressed={immersive} onClick={()=>navigate(index,true)}>{t('Mapa de evolución','Evolution Map')}</button>
        </div>
      </div>
    </div>
    <div className={styles.stage} data-map={immersive}>
      {immersive ? map : <div className={styles.gallery}>
        <Gallery key={row.id} items={items} t={t} title={label(row)} open={here ? open : null}/>
      </div>}
      <article className={styles.info} aria-busy={!data && !detail.error}>
        <nav className={styles.navigation}>
          <button disabled={!index} aria-label={t('Anterior','Previous')} onClick={()=>navigate(index-1)}><ArrowLeft size={20}/></button>
          <small>{t('Estado creativo','Creative state')} {index+1} / {rows.length}</small>
          <button disabled={index===rows.length-1} aria-label={t('Siguiente','Next')} onClick={()=>navigate(index+1)}><ArrowRight size={20}/></button>
        </nav>
        <h2 aria-live="polite">{row.is_historical_version ? label(row) : t('Obra original final','Final original artwork')}</h2>
        {detail.error ? <button onClick={detail.retry}>{t('Reintentar ficha','Retry details')}</button> :
          <p>{data ? [medium,data.dimensions,data.year!==original?.year || row.is_historical_version ? data.year : null,
            data.physical_edition_size>1 && t('Edición de ','Edition of ')+data.physical_edition_size].filter(Boolean).join(' · ') : '…'}</p>}
        <div className={styles.commercial}>
          {offer ? <>
            <div className={styles.price}><strong>{t('Desde ','From ')+catalogMoney(offer.amount,chargeCurrency,locale)}</strong>
              {t('Edición abierta','Open edition')}</div>
            <a className={styles.cta} href={artworkPrintHref(row.sku,{country,lang})}>{t('Explorar prints de este estado','Explore prints from this state')} <ArrowRight/></a>
            <p>{[t(...printTypeNames[presentation]),offer.presentation?.includes('framed') && t('Con marco','Framed'),
              offer.material && offer.material!==presentation && customerPrintLabel('paper',offer.material,t)].filter(Boolean).join(' · ')}</p>
          </> : market.error ? <button onClick={market.retry}>{t('Reintentar prints','Retry prints')}</button> :
            <p>{!country ? t('Selecciona un país','Select a country') : market.data ? t('Sin prints disponibles','No prints available') : t('Consultando prints…','Checking prints…')}</p>}
        </div>
        <div className={styles.actions}>
          {here ? sharing : <button onClick={share}>{copied===row.id ? t('Copiado','Copied') : t('Compartir','Share')}</button>}
          {geometry && items[0]?.type==='image' && <WallSpaceLauncher key={row.id} country={country}
            initial={{artworkId:row.id,title:row.title,titleEn:row.title_en,image:items[0].url,geometry}}/>}
          {!here && <a href={href}>{t('Abrir estado','Open state')}</a>}
          {here && discuss && <button onClick={()=>discuss(items[0]?.discussion)}>{t('Comentar','Discuss')}</button>}
        </div>
        {immersive && <div className={styles.relations}>{t('Conexiones','Connections')}
          {links.map(other=><button key={other.id} onClick={()=>navigate(rows.indexOf(other))}>{other.is_historical_version ? label(other).split(' · ').pop() : t('Original','Original')}</button>)}
        </div>}
        {showRecord && purchase}
        {!here && data?.physical_edition_size>1 && <a href={href}>{t('Consultar edición física','View physical edition')}</a>}
      </article>
    </div>
    {!immersive && map}
    <div className={styles.secondary} key={row.id}>
      <details>
        <summary>{t('Acerca de la obra','About the artwork')}</summary>
        {description && <p>{description}</p>}
        {parent && <p>{t('Se transformó en ','Transformed into ')}<button onClick={()=>navigate(rows.indexOf(parent))}>{label(parent)} →</button></p>}
        {!parent && !description && <p>{t('Obra original final de esta evolución.','Final original artwork in this evolution.')}</p>}
      </details>
      <details open={here && Boolean(params.get('discussion')) || undefined}>
        <summary>{t('Procedencia y autenticidad','Provenance & authenticity')}</summary>
        {here ? history : <>
          {events?.map((event,i)=><p key={i}>{[event.event_date,event.title,event.description].filter(Boolean).join(' · ')}</p>)}
          <a href={href+'#artwork-provenance'}>{t('Ver archivo de este estado','View this state’s archive')} →</a>
        </>}
        {showRecord && ownership}
      </details>
      <details id="community" onToggle={e=>setCommunity(e.currentTarget.open ? row.id : null)}>
        <summary>{t('Impulso comunitario','Community Momentum')}</summary>
        {community===row.id && data && momentum(data)}
      </details>
      {related && <details><summary>{t('Más de la colección','More from the collection')}</summary>{related}</details>}
    </div>
  </section>
}
