'use client'

import {useEffect,useRef,useState} from 'react'
import {useSearchParams} from 'next/navigation'
import {ArrowLeft,ArrowRight,ZoomIn} from '@carbon/icons-react'
import {useI18n} from '@/components/I18nProvider'
import {useCurrency} from '@/components/CurrencyProvider'
import OptimizedImg from '@/components/media/OptimizedImg'
import WallSpaceLauncher from '@/components/prints/space/WallSpaceLauncher'
import {originalWallGeometry} from '@/lib/productCatalog/wallSpace'
import {buildArtworkMedia} from '@/lib/artworkMedia'
import {catalogMoney,isCommerceId} from '@/lib/productCatalog/commerce'
import {publicStatusLabel} from '@/lib/artworkStatus'
import {artworkPrintHref} from '@/lib/printRoutes'
import EvolutionMap from './EvolutionMap'
import styles from './Explorer.module.css'

function useRead(url,retain=false){
  const [result,setResult]=useState({})
  const [attempt,retry]=useState(0)
  const cache=useRef(new Map())
  useEffect(()=>{
    if(!url)return
    const controller=new AbortController()
    const task=cache.current.get(url) || fetch(url,{signal:controller.signal}).then(response=>{
      if(!response.ok)throw Error('unavailable')
      return response.json()
    })
    if(retain)cache.current.set(url,task)
    let active=true
    task.then(data=>{if(active)setResult({url,data})}).catch(()=>{
      cache.current.delete(url)
      if(active)setResult({url,error:true})
    })
    return ()=>{active=false;if(!retain)controller.abort()}
  },[url,attempt,retain])
  return {...(url && result.url===url ? result : {}),retry:()=>retry(n=>n+1)}
}

function Gallery({items,title,t}){
  const [i,set]=useState(0)
  const [expanded,expand]=useState(false)
  const dialog=useRef(null)
  const item=items[i] || items[0]
  if(!item)return null
  return <>
    {item.type==='video' ? <video controls src={item.url} preload="metadata"/> :
      <button className={styles.hero} onClick={()=>{expand(true);dialog.current.showModal()}} aria-label={t('Ampliar','Zoom')}>
        <OptimizedImg key={item.url} src={item.url} alt={title} sizes="440px" priority/><ZoomIn size={20}/>
      </button>}
    <dialog ref={dialog} onClick={()=>dialog.current.close()} aria-label={title}>
      <button aria-label={t('Cerrar','Close')}>×</button>
      {expanded && item.type!=="video" && <OptimizedImg key={item.url} src={item.url} alt={title} variant="large"/>}
    </dialog>
    {items.length>1 && <div className={styles.actions}>{items.map((m,j)=>
      <button key={m.url} aria-pressed={i===j} onClick={()=>set(j)}>{m.type==='video'?'▷ ':''}{j+1}</button>)}</div>}
  </>
}

export default function Explorer({rows,entry,media,author,series,country}){
  const {t,lang,locale}=useI18n()
  const {chargeCurrency}=useCurrency()
  const params=useSearchParams()
  const from=params.get('fromPrint')
  const current=rows.findIndex(row=>row.id===entry.id)
  const [index,select]=useState(Math.max(0,current))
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
  return <section id="artwork-versions" className={styles.explorer}>
    <header>
      <div>
        <small>{t('Evolución de la obra','Artwork Evolution')}</small>
        <h2>{label(final)}</h2>
        <p>{[author,series,original?.year,original && publicStatusLabel(original,t)].filter(Boolean).join(' · ')}</p>
      </div>
      <div>
        <p>{t('Recorre los estados documentados de esta obra. Las líneas unen cada estado con la obra en la que se transformó.',
          'Explore the documented states of this work. Lines connect each state to the work it became.')}</p>
        {isCommerceId(from) && <a href={artworkPrintHref(entry.sku,{variant:from,country,lang})}>← {t('Volver al print','Back to print')}</a>}
      </div>
    </header>
    <div className={styles.grid}>
      <EvolutionMap rows={rows} current={index} select={select} offers={market.data} t={t}/>
      <article>
        <nav>
          <button disabled={!index} aria-label={t('Anterior','Previous')} onClick={()=>select(index-1)}><ArrowLeft/></button>
          <small>{t('Estado creativo','Creative state')} {index+1} / {rows.length}</small>
          <button disabled={index===rows.length-1} aria-label={t('Siguiente','Next')} onClick={()=>select(index+1)}><ArrowRight/></button>
        </nav>
        <Gallery key={row.id} items={items} t={t} title={label(row)}/>
        <h3 aria-live="polite">{label(row)}</h3>
        <p>{row.is_historical_version ? t('Estado artístico archivado','Archived artistic state') : t('Obra original final','Final original artwork')}</p>
        {detail.error ? <button onClick={detail.retry}>{t('Reintentar ficha','Retry details')}</button> :
          <p>{data ? [(lang==='en' && (data.technique_en || data.medium_en)) || data.medium,data.dimensions,data.year,
            data.physical_edition_size>1 && t('Edición de ','Edition of ')+data.physical_edition_size].filter(Boolean).join(' · ') : '…'}</p>}
        {offer ? <>
          <a className={styles.cta} href={artworkPrintHref(row.sku,{country,lang})}>{t('Explorar prints de este estado','Explore prints from this state')} <ArrowRight/></a>
          <p>{t('Desde ','From ')+catalogMoney(offer.amount,chargeCurrency,locale)} · {t('Edición abierta','Open edition')}</p>
          <p>{Array.from(new Set([offer.presentation,offer.material].filter(Boolean))).join(' · ').replaceAll(/[_-]/g,' ')}</p>
        </> : market.error ? <button onClick={market.retry}>{t('Reintentar prints','Retry prints')}</button> :
          <p>{!country ? t('Selecciona un país','Select a country') : market.data ? t('Sin prints disponibles','No prints available') : t('Consultando prints…','Checking prints…')}</p>}
        <div className={styles.actions}>
          <button onClick={share}>{copied===row.id ? t('Copiado','Copied') : t('Compartir','Share')}</button>
          {geometry && row.primary_image_url && <WallSpaceLauncher key={row.id} country={country}
            initial={{artworkId:row.id,title:row.title,titleEn:row.title_en,image:row.primary_image_url,geometry}}/>}
        </div>
        <p>{lang==='en' ? data?.description_en || data?.description : data?.description}</p>
        {parent && <p>{t('Se transformó en ','Transformed into ')}<button onClick={()=>select(rows.indexOf(parent))}>{label(parent)}</button></p>}
        <details key={"history-"+row.id}>
          <summary>{t('Procedencia y autenticidad','Provenance & authenticity')}</summary>
          {events?.map((event,i)=><p key={i}>{[event.event_date,event.title,event.description].filter(Boolean).join(' · ')}</p>)}
          <a href={(here ? '' : href)+'#artwork-record'}>{t('Ficha completa','Full record')} · {label(row)} →</a>
        </details>
      </article>
    </div>
    <small>{t('Ficha de la obra','Artwork record')} · {label(entry)}</small>
  </section>
}
