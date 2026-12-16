'use client'
import {printTypeNames} from '@/lib/productCatalog/printTypes'
import {commercialLabel} from '@/lib/productCatalog/wallArtIdentity'

import PrintLoadError from './PrintLoadError'
import { usePathname, useSearchParams } from 'next/navigation'
import printStyles from './PrintCatalog.module.css'
import { Button, Search, Select, SelectItem } from '@carbon/react'
import { useMarket } from '@/components/market/MarketProvider'
import { browsingCountry } from '@/lib/market'
import { artworkPrintHref } from '@/lib/printRoutes'
import { catalogMoney } from '@/lib/productCatalog/commerce'
import { useCurrency } from '@/components/CurrencyProvider'
import { useI18n } from '@/components/I18nProvider'
import WallArtMockup from '@/components/admin/productCatalog/WallArtMockup'
import EditorialCard from '@/components/catalog/EditorialCard'
import CatalogReveal from '@/components/catalog/CatalogReveal'
import {usePrintPages} from './usePrintPages'
import {collectionQuery} from '@/lib/printPage'
import PrintCatalogControls from './PrintCatalogControls'
import { customerPrintLabel } from '@/lib/productCatalog/customerPrintConfiguration'
import styles from '@/app/catalog/Catalog.module.css'

export default function PrintCollection({ initial }) {
  const pathname = usePathname()
  const params = useSearchParams()
  const market = useMarket()
  const country = browsingCountry(params.get('country'), market.country)
  const { t, locale } = useI18n()
  const { chargeCurrency } = useCurrency()
  const query = params.get('q') || ''
  const type = params.get('type') || ''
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
      window.history.pushState(null, '', pathname + '?' + next)
      return
    }
    if (key === 'framing' && value !== 'framed') next.delete('frameColor')
    if (key === 'frameColor' && value) next.set('framing', 'framed')
    if (key) {
      if (value) next.set(key, value)
      else next.delete(key)
    } else {
      for (const key of ['q', 'type', 'size', 'edition', 'series', 'sort', 'framing', 'frameColor', 'border', 'paper']) next.delete(key)
    }
    window.history.replaceState(null, '', pathname + (next.size ? '?' + next : ''))
  }

  const filters = { type, size, edition, series, framing, frameColor, paper, border }
  const key=collectionQuery(params,country,chargeCurrency,locale)
  const {page,records,reveal,loading,failed,retry}=usePrintPages(initial,key)
  const {countries,facets,partial,total}=page
  const valuesFor=field=>facets[field] || []
  const sizes=valuesFor('size')
  const frameColors=valuesFor('frameColor')
  const collections=valuesFor('series')
  const count = [phrase, ...Object.values(filters)].filter(Boolean).length

  const resultCount = new Intl.NumberFormat(locale).format(total)
  const resultLabel = total === 1 ? t('lámina', 'print') : t('láminas', 'prints')

  return <>
    <PrintCatalogControls results={resultCount + ' ' + resultLabel}
      clearLabel={t('Limpiar filtros', 'Clear filters')} onClear={() => update()} label={t('Filtrar', 'Filter')} count={count} canClear={count > 0 || Boolean(sort)} search={<Search size="sm" id="print-collection-search" labelText={t('Buscar láminas', 'Search prints')} placeholder={t('Buscar por título o tamaño', 'Search by title or size')}
        value={query} onChange={event => update('q', event.target.value)} onClear={() => update('q')} />} destination={
      <Select size="sm" id="print-collection-country" labelText={t('País de entrega', 'Delivery country')} value={country || ''} onChange={event => update('country', event.target.value)}>
        <SelectItem value="" text={t('Todos los países', 'All Countries')} />
        {countries.map(code => <SelectItem key={code} value={code} text={countryNames.of(code) || code} />)}
      </Select>
    } sort={
      <Select size="sm" id="print-collection-sort" labelText={t('Ordenar', 'Sort')} value={sort} onChange={event => update('sort', event.target.value)}>
        <SelectItem value="" text={t('Selección del estudio', 'Studio selection')} />
        <SelectItem value="recent" text={t('Más recientes','Most recent')} />
        <SelectItem value="price" text={t('Precio: menor a mayor', 'Price: low to high')} />
        <SelectItem value="title" text={t('Título A–Z', 'Title A–Z')} />
      </Select>
    }>
    <div className={printStyles.types} role="group" aria-label={t('Tipo de impresión','Print type')}>
      <span>{t('Tipo de impresión','Print type')}</span>
      {Object.keys(printTypeNames).filter(value=>value===type || valuesFor('type').includes(value)).map(value=>
        <Button size="sm" kind={type===value ? 'primary' : 'tertiary'} type="button" key={value} aria-pressed={type===value}
          onClick={()=>update('type',type===value ? '' : value)}>{t(...printTypeNames[value])}</Button>)}
    </div>
      <Select size="sm" id="print-collection-framing" labelText={t('Marco', 'Framing')} value={framing} onChange={event => update('framing', event.target.value)}>
        <SelectItem value="" text={t('Todos', 'All')} />
        <SelectItem value="framed" text={t('Con marco', 'Framed')} />
        <SelectItem value="unframed" text={t('Sin marco', 'Unframed')} />
      </Select>
      <Select size="sm" id="print-collection-frame-color" labelText={t('Color del marco', 'Frame color')} value={frameColor}
        disabled={framing === 'unframed' || (!frameColors.length && !frameColor)} onChange={event => update('frameColor', event.target.value)}>
        <SelectItem value="" text={t('Todos los colores', 'All colors')} />
        {[...new Set([...frameColors, ...(frameColor ? [frameColor] : [])])].map(color =>
          <SelectItem key={color} value={color} text={customerPrintLabel('frame_part', color, t)} />)}
      </Select>
      {['paper','border'].map(field=>{
        const label = field==='paper' ? t('Papel','Paper') : t('Borde','Border')
        return <Select size="sm" key={field} id={'print-collection-'+field} labelText={label}
          value={filters[field]} onChange={event=>update(field,event.target.value)}>
          <SelectItem value="" text={t('Todos','All')} />
          {[...new Set([...valuesFor(field), ...(filters[field] ? [filters[field]] : [])])].map(value=>
            <SelectItem key={value} value={value} text={customerPrintLabel(field,value,t)} />)}
        </Select>
      })}
      <Select size="sm" id="print-collection-size" labelText={t('Tamaño', 'Size')} value={size} onChange={event => update('size', event.target.value)}>
        <SelectItem value="" text={t('Todos los tamaños', 'All sizes')} />
        {[...new Set([...(size ? [size] : []), ...sizes])].map(item => <SelectItem key={item} value={item} text={item} />)}
      </Select>
      <Select size="sm" id="print-collection-series" labelText={t('Serie', 'Series')} value={series} onChange={event => update('series', event.target.value)}>
        <SelectItem value="" text={t('Todas las series', 'All series')} />
        {[...new Set([...(series ? [series] : []), ...collections])].map(item => <SelectItem key={item} value={item} text={item} />)}
      </Select>
      <Select size="sm" id="print-collection-edition" labelText={t('Edición', 'Edition')} value={edition} onChange={event => update('edition', event.target.value)}>
        <SelectItem value="" text={t('Todas las ediciones', 'All editions')} />
        <SelectItem value="OPEN" text={t('Edición abierta', 'Open Edition')} />
        <SelectItem value="LIMITED" text={t('Edición limitada', 'Limited Edition')} />
      </Select>
    </PrintCatalogControls>
    {partial && <PrintLoadError partial />}
    {!loading && !failed && !partial && !records.length && <p className={styles.empty}>{t('No hay láminas disponibles para esta selección.', 'No prints are available for this selection.')}</p>}
    <div className={`${styles.grid} ${printStyles.grid}`}>
      {records.map(row => {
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
        return <EditorialCard galleryPrint revealDetails preview={preview} previewNote={filteredFrame ? [frameLabel, row.illustration && t('Vista ilustrativa','Illustrative preview')].filter(Boolean).join(' · ') : null} key={row.artworkSku} href={href} image={row.image} sku={row.artworkSku} title={title} category={commercialLabel(row.commercialFamily,t)}
          context={[size, border && customerPrintLabel('border',border,t), ...editions].filter(Boolean).join(' · ')} price={row.startingPrice == null ? t('Consultar por destino','Check by destination')
            : (row.multiplePrices ? t('Desde ', 'From ') : '') + catalogMoney(Math.round(row.startingPrice*100),chargeCurrency,locale)} />
      })}
    </div>
    {loading && <p role="status">{t('Cargando láminas…','Loading prints…')}</p>}
    {failed && <Button kind="ghost" type="button" onClick={retry}>{t('No se pudo cargar. Reintentar','Unable to load. Retry')}</Button>}
    <CatalogReveal {...reveal} />
  </>
}
