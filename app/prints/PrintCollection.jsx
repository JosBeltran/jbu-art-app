'use client'

import PrintLoadError from './PrintLoadError'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Button, Pagination, Search, Select, SelectItem } from '@carbon/react'
import { Reset } from '@carbon/icons-react'
import { useMarket } from '@/components/market/MarketProvider'
import { browsingCountry } from '@/lib/market'
import { artworkPrintHref } from '@/lib/printRoutes'
import { catalogMoney } from '@/lib/productCatalog/commerce'
import { useCurrency } from '@/components/CurrencyProvider'
import { useI18n } from '@/components/I18nProvider'
import WallArtMockup from '@/components/admin/productCatalog/WallArtMockup'
import EditorialCard from '@/components/catalog/EditorialCard'
import FilterToolbar from '@/components/catalog/FilterToolbar'
import { customerPrintLabel } from '@/lib/productCatalog/customerPrintConfiguration'
import styles from '@/app/catalog/Catalog.module.css'

const pageSize = 24

export default function PrintCollection({ options, countries = [], partial = false }) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const market = useMarket()
  const country = browsingCountry(params.get('country'), market.country)
  const { t, locale } = useI18n()
  const { chargeCurrency } = useCurrency()
  const query = params.get('q') || ''
  const size = params.get('size') || ''
  const edition = params.get('edition') || ''
  const series = params.get('series') || ''
  const border = params.get('border') || ''
  const paper = params.get('paper') || ''
  const framing = params.get('framing') || ''
  const frameColor = framing === 'unframed' ? '' : params.get('frameColor') || ''
  const sort = params.get('sort') || ''
  const phrase = query.trim().toLocaleLowerCase(locale)
  const countryNames = new Intl.DisplayNames([locale], { type: 'region' })

  function update(key, value) {
    const next = new URLSearchParams(window.location.search)
    next.delete('page')
    if (key === 'country') {
      next.set(key, value || 'ALL')
      if (value) market.setCountry(value,{navigate:false})
      router.push(pathname + '?' + next, { scroll: false })
      return
    }
    if (key === 'framing' && value !== 'framed') next.delete('frameColor')
    if (key === 'frameColor' && value) next.set('framing', 'framed')
    if (key === 'page') {
      if (value > 1) next.set(key, value)
    } else if (key) {
      if (value) next.set(key, value)
      else next.delete(key)
    } else {
      for (const key of ['q', 'size', 'edition', 'series', 'sort', 'framing', 'frameColor', 'border', 'paper']) next.delete(key)
    }
    window.history.replaceState(null, '', pathname + (next.size ? '?' + next : ''))
  }

  const filters = { size, edition, series, framing, frameColor, paper, border }
  const hasVariantFilter = Object.values(filters).some(Boolean)
  const published = options.filter(row=>row.commercial===true)
  const purchasable = row => !country || row.prices[country]?.[chargeCurrency]>0
  const searchable = published.filter(row=>[row.title,row.titleEn,row.artworkTitle,row.artworkTitleEn,row.size]
    .filter(Boolean).join(' ').toLocaleLowerCase(locale).includes(phrase))
  const matches = (row, except) => Object.entries(filters).every(([field,value])=>field===except || !value || row[field]===value)
  const valuesFor = field => [...new Set(searchable.filter(row=>purchasable(row) && matches(row,field)).map(row=>row[field]).filter(Boolean))].sort()
  const sizes = valuesFor('size')
  const frameColors = valuesFor('frameColor')
  const collections = valuesFor('series')
  const groups = new Map()
  for (const option of searchable) {
    if (!matches(option) || (hasVariantFilter && !purchasable(option))) continue
    const amount=country ? option.prices[country]?.[chargeCurrency] : null
    const row = { ...option, price:amount==null ? null : amount / 100 }
    if (!groups.has(row.artworkSku)) groups.set(row.artworkSku, [])
    groups.get(row.artworkSku).push(row)
  }
  const records = [...groups.values()].map(rows => ({
    ...(framing || frameColor || border || paper ? rows.find(row => !row.illustration) || rows[0] : rows[0]),
    startingPrice: rows.filter(row=>row.price!=null).reduce((min,row)=>Math.min(min ?? Infinity,row.price),null),
    editions: [...new Set(rows.map(row => row.edition))],
    multiplePrices: rows.some(row => row.price !== rows[0].price),
  }))
  if (sort === 'price') records.sort((a, b) => (a.startingPrice ?? Infinity) - (b.startingPrice ?? Infinity))
  if (sort === 'title') records.sort((a, b) => t(a.artworkTitle, a.artworkTitleEn).localeCompare(t(b.artworkTitle, b.artworkTitleEn), locale))
  const page = Math.min(Math.max(1, Math.ceil(records.length / pageSize)), Math.max(1, Number.parseInt(params.get('page'), 10) || 1))
  const count = [phrase, ...Object.values(filters), sort].filter(Boolean).length

  return <>
    <FilterToolbar label={t('Filtros', 'Filters')} count={count} primary={<Search id="print-collection-search" labelText={t('Buscar prints', 'Search prints')} placeholder={t('Buscar por título o tamaño', 'Search by title or size')}
        value={query} onChange={event => update('q', event.target.value)} onClear={() => update('q')} />} destination={
      <Select id="print-collection-country" labelText={t('País de entrega', 'Delivery country')} value={country || ''} onChange={event => update('country', event.target.value)}>
        <SelectItem value="" text={t('Todos los países', 'All Countries')} />
        {countries.map(code => <SelectItem key={code} value={code} text={countryNames.of(code) || code} />)}
      </Select>
    }>
      <Select id="print-collection-framing" labelText={t('Marco', 'Framing')} value={framing} onChange={event => update('framing', event.target.value)}>
        <SelectItem value="" text={t('Todos', 'All')} />
        <SelectItem value="framed" text={t('Con marco', 'Framed')} />
        <SelectItem value="unframed" text={t('Sin marco', 'Unframed')} />
      </Select>
      <Select id="print-collection-frame-color" labelText={t('Color del marco', 'Frame color')} value={frameColor}
        disabled={framing === 'unframed' || (!frameColors.length && !frameColor)} onChange={event => update('frameColor', event.target.value)}>
        <SelectItem value="" text={t('Todos los colores', 'All colors')} />
        {[...new Set([...frameColors, ...(frameColor ? [frameColor] : [])])].map(color =>
          <SelectItem key={color} value={color} text={customerPrintLabel('frame_part', color, t)} />)}
      </Select>
      {['paper','border'].map(field=>{
        const label = field==='paper' ? t('Papel','Paper') : t('Borde','Border')
        return <Select key={field} id={'print-collection-'+field} labelText={label}
          value={filters[field]} onChange={event=>update(field,event.target.value)}>
          <SelectItem value="" text={t('Todos','All')} />
          {[...new Set([...valuesFor(field), ...(filters[field] ? [filters[field]] : [])])].map(value=>
            <SelectItem key={value} value={value} text={customerPrintLabel(field,value,t)} />)}
        </Select>
      })}
      <Select id="print-collection-size" labelText={t('Tamaño', 'Size')} value={size} onChange={event => update('size', event.target.value)}>
        <SelectItem value="" text={t('Todos los tamaños', 'All sizes')} />
        {[...new Set([...(size ? [size] : []), ...sizes])].map(item => <SelectItem key={item} value={item} text={item} />)}
      </Select>
      <Select id="print-collection-series" labelText={t('Serie', 'Series')} value={series} onChange={event => update('series', event.target.value)}>
        <SelectItem value="" text={t('Todas las series', 'All series')} />
        {[...new Set([...(series ? [series] : []), ...collections])].map(item => <SelectItem key={item} value={item} text={item} />)}
      </Select>
      <Select id="print-collection-edition" labelText={t('Edición', 'Edition')} value={edition} onChange={event => update('edition', event.target.value)}>
        <SelectItem value="" text={t('Todas las ediciones', 'All editions')} />
        <SelectItem value="OPEN" text={t('Edición abierta', 'Open Edition')} />
        <SelectItem value="LIMITED" text={t('Edición limitada', 'Limited Edition')} />
      </Select>
      <Select id="print-collection-sort" labelText={t('Ordenar', 'Sort')} value={sort} onChange={event => update('sort', event.target.value)}>
        <SelectItem value="" text={t('Selección del estudio', 'Studio selection')} />
        <SelectItem value="price" text={t('Precio: menor a mayor', 'Price: low to high')} />
        <SelectItem value="title" text={t('Título A–Z', 'Title A–Z')} />
      </Select>
      {count > 0 && <Button kind="ghost" size="sm" renderIcon={Reset} onClick={() => update()}>{t('Limpiar filtros', 'Clear filters')}</Button>}
    </FilterToolbar>
    {partial && <PrintLoadError partial />}
    {!partial && !records.length && <p className={styles.empty}>{t('No hay prints disponibles para esta selección.', 'No prints are available for this selection.')}</p>}
    <div className={styles.grid}>
      {records.slice((page - 1) * pageSize, page * pageSize).map(row => {
        const title = t(row.artworkTitle, row.artworkTitleEn)
        const editions = row.editions.map(value => value === 'OPEN' ? t('Edición abierta', 'Open Edition') : t('Edición limitada', 'Limited Edition'))
        const href=artworkPrintHref(row.artworkSku,{variant:row.id,country:params.get('country') || country})
        const filteredFrame = framing || frameColor
        const frameLabel = row.frame ? customerPrintLabel('frame',row.frame,t) : customerPrintLabel('framing',row.framing,t)
        const geometry = row.previewGeometry
        const preview = filteredFrame && row.illustration && geometry?.widthMm > 0 && geometry?.heightMm > 0
          ? <WallArtMockup image={row.image} alt={title} variant={{...geometry,attributes:{frame_color:row.frameColor}}}
              fit={geometry.fit} borderMm={geometry.borderMm} framed={row.framing === 'framed'}
              galleryBackground="transparent" loading="lazy" allowRetry={false} imageSizes="(max-width: 600px) 90vw, 30vw" />
          : null
        return <EditorialCard revealDetails preview={preview} status={filteredFrame ? [frameLabel, row.illustration && t('Vista ilustrativa','Illustrative preview')].filter(Boolean).join(' · ') : null} key={row.artworkSku} href={href} image={row.image} sku={row.artworkSku} title={title} category="Fine Art Print"
          context={[size, border && customerPrintLabel('border',border,t), ...editions].filter(Boolean).join(' · ')} price={row.startingPrice == null ? t('Consultar por destino','Check by destination')
            : (row.multiplePrices ? t('Desde ', 'From ') : '') + catalogMoney(Math.round(row.startingPrice*100),chargeCurrency,locale)} />
      })}
    </div>
    {records.length > pageSize && <Pagination page={page} pageSize={pageSize} pageSizes={[pageSize]} totalItems={records.length}
      pageSizeInputDisabled itemsPerPageText={t('Obras por página', 'Artworks per page')}
      backwardText={t('Página anterior', 'Previous page')} forwardText={t('Página siguiente', 'Next page')}
      onChange={({ page: next }) => update('page', next)} />}
  </>
}

