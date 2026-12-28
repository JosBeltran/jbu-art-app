'use client'
import {merchantContext} from '@/lib/market'
import {printType,printTypeNames,printGroups,closestPrint} from '@/lib/productCatalog/printTypes'
import {commercialLabel} from '@/lib/productCatalog/wallArtIdentity'

import PrintPreviewGallery from './PrintPreviewGallery'
import PrintLoadError from '../PrintLoadError'
import { useId, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ChevronLeft, ChevronRight, Image, ShoppingCart } from '@carbon/icons-react'
import PrintShare from '@/components/share/PrintShare'
import editorial from '@/components/catalog/Editorial.module.css'
import { Button, Link as CarbonLink, Select, SelectItem } from '@carbon/react'
import { useI18n } from '@/components/I18nProvider'
import { useMarket } from '@/components/market/MarketProvider'
import { useCurrency } from '@/components/CurrencyProvider'
import ShippingBenefit from '@/components/shipping/ShippingBenefit'
import { useShipping } from '@/components/shipping/ShippingProvider'
import { useCart } from '@/context/CartContext'
import RoomScene from '@/components/prints/RoomScene'
import {matchingRoomScenes,roomPrintPlacement,roomSceneScope} from '@/lib/productCatalog/roomScene'
import ArtworkImage from '@/components/ArtworkImage'
import OptimizedImg from '@/components/media/OptimizedImg'
import WallArtMockup from '@/components/admin/productCatalog/WallArtMockup'
import { detailChoices, customerPrintLabel, customerPrintOptions, printChoiceOrder, resolveCustomerPrint } from '@/lib/productCatalog/customerPrintConfiguration'
import { catalogMoney, fineArtLineType, marketVariant, printMarketOptions } from '@/lib/productCatalog/commerce'
import {outerSize} from '@/lib/productCatalog/physicalView'
import {printDisplayWidth} from '@/lib/productCatalog/printDisplayScale'
import styles from './CommercialPresentations.module.css'
import atmosphere from '@/components/prints/PrintWall.module.css'
import { PrintCartToast, PrintConfiguration, PrintOptionField } from './PrintConfiguration'

const formFields = ['size', 'paper', 'frame', 'border']
const publicFields = ['size','paper','depth','finish','frame','border']
const labels = {
  finish:['Acabado','Finish'],
  paper:['Papel o material','Paper or material'],
  frame:['Marco','Frame'],
  size:['Tamaño','Size'],
  border:['Borde blanco','White margin'],
}

export default function CommercialPresentations({ hasEvolution=false, variants, title, titleEn, initialId, country: initialCountry, historical, roomScenes, preview = false, partial = false }) {
  const { t, locale } = useI18n()
  const { country, ready } = useMarket()
  const { globalCountries } = useShipping()
  const { chargeCurrency, currency, setCurrency } = useCurrency()
  const { addToCart } = useCart()
  const params = useSearchParams()
  const merchant=merchantContext(params)
  const displayCurrency=merchant?.currency || chargeCurrency
  const activeCountry = merchant?.country || (params.get('country')==='ALL' ? null : ready ? country : initialCountry ?? country)
  const [selection,setSelection] = useState({requested:initialId,id:initialId})
  const id = selection.requested===initialId ? selection.id : initialId
  const [photo, setPhoto] = useState(null)
  const [status, setStatus] = useState(null)
  const [roomView,setRoomView]=useState(null)
  const [wallSceneId,setWallSceneId]=useState(null)
  const [sceneChoice,setSceneChoice]=useState(null)
  const [failedPreview,setFailedPreview]=useState(null)
  const controlId = useId()
  const dialog = useRef(null)
  const [galleryOpen,setGalleryOpen]=useState(false)
  const { options:available, alternateCurrency } = printMarketOptions(variants,activeCountry,displayCurrency,preview)
  const preferred = variants.find(row=>row.id===id)
  const selected = available.find(row=>row.id===id) || (merchant ? null : available[0])
  const shown = selected || preferred || variants[0]
  if (!shown) return null
  const price = selected && chargeCurrency===displayCurrency && marketVariant(selected,activeCountry,chargeCurrency)
  const displayPrice = price || (selected && marketVariant(selected,activeCountry,merchant ? displayCurrency : alternateCurrency))
  const groups=printGroups(available,shown)
  const type=printType(shown)
  const options=preview ? available : groups.get(type) || []
  const choices = detailChoices(shown)
  const depthLabel=type==='canvas'?t('Profundidad del bastidor','Stretcher depth'):t('Grosor','Thickness')
  const images = shown.gallery.flatMap((entry,index) => entry.illustration && shown.previewGeometry?.scenes?.includes('wall')
    ? [{...entry,key:index,scene:'gallery'},{...entry,key:'wall',scene:'wall'}]
    : [{...entry,key:index,scene:'gallery'}])
  const image = images.find(entry=>photo?.id===shown.id && entry.key===photo.key) || images[0]
  const countryNames = new Intl.DisplayNames([locale],{ type:'region' })
  const artworkTitle = t(title,titleEn || title)
  const selectionKey = JSON.stringify([shown.id,activeCountry,chargeCurrency])
  const feedback = status?.key===selectionKey ? status.state : null
  const priceText = displayPrice ? catalogMoney(displayPrice.amountMinor,displayPrice.currency,locale,{ compactMxn: !preview }) + (merchant ? ' '+displayCurrency : '')
    : activeCountry ? partial
        ? t('No se pudo confirmar la disponibilidad para este destino','Availability could not be confirmed for this destination')
        : t('Sin precio disponible para este mercado','Unavailable in this market')
      : t('Selecciona tu destino para consultar el precio','Select your destination to see the price')
  const attributes = Object.fromEntries((shown.attributes || []).map(({code,value})=>[code,value]))
  const appearance = { ...shown.previewGeometry, frameWidthMm:shown.frameProfile?.widthMm || shown.previewGeometry?.frameWidthMm, attributes:{...attributes, frame_material:choices.frame_material, frame_color:choices.frame_color} }
  const dimensions = appearance.widthMm>0 && appearance.heightMm>0
    ? [appearance.widthMm,appearance.heightMm].map(mm=>new Intl.NumberFormat(locale,{maximumFractionDigits:2}).format(mm/10)).join(' × ') + ' cm'
    : null
  const illustration = image?.illustration && appearance.widthMm>0 && appearance.heightMm>0

  const source=roomScenes?.sources[shown.id] || shown.spaceImage
  const print={...appearance,framed:choices.framing==='framed'}
  const previewRooms=source ? (roomScenes?.previewScenes || []).filter(scene=>{
    const placement=roomPrintPlacement(scene,print)
    return placement?.fits && placement.calibrated
  }) : []
  const commercial=shown.gallery[0]?.illustration ? null : shown.gallery[0]
  const neutralImage=commercial?.url || source || shown.gallery[0]?.url
  const dynamic=!commercial && (source || shown.gallery[0]?.illustration) && dimensions
  const photos=shown.gallery.filter(entry=>!entry.illustration && entry.url!==neutralImage)
    .map((entry,i)=>({...entry,id:'photo-'+shown.id+'-'+i,photo:true,name:t(entry.altEs,entry.altEn)}))
  const wallRooms=[...photos,...previewRooms.filter(room=>failedPreview!==JSON.stringify([room.id,shown.id]))]
  const wallRoomIndex=wallRooms.findIndex(room=>room.id===wallSceneId)
  const wallRoom=wallRooms[wallRoomIndex]
  const nextWallRoom=wallRooms[wallRoomIndex+1]
  const neutralLabel=t('Vista individual','Print view')
  const maxPaperWidth=variants.reduce((max,row)=>Math.max(max,row.previewGeometry ? outerSize(row.previewGeometry)[0] || 0 : 0),1)
  const wallSize=dimensions ? {
    '--paper-width':outerSize(appearance)[0],
    '--paper-height':outerSize(appearance)[1],
    '--largest-paper-width':maxPaperWidth,
  } : undefined
  const sceneScope=roomSceneScope(shown)
  const scenes=source ? matchingRoomScenes(roomScenes?.scenes || [],shown,sceneChoice?.scope===sceneScope ? sceneChoice.id : null) : []
  const scene=scenes[0]
  const room=scene && roomPrintPlacement(scene,print)
  const sceneKey=scene && JSON.stringify([scene.id,scene.revision])
  const roomKey=scene && JSON.stringify([sceneKey,source])
  const useRoom=roomView!==false && room?.fits && failedPreview!==roomKey
  const showRoom=()=> <RoomScene key={sceneKey} scene={scene} print={print} source={source} alt={artworkTitle}
    onImageError={()=>setFailedPreview(roomKey)} />

  function choose(next) {
    if (next) { setWallSceneId(null);setSelection({requested:initialId,id:next.id});setPhoto(null);setStatus(null) }
  }

  async function add() {
    if (!selected || !price || preview || feedback==='adding') return
    setStatus({key:selectionKey,state:'adding'})
    try {
      const added = await addToCart({ id:selected.artworkId, variantId:selected.id, quantity:1, type:fineArtLineType,
        destination:activeCountry, currency:price.currency })
      setStatus(previous=>previous?.key===selectionKey ? {key:selectionKey,state:added ? 'added' : 'failed'} : previous)
    } catch {
      setStatus(previous=>previous?.key===selectionKey ? {key:selectionKey,state:'failed'} : previous)
    }
  }

  const summary = printChoiceOrder.filter(field=>field!=='size' && choices[field])
    .map(field=>customerPrintLabel(field,choices[field],t)).join(' · ')

  const frameColor = choices.frame_color || choices.frame_material
  const configurationSummary = [
    groups.size>1 && t(...printTypeNames[type]),
    choices.size && customerPrintLabel('size',choices.size,t),
    choices.frame && (frameColor ? customerPrintLabel('frame_part',frameColor,t) : customerPrintLabel('frame',choices.frame,t)),
    choices.border && customerPrintLabel('border',choices.border,t),
  ].filter(Boolean).join(' · ')

  const canCurate=!preview && appearance.widthMm>0 && appearance.heightMm>0
  const displayWidth = printDisplayWidth(appearance,available)
  const curationHref = '/curation?' + new URLSearchParams({
    sku:shown.artworkSku, variant:shown.id, ...(activeCountry ? {country:activeCountry} : {}),
  })
  const studioPreview = image && <button type="button" className={styles.expand}
    aria-label={t('Ampliar vista de la l\u00e1mina','Enlarge print preview')} onClick={()=>setGalleryOpen(true)}>
    {!canCurate && useRoom ? showRoom() : illustration
      ? <WallArtMockup image={image.url} alt={artworkTitle} variant={appearance} fit={appearance.fit==='cover' ? 'cover' : 'contain'} scene={image.scene} borderMm={appearance.borderMm} framed={choices.framing==='framed'}
        previewWidth={84} displayWidth={image.scene === 'gallery' ? displayWidth : undefined} backlight={preview && image.scene === 'gallery'} galleryBackground="transparent" imageSizes="(max-width: 700px) 85vw, 60vw" />
      : <span className={styles.productStage}><OptimizedImg key={image.url} src={image.url}
          alt={t(image.altEs,image.altEn)} priority sizes="(max-width: 700px) 100vw, 65vw"
          style={displayWidth ? {width:displayWidth+'%',aspectRatio:appearance.widthMm/appearance.heightMm} : undefined} /></span>}
  </button>

  const configuration = <div className={`${editorial.identity} ${styles.options}`}>
      {!preview && groups.size>1 && <div className={styles.typePicker}>
        <span id={controlId+'-types'}>{t('Tipo de impresión','Print type')}</span>
        <div role="group" aria-labelledby={controlId+'-types'}>
          {Object.keys(printTypeNames).filter(key=>groups.has(key)).map(key=>
            <Button type="button" size="sm" kind={key===type ? 'primary' : 'tertiary'} key={key} aria-pressed={key===type}
              onClick={()=>choose(closestPrint(groups.get(key),shown))}>{t(...printTypeNames[key])}</Button>)}
        </div>
      </div>}
      <header className={styles.heading}>
        {preview && <h1 className={editorial.title}>{artworkTitle}</h1>}
        <p className={editorial.meta}>{[historical && t('Versión anterior','Previous version'),t('Edición abierta','Open edition')].filter(Boolean).join(' · ')}</p>
        {!preview && !hasEvolution && shown.artworkSku && <CarbonLink className={styles.originalLink} href={'/artwork/' + encodeURIComponent(shown.artworkSku) +
          (activeCountry ? '?country=' + encodeURIComponent(activeCountry) : '')}>
          {t('Ver obra original y su historia', 'See the original artwork and its story')}
        </CarbonLink>}
      </header>
      <div className={styles.choices}>
        {selected && (preview ? formFields : publicFields).map(field => {
          const values = customerPrintOptions(options, selected, field,!preview)
          if(!preview && field==='paper' && choices.paper && values.length<2)return null
          if(!preview && field==='frame' && values.length===1 && values[0].value==='unframed')return null
          if (!values.length) return null
          return <PrintOptionField key={field} id={`${controlId}-${field}`}
            label={field==='depth'?depthLabel:t(...labels[field])} value={choices[field]} placeholder={t('Seleccionar','Select')}
            onChange={value=>choose(resolveCustomerPrint(options,shown,field,value,!preview))}
            options={values.map(({value,compatible})=>({
              value,
              label:customerPrintLabel(field,value,t) + (values.length===1 || compatible ? '' : t(' · Ajusta opciones',' · Adjusts options')),
            }))} />
        })}
      </div>
      <div className={styles.summary}>
        <p>{[...new Set([commercialLabel(shown.commercialFamily,t),choices.paper && customerPrintLabel('paper',choices.paper,t)].filter(Boolean))].join(' · ')}</p>
      </div>
      {preview && <Select id={`${controlId}-country`} labelText={t('País de entrega','Delivery country')} value={activeCountry || ''} disabled>
        <SelectItem value="" text={t('Seleccionar','Select')} />
        {(globalCountries || []).map(code=><SelectItem key={code} value={code} text={countryNames.of(code)} />)}
      </Select>}
      <details className={styles.specifications}>
        <summary>{t('Acerca de esta l\u00e1mina','About this print')}</summary>
        {dimensions && <p>{dimensions} · {t('Vista ilustrativa a escala relativa','Illustrative view at relative scale')}</p>}
        {t(shown.description,shown.descriptionEn) && <p>{t(shown.description,shown.descriptionEn)}</p>}
      </details>
      {!preview && shown.artworkSku && <div className={styles.secondary}>
        <PrintShare key={shown.id} variantId={shown.id} artworkSku={shown.artworkSku}
          presentation={{title:artworkTitle,description:summary,language:locale.startsWith('en') ? 'en' : 'es'}} />
      </div>}
      {partial && <PrintLoadError partial />}
      {alternateCurrency && currency===alternateCurrency && <p className={styles.caption} role="status">
        {t('La moneda de pago aún no está disponible.','The payment currency is not yet available.')}
      </p>}
      {!preview && shown.productionProvider === 'gelato' && <a href="/production">
        {t('Impresión bajo demanda con Gelato', 'Printed on demand with Gelato')} →
      </a>}
      {alternateCurrency && currency!==alternateCurrency && <Button kind="tertiary" size="sm"
        onClick={()=>setCurrency(alternateCurrency)}>{t('Cambiar moneda a','Switch currency to')} {alternateCurrency}</Button>}
      {preview && <div className={styles.purchase}>
        <p className={displayPrice ? editorial.price : styles.caption}>{priceText}</p>
      </div>}
      </div>

  return <section className={`${styles.shell} ${preview ? '' : styles.wallDetail+' '+atmosphere.wall}`} aria-label={t('Presentaciones de arte mural','Wall art presentations')}>
    {!preview && <h1 className="cds--visually-hidden">{artworkTitle}</h1>}
    {!preview && hasEvolution && shown.artworkSku && <CarbonLink className={styles.evolutionLink}
      href={'/artwork/' + encodeURIComponent(shown.artworkSku) + '?' + new URLSearchParams({
        fromPrint:shown.id,lang:locale.slice(0,2),...(activeCountry ? {country:activeCountry} : {})
      })}>
      {t('Explorar evolución de la obra','Explore Artwork Evolution')} →
    </CarbonLink>}
    <div className={styles.gallery}>
      {preview && scene && <div className={styles.previewModes} role="group" aria-label={t('Vista de la l\u00e1mina','Print view')}>
        <Button kind="ghost" size="sm" aria-pressed={!useRoom} onClick={()=>setRoomView(false)}>{t('Vista del producto','Product view')}</Button>
        <Button kind="ghost" size="sm" aria-pressed={Boolean(useRoom)} disabled={!room?.fits || failedPreview===roomKey}
          onClick={()=>setRoomView(true)}>{t('Vista en ambiente','Room view')}</Button>
      </div>}
      {preview ? studioPreview : <>
        <div className={wallRoom && !wallRoom.photo ? styles.wallRoom : styles.wallArtwork}
          style={wallRoom && !wallRoom.photo ? {'--room-ratio':wallRoom.width/wallRoom.height} : wallSize}>
          <button type="button" className={styles.expand}
            aria-label={t('Ampliar vista de la l\u00e1mina','Enlarge print preview')} onClick={()=>setGalleryOpen(true)}>
            {wallRoom?.photo ? <OptimizedImg src={wallRoom.url} alt={wallRoom.name} sizes="75vw" style={{width:"100%",height:"100%",objectFit:"contain"}} /> : wallRoom ? <RoomScene scene={wallRoom} print={print} source={source} alt={artworkTitle}
              onImageError={()=>{setFailedPreview(JSON.stringify([wallRoom.id,shown.id]));setWallSceneId(null)}} />
              : commercial?.card && Math.max(appearance.widthMm,appearance.heightMm)<=550
                // Pre-sized WebPs. Keep full resolution for high-density displays and zoom.
                // eslint-disable-next-line @next/next/no-img-element
                ? <img key={commercial.url} src={commercial.card} srcSet={commercial.card+' 1x, '+commercial.url+' 2x'}
                    alt={t(commercial.altEs,commercial.altEn) || artworkTitle} fetchPriority="high" decoding="async" />
                : dynamic
                ? <WallArtMockup image={neutralImage} alt={artworkTitle} variant={appearance}
                    fit={appearance.fit==='cover' ? 'cover' : 'contain'} borderMm={appearance.borderMm} framed={print.framed}
                    fitStageToPrint displayWidth={100} galleryBackground="transparent" allowRetry={false}
                    imageSizes="(max-width: 700px) 90vw, 70vw" />
                : neutralImage && <OptimizedImg src={neutralImage} style={{width:"100%",height:"100%",objectFit:"contain"}} alt={artworkTitle} priority sizes="(max-width: 700px) 90vw, 70vw" />}
          </button>
          {!wallRoom && dimensions && <p className={styles.wallMeasure}>
            {dimensions}
            {choices.border && choices.border!=='0' && ` · ${t('Borde','Margin')} ${customerPrintLabel('border',choices.border,t)}`}
          </p>}
        </div>
        {wallRoom && <span className={styles.slotPrevious}><Button className={styles.wallPrevious} kind="tertiary" hasIconOnly renderIcon={ChevronLeft}
          iconDescription={t('Vista anterior','Previous view')} onClick={()=>setWallSceneId(wallRooms[wallRoomIndex-1]?.id || null)} /></span>}
        {nextWallRoom && <span className={styles.slotNext}><Button className={styles.wallNext} kind="tertiary" hasIconOnly renderIcon={ChevronRight}
          iconDescription={t('Vista siguiente','Next view')} onClick={()=>setWallSceneId(nextWallRoom.id)} /></span>}
        {wallRooms.length>0 && <div className={styles.wallPagination} role="group" aria-label={t('Vistas de la l\u00e1mina','Print views')}>
          {[{id:null,name:neutralLabel},...wallRooms].map((room,index)=>
            <Button key={room.id || 'neutral'} kind="ghost" size="sm" className={styles.viewIndicator}
              aria-label={`${index+1} / ${wallRooms.length+1} · ${room.name}`}
              aria-pressed={room.id===(wallRoom?.id || null)} onClick={()=>setWallSceneId(room.id)}>
              <span aria-hidden="true" />
            </Button>)}
        </div>}
        {wallRoom && <div className={styles.wallThumbnails} role="group" aria-label={t('Vistas de la l\u00e1mina','Print views')}>
          {[{id:null,name:neutralLabel,url:commercial?.thumb || neutralImage},...wallRooms].map(room=>
            <button type="button" key={room.id || 'neutral'} title={room.name} aria-label={room.name}
              aria-pressed={room.id===(wallRoom?.id || null)} onClick={()=>setWallSceneId(room.id)}>
              <ArtworkImage primaryUrl={room.thumb || room.url} title={room.name} sizes="60px" />
            </button>)}
        </div>}
      </>}
      {preview && scene && scenes.length>1 && <Select id={`${controlId}-scene`} labelText={t('Ambiente','Room')} value={scene.id}
        onChange={event=>{setSceneChoice({scope:sceneScope,id:event.target.value});setRoomView(true)}}>
        {scenes.map(entry=><SelectItem key={entry.id} value={entry.id} text={entry.name} />)}
      </Select>}
      {preview && scene && (!room?.fits || failedPreview===roomKey) && <p className={styles.caption} role="status">
        {room?.fits===false ? t('Este formato no cabe en el muro seleccionado.','This format does not fit the selected wall.')
          : t('La vista en ambiente no está disponible para esta configuración.','Room view is unavailable for this configuration.')}
      </p>}
      {preview && useRoom && <p className={styles.caption}>
        {!room.calibrated ? t('Vista decorativa sin escala calibrada.','Decorative preview without calibrated scale.')
          : !room.outerVerified ? t('Escala calibrada del papel. El marco es ilustrativo.','Paper scale is calibrated. Frame is illustrative.')
          : t('Vista ilustrativa con escala del muro calibrada.','Illustrative view with calibrated wall scale.')}
      </p>}
      {preview && !useRoom && image?.illustration && <p className={styles.caption}>{t('Vista ilustrativa de la configuración','Illustrative configuration preview')}</p>}
      {preview && images.length > 1 && <div className={styles.thumbnails}>{images.map((entry,index) =>
        <button type="button" key={entry.key} aria-pressed={image?.key===entry.key}
          aria-label={entry.illustration
            ? entry.scene==='wall' ? t('Vista en pared','Wall view') : t('Vista de la l\u00e1mina','Print view')
            : t(`Foto ${index+1}`,`Photo ${index+1}`)}
          onClick={()=>{setPhoto({id:shown.id,key:entry.key});setRoomView(false)}}>
          {entry.illustration && appearance.widthMm && appearance.heightMm
            ? <WallArtMockup image={entry.url} alt="" variant={appearance} fit={appearance.fit==='cover' ? 'cover' : 'contain'}
                scene={entry.scene} borderMm={appearance.borderMm} framed={choices.framing==='framed'} />
            : <OptimizedImg src={entry.url} alt="" sizes="80px" />}
        </button>)}</div>}
      {neutralImage && <PrintPreviewGallery dialogRef={dialog} open={galleryOpen} onClose={()=>setGalleryOpen(false)}
        rooms={previewRooms} source={source} print={print} neutralUrl={neutralImage} title={artworkTitle} t={t}
        photos={photos} neutralThumb={commercial?.thumb} initialView={wallRoom?.id}
        neutral={dynamic ? <WallArtMockup image={neutralImage} alt={artworkTitle} variant={appearance}
          fit={appearance.fit==='cover' ? 'cover' : 'contain'} borderMm={appearance.borderMm} framed={print.framed}
          displayWidth={displayWidth} backlight galleryBackground="transparent" imageSizes="85vw" />
          : <span className={styles.productStage}><OptimizedImg key={neutralImage} src={neutralImage} alt={artworkTitle} sizes="85vw"
            style={displayWidth ? {width:displayWidth+'%',aspectRatio:appearance.widthMm/appearance.heightMm} : undefined} /></span>} />}
    </div>
    {!preview && (feedback==='added' || feedback==='failed') && <PrintCartToast
      kind={feedback==='added' ? 'success' : 'error'}
      title={feedback==='added' ? t('Agregado al carrito','Added to cart') : t('No se pudo agregar la l\u00e1mina.','Could not add the print.')}
      closeLabel={t('Cerrar notificaci\u00f3n','Close notification')} onClose={()=>setStatus(null)} />}
    {preview ? configuration : <div className={styles.purchasePanel} data-mobile-purchase-actions="true" data-in-flow="true">
      <PrintConfiguration name={artworkTitle} price={priceText}
        summary={configurationSummary}>{configuration}</PrintConfiguration>
      <div className={styles.wallActions}>
        {canCurate && <Button kind="tertiary" size="md" renderIcon={Image} as={Link} href={curationHref}>
          {t('Ver en tu espacio','View in your space')}
        </Button>}
        <div className={styles.wallBuy}>
          {price && <ShippingBenefit
            item={{id:selected.id,type:fineArtLineType,allowed_shipping_countries:[activeCountry],
              artwork:{allowed_shipping_countries:selected.countries,shipping_policy_ids:selected.shippingPolicyIds}}}
            destination={activeCountry} artwork={{id:selected.artworkId,sku:selected.artworkSku,title:artworkTitle}} />}
          <Button kind="primary" size="md" renderIcon={ShoppingCart} disabled={!price || feedback==='adding'} onClick={add}>
            {feedback==='adding' ? t('Agregando…','Adding…') : t('Agregar al carrito','Add to Cart')}
          </Button>
        </div>
      </div>
    </div>}
  </section>
}
