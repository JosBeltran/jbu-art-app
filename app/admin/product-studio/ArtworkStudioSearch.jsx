'use client'

import { useEffect, useState } from 'react'
import { ComboBox } from '@carbon/react'
import { useI18n } from '@/components/I18nProvider'
import OptimizedImg from '@/components/media/OptimizedImg'
import { callCatalog } from '@/components/admin/productCatalog/useCatalog'
import styles from '@/components/admin/productCatalog/WallArtStudio.module.css'

export default function ArtworkStudioSearch({ artwork, disabled, onSelect }) {
  const { lang, t } = useI18n()
  const [input, setInput] = useState('')
  const [result, setResult] = useState(null)
  const title = item => lang === 'en' ? item.title_en || item.title : item.title
  const query = input.trim()
  const searching = !disabled && query.length >= 2 && (!artwork || query !== title(artwork))
  const current = searching && result?.query === query ? result : null

  useEffect(() => {
    if (!searching) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(async () => {
      try {
        const items = await callCatalog('artworkSearch', { query }, { signal })
        if (!signal.aborted) setResult({ query, items })
      } catch {
        if (!signal.aborted) setResult({ query, items: [], failed: true })
      }
    }, 275)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query, searching])

  return <div className={styles.artworkSearch}>
    <ComboBox id="wall-artwork-search"
      titleText={t('Título de la obra', 'Artwork title')}
      placeholder={t('Buscar por título o SKU', 'Search by title or SKU')}
      disabled={disabled}
      inputProps={{ maxLength: 160 }}
      selectedItem={artwork || null}
      items={current?.items || []}
      itemToString={item => item ? title(item) : ''}
      shouldFilterItem={() => true}
      itemToElement={item => <span className={styles.artworkOption}>
        {item.primary_image_url && <OptimizedImg src={item.primary_image_url}
          className={styles.artworkThumb} alt="" sizes="40px" />}
        <span>{title(item)}<small>{item.sku}</small></span>
      </span>}
      onInputChange={setInput}
      onChange={({ selectedItem }) => {
        if (selectedItem && selectedItem.id !== artwork?.id) onSelect(selectedItem)
      }} />
    <div role="status">
      {searching && (!current
        ? t('Buscando obras…', 'Searching artworks…')
        : current.failed
          ? t('No se pudo completar la búsqueda.', 'The search could not be completed.')
          : current.items.length === 0 && t('No hay obras con especificaciones de print para esta búsqueda.',
            'No artworks with print specifications match this search.'))}
    </div>
  </div>
}
