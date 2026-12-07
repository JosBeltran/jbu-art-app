'use client'

/* eslint-disable @next/next/no-img-element -- Match the administrative thumbnail projection. */
import { useState } from 'react'
import Link from 'next/link'
import { Button, InlineLoading, Search, Select, SelectItem, Tag } from '@carbon/react'
import { COVERAGE_BORDERS, COVERAGE_MARKETS, coverageBorderState, coverageHasGap, coverageStudioUrl } from '@/lib/printCoverageWorkflow'
import { COVERAGE_PRINT_SIZES } from '@/lib/artworkPrintSizes'
import { useI18n } from '@/components/I18nProvider'
import workspace from '../artworks/ArtworkWorkbench.module.css'
import styles from './PrintManager.module.css'
import DiscoveryPreviewBatch from './DiscoveryPreviewBatch'

const MARKETS = COVERAGE_MARKETS

export default function ArtworkPrintCoverage({ rows, selected, editor, loading, busy, onSelect, onCreate, onEdit, onClose, onRefresh, feedback }) {
  const { t } = useI18n()
  const [generating, setGenerating] = useState(false)
  const [batchBusy, setBatchBusy] = useState(false)
  const disabled = busy || batchBusy
  const [query, setQuery] = useState('')
  const [sizeFilter, setSizeFilter] = useState('')
  const [marketFilter, setMarketFilter] = useState('')
  const published = (artwork, market) => Number(artwork.published_markets?.[market] || 0) > 0
  const hasGap = coverageHasGap
  const visible = rows.filter(({ artwork, sizes }) => {
    const matches = [artwork.title, artwork.title_en, artwork.sku].filter(Boolean).join(' ').toLowerCase().includes(query.trim().toLowerCase())
    if (artwork.status === 'ARCHIVED') return false
    if (marketFilter === 'all') return matches
    if (marketFilter) return matches && !published(artwork, marketFilter)
    return matches && (sizes.some(row => (!sizeFilter || sizeFilter === row.size) && hasGap(row)) ||
      (!sizeFilter && !artwork.allows_prints))
  })
  const labels = {
    active: t('Activo', 'Active'),
    inactive: t('Sin ficha activa', 'No active record'),
    missing: t('Por crear', 'Missing'),
  }
  const subject = selected?.artwork
  const missing = selected?.sizes.filter(row=>row.status==='missing').map(row=>row.size)
  return <section className={workspace.page}>
    <header className={workspace.heading}>
      <Button kind="ghost" size="sm" disabled={disabled} onClick={onClose}>{t('Volver a Artwork Prints', 'Back to Artwork Prints')}</Button>
      <h1>{t('Cobertura de Artwork Prints', 'Artwork Print coverage')}</h1>
      <p>{t('Encuentra obras y versiones con tamaños pendientes de A4 a A0. La cobertura usa las fichas de Artwork Prints. La publicación por mercado se gestiona en Product Studio.',
        'Find artworks and versions with missing sizes from A4 to A0. Coverage uses Artwork Print records. Market publication is managed in Product Studio.')}</p>
    </header>
    <div className={workspace.split}>
      <section className={workspace.pane} aria-label={t('Obras con tamaños pendientes', 'Artworks with missing sizes')}>
        <div className={workspace.paneHeader}>
          <Search id="coverage-search" labelText={t('Buscar por título o SKU', 'Search by title or SKU')}
            placeholder={t('Buscar por título o SKU', 'Search by title or SKU')} value={query} onChange={e=>setQuery(e.target.value)} />
          <Select id="coverage-size" size="sm" labelText={t('Tamaño pendiente', 'Missing size')}
            value={sizeFilter} onChange={e=>setSizeFilter(e.target.value)}>
            <SelectItem value="" text={t('Cualquiera', 'Any size')} />
            {COVERAGE_PRINT_SIZES.map(size=><SelectItem key={size} value={size} text={size} />)}
          </Select>
          <Select id="coverage-market" size="sm" labelText={t('Productos publicados','Published products')}
            value={marketFilter} onChange={e=>setMarketFilter(e.target.value)}>
            <SelectItem value="" text={t('Pendientes de tamaños','Missing sizes')} />
            <SelectItem value="all" text={t('Todas las obras','All artworks')} />
            {MARKETS.map(market=><SelectItem key={market} value={market} text={t('Sin publicar en ','Not published in ') + market} />)}
          </Select>
        </div>
        <div className={workspace.scroll}>
          {loading ? <InlineLoading description={t('Cargando cobertura…', 'Loading coverage…')} /> : <ul className={workspace.records}>
            {!visible.length && <li>{t('No hay obras ni versiones que coincidan.', 'No artworks or versions match.')}</li>}
            {visible.map(row => <li key={row.artwork.id}>
              <button type="button" className={workspace.group} aria-pressed={subject?.id===row.artwork.id}
                disabled={disabled} onClick={()=>onSelect(row, sizeFilter)}>
                {row.artwork.primary_image_url
                  ? <img className={workspace.thumbnail} alt="" src={row.artwork.primary_image_url} loading="lazy" />
                  : <span className={workspace.thumbnail} aria-hidden />}
                <span><strong>{row.artwork.title}</strong><small>{row.artwork.sku}</small>
                  <small>{row.sizes.filter(hasGap).map(item=>item.size).join(' · ') ||
                    t('Impresiones deshabilitadas', 'Prints disabled')}</small>
                  <small>{MARKETS.map(market=>market + (published(row.artwork, market) ? ' ✓' : ' · ' + t('pendiente','pending'))).join('  ')}</small>
                </span>
              </button>
            </li>)}
          </ul>}
        </div>
      </section>
      <section className={workspace.pane} aria-label={t('Detalle y formulario del print', 'Print details and form')}>
        <header className={workspace.paneHeader}><h2>{subject?.title || t('Selecciona una obra o versión', 'Select an artwork or version')}</h2></header>
        <div className={workspace.scroll}>
          <div className={workspace.detail}>
            {feedback}
            {subject && <>
              {!subject.allows_prints && <p>{t('Las impresiones están deshabilitadas en esta ficha.', 'Prints are disabled for this artwork.')}{' '}
                <Link href={'/admin/artworks/' + subject.id + '/edit'}>{t('Abrir ficha', 'Open artwork')}</Link></p>}
              {!selected.hasActivePrints && <p>{t('Esta obra no tiene ningún Artwork Print activo.', 'This artwork has no active Artwork Print.')}</p>}
              {missing.length > 0 && <p>{t('Tamaños por crear', 'Sizes to create')} · <strong>{missing.join(', ')}</strong></p>}
              <div className={styles.actions}>
                <Button size="sm" kind={generating?'primary':'secondary'} aria-pressed={generating} disabled={disabled}
                  onClick={()=>setGenerating(true)}>{t('Generar vistas previas','Generate previews')}</Button>
                <Button size="sm" kind={generating?'secondary':'primary'} aria-pressed={!generating} disabled={disabled}
                  onClick={()=>{setGenerating(false);if(!editor)onCreate(subject.id,missing[0])}}>
                  {t('Cargar archivos o editar','Upload files or edit')}
                </Button>
              </div>
              <div className={styles.actions}>
                {MARKETS.map(market=><span key={market}>
                  <Tag type={published(subject,market)?'green':'gray'}>{market + ' · ' + (published(subject,market)
                    ? subject.published_markets[market] + t(' variantes con precio',' priced variants') : t('Sin publicación registrada','No recorded publication'))}</Tag>
                  <Link href={coverageStudioUrl(subject.id,market)}>
                    {t('Continuar en Product Studio · ','Continue in Product Studio · ') + market}</Link>
                </span>)}
              </div>
              <p>{t('El conteo indica variantes de productos publicados con precio vigente. No confirma cobertura de todas las combinaciones ni disponibilidad de envío. Revisa las sesiones guardadas antes de crear otras.', 'Counts show published product variants with a current price. They do not confirm all combinations or shipping availability. Check saved sessions before creating others.')}</p>
              <ul className={styles.coverageSizes}>
                {selected.sizes.map(({ size, records, status }) => <li key={size}>
                  <strong>{size}</strong>
                  <Tag type={status==='active'?'green':status==='inactive'?'gray':'warm-gray'}>{labels[status]}</Tag>
                  {COVERAGE_BORDERS.map(border=>{
                    const state = coverageBorderState(records,size,border)
                    return <Tag key={border} type={state==='active'?'green':'gray'}>
                      {border+' % · '+(state==='inactive' ? t('Por revisar','Needs review') : labels[state])}
                    </Tag>
                  })}
                  {!generating && status === 'missing' && <Button size="sm" kind="ghost" disabled={disabled}
                    onClick={()=>onCreate(subject.id,size)}>{t('Crear ', 'Create ') + size}</Button>}
                  {!generating && status === 'inactive' && records.map((row, index)=><Button key={row.id} size="sm" kind="ghost" disabled={disabled}
                    onClick={()=>onEdit(row)}>{records.length===1 ? t('Editar ', 'Edit ') + size
                      : t('Editar ', 'Edit ') + (row.sku || (size + ' · ' + (index + 1)))}</Button>)}
                </li>)}
              </ul>
              {!generating && !editor && <Button kind="secondary" size="sm" disabled={disabled}
                onClick={()=>onCreate(subject.id,missing[0])}>{t('Nuevo Artwork Print', 'New Artwork Print')}</Button>}
            </>}
            {generating && subject
              ? <DiscoveryPreviewBatch key={subject.id} artwork={subject} onBusy={setBatchBusy} onRefresh={onRefresh} />
              : editor}
          </div>
        </div>
      </section>
    </div>
  </section>
}
