'use client'
import {useEffect,useRef,useState} from 'react'
import {printTypeNames} from '@/lib/productCatalog/printTypes'

import PrintLoadError from './PrintLoadError'
import { usePathname, useSearchParams } from 'next/navigation'
import printStyles from './PrintCatalog.module.css'
import { Button, Select, SelectItem } from '@carbon/react'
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
import {collectionQuery,changePrintFilters,presentationOptions} from '@/lib/printPage'
import PrintCatalogControls from './PrintCatalogControls'
import { customerPrintLabel } from '@/lib/productCatalog/customerPrintConfiguration'
import styles from '@/app/catalog/Catalog.module.css'

export default function PrintCollection({ initial, cleared=false }) {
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
  const paper = params.get('paper') || ''
  const sort = params.get('sort') || ''
  const phrase = query.trim().toLocaleLowerCase(locale)
  const countryNames = new Intl.DisplayNames([locale], { type: 'region' })

  const request=new URLSearchParams(params.toString())
  if(cleared)request.set('view','all')
  const key=collectionQuery(request,country,chargeCurrency,locale)
  const {page,records,reveal,loading,failed,retry}=usePrintPages(initial,key)
  const grid=useRef(null)
  const [visible,setVisible]=useState(6)
  // Reserve the card footprint, mounting physical previews only near the viewport.
  useEffect(()=>{
    if(!window.IntersectionObserver)return setVisible(Infinity)
    const nodes=Array.from(grid.current.children)
    if(nodes.length<=visible)return
    const observer=new IntersectionObserver(entries=>{
      const approaching=entries.filter(entry=>entry.isIntersecting)
      if(approaching.length)setVisible(previous=>Math.max(previous,...approaching.map(entry=>nodes.indexOf(entry.target)+1)))
    },{rootMargin:'480px 0px'})
    nodes.slice(visible).forEach(node=>observer.observe(node))
    return ()=>observer.disconnect()
  },[records,visible])
  const {countries,facets,partial,total}=page
  const valuesFor=field=>facets[field] || []
  const choices=valuesFor('choices').flatMap(([family,kind,color,margins])=>
    margins.map(margin=>[family,kind,color,margin]))
  const implicit=JSON.parse(key).filters.initial && page.key===key ? facets.resolved : null
  const legacy=params.get('framing') || ''
  const presentation=params.get('presentation') || implicit?.presentation || ''
  const frameColor=legacy==='unframed' ? '' : params.get('frameColor') || implicit?.frameColor || ''
  const border=params.get('border') || implicit?.border || ''
  const filters={type,size,edition,series,presentation,frameColor,paper,border,framing:legacy}
  const {kinds,colors,borders}=presentationOptions(choices,filters)
  const sizes=valuesFor('size')
  const labels={
    unframed:t('Sin marco','Unframed'),framed:t('Enmarcado','Framed'),
    canvas:'Canvas',framedCanvas:t('Canvas enmarcado','Framed canvas'),
    acrylic:t('Acrílico','Acrylic'),metal:'Metal',
  }

  function update(field,value){
    const next=changePrintFilters(window.location.search,filters,choices,field,value)
    if(!field)document.cookie='jbu-print-clear=1; Path=/; SameSite=Lax'
    if(field==='country'){
      next.set('country',value || 'ALL')
      if(value)market.setCountry(value,{navigate:false})
      window.history.pushState(null,'',pathname+'?'+next)
    }else window.history.replaceState(null,'',pathname+'?'+next)
  }

  function quickControls(prefix){
    return <>
      <Select size="sm" id={prefix+'presentation'} labelText={t('Presentación','Presentation')}
        value={presentation || legacy} onChange={e=>update('presentation',e.target.value)}>
        <SelectItem value="" text={t('Todas','All')} />
        {kinds.map(kind=><SelectItem key={kind} value={kind} text={labels[kind]} />)}
      </Select>
      <Select size="sm" id={prefix+'frameColor'} labelText={t('Color del marco','Frame color')}
        value={frameColor} disabled={legacy==='unframed' || (!colors.length && !frameColor)}
        onChange={e=>update('frameColor',e.target.value)}>
        <SelectItem value="" text={t('Todos','All')} />
        {colors.map(color=><SelectItem key={color} value={color} text={customerPrintLabel('frame_part',color,t)} />)}
      </Select>
      <Select size="sm" id={prefix+'border'} labelText={t('Margen blanco','White margin')}
        value={border} disabled={!borders.length && !border} onChange={e=>update('border',e.target.value)}>
        <SelectItem value="" text={t('Todos','All')} />
        {borders.map(value=><SelectItem key={value} value={value} text={value==='0'?'0 %':customerPrintLabel('border',value,t)} />)}
      </Select>
    </>
  }
  const collections=valuesFor('series')
  const count = [params.has('country'), phrase, ...Object.values(filters)].filter(Boolean).length

  const resultCount = new Intl.NumberFormat(locale).format(total)
  const resultLabel = total === 1 ? t('lámina', 'print') : t('láminas', 'prints')

  return <>
    <div className={printStyles.quick} role="group" aria-label={t('Filtros rápidos','Quick filters')}>
      {quickControls('print-quick-')}
    </div>
    <PrintCatalogControls results={resultCount + ' ' + resultLabel}
      clearLabel={t('Restablecer', 'Reset')} onClear={() => update()} label={t('Filtrar', 'Filter')} count={count} canClear={count > 0} destination={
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
      {quickControls('print-drawer-')}
      <Select size="sm" id="print-collection-paper" labelText={t('Papel','Paper')} value={paper}
        onChange={event=>update('paper',event.target.value)}>
        <SelectItem value="" text={t('Todos','All')} />
        {valuesFor('paper').map(value=><SelectItem key={value} value={value} text={customerPrintLabel('paper',value,t)} />)}
      </Select>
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

      </Select>
    </PrintCatalogControls>
    {partial && <PrintLoadError partial />}
    {!loading && !failed && !partial && !records.length && <p className={styles.empty}>{t('No hay láminas disponibles para esta selección.', 'No prints are available for this selection.')}</p>}
    <div ref={grid} className={styles.grid}>
      {records.map((row,index) => {
        const title = t(row.artworkTitle, row.artworkTitleEn)
        const editions = row.editions.map(value => value === 'OPEN' ? t('Edición abierta', 'Open Edition') : t('Edición limitada', 'Limited Edition'))
        const href=artworkPrintHref(row.artworkSku,{variant:row.id,country:params.get('country') || country})
        const filteredFrame = row.framing==='framed' || presentation || legacy || frameColor || border || type
        const frameLabel = row.frame ? customerPrintLabel('frame',row.frame,t) : customerPrintLabel('framing',row.framing,t)
        const geometry = row.previewGeometry
        const preview = filteredFrame && row.illustration && geometry?.widthMm > 0 && geometry?.heightMm > 0
          ? index>=visible ? <span aria-hidden="true" /> : <WallArtMockup image={row.image} alt={title} variant={{...geometry,attributes:{frame_color:row.frameColor}}}
              fit={geometry.fit} borderMm={geometry.borderMm} framed={row.framing === 'framed'}
              galleryFrame glass previewWidth={72} galleryBackground="transparent" loading="lazy" allowRetry={false} imageSizes="(max-width: 600px) 90vw, 30vw" />
          : null
        return <EditorialCard galleryPrint revealDetails preview={preview} previewNote={filteredFrame ? [frameLabel, row.illustration && t('Vista ilustrativa','Illustrative preview')].filter(Boolean).join(' · ') : null} key={row.artworkSku} href={href} image={row.image} sku={row.artworkSku} title={title}
          context={editions.join(' · ')} price={row.startingPrice == null ? t('Consultar por destino','Check by destination')
            : t('Desde ', 'From ') + catalogMoney(Math.round(row.startingPrice*100),chargeCurrency,locale)} />
      })}
    </div>
    {loading && <p role="status">{t('Cargando láminas…','Loading prints…')}</p>}
    {failed && <Button kind="ghost" type="button" onClick={retry}>{t('No se pudo cargar. Reintentar','Unable to load. Retry')}</Button>}
    <CatalogReveal {...reveal} />
  </>
}

