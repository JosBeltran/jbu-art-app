'use client'
import {useEffect,useState} from 'react'
import {useSearchParams} from 'next/navigation'
import Link from 'next/link'
import {Button,InlineLoading,InlineNotification,TextInput,TextArea,Tag} from '@carbon/react'
import {Edit,Add} from '@carbon/icons-react'
import {useI18n} from '@/components/I18nProvider'
import {authHeaders} from '@/lib/authHeaders'
import styles from './ArtistWorkspace.module.css'
export default function ArtistProducts(){
  const {t}=useI18n(),params=useSearchParams(),[state,setState]=useState({rows:[],loading:true,error:false,nextOffset:null}),[draft,setDraft]=useState(null),[saved,setSaved]=useState(false)
  async function request(url,body){const r=await fetch(url,{headers:{...await authHeaders(),...(body?{'Content-Type':'application/json'}:{})},cache:'no-store',...(body?{method:'POST',body:JSON.stringify(body)}:{})});if(!r.ok)throw new Error();return r.json()}
  useEffect(()=>{let active=true;request('/api/artist/products'+(params.get('id')?'?id='+encodeURIComponent(params.get('id')):''))
    .then(data=>{if(active)setState({...data,loading:false,error:false})}).catch(()=>{if(active)setState(s=>({...s,loading:false,error:true}))});return()=>{active=false}},[params])
  async function save(e){e.preventDefault();setState(s=>({...s,loading:true,error:false}));setSaved(false);try{const data=await request('/api/artist/products',draft);setState(s=>({...s,rows:s.rows.map(r=>r.id===data.row.id?data.row:r),loading:false}));setDraft(null);setSaved(true)}catch{setState(s=>({...s,loading:false,error:true}))}}
  async function more(){setState(s=>({...s,loading:true}));try{const data=await request('/api/artist/products?offset='+state.nextOffset);setState(s=>({...data,rows:[...s.rows,...data.rows],loading:false,error:false}))}catch{setState(s=>({...s,loading:false,error:true}))}}
  return <section className={styles.page}><header className={styles.header}><h1>{t('Productos','Products')}</h1><Button as={Link} href="/studio/product-studio" renderIcon={Add}>Product Studio</Button></header>
    {state.loading && <InlineLoading description={t('Cargando…','Loading…')}/>}{state.error && <InlineNotification kind="error" hideCloseButton title={t('No se pudo completar la operación.','The operation could not be completed.')}/>}{saved && <InlineNotification kind="success" hideCloseButton title={t('Producto guardado.','Product saved.')}/>}
    {draft && <form className={styles.form} onSubmit={save}>{['title_es','title_en'].map((key,i)=><TextInput key={key} id={'artist-product-'+key} required={i===0} labelText={i===0?t('Título en español','Spanish title'):t('Título en inglés','English title')} value={draft[key]} onChange={e=>setDraft(s=>({...s,[key]:e.target.value}))}/>)}
      {['description_es','description_en'].map((key,i)=><TextArea key={key} id={'artist-product-'+key} labelText={i===0?t('Descripción en español','Spanish description'):t('Descripción en inglés','English description')} value={draft[key]} onChange={e=>setDraft(s=>({...s,[key]:e.target.value}))}/>)}
      <div className={styles.actions}><Button type="submit" disabled={state.loading}>{t('Guardar borrador','Save draft')}</Button><Button kind="ghost" onClick={()=>setDraft(null)}>{t('Cancelar','Cancel')}</Button></div></form>}
    <table className={styles.table}><thead><tr><th>{t('Producto','Product')}</th><th>{t('Familia','Family')}</th><th>{t('Estado','Status')}</th><th>{t('Editar','Edit')}</th></tr></thead><tbody>{state.rows.map(row=><tr key={row.id}><td>{row.title_es}<small>{row.sku}</small></td><td>{row.family_code}</td><td><Tag type="gray">{row.status==='draft'?t('Borrador','Draft'):row.status}</Tag></td><td><Button kind="ghost" hasIconOnly iconDescription={t('Editar borrador','Edit draft')} renderIcon={Edit} disabled={state.loading || row.status!=='draft' || Boolean(row.legacy_source)} onClick={()=>{setDraft({id:row.id,title_es:row.title_es || '',title_en:row.title_en || '',description_es:row.description_es || '',description_en:row.description_en || ''});setSaved(false)}}/></td></tr>)}</tbody></table>
    {!state.loading && !state.error && !state.rows.length && <p>{t('Aún no tienes productos vinculados.','You have no linked products yet.')}</p>}{state.nextOffset!==null && <Button kind="tertiary" disabled={state.loading} onClick={more}>{t('Mostrar más','Show more')}</Button>}
  </section>
}