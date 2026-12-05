'use client'
import {useEffect,useState} from 'react'
import Link from 'next/link'
import {Button,InlineLoading,InlineNotification,Tag} from '@carbon/react'
import {useI18n} from '@/components/I18nProvider'
import {authHeaders} from '@/lib/authHeaders'
import styles from '@/app/(account)/profile/Profile.module.css'
export default function MyComments(){
  const {t,lang,locale}=useI18n()
  const [state,setState]=useState({rows:[],loading:true,error:false,nextOffset:null})
  const [retry,setRetry]=useState(0)
  useEffect(()=>{
    const controller=new AbortController()
    authHeaders().then(headers=>fetch('/api/account/comments',{headers,cache:'no-store',signal:controller.signal}))
      .then(async r=>{if(!r.ok)throw new Error();return r.json()})
      .then(data=>setState({...data,loading:false,error:false}))
      .catch(()=>{if(!controller.signal.aborted)setState(s=>({...s,loading:false,error:true}))})
    return ()=>controller.abort()
  },[retry])
  async function more(){
    setState(s=>({...s,loading:true,error:false}))
    try{
      const r=await fetch('/api/account/comments?offset='+state.nextOffset,{headers:await authHeaders(),cache:'no-store'})
      if(!r.ok)throw new Error()
      const data=await r.json()
      setState(s=>({...data,rows:[...s.rows,...data.rows],loading:false,error:false}))
    }catch{setState(s=>({...s,loading:false,error:true}))}
  }
  return <section className={styles.page}><h1 className={styles.title}>{t('Mis comentarios','My comments')}</h1>
    {state.loading && <InlineLoading description={t('Cargando comentarios…','Loading comments…')}/>}
    {state.error && <><InlineNotification kind="error" hideCloseButton title={t('No se pudieron cargar tus comentarios','Your comments could not be loaded')}/><Button kind="tertiary" onClick={()=>setRetry(v=>v+1)}>{t('Reintentar','Retry')}</Button></>}
    {!state.loading && !state.error && !state.rows.length && <p className={styles.panel}>{t('Todavía no has publicado comentarios.','You have not posted any comments yet.')}</p>}
    <div className={styles.list}>{state.rows.map(row=><article key={row.id} className={styles.comment}>
      <header><span>{new Date(row.created_at).toLocaleDateString(locale)}</span><Tag type={row.moderation_status==='APPROVED'?'green':'gray'}>{row.moderation_status==='APPROVED'?t('Publicado','Published'):row.moderation_status==='PENDING'?t('En revisión','Under review'):t('No publicado','Not published')}</Tag></header>
      <p>{row.body}</p>{row.artworks?.sku && <Button as={Link} kind="ghost" size="sm" href={'/artwork/'+encodeURIComponent(row.artworks.sku)}>{lang==='en'?row.artworks.title_en || row.artworks.title:row.artworks.title}</Button>}
    </article>)}</div>
    {state.nextOffset!==null && <Button kind="tertiary" disabled={state.loading} onClick={more}>{t('Mostrar más','Show more')}</Button>}
  </section>
}