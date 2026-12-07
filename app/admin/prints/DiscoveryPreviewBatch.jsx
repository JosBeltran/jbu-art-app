'use client'

/* eslint-disable @next/next/no-img-element -- Generated review thumbnails can be WebP data URLs. */
import { useRef, useState } from 'react'
import { Button, Checkbox, InlineLoading, InlineNotification, Tag, TextInput } from '@carbon/react'
import { authHeaders } from '@/lib/authHeaders'
import { COVERAGE_BORDERS } from '@/lib/printCoverageWorkflow'
import { COVERAGE_PRINT_SIZES, DISCOVERY_PREVIEW_SIZES, PRINT_SIZE_CATALOG } from '@/lib/artworkPrintSizes'
import { isDiscoveryBorderPercent, MAX_DISCOVERY_BORDER_PERCENT } from '@/lib/printPresentation'
import { useI18n } from '@/components/I18nProvider'
import styles from './PrintManager.module.css'

const borders = COVERAGE_BORDERS

async function requestBatch(artworkId, body) {
  const response = await fetch('/api/admin/artworks/' + encodeURIComponent(artworkId) + '/print-assets', {
    method: 'POST', headers: { ...await authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const result = await response.json().catch(()=>null)
  if (!response.ok || !result) throw new Error(result?.error || 'generation_unavailable')
  return result
}

export default function DiscoveryPreviewBatch({ artwork, onBusy, onRefresh }) {
  const [printsEnabled, setPrintsEnabled] = useState(artwork.allows_prints === true)
  const { t } = useI18n()
  const [sizes, setSizes] = useState(COVERAGE_PRINT_SIZES)
  const [selectedBorders, setSelectedBorders] = useState(borders)
  const [useCustomBorder, setUseCustomBorder] = useState(false)
  const [customBorder, setCustomBorder] = useState('')
  const [groups, setGroups] = useState([])
  const [selected, setSelected] = useState([])
  const [results, setResults] = useState({})
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const pending = useRef(false)
  const blocked = !printsEnabled
  const identifier = (size, border) => PRINT_SIZE_CATALOG[size].label + ' · ' + border + ' %'
  const checked = (list, value, enabled) => enabled ? [...list, value] : list.filter(item=>item!==value)
  const pendingSelection = selected.filter(id=>!results[id]?.ok)

  const customPercent = Number(customBorder)
  const customValid = customBorder !== '' && isDiscoveryBorderPercent(customPercent)
  const activeBorders = useCustomBorder && customValid
    ? [...new Set([...selectedBorders, customPercent])] : selectedBorders

  function resetReview() {
    setGroups([])
    setSelected([])
    setResults({})
    setError('')
  }

  function change(setter, value, enabled) {
    setter(previous=>checked(previous,value,enabled))
    resetReview()
  }

  async function run(mode, operation) {
    if (pending.current) return
    pending.current = true
    setBusy(mode)
    onBusy(true)
    setError('')
    try { await operation() }
    catch (error) { setError(error.message) }
    finally { pending.current = false; setBusy(''); onBusy(false) }
  }

  function calculate() {
    return run('preview', async ()=>{
      setGroups([])
      setResults({})
      setSelected([])
      const next = []
      for (const border of activeBorders) {
        const request = { border, sizes, requestId: crypto.randomUUID() }
        const result = await requestBatch(artwork.id, { ...request, action: 'coverage_preview' })
        next.push({ ...request, ...result })
      }
      setGroups(next)
      setSelected(next.flatMap(group=>group.rows.filter(row=>['generate','activate'].includes(row.status))
        .map(row=>identifier(row.size,group.border))))
    })
  }

  function save() {
    return run('save', async ()=>{
      for (const { border, requestId, previewKey, rows, sizes } of groups) {
        const target = rows.filter(row=>pendingSelection.includes(identifier(row.size,border))).map(row=>row.size)
        if (!target.length) continue
        let saved
        try {
          saved = (await requestBatch(artwork.id, {
            action:'coverage_save', border, requestId, previewKey, sizes, selected:target,
          })).rows
        } catch (error) {
          saved = target.map(size=>({ size, ok:false, error:error.message }))
        }
        setResults(previous=>({ ...previous, ...Object.fromEntries(saved.map(row=>[identifier(row.size,border),row])) }))
      }
      try { await onRefresh() }
      catch { setError('refresh_failed') }
    })
  }

  const messages = {
    source_missing:t('La ficha necesita una fotografía principal guardada.','Save a primary photo on the artwork first.'),
    source_unavailable:t('No se pudo leer la fotografía principal.','The primary photo could not be read.'),
    unsupported_source_location:t('La fotografía principal no está en un origen compatible con el generador.','The primary photo is not in a location supported by the generator.'),
    preview_changed:t('Cambió la fotografía principal. Vuelve a calcular las vistas previas.','The primary photo changed. Calculate the previews again.'),
    generation_conflict:t('Revisa las fichas existentes antes de recalcular. Puede haber duplicados o una orientación pendiente.','Review the existing records before recalculating. There may be duplicates or a missing orientation.'),
    print_parent_disabled:t('Marca la obra como disponible para impresiones antes de guardar.','Mark the artwork as available for prints before saving.'),
    artwork_archived:t('Esta obra está archivada y no se puede habilitar para prints.','This artwork is archived and cannot be enabled for prints.'),
    activation_failed:t('No se confirmó la activación. Puedes reintentar.','Activation could not be confirmed. You can retry.'),
    refresh_failed:t('Reabre Cobertura para actualizar el listado. Los resultados del lote aparecen abajo.','Reopen Coverage to refresh the list. Batch results are shown below.'),
  }
  const status = {
    ready:t('Ya activo','Already active'),
    generate:t('Generar y activar','Generate and activate'),
    activate:t('Reutilizar preview y activar','Reuse preview and activate'),
    review:t('Revisar ficha existente','Review existing record'),
  }
  const message = code => messages[code] || t('No se pudo completar la operación. Puedes reintentar.','The operation could not be completed. You can retry.')

  return <section className={styles.discoveryBatch} aria-label={t('Generar vistas previas','Generate previews')}>
    <h3>{t('Generar desde la foto principal','Generate from the primary photo')}</h3>
    <p>{t('Edición abierta. El máster queda pendiente y puedes asociarlo después desde Preview y máster.',
      'Open edition. Attach the master later from Preview and master.')}</p>
    <fieldset disabled={Boolean(busy)}>
      <legend>{t('Tamaños','Sizes')}</legend>
      <p>{t('40 × 50 cm y 55 × 85 cm son opcionales y no cuentan para la cobertura de la serie A.',
        '40 × 50 cm and 55 × 85 cm are optional and do not count toward A-series coverage.')}</p>
      <div className={styles.actions}>{DISCOVERY_PREVIEW_SIZES.map(size=><Checkbox key={size} id={'batch-size-'+size}
        labelText={PRINT_SIZE_CATALOG[size].label} checked={sizes.includes(size)} onChange={(_,data)=>change(setSizes,size,data.checked)} />)}</div>
    </fieldset>
    <fieldset disabled={Boolean(busy)}>
      <legend>{t('Borde por lado, sobre el lado corto del papel','Border per edge, based on the short side of the paper')}</legend>
      <div className={styles.actions}>{borders.map(border=><Checkbox key={border} id={'batch-border-'+border}
        labelText={border+' %'} checked={selectedBorders.includes(border)} onChange={(_,data)=>change(setSelectedBorders,border,data.checked)} />)}
        <Checkbox id="batch-border-custom" labelText={t('Personalizado','Custom')} checked={useCustomBorder}
          onChange={(_,data)=>{setUseCustomBorder(data.checked);resetReview()}} />
      </div>
      {useCustomBorder && <TextInput id="batch-border-percent" type="number" size="sm"
        labelText={t('Porcentaje personalizado por lado','Custom percentage per edge')}
        min={0} max={MAX_DISCOVERY_BORDER_PERCENT} step="any" value={customBorder}
        helperText={t('De 0 a 49 %','From 0 to 49%')}
        invalid={customBorder !== '' && !customValid}
        invalidText={t('Escribe un porcentaje entre 0 y 49.','Enter a percentage between 0 and 49.')}
        onChange={event=>{setCustomBorder(event.target.value);resetReview()}} />}
    </fieldset>
    <Button size="sm" kind="secondary" disabled={Boolean(busy) || !artwork.primary_image_url || !sizes.length || !activeBorders.length || (useCustomBorder && !customValid)}
      onClick={()=>void calculate()}>{t('Calcular vistas previas','Calculate previews')}</Button>
    {!artwork.primary_image_url && <p>{messages.source_missing}</p>}
    {blocked && <div className={styles.actions}><p>{messages.print_parent_disabled}</p>
      <Button size="sm" kind="tertiary" disabled={Boolean(busy)} onClick={()=>void run('enable', async()=>{
        await requestBatch(artwork.id,{action:'enable_prints'})
        setPrintsEnabled(true)
        try { await onRefresh() } catch { setError('refresh_failed') }
      })}>{t('Marcar disponible para prints','Mark available for prints')}</Button></div>}
    {busy && <InlineLoading description={busy==='enable' ? t('Habilitando prints…','Enabling prints…') : busy==='preview' ? t('Calculando vistas previas…','Calculating previews…')
      : t('Guardando y activando…','Saving and activating…')} />}
    {error && <InlineNotification kind="warning" lowContrast hideCloseButton title={message(error)} />}
    {groups.length>0 && <>
      <div className={styles.discoveryTiles}>
        {groups.flatMap(group=>group.rows.map(row=>{
          const id = identifier(row.size,group.border)
          const result = results[id]
          return <article key={id} className={styles.discoveryTile}>
            <strong>{id}</strong>
            {row.image && <img alt={id} src={row.image} />}
            <small>{row.orientation==='landscape' ? t('Horizontal','Landscape') : t('Vertical','Portrait')}
              {row.effectiveDpi!=null && ' · '+Math.round(row.effectiveDpi)+' ppp'}</small>
            {row.belowQuality && <small>{t('Por debajo del objetivo de calidad de impresión.','Below the print quality target.')}</small>}
            {result?.ok ? <Tag type="green">{t('Activo para Discovery','Active for Discovery')}</Tag>
              : ['activate','generate'].includes(row.status) ? <Checkbox id={'batch-option-'+row.size+'-'+group.border}
                labelText={status[row.status]} checked={selected.includes(id)} disabled={Boolean(busy)}
                onChange={(_,data)=>setSelected(previous=>checked(previous,id,data.checked))} />
              : <Tag type={row.status==='ready'?'green':'gray'}>{status[row.status]}</Tag>}
            {result && !result.ok && <small role="status">{message(result.error)}</small>}
          </article>
        }))}
      </div>
      <Button size="sm" disabled={Boolean(busy) || blocked || !pendingSelection.length}
        onClick={()=>void save()}>{t('Guardar y activar para Discovery','Save and activate for Discovery')} · {pendingSelection.length}</Button>
    </>}
  </section>
}
