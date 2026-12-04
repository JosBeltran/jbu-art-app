'use client'

import { useRef, useState } from 'react'
import { Button } from '@carbon/react'
import { ArrowRight, Close } from '@carbon/icons-react'
import styles from './preview.module.css'

// These are visual samples only, not a public commerce projection.
const samples = [
  { title: 'Monolith Matrix', type: 'Original', image: '/assets-optimized/artwork-monumental-1.webp', medium: 'Técnica mixta con relieve · 185 × 125 cm', price: '$45,000', detail: 'Una composición monumental de color, geometría y relieve. Obra de Josué Beltrán Uresti.' },
  { title: 'Probability Wave', type: 'Print', image: '/assets-optimized/artworks/JBU-003_by_Josue_Beltran_Uresti.webp', medium: 'Ejemplo de print · Formato A3', price: '$850', detail: 'Una exploración del ritmo y la percepción, presentada como ejemplo visual de una edición impresa.' },
  { title: 'Quantum Drift', type: 'Original', image: '/assets-optimized/artworks/JBU-001.webp', medium: 'Técnica mixta sobre papel · 13 × 19 in', price: '$5,000', detail: 'Una pieza de la serie Orbitals, inspirada en física cuántica, memoria y percepción.' },
] as const

type Sample = typeof samples[number]
type Filter = 'Todas' | 'Original' | 'Print'

export default function ThemePreview() {
  const [filter, setFilter] = useState<Filter>('Todas')
  const [selected, setSelected] = useState<Sample | null>(null)
  const [detailMode, setDetailMode] = useState<'artwork' | 'edition'>('artwork')
  const dialogRef = useRef<HTMLDialogElement>(null)
  const visible = samples.filter(sample => filter === 'Todas' || sample.type === filter)
  function openSample(sample: Sample, mode: 'artwork' | 'edition') {
    setSelected(sample)
    setDetailMode(mode)
    dialogRef.current?.showModal()
  }
  function chooseFilter(next: Filter) { setFilter(next) }
  return <section className={styles.preview} aria-label="Propuesta visual JBU">
    <div className={styles.notice}><span>VISTA PREVIA · PROPUESTA 01</span><span>Precios y formatos ilustrativos · Sin compras</span></div>
    <header className={styles.header}>
      <a className={styles.brand} href="#preview-selection" aria-label="JBU — selección de muestra"><strong>JBU</strong><span>JOSUÉ BELTRÁN<br />URESTI</span></a>
      <nav className={styles.nav} aria-label="Navegación de la propuesta">
        <a href="#preview-selection" onClick={() => chooseFilter('Original')}>Originales</a>
        <a href="#preview-selection" onClick={() => chooseFilter('Print')}>Prints</a>
        <a href="/about">El artista <ArrowRight size={14} aria-hidden="true" /></a>
      </nav>
    </header>
    <div className={styles.content} id="preview-selection">
      <div className={styles.heading}>
        <div><span className={styles.eyebrow}>Josué Beltrán Uresti · Monterrey, México</span><h1>Arte original &amp; prints</h1></div>
        <p>Color, materia y movimiento.<br />Una selección para mirar de cerca.</p>
      </div>
      <div className={styles.toolbar}>
        <div className={styles.filters} aria-label="Tipo de obra">
          {(['Todas', 'Original', 'Print'] as const).map(value => <Button key={value} kind="ghost" size="sm" className={styles.filter} aria-pressed={filter === value} onClick={() => chooseFilter(value)}>{value === 'Original' ? 'Originales' : value === 'Print' ? 'Prints' : value}</Button>)}
        </div>
        <span className={styles.count} aria-live="polite">{visible.length} {visible.length === 1 ? 'obra' : 'obras'}</span>
      </div>
      <div className={styles.grid}>
        {visible.map(sample => <article className={styles.card} key={sample.title}>
          <div className={styles.imageArea}>
            <span className={`${styles.tag} ${sample.type === 'Print' ? styles.printTag : ''}`}>{sample.type}</span>
            {/* Existing local artwork assets, no new storage or catalog queries. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={sample.image} alt={`${sample.title}, obra de Josué Beltrán Uresti`} width={600} height={750} />
          </div>
          <div className={styles.cardInfo}>
            <h2>{sample.title}</h2><p className={styles.medium}>{sample.medium}</p>
            <div className={styles.price}>{sample.price} <small>MXN · ejemplo</small></div>
            <div className={styles.cardActions}>
              <Button kind="primary" size="sm" className={styles.primary} renderIcon={ArrowRight} onClick={() => openSample(sample, 'artwork')}>Ver obra</Button>
              <Button kind="tertiary" size="sm" className={styles.secondary} onClick={() => openSample(sample, 'edition')}>{sample.type === 'Print' ? 'Ver formato' : 'Ver detalles'}</Button>
            </div>
          </div>
        </article>)}
      </div>
      <div className={styles.bottom}><p>El arte, en primer plano.</p><span>JBU · Propuesta visual independiente</span></div>
    </div>
    <dialog ref={dialogRef} className={styles.dialog} aria-labelledby="preview-artwork-title">
      <div className={styles.dialogTop}><span className={styles.eyebrow}>Muestra visual · No disponible para compra aquí</span><Button kind="ghost" hasIconOnly renderIcon={Close} iconDescription="Cerrar muestra" onClick={() => dialogRef.current?.close()} /></div>
      {selected && <>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={selected.image} alt={selected.title} width={600} height={500} />
        <h2 id="preview-artwork-title">{selected.title}</h2>
        <span className={`${styles.tag} ${selected.type === 'Print' ? styles.printTag : ''}`}>{selected.type}</span>
        <div className={styles.price}>{selected.price}<small>MXN · precio ilustrativo</small></div>
        <p>{detailMode === 'edition' ? selected.medium : selected.detail}</p>
        <Button kind="tertiary" className={styles.secondary} onClick={() => dialogRef.current?.close()}>Volver a la selección</Button>
      </>}
    </dialog>
  </section>
}
