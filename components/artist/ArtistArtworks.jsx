'use client'
import {useEffect,useState} from 'react'
import {useSearchParams} from 'next/navigation'
import Link from 'next/link'
import {Button,Checkbox,InlineLoading,InlineNotification,Select,SelectItem,TextInput,TextArea,NumberInput,Tag} from '@carbon/react'
import {Add,Edit,ArrowRight} from '@carbon/icons-react'
import {useI18n} from '@/components/I18nProvider'
import {authHeaders} from '@/lib/authHeaders'
import styles from './ArtistWorkspace.module.css'
const empty=()=>({title:'',title_en:'',artwork_kind:'PAINTING',year:new Date().getFullYear(),medium:'',dimensions:'',description:'',base_price_mxn:0})
async function request(url,body){
  const response=await fetch(url,{headers:{...await authHeaders(),...(body && !(body instanceof FormData)?{'Content-Type':'application/json'}:{})},cache:'no-store',...(body?{method:'POST',body:body instanceof FormData?body:JSON.stringify(body)}:{})})
  const result=await response.json();if(!response.ok)throw new Error(result.error);return result
}
export default function ArtistArtworks(){
  const {t,lang}=useI18n(),params=useSearchParams()
  const [rows,setRows]=useState([]),[next,setNext]=useState(null),[busy,setBusy]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState('')
  const [editing,setEditing]=useState(null),[draft,setDraft]=useState(empty),[file,setFile]=useState(null)
  const [sizeData,setSizeData]=useState(null),[codes,setCodes]=useState([]),[orientation,setOrientation]=useState('portrait')
  useEffect(()=>{
    let active=true
    request('/api/artist/artworks'+(params.get('id')?'?id='+encodeURIComponent(params.get('id')):''))
      .then(data=>{if(active){setRows(data.rows);setNext(data.nextOffset)}}).catch(()=>{if(active)setError(t('No se pudieron cargar tus obras.','Your artworks could not be loaded.'))}).finally(()=>{if(active)setBusy(false)})
    return()=>{active=false}
  },[params,t])
  const change=(key,value)=>setDraft(s=>({...s,[key]:value}))
  async function open(row){
    setEditing(row);setDraft(Object.fromEntries(Object.keys(empty()).map(key=>[key,row[key] ?? empty()[key]])));setFile(null);setMessage('');setError('');setSizeData(null);setCodes([])
    try{setSizeData(await request('/api/artist/artworks/sizes?artwork='+row.id))}catch{setError(t('No se pudieron cargar los tamaños.','Print sizes could not be loaded.'))}
  }
  async function save(event){
    event.preventDefault();setBusy(true);setError('');setMessage('')
    try{
      let image
      if(editing?.id==='new'){
        if(!file)throw new Error('image_required')
        const form=new FormData();form.set('file',file);image=(await request('/api/artist/artworks/image',form)).url
      }
      const data=await request('/api/artist/artworks',{fields:{...draft,year:Number(draft.year),base_price_mxn:Number(draft.base_price_mxn)},...(editing?.id==='new'?{image}:{id:editing.id})})
      setRows(s=>[data.row,...s.filter(r=>r.id!==data.row.id)]);setEditing(data.row);setMessage(t('Obra guardada.','Artwork saved.'))
      setSizeData(await request('/api/artist/artworks/sizes?artwork='+data.row.id))
    }catch{setError(t('No se pudo guardar la obra. Revisa los campos y tu imagen.','The artwork could not be saved. Check the fields and image.'))}finally{setBusy(false)}
  }
  async function sizes(){
    setBusy(true);setError('')
    try{await request('/api/artist/artworks/sizes',{artwork:editing.id,codes,orientation});setSizeData(await request('/api/artist/artworks/sizes?artwork='+editing.id));setCodes([]);setMessage(t('Tamaños preparados sin activar venta.','Print sizes prepared without enabling sales.'))}catch{setError(t('No se pudieron preparar los tamaños.','Print sizes could not be prepared.'))}finally{setBusy(false)}
  }
  async function more(){setBusy(true);try{const data=await request('/api/artist/artworks?offset='+next);setRows(s=>[...s,...data.rows]);setNext(data.nextOffset)}catch{setError(t('No se pudieron cargar más obras.','More artworks could not be loaded.'))}finally{setBusy(false)}}
  return <section className={styles.page}>
    <header className={styles.header}><h1>{t('Inventario de obras','Artwork inventory')}</h1><Button renderIcon={Add} disabled={busy} onClick={()=>{setEditing({id:'new'});setDraft(empty());setFile(null);setSizeData(null);setError('');setMessage('')}}>{t('Nueva obra','New artwork')}</Button></header>
    {busy && <InlineLoading description={t('Cargando…','Loading…')}/>}{error && <InlineNotification kind="error" hideCloseButton title={error}/>}{message && <InlineNotification kind="success" hideCloseButton title={message}/>}
    {editing && <form className={styles.form} onSubmit={save}>
      <h2 className={styles.wide}>{editing.id==='new'?t('Nueva obra en borrador','New artwork draft'):t('Editar obra','Edit artwork')}</h2>
      <TextInput id="artist-title" labelText={t('Título','Title')} required value={draft.title} onChange={e=>change('title',e.target.value)}/>
      <TextInput id="artist-title-en" labelText={t('Título en inglés','English title')} value={draft.title_en} onChange={e=>change('title_en',e.target.value)}/>
      <Select id="artist-kind" labelText={t('Tipo de obra','Artwork type')} value={draft.artwork_kind} onChange={e=>change('artwork_kind',e.target.value)}><SelectItem value="PAINTING" text={t('Pintura','Painting')}/><SelectItem value="PHOTOGRAPHY" text={t('Fotografía','Photography')}/></Select>
      <NumberInput id="artist-year" label={t('Año','Year')} value={draft.year} min={1000} max={9999} onChange={(_e,{value})=>change('year',value)}/>
      <TextInput id="artist-medium" labelText={t('Técnica','Medium')} value={draft.medium} onChange={e=>change('medium',e.target.value)}/>
      <TextInput id="artist-dimensions" labelText={t('Dimensiones','Dimensions')} value={draft.dimensions} onChange={e=>change('dimensions',e.target.value)}/>
      <NumberInput id="artist-price" label={t('Precio base · MXN','Base price · MXN')} value={draft.base_price_mxn} min={0} onChange={(_e,{value})=>change('base_price_mxn',value)}/>
      {editing.id==='new' && <label>{t('Imagen JPG, PNG o WebP · hasta 15 MB','JPG, PNG or WebP image · up to 15 MB')}<input type="file" accept="image/jpeg,image/png,image/webp" required onChange={e=>setFile(e.target.files?.[0] || null)}/></label>}
      <TextArea className={styles.wide} id="artist-description" labelText={t('Descripción','Description')} value={draft.description} onChange={e=>change('description',e.target.value)}/>
      <div className={`${styles.actions} ${styles.wide}`}><Button type="submit" disabled={busy}>{t('Guardar','Save')}</Button><Button kind="ghost" type="button" onClick={()=>setEditing(null)}>{t('Cerrar','Close')}</Button></div>
    </form>}
    {editing && editing.id!=='new' && sizeData && <section className={styles.status}><h2>{t('Tamaños para Product Studio','Product Studio sizes')}</h2>
      <p>{sizeData.prints.length} {t('tamaños preparados','prepared print sizes')}</p>
      <Select id="artist-size-orientation" labelText={t('Orientación','Orientation')} value={orientation} onChange={e=>setOrientation(e.target.value)}><SelectItem value="portrait" text={t('Vertical','Portrait')}/><SelectItem value="landscape" text={t('Horizontal','Landscape')}/></Select>
      <div className={styles.sizes}>{sizeData.sizes.map(size=><Checkbox key={size.code} id={'artist-size-'+size.code} labelText={`${size.width_mm} × ${size.height_mm} mm`} checked={codes.includes(size.code)} onChange={(_e,{checked})=>setCodes(s=>checked?[...s,size.code]:s.filter(c=>c!==size.code))}/>)}</div>
      <div className={styles.actions}><Button disabled={busy || !codes.length} onClick={sizes}>{t('Preparar tamaños en borrador','Prepare draft sizes')}</Button><Button kind="tertiary" as={Link} href="/studio/product-studio" renderIcon={ArrowRight}>Product Studio</Button></div>
    </section>}
    <table className={styles.table}><thead><tr><th>{t('Obra','Artwork')}</th><th>{t('Tipo','Type')}</th><th>{t('Estado','Status')}</th><th>{t('Editar','Edit')}</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}>
      <td><div className={styles.identity}><img className={styles.image} src={row.primary_image_url} alt=""/><span>{lang==='en'?row.title_en || row.title:row.title}<small>{row.sku}</small></span></div></td>
      <td>{row.artwork_kind==='PHOTOGRAPHY'?t('Fotografía','Photography'):t('Pintura','Painting')}</td><td><Tag type="gray">{row.status==='DRAFT'?t('Borrador','Draft'):row.availability_status==='SOLD'?t('Vendida','Sold'):row.status}</Tag></td>
      <td><Button kind="ghost" hasIconOnly renderIcon={Edit} iconDescription={t('Editar obra','Edit artwork')} disabled={busy} onClick={()=>open(row)}/></td>
    </tr>)}</tbody></table>
    {!busy && !error && !rows.length && <p>{t('Aún no tienes obras registradas.','You have no registered artworks yet.')}</p>}
    {next!==null && <Button kind="tertiary" disabled={busy} onClick={more}>{t('Mostrar más','Show more')}</Button>}
  </section>
}