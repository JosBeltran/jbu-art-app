'use client'

/* eslint-disable @next/next/no-img-element -- Match the administrative thumbnail projection. */
import { useState } from 'react'
import Link from 'next/link'
import { Button, InlineLoading, Search, Select, SelectItem, Tag } from '@carbon/react'
import { COVERAGE_PRINT_SIZES } from '@/lib/artworkPrintSizes'
import { useI18n } from '@/components/I18nProvider'
import workspace from '../artworks/ArtworkWorkbench.module.css'
import styles from './PrintManager.module.css'

export default function ArtworkPrintCoverage({ rows, selected, editor, loading, busy, onSelect, onCreate, onEdit, onClose, feedback }) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [sizeFilter, setSizeFilter] = useState('')
  const visible = rows.filter(({ artwork, sizes }) => {
    const matches = [artwork.title, artwork.title_en, artwork.sku].filter(Boolean).join(' ').toLowerCase().includes(query.trim().toLowerCase())
    return matches && (sizes.some(row => (!sizeFilter || sizeFilter === row.size) && row.status !== 'active') ||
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
      <Button kind="ghost" size="sm" disabled={busy} onClick={onClose}>{t('Volver a Artwork Prints', 'Back to Artwork Prints')}</Button>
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
        </div>
        <div className={workspace.scroll}>
          {loading ? <InlineLoading description={t('Cargando cobertura…', 'Loading coverage…')} /> : <ul className={workspace.records}>
            {!visible.length && <li>{t('No hay obras ni versiones que coincidan.', 'No artworks or versions match.')}</li>}
            {visible.map(row => <li key={row.artwork.id}>
              <button type="button" className={workspace.group} aria-pressed={subject?.id===row.artwork.id}
                disabled={busy} onClick={()=>onSelect(row, sizeFilter)}>
                {row.artwork.primary_image_url
                  ? <img className={workspace.thumbnail} alt="" src={row.artwork.primary_image_url} loading="lazy" />
                  : <span className={workspace.thumbnail} aria-hidden />}
                <span><strong>{row.artwork.title}</strong><small>{row.artwork.sku}</small>
                  <small>{row.sizes.filter(item=>item.status!=='active').map(item=>item.size).join(' · ') ||
                    t('Impresiones deshabilitadas', 'Prints disabled')}</small>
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
              <ul className={styles.coverageSizes}>
                {selected.sizes.map(({ size, records, status }) => <li key={size}>
                  <strong>{size}</strong>
                  <Tag type={status==='active'?'green':status==='inactive'?'gray':'warm-gray'}>{labels[status]}</Tag>
                  {status === 'missing' && <Button size="sm" kind="ghost" disabled={busy}
                    onClick={()=>onCreate(subject.id,size)}>{t('Crear ', 'Create ') + size}</Button>}
                  {status === 'inactive' && records.map((row, index)=><Button key={row.id} size="sm" kind="ghost" disabled={busy}
                    onClick={()=>onEdit(row)}>{records.length===1 ? t('Editar ', 'Edit ') + size
                      : t('Editar ', 'Edit ') + (row.sku || (size + ' · ' + (index + 1)))}</Button>)}
                </li>)}
              </ul>
              {!editor && <Button kind="secondary" size="sm" disabled={busy}
                onClick={()=>onCreate(subject.id,missing[0])}>{t('Nuevo Artwork Print', 'New Artwork Print')}</Button>}
            </>}
            {editor}
          </div>
        </div>
      </section>
    </div>
  </section>
}
