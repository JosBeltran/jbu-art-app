'use client'

import { useId, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Button, Search, Select, SelectItem } from '@carbon/react'
import { Search as SearchIcon } from '@carbon/icons-react'
import { useI18n } from '@/components/I18nProvider'
import styles from './StorefrontHeader.module.css'

export default function CatalogHeaderSearch({ revealOnInteraction = false }) {
  const pathname = usePathname()
  const params = useSearchParams()
  const currentQuery = params.get('q') || ''
  const initialCatalog = pathname === '/prints' ? '/prints' : '/catalog'

  return <SearchForm key={pathname + '|' + currentQuery} pathname={pathname}
    params={params} initialCatalog={initialCatalog} initialQuery={currentQuery} revealOnInteraction={revealOnInteraction} />
}

function SearchForm({ pathname, params, initialCatalog, initialQuery, revealOnInteraction }) {
  const { t } = useI18n()
  const router = useRouter()
  const id = useId()
  const [catalog, setCatalog] = useState(initialCatalog)
  const [query, setQuery] = useState(initialQuery)
  const size = revealOnInteraction ? 'md' : 'sm'
  const label = catalog === '/prints' ? t('Buscar prints', 'Search prints') : t('Buscar originales', 'Search originals')
  const placeholder = catalog === '/prints'
    ? t('Título o tamaño', 'Title or size')
    : t('Título, técnica o serie', 'Title, technique or series')

  function search(event) {
    event.preventDefault()
    const next = new URLSearchParams(pathname === catalog ? params : undefined)
    next.delete('page')
    if (query.trim()) next.set('q', query.trim())
    else next.delete('q')
    router.push(catalog + (next.size ? '?' + next : ''))
  }

  return <form className={`${styles.searchForm} ${revealOnInteraction ? styles.compactSearch : ''}`}
    data-has-query={Boolean(query.trim())} onSubmit={search}>
    <Search id={id} size={size} labelText={label} placeholder={placeholder} value={query}
      onChange={event => setQuery(event.target.value)} onClear={() => setQuery('')} />
    <Select id={id + '-catalog'} size={size} hideLabel labelText={t('Buscar en', 'Search in')}
      value={catalog} onChange={event => setCatalog(event.target.value)}>
      <SelectItem value="/catalog" text={t('Originales', 'Originals')} />
      <SelectItem value="/prints" text="Prints" />
    </Select>
    <Button type="submit" kind="tertiary" size={size} hasIconOnly renderIcon={SearchIcon}
      iconDescription={label} tooltipPosition="bottom" />
  </form>
}
