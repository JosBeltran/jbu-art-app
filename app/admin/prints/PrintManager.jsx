'use client'

/* eslint-disable @next/next/no-img-element -- Admin thumbnails use existing public artwork media URLs. */
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Button, Checkbox, ComboBox, InlineLoading, InlineNotification, Link, Pagination, Search,
  Select, SelectItem, Tag, TextArea, TextInput, Tile,
} from '@carbon/react'
import OptimizedImg from '@/components/media/OptimizedImg'
import ShippingPolicyField from '@/components/admin/ShippingPolicyField'
import ShippingCountriesField from '@/components/admin/ShippingCountriesField'
import PrintAssetGenerator from '@/components/admin/PrintAssetGenerator'
import PrintProductionPanel, { printProductionLabel } from '@/components/admin/PrintProductionPanel'
import { Add } from '@carbon/icons-react'
import { useI18n } from '@/components/I18nProvider'
import PrintGalleryEditor from './PrintGalleryEditor'
import ImageUploader from '@/app/admin/artworks/components/ImageUploader'
import { authHeaders } from '@/lib/authHeaders'
import { firstFlaggedPrintImage } from '@/lib/printImages'
import { nextPrintForm, printForm, PRINT_EDITIONS, PRINT_FINISHES } from '@/lib/printManager'
import styles from './PrintManager.module.css'
import { artworkPrintCoverage, PRINT_SIZE_CATALOG } from '@/lib/artworkPrintSizes'
import ArtworkPrintMasterUpload from '@/components/admin/ArtworkPrintMasterUpload'
import {printBorderLabel} from '@/lib/printPresentation'
import PreviewRepair from './PreviewRepair'
import {canPreparePreview,hasPendingPrimaryPreview} from '@/lib/missingPrintPreview'
import PrintVariantCounts from './PrintVariantCounts'
import ArtworkPrintCoverage from './ArtworkPrintCoverage'

async function requestPrints(query = '', options = {}) {
  const response = await fetch('/api/admin/prints' + query, {
    ...options,
    headers: { ...await authHeaders(), ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
    cache: 'no-store',
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error)
  return data
}

function errorText(error, t) {
  const messages = {
    invalid_shipping_countries: t('Selecciona países válidos para envío.', 'Choose valid shipping countries.'),
    duplicate_print_sku: t('Este SKU ya está en uso.', 'This SKU is already in use.'),
    invalid_print_image: t('Selecciona una imagen pública de la obra o sube una imagen.', 'Choose a public artwork image or upload an image.'),
    invalid_print_orientation:t('Confirma la orientación real de la imagen.','Confirm the actual image orientation.'),
    invalid_print_border:t('Revisa el valor y la unidad del borde.','Check the border value and unit.'),
    invalid_print_size: t('Selecciona un tamaño normalizado válido.', 'Choose a valid normalized size.'),
    required_print_fields: t('Escribe el título y el tamaño del print.', 'Enter the print title and size.'),
    invalid_print_price: t('Escribe un precio positivo con hasta dos decimales.', 'Enter a positive price with up to two decimal places.'),
    invalid_print_edition_size: t('Indica el total de ejemplares de la edición limitada.', 'Enter the total number of copies in the limited edition.'),
    invalid_print_inventory: t('Revisa el límite de la edición y las unidades vendidas.', 'Check the edition limit and units already sold.'),
    invalid_print_sort: t('El orden debe ser un número entero positivo o cero.', 'Sort order must be zero or a positive integer.'),
    invalid_print_currency: t('La moneda base de los prints es MXN.', 'The base currency for prints is MXN.'),
    print_retry_conflict: t('El print ya se guardó con otros valores. Cierra el formulario y vuelve a cargar la lista.', 'This print was saved with different values. Close the form and reload the list.'),
    print_specs_locked: t('Para modificar la imagen o el papel, guarda una nueva revisión de la vista previa.', 'To change the image or paper, save a new preview revision.'),
    print_parent_disabled: t('Habilita “Disponible para impresiones” en la ficha de la versión anterior y guarda la obra antes de publicar el print.', 'Enable “Available for prints” on the earlier version and save the artwork before publishing the print.'),
    print_identity_locked: t('Duplica el print para cambiar la obra o el tipo de edición.', 'Duplicate the print to change its artwork or edition type.'),
    unauthorized: t('Vuelve a iniciar sesión.', 'Sign in again.'),
    forbidden: t('Se requiere el rol de administrador.', 'The administrator role is required.'),
  }
  return messages[error] || t('No se pudo completar la operación. Revisa los datos y vuelve a intentar.', 'The operation could not be completed. Check the values and try again.')
}

function PrintForm({ editor, setEditor, artworks, byArtwork, onSave, onClose, busy, t }) {
  const { fields, create, locked } = editor
  const [media, setMedia] = useState(null)
  const [mediaError, setMediaError] = useState(false)
  const [uploading, setUploading] = useState(false)
  const parent = byArtwork.get(fields.artwork_id)
  const label = item => item ? [item.title, item.title_en !== item.title && item.title_en, item.sku].filter(Boolean).join(' · ') : ''
  const change = values => setEditor(previous => Object.entries(values).every(([key,value])=>JSON.stringify(previous.fields[key])===JSON.stringify(value)) ? previous : { ...previous, fields: { ...previous.fields, ...values } })

  useEffect(() => {
    if (!fields.artwork_id) return
    const controller = new AbortController()
    const artworkId = fields.artwork_id
    requestPrints('?artwork=' + encodeURIComponent(artworkId), { signal: controller.signal }).then(result => {
      setMedia({ ...result, artworkId })
      setMediaError(false)
    }).catch(() => {
      if (!controller.signal.aborted) {
        setMedia({ artworkId })
        setMediaError(true)
      }
    })
    return () => controller.abort()
  }, [fields.artwork_id])

  const mediaCurrent = media?.artworkId === fields.artwork_id
  const gallery = mediaCurrent ? media.gallery || [] : []
  const provenance = mediaCurrent ? media.provenance || [] : []
  const images = [
    ...(parent?.primary_image_url ? [{ key: 'primary', url: parent.primary_image_url, label: t('Imagen principal de la obra', 'Artwork primary image') }] : []),
    ...gallery.map((row, i) => ({ key: 'gallery:' + row.id, url: row.image_url, label: t('Galería', 'Gallery') + ' ' + (i + 1) })),
    ...provenance.filter(row => row.image_url).map((row, i) => ({ key: 'provenance:' + row.id, url: row.image_url, label: t('Procedencia pública', 'Public provenance') + ' ' + (i + 1) })),
  ]
  const preview = fields.image_key === 'upload' ? fields.image_url :
    images.find(image => image.key === fields.image_key)?.url ||
    firstFlaggedPrintImage(gallery) || parent?.primary_image_url
  const unavailable = Boolean(fields.image_key && fields.image_key !== 'upload' &&
    !images.some(image => image.key === fields.image_key))
  const disabled = busy || uploading
  const parentPrintsDisabled = fields.is_active && parent?.is_historical_version && parent.allows_prints !== true
  const field = (key, title, props = {}) => <TextInput id={'print-' + key} labelText={title}
    value={fields[key]} onChange={event => change({ [key]: event.target.value })} {...props} />

  return (
    <Tile className={styles.editor}>
      <h2>{create ? t('Nuevo print', 'New print') : t('Editar print', 'Edit print')}</h2>
      <form onSubmit={event => {
        event.preventDefault()
        if (disabled || parentPrintsDisabled) return
        onSave(event.nativeEvent.submitter?.value || 'close')
      }}>
        <fieldset disabled={disabled} className={styles.fieldset}>
          <ComboBox id="print-artwork" titleText={t('Obra original', 'Parent artwork')}
            placeholder={t('Buscar por título o SKU', 'Search by title or SKU')}
            items={artworks} selectedItem={parent || null} itemToString={label}
            itemToElement={item => <span className={styles.option}>
              {item.primary_image_url && <img className={styles.icon} src={item.primary_image_url} alt="" />}
              {label(item)}
            </span>}
            shouldFilterItem={({ item, inputValue }) => label(item).toLowerCase().includes((inputValue || '').toLowerCase())}
            disabled={!create} onChange={({ selectedItem }) => {
              const id = selectedItem?.id || ''
              if (id !== fields.artwork_id) change({ artwork_id: id, image_key: '', image_url: '' })
            }} />
          {!create && <p>{t('Para cambiar la obra o el tipo de edición, duplica esta variante.', 'Duplicate this variant to change its artwork or edition type.')}</p>}
          <div className={styles.fields}>
            {field('title', t('Título comercial (ES)', 'Commercial title (ES)'), { required: true, maxLength: 200 })}
            {field('size', t('Tamaño o medidas', 'Size or dimensions'), { required: true, disabled: locked, maxLength: 120, placeholder: 'A3 · 29.7 × 42 cm' })}
            <Select id="print-size-code" labelText={t('Tamaño habilitado para discovery', 'Size enabled for discovery')}
              value={fields.size_code || ''} disabled={locked} onChange={event => change({ size_code: event.target.value,...(!fields.size || fields.size===fields.size_code ? {size:event.target.value} : {}) })}>
              <SelectItem value="" text={t('Sin tamaño normalizado', 'No normalized size')} />
              {Object.entries(PRINT_SIZE_CATALOG).map(([code, preset]) => <SelectItem key={code} value={code}
                text={`${preset.label || code} · ${preset.mm.join(' × ')} mm`} />)}
            </Select>
            <Select id="print-orientation" labelText={t('Orientación de esta presentación','Presentation orientation')} value={fields.orientation || ''} disabled={locked}
              onChange={event=>change({orientation:event.target.value})}>
              <SelectItem value="" text={t('Detectar desde la imagen','Detect from image')} />
              <SelectItem value="portrait" text={t('Vertical','Portrait')} /><SelectItem value="landscape" text={t('Horizontal','Landscape')} /><SelectItem value="square" text={t('Cuadrada','Square')} />
            </Select>
            <Select id="print-border-unit" labelText={t('Borde incluido en los archivos','Border included in the files')} value={fields.border_unit || 'none'} disabled={locked}
              onChange={event=>change({border_unit:event.target.value,border_value:event.target.value==='none' ? 0 : fields.border_value || 5})}>
              <SelectItem value="none" text={t('Sin borde añadido','No added border')} /><SelectItem value="percent" text={t('Porcentaje del lado corto por borde','Percent of the short side per edge')} /><SelectItem value="mm" text={t('Milímetros por borde','Millimetres per edge')} />
            </Select>
            {fields.border_unit!=='none' && field('border_value',t('Borde mínimo por lado','Minimum border per edge'),{type:'number',min:0,max:fields.border_unit==='percent' ? 49 : 500,step:0.1,disabled:locked})}
            <Select id="print-finish" labelText={t('Acabado', 'Finish')} value={fields.finish} disabled={locked}
              onChange={event => change({ finish: event.target.value })}>
              {PRINT_FINISHES.map((value, i) => <SelectItem key={value} value={value}
                text={[t('Papel Fine Art', 'Fine Art Paper'), t('Lienzo', 'Canvas'), t('Brillante', 'Gloss'), t('Mate', 'Matte'), t('Resina', 'Resin')][i]} />)}
            </Select>
            {field('paper_type', t('Papel', 'Paper'), { maxLength: 200, disabled: locked })}
          </div>
          <details className={styles.legacy}><summary>{t('Datos anteriores de venta y logistica (opcional)','Previous sales and shipping data (optional)')}</summary><div className={styles.fields}>            {field('title_en', t('Título comercial (EN)', 'Commercial title (EN)'), { maxLength: 200 })}
            <TextArea id="print-description" labelText={t('Descripción (ES)', 'Description (ES)')}
              value={fields.description} maxLength={10000} onChange={event => change({ description: event.target.value })} />
            <TextArea id="print-description-en" labelText={t('Descripción (EN)', 'Description (EN)')}
              value={fields.description_en} maxLength={10000} onChange={event => change({ description_en: event.target.value })} />
            <Select id="print-edition" labelText={t('Tipo de edición', 'Edition type')} value={fields.edition_type}
              disabled={!create} onChange={event => change({ edition_type: event.target.value })}>
              <SelectItem value="OPEN" text={t('Abierta', 'Open Edition')} />
              <SelectItem value="LIMITED" text={t('Limitada', 'Limited Edition')} />
            </Select>
            {fields.edition_type === 'LIMITED' && field('max_edition_size', t('Tiraje total', 'Edition size'),
              { type: 'number', required: true, min: 1, step: 1 })}
            <ShippingPolicyField id="print-shipping-policy" kind="print" item={{...fields,artwork:parent}} value={fields.shipping_policy_ids} onChange={value=>change({shipping_policy_ids:value})} disabled={disabled}/><ShippingCountriesField parentCountries={parent?.allowed_shipping_countries} id="print-shipping-countries" value={fields.allowed_shipping_countries} onChange={value => change({ allowed_shipping_countries: value })} disabled={disabled} />
            {field('framing', t('Enmarcado', 'Framing'), { maxLength: 200 })}
            {field('price', t('Precio base', 'Base price'), { type: 'number', min: '0', step: '0.01' })}
            <Select id="print-currency" labelText={t('Moneda base', 'Base currency')} value={fields.currency} disabled>
              <SelectItem value="MXN" text="MXN" />
            </Select>
            {field('sku', 'SKU', { maxLength: 100 })}
            {field('sort_order', t('Orden de presentación', 'Display order'), { type: 'number', min: 0, step: 1 })}
</div></details>
          {parent && !locked && <div className={styles.media}>
            <Select id="print-image" labelText={t('Imagen del print', 'Print image')} value={fields.image_key}
              onChange={event => change({ image_key: event.target.value })}>
              <SelectItem value="" text={t('Automática', 'Automatic')} />
              {unavailable && <SelectItem value={fields.image_key} text={t('Referencia guardada', 'Saved reference')} />}
              {images.map(image => <SelectItem key={image.key} value={image.key} text={image.label} />)}
              <SelectItem value="upload" text={t('Imagen cargada', 'Uploaded image')} />
            </Select>
            {!mediaCurrent && <InlineLoading description={t('Cargando imágenes…', 'Loading images…')} />}
            {mediaCurrent && mediaError && <p role="alert">{t('No se pudieron cargar las imágenes de galería y procedencia.', 'Gallery and provenance images could not be loaded.')}</p>}
            {fields.image_key === 'upload' ?
              <ImageUploader key={fields.artwork_id} currentUrl={fields.image_url} pathPrefix="artwork-images/prints" strictImageTypes
                onUploadStateChange={setUploading}
                onUploadComplete={url => change({ image_url: url })} /> :
              preview && <img className={styles.preview} src={preview} alt={t('Vista previa del print', 'Print preview')} />}
          </div>}
          <Checkbox id="print-active" checked={fields.is_active} labelText={t('Disponible para discovery al guardar', 'Available for discovery on save')}
            onChange={(_event, { checked }) => change({ is_active: checked })} />
          {parentPrintsDisabled && <p role="alert">
            {errorText('print_parent_disabled', t)}{' '}
            <Link href={'/admin/artworks/' + parent.id + '/edit'}>{t('Editar versión', 'Edit version')}</Link>
          </p>}
          {fields.is_active && parent && !parent.is_historical_version && parent.allows_prints !== true && <p>{t(
            'Publicar también habilita las impresiones de esta obra.',
            'Publishing also enables prints for this artwork.'
          )}</p>}
          <div className={styles.actions}>
            <Button type="submit" value="files" kind="secondary" disabled={!parent || disabled || parentPrintsDisabled}>{t('Guardar y preparar archivos','Save and prepare files')}</Button>
            <Button type="submit" value="close" disabled={!parent || disabled || parentPrintsDisabled}>{t('Guardar y cerrar', 'Save and close')}</Button>
            <Button type="submit" kind="secondary" value="another" disabled={!parent || disabled || parentPrintsDisabled}>{t('Guardar y agregar otro', 'Save and add another')}</Button>
            <Button type="submit" kind="secondary" value="duplicate" disabled={!parent || disabled || parentPrintsDisabled}>{t('Guardar y duplicar', 'Save and duplicate')}</Button>
            <Button type="button" kind="ghost" onClick={onClose}>{t('Cancelar', 'Cancel')}</Button>
          </div>
        </fieldset>
      </form>
    </Tile>
  )
}

export default function PrintManager({ initialArtwork, initialVariant, initialCoverage = false }) {
  const { t } = useI18n()
  const [data, setData] = useState({ variants: [], artworks: [] })
  const [loading, setLoading] = useState(true)
  const [coverage, setCoverage] = useState(initialCoverage)
  const [coverageId, setCoverageId] = useState(initialCoverage ? initialArtwork || '' : '')
  const [editor, setEditor] = useState(null)
  const [tab,setTab]=useState('details')
  const [generator, setGenerator] = useState(null)
  const [showGenerator, setShowGenerator] = useState(false)
  const [busy, setBusy] = useState(false)
  const submission = useRef(false)
  const editorAnchor = useRef(null)
  const [notice, setNotice] = useState(null)
  const [query, setQuery] = useState('')
  const [edition, setEdition] = useState('')
  const [size, setSize] = useState('')
  const [repair,setRepair]=useState(null)
  const [previewFilter,setPreviewFilter]=useState('')
  const [status, setStatus] = useState('')
  const [parentFilter, setParentFilter] = useState(initialArtwork)
  const [pagination, setPagination] = useState({ page: 1, pageSize: 12 })
  const byArtwork = useMemo(() => new Map(data.artworks.map(a => [a.id, a])), [data.artworks])
  const coverageRows = useMemo(()=>coverage ? artworkPrintCoverage(data.artworks,data.variants) : [], [coverage,data])
  const sizes = [...new Set(data.variants.map(v => v.size).filter(Boolean))].sort()
  const editedVariant = editor && !editor.create && data.variants.find(row => row.id === editor.id)
  const filtered = data.variants.filter(v => {
    const parent = byArtwork.get(v.artwork_id)
    const searchable = [v.title, v.title_en, v.sku, parent?.title, parent?.title_en, parent?.sku].filter(Boolean).join(' ').toLowerCase()
    return searchable.includes(query.trim().toLowerCase()) && (!edition || v.edition_type === edition) &&
      (!size || v.size === size) && (!status || v.is_active === (status === 'active')) &&
      (!previewFilter || (previewFilter==='primary' ? hasPendingPrimaryPreview(v,parent) : canPreparePreview(v,parent))) &&
      (!parentFilter || v.artwork_id === parentFilter)
  })
  const { pageSize } = pagination
  const page = Math.min(pagination.page, Math.max(1, Math.ceil(filtered.length / pageSize)))
  const visible = filtered.slice((page - 1) * pageSize, page * pageSize)
  const countKey=coverage || editor || generator || showGenerator ? '' : visible.map(row=>row.id).join(',')
  const [summary,setSummary]=useState(null)
  const [revision,setRevision]=useState(0)
  const currentCounts=summary?.key===countKey && summary.revision===revision ? summary : null
  useEffect(()=>{
    if(!countKey)return
    const controller=new AbortController()
    const timer=setTimeout(()=>{
      requestPrints('?variantCounts='+countKey,{signal:controller.signal}).then(counts=>{
        if(!controller.signal.aborted)setSummary({key:countKey,revision,counts})
      }).catch(()=>{
        if(!controller.signal.aborted)setSummary({key:countKey,revision,error:true})
      })
    },150)
    return ()=>{clearTimeout(timer);controller.abort()}
  },[countKey,revision])


  useEffect(() => {
    const controller = new AbortController()
    requestPrints('', { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return
      setData(result)
      const variant = initialVariant && result.variants.find(row => row.id === initialVariant)
      if (variant) setEditor({
        id: variant.id, create: false, locked: Boolean(variant.production?.layout?.algorithmVersion), fields: printForm(variant, result.artworks.find(row => row.id === variant.artwork_id)),
      })
    }).catch(error => {
      if (!controller.signal.aborted) setNotice({ error: error.message })
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [initialVariant])

  useEffect(() => { if (editor?.id) editorAnchor.current?.focus() }, [editor?.id])

  function open(row, duplicate = false, section='details', artworkId=parentFilter, suggestedSize='') {
    setTab(section)
    const parent = byArtwork.get(row?.artwork_id || artworkId)
    const fields = printForm(row, parent)
    if (coverage && !row) Object.assign(fields, {
      title:parent?.title.slice(0,200) || '', size:suggestedSize, size_code:suggestedSize,
      image_key:parent?.primary_image_url ? 'primary' : '',
    })
    setNotice(null)
    setGenerator(null)
    setShowGenerator(false)
    setEditor({
      id: row && !duplicate ? row.id : crypto.randomUUID(), create: !row || duplicate,
      locked: !duplicate && Boolean(row?.production?.layout?.algorithmVersion),
      fields: duplicate ? nextPrintForm(fields, true) : fields,
    })
  }

  async function persist(current, action) {
    if (submission.current) return
    submission.current = true
    setBusy(true)
    setNotice(null)
    try {
      if (action === 'deactivate' || action === 'activate') {
        const updated = await requestPrints('', {
          method: 'PATCH', body: JSON.stringify({ id: current.id, is_active: action === 'activate' }),
        })
        setData(previous => {
          const print = previous.variants.find(row => row.id === updated.id)
          if (!print) return previous
          return {
            ...previous,
            variants: previous.variants.map(row => row.id === updated.id ? { ...row, is_active: updated.is_active } : row),
            artworks: updated.is_active ? previous.artworks.map(row =>
              row.id === print.artwork_id ? { ...row, allows_prints: true } : row) : previous.artworks,
          }
        })
        setNotice({ saved: true })
        return
      }
      await requestPrints('', {
        method: 'POST', body: JSON.stringify({ ...current.fields, id: current.id, create: current.create }),
      })
      if(action==='files')setTab('files')
      setEditor(action === 'files' ? {...current,create:false} : action === 'close' ? null : {
        id: crypto.randomUUID(), create: true, fields: nextPrintForm(current.fields, action === 'duplicate'),
      })
      setNotice({ saved: true })
      try {
        setData(await requestPrints())
      } catch (error) {
        setNotice({ saved: true, error: error.message })
      }
    } catch (error) {
      setNotice({ error: error.message })
      editorAnchor.current?.focus()
    } finally {
      submission.current = false
      setBusy(false)
    }
  }

  const filter = setter => event => {
    setter(event.target.value)
    setPagination(previous => ({ ...previous, page: 1 }))
  }

  if(showGenerator || generator) return <section className={styles.workspace}><Button kind="ghost" onClick={()=>{setGenerator(null);setShowGenerator(false)}}>{t('Volver al listado','Back to list')}</Button>    <Tile>
      <div className={styles.actions}><h3>{t('Generador de impresiones', 'Print generator')}</h3>
        <Button kind="ghost" size="sm" onClick={() => {
          setGenerator(null)
          setShowGenerator(false)
          requestPrints().then(setData).catch(error => setNotice({ error: error.message }))
        }}>{t('Cerrar generador', 'Close generator')}</Button>
      </div>
      <ComboBox id="print-generator-artwork" titleText={t('Obra para generar el print', 'Artwork for the print')}
        items={data.artworks} selectedItem={byArtwork.get(generator) || null}
        itemToString={row => row ? row.title + ' · ' + row.sku : ''}
        shouldFilterItem={({ item, inputValue }) =>
          (item.title + ' ' + item.title_en + ' ' + item.sku).toLowerCase().includes((inputValue || '').toLowerCase())}
        onChange={({ selectedItem }) => setGenerator(selectedItem?.id || null)} />
      {generator && <PrintAssetGenerator key={generator} artworkId={generator} />}
    </Tile>
</section>
  const feedback=<>{notice?.saved && <InlineNotification lowContrast kind="success" title={t('Print guardado','Print saved')} onClose={()=>setNotice(null)} />}
    {notice?.error && <InlineNotification lowContrast kind="error" title={t('Revisa la operacion','Check this operation')} subtitle={errorText(notice.error,t)} onClose={()=>setNotice(null)} />}</>
  const draftBorder=()=>{try{return printBorderLabel(editor?.fields)}catch{return t('Borde por revisar','Check border')}}
  const previewDialog = repair && <PreviewRepair row={repair} title={byArtwork.get(repair.artwork_id)?.title} onClose={()=>setRepair(null)}
      onSaved={result=>{
        setData(previous=>({...previous,variants:previous.variants.map(row=>row.id===result.printId ?
          {...row,primary_preview_pending:false,preview_is_prepared:true,image_url:result.url,thumbnail:result.url,preview_width_px:result.width,preview_height_px:result.height}:row)}))
        setEditor(previous=>previous?.id===result.printId?{...previous,fields:{...previous.fields,image_key:"upload",image_url:result.url}}:previous)
        setRepair(null)
        setNotice({saved:true})
      }}/>
  const editorWorkspace = editor && <section className={styles.workspace} aria-label={t('Ficha del Artwork Print','Artwork Print editor')}>
    <header className={styles.workspaceHeader}>
      {!coverage && <Button kind="ghost" disabled={busy} onClick={()=>setEditor(null)}>{t('Volver al listado','Back to list')}</Button>}
      <div><p className={styles.eyebrow}>{byArtwork.get(editor.fields.artwork_id)?.title}</p><h1>{editor.create ? t('Nueva presentacion','New presentation') : (editor.fields.size_code || editor.fields.size)+' · '+draftBorder()}</h1>
      <p>{t('Una presentacion por tamano, orientacion y borde. La venta se configura en Product Studio.','One presentation per size, orientation and border. Configure sales in Product Studio.')}</p></div>
    </header>
    {!coverage && feedback}
    {previewDialog}
    <div className={styles.tabs} role="tablist" aria-label={t('Secciones del print','Print sections')}>
      {[['details','Datos','Details'],['files','Preview y maestro','Preview and master'],['gallery','Galeria adicional','Additional gallery'],['production','Validacion','Validation']].filter(([id])=>id!=='production' || editedVariant?.production).map(([id,es,en])=><Button key={id} id={'print-tab-'+id} role="tab" aria-selected={tab===id} aria-controls="print-editor-panel" kind={tab===id?'primary':'ghost'} disabled={busy || (editor.create && id!=='details')} onClick={()=>setTab(id)}>{t(es,en)}</Button>)}
    </div>
    <div id="print-editor-panel" role="tabpanel" aria-labelledby={'print-tab-'+tab} ref={editorAnchor} tabIndex={-1} className={styles.panel}>
      {tab==='details' && <PrintForm key={editor.id} editor={editor} setEditor={setEditor} artworks={data.artworks} byArtwork={byArtwork} onSave={action=>persist(editor,action)} onClose={()=>setEditor(null)} busy={busy} t={t} />}
      {tab==='files' && hasPendingPrimaryPreview(editedVariant,byArtwork.get(editor.fields.artwork_id)) &&
        <Button size="sm" kind="tertiary" disabled={busy} onClick={()=>setRepair(editedVariant)}>
          {t('Actualizar vista previa desde la imagen principal','Update preview from primary image')}
        </Button>}
      {tab==='files' && editedVariant && <ArtworkPrintMasterUpload key={editor.id+editedVariant.image_url} printId={editor.id} onChange={()=>requestPrints().then(setData).catch(error=>setNotice({error:error.message}))} />}
      {tab==='gallery' && editedVariant && <PrintGalleryEditor key={editor.id} id={editor.id} variant={editedVariant} onRefresh={()=>requestPrints().then(setData).catch(error=>setNotice({error:error.message}))} />}
      {tab==='production' && editedVariant && <PrintProductionPanel key={editor.id} variant={editor.id} artworkEdit={'/admin/artworks/'+editor.fields.artwork_id+'/edit#print-assets'} onChange={()=>requestPrints().then(setData).catch(error=>setNotice({error:error.message}))} />}
    </div>
  </section>
  if (coverage) return <ArtworkPrintCoverage
    rows={coverageRows}
    selected={coverageRows.find(row=>row.artwork.id===(editor?.fields.artwork_id || coverageId))}
    editor={editorWorkspace} loading={loading} busy={busy} feedback={feedback}
    onRefresh={async()=>setData(await requestPrints())}
    onSelect={(row, sizeFilter)=>{
      setCoverageId(row.artwork.id)
      const suggestion = row.sizes.find(item=>item.size===sizeFilter && item.status!=='active') ||
        row.sizes.find(item=>item.status==='missing')
      open(suggestion?.status==='inactive' ? suggestion.records[0] : null,false,'details',row.artwork.id,suggestion?.size)
    }}
    onCreate={(artworkId,size)=>{setCoverageId(artworkId);open(null,false,'details',artworkId,size)}}
    onEdit={row=>open(row)} onClose={()=>{setEditor(null);setCoverage(false);setNotice(null)}} />
  if (editor) return editorWorkspace
  return <section className={styles.root}>
    <div className={styles.header}>
      <h1>{t('Administrar Fine Art Prints', 'Fine Art Prints Manager')}</h1>
      <Button kind="secondary" disabled={loading || busy} onClick={() => {
        setEditor(null)
            setShowGenerator(true)
        if (parentFilter) setGenerator(parentFilter)
      }}>{t('Generar vista previa o máster', 'Generate preview or master')}</Button>
      <Button kind="secondary" onClick={()=>setCoverage(true)} disabled={loading || busy}>
        {t('Cobertura A4–A0', 'A4–A0 coverage')}
      </Button>
      <Button renderIcon={Add} onClick={() => open()} disabled={loading || busy}>{t('Nuevo print', 'New print')}</Button>
    </div>
    {feedback}
    {previewDialog}
    <div className={styles.filters}>
      <Select id="print-filter-preview" labelText={t('Vista previa','Preview')} value={previewFilter} onChange={filter(setPreviewFilter)}>
        <SelectItem value="" text={t('Todas','All')}/>
        <SelectItem value="primary" text={t('Imagen principal actualizada','Primary image changed')}/>
        <SelectItem value="pending" text={t('Borde pendiente','Border pending')}/>
      </Select>
      <Search id="print-search" labelText={t('Buscar prints', 'Search prints')}
        placeholder={t('Título, obra o SKU', 'Title, artwork or SKU')} value={query} onChange={filter(setQuery)} />
      <Select id="print-filter-edition" labelText={t('Edición', 'Edition')} value={edition} onChange={filter(setEdition)}>
        <SelectItem value="" text={t('Todas', 'All')} />
        {PRINT_EDITIONS.map(e => <SelectItem key={e} value={e} text={e === 'OPEN' ? t('Abierta', 'Open') : t('Limitada', 'Limited')} />)}
      </Select>
      <Select id="print-filter-size" labelText={t('Tamaño', 'Size')} value={size} onChange={filter(setSize)}>
        <SelectItem value="" text={t('Todos', 'All')} />
        {sizes.map(value => <SelectItem key={value} value={value} text={value} />)}
      </Select>
      <Select id="print-filter-status" labelText={t('Estado', 'Status')} value={status} onChange={filter(setStatus)}>
        <SelectItem value="" text={t('Todos', 'All')} />
        <SelectItem value="active" text={t('Activo', 'Active')} />
        <SelectItem value="inactive" text={t('Inactivo', 'Inactive')} />
      </Select>
    </div>
    {parentFilter && <Button kind="ghost" size="sm" onClick={() => setParentFilter('')}>
      {t('Quitar filtro de obra', 'Clear artwork filter')} · {byArtwork.get(parentFilter)?.title}
    </Button>}
    {countKey && <div className={styles.actions}>
      {!currentCounts ? <InlineLoading description={t('Contando variantes…','Counting variants…')} /> : <>
        {currentCounts.error ? <span role="alert">{t('No se pudieron contar las variantes.','Variant counts unavailable.')}</span> :
          <span>{t('Variantes comerciales en esta página','Commercial variants on this page')} · <strong>{Object.values(currentCounts.counts).reduce((sum,row)=>sum+row.total,0)}</strong></span>}
        <Button kind="ghost" size="sm" onClick={()=>setRevision(n=>n+1)}>{t('Actualizar conteos','Refresh counts')}</Button>
      </>}
    </div>}
    {loading ? <InlineLoading description={t('Cargando prints…', 'Loading prints…')} /> : !visible.length ?
      <p>{t('No hay variantes que coincidan con los filtros.', 'No variants match these filters.')}</p> :
      <ul className={styles.list} data-testid="print-record-list">
        {visible.map(row => {
          const parent = byArtwork.get(row.artwork_id)
          return <li key={row.id}>
            <Tile className={styles.row}>
              <div className={styles.thumbnail}>{row.thumbnail && <OptimizedImg src={row.thumbnail} variant="thumbnail" sizes="64px" alt="" />}</div>
              <div className={styles.details}>
                <h3><button type="button" className={styles.recordTitle} onClick={()=>open(row)}>{row.size_code || row.size} · {printBorderLabel(row)}{row.orientation ? ' · '+t(...({portrait:['Vertical','Portrait'],landscape:['Horizontal','Landscape'],square:['Cuadrada','Square']}[row.orientation] || [row.orientation,row.orientation])) : ''}</button></h3>
                <p className={styles.artworkTitle} title={parent?.title}>{parent?.title} {parent?.is_historical_version && t('(versión histórica)', '(historical version)')} · {row.size} · {row.sku || '—'}</p>
                <Tag type={row.is_active ? 'green' : 'gray'}>{row.is_active ? t('Activo', 'Active') : t('Inactivo', 'Inactive')}</Tag>
                {row.production && <Tag type="cool-gray">{printProductionLabel(row.production.production_status, t)} · {Math.round(row.production.effective_dpi)} DPI</Tag>}
                <Tag type="purple">{row.edition_type === 'LIMITED' ? t('Limitada', 'Limited') : t('Abierta', 'Open')}</Tag>
                {hasPendingPrimaryPreview(row,parent) && <Tag type="purple">{t('Imagen principal actualizada','Primary image changed')}</Tag>}
                {canPreparePreview(row,parent) && <Tag type="warm-gray">{t('Borde pendiente','Border pending')}</Tag>}
                <PrintVariantCounts counts={currentCounts?.counts?.[row.id]} />
              </div>
              <div className={styles.actions}>
                {hasPendingPrimaryPreview(row,parent)
                  ? <Button size="sm" disabled={busy} onClick={()=>setRepair(row)}>{t('Actualizar vista previa','Update preview')}</Button>
                  : canPreparePreview(row,parent) && <Button size="sm" disabled={busy} onClick={()=>setRepair(row)}>{t('Preparar borde','Prepare border')}</Button>}
                <Button kind="secondary" size="sm" disabled={busy} onClick={()=>open(row,false,'files')}>{t('Archivos','Files')}</Button>
                <Button kind="ghost" size="sm" disabled={busy || (!editor?.create && editor?.id===row.id)} onClick={() => open(row)}>{t('Editar', 'Edit')}</Button>
                <Button kind="ghost" size="sm" disabled={busy || Boolean(editor)} onClick={() => open(row, true)}>{t('Duplicar', 'Duplicate')}</Button>
                <Button kind="ghost" size="sm" disabled={busy || Boolean(editor)} onClick={() => {
                  void persist({id:row.id},row.is_active?'deactivate':'activate')
                }}>{row.is_active ? t('Desactivar', 'Deactivate') : t('Activar', 'Activate')}</Button>
              </div>
            </Tile>
          </li>
        })}
      </ul>}
    {data.duplicatePresentations?.length>0 && <p role="status">{t('Hay posibles presentaciones duplicadas: mismo tamaño, orientación y borde. Revisa los registros antes de publicarlos.','Possible duplicate presentations share size, orientation and border. Review the records before publishing.')}</p>}
    {filtered.length > 12 && <Pagination page={page} pageSize={pageSize} pageSizes={[12, 24, 48]}
      totalItems={filtered.length} onChange={setPagination} itemsPerPageText={t('Por página', 'Per page')} />}
  </section>
}
