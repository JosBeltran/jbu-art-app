'use client'
import {useState} from 'react'
import {Button,Checkbox,Select,SelectItem,TextInput} from '@carbon/react'
import {authHeaders} from '@/lib/authHeaders'
import {useI18n} from '@/components/I18nProvider'
import {mockupVariant} from '@/lib/productCatalog/configuration'
import OptimizedImg from '@/components/media/OptimizedImg'
import WallArtMockup from './WallArtMockup'
import styles from './ProductCatalog.module.css'

export function commercialGallery(row){
  return (row.product_variant_assets||[]).filter(x=>x.role==='gallery' && x.verified_at && x.art_assets?.public_url)
    .sort((a,b)=>Number(b.is_primary)-Number(a.is_primary)||a.display_order-b.display_order||a.asset_id.localeCompare(b.asset_id))
}

export default function CommercialGallery({row,product,refresh}){
  const {t}=useI18n()
  const [open,setOpen]=useState(false)
  const [busy,setBusy]=useState(false)
  const [feedback,setFeedback]=useState('')
  const [replace,setReplace]=useState('')
  const [names,setNames]=useState([])
  const images=commercialGallery(row)
  const active=images.find(x=>x.is_primary)
  const wall=row.wall_art_mockups
  const source=row.default_commercial_mockup?.source_url || wall?.source_url
  const values=Object.fromEntries(row.product_variant_attribute_values.map(x=>[x.attribute_code,x.text_value??x.enum_value??x.number_value]))
  const editable=row.status!=='archived'
  const origins={admin:t('Imagen personalizada','Custom image'),jbu:'JBU',gelato:'Gelato',prodigi:'Prodigi',other:t('Otro proveedor','Other provider')}
  async function save(action,asset='',form=null){
    setBusy(true)
    let saved=0
    try{
      const data=form ? new FormData(form) : new FormData()
      const files=form ? data.getAll('file') : [null]
      data.set('variantId',row.id)
      data.set('action',action)
      data.set('asset',asset)
      for(const file of files){
        if(file)data.set('file',file)
        if(saved)data.delete('primary')
        const res=await fetch('/api/admin/product-catalog/commercial-image',{method:'POST',headers:await authHeaders(),body:data})
        if(!res.ok){
          const result=await res.json().catch(()=>({}))
          if(result.error==='provider_mismatch')return setFeedback(t('El proveedor no coincide con la variante.','The supplier does not match this variant.'))
          if(result.error==='dynamic_unavailable')return setFeedback(t('Selecciona otra imagen principal. Esta variante no tiene una vista dinámica disponible.','Select another primary image. This variant has no dynamic view.'))
          setFeedback(t('Guardadas','Saved')+' '+saved+' · '+(result.error || res.status))
          return
        }
        saved++
      }
      form?.reset()
      setNames([])
      setReplace('')
      setFeedback(t('Galería actualizada','Gallery updated'))
    }catch{
      setFeedback(t('Revisa la galería antes de reintentar.','Check the gallery before trying again.'))
    }finally{
      try{if(saved)await refresh()}finally{setBusy(false)}
    }
  }
  const preview=(url,label,thumb=url)=><a href={url} target="_blank" rel="noreferrer">
    <OptimizedImg src={thumb} alt={label} sizes="230px" style={{width:'100%',height:'12rem',objectFit:'contain'}} /></a>
  return <details className={styles.details} id={'image-'+row.id} onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>{t('Imágenes comerciales y mockups','Commercial images and mockups')}</summary>
    {open && <>
      <p className={styles.mono}>{row.sku} · {row.provider_product_mappings.map(m=>m.provider_code+' '+m.external_variant_id).join(' · ')}</p>
      <p>{[values.size,values.orientation,values.frame_color,values.frame_properties,values.acrylic_properties,values.jbu_border!=null && t('Margen ','Margin ')+values.jbu_border].filter(Boolean).join(' · ')}</p>
      {feedback && <p role="status">{feedback}</p>}
      <div className={styles.cols}>
        {source && <div><p>{t('Preview actual','Current preview')}</p>{preview(source,product.title_es)}</div>}
        {source && wall && <div><p>JBU · {active?t('Dinámico','Dynamic'):t('Principal','Primary')}</p>
          <WallArtMockup image={source} alt={product.title_es} variant={mockupVariant(row)} framed={['framed_print','framed_canvas'].includes(product.family_code)} fit={wall.fit} borderMm={wall.border_mm} scene="gallery" />
          {editable && active && <Button kind="tertiary" size="sm" disabled={busy} onClick={()=>save('reset')}>{t('Restablecer vista dinámica','Restore dynamic view')}</Button>}
        </div>}
        {images.map((image,index)=>{
          const id=image.asset_id
          const info=image.commercial
          return <div key={id}>
            <strong>{image.is_primary?t('Imagen principal','Primary image'):t('Adicional','Additional')}</strong>
            {preview(image.art_assets.public_url,t(image.alt_es,image.alt_en),info?.thumb)}
            <p>{origins[info?.origin || image.source] || image.source} · {new Date(info?.uploadedAt || image.verified_at).toLocaleDateString()}</p>
            {editable && <div className={styles.row}>
              {!image.is_primary && <>
                <Button size="sm" kind="tertiary" disabled={busy} onClick={()=>save('primary',id)}>{t('Usar como principal','Make primary')}</Button>
                <Button size="sm" kind="ghost" disabled={busy || index<=Number(Boolean(active))} onClick={()=>save('up',id)}>{t('Subir','Move up')}</Button>
                <Button size="sm" kind="ghost" disabled={busy || index===images.length-1} onClick={()=>save('down',id)}>{t('Bajar','Move down')}</Button>
              </>}
              <Button size="sm" kind="ghost" disabled={busy} onClick={()=>{setReplace(id);setNames([])}}>{t('Reemplazar','Replace')}</Button>
              <Button size="sm" kind="danger--ghost" disabled={busy} onClick={()=>{if(confirm(t('¿Quitar de la galería?','Remove from gallery?')))save('remove',id)}}>{t('Eliminar','Remove')}</Button>
            </div>}
          </div>
        })}
      </div>
      {editable && <form key={replace} className={styles.fields} onSubmit={e=>{e.preventDefault();save(replace?'replace':'add',replace,e.currentTarget)}}>
        {replace && <Button kind="ghost" size="sm" disabled={busy} onClick={()=>{setReplace('');setNames([])}}>{t('Cancelar reemplazo','Cancel replacement')}</Button>}
        <label>JPG / PNG / WebP · 4 MB {t('por imagen','per image')}
          <input required type="file" name="file" multiple={!replace} accept="image/jpeg,image/png,image/webp" onChange={e=>setNames([...e.target.files].map(x=>x.name))} /></label>
        {!!names.length && <p style={{overflowWrap:'anywhere'}}>{names.join(' · ')}</p>}
        <Select size="sm" id={'origin-'+row.id} name="source" labelText={t('Origen','Source')}>
          {Object.entries(origins).map(([value,text])=><SelectItem key={value} value={value} text={text} />)}
        </Select>
        {['Es','En'].map(lang=><TextInput key={lang} size="sm" id={lang+row.id} name={'alt'+lang} required maxLength={240} defaultValue={product['title_'+lang.toLowerCase()] || product.title_es} labelText={t('Texto alternativo','Alt text')+' · '+lang.toUpperCase()} />)}
        <Checkbox id={'main-'+row.id} name="primary" labelText={t('Usar la primera como principal','Use first as primary')} defaultChecked={!active} />
        <Checkbox id={'rights-'+row.id} name="confirmed" required labelText={t('Confirmo que corresponden a esta variante y tengo autorización para uso comercial.','I confirm these match the variant and are licensed for commercial use.')} />
        <Button type="submit" disabled={busy} size="sm">{replace?t('Reemplazar imagen','Replace image'):t('Subir imágenes','Upload images')}</Button>
      </form>}
    </>}
  </details>
}
