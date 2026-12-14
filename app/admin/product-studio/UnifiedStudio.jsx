'use client'
import {coverageNeedsNewSessionConfirmation} from '@/lib/printCoverageWorkflow'
import {matrixConfigurationId,matrixDimensions} from '@/lib/productCatalog/dynamicMatrix'
import {studioIdentity} from '@/lib/productCatalog/studioReview'
import {commercialAttributes} from '@/lib/productCatalog/presentations'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { Button, Checkbox, ProgressIndicator, ProgressStep, Select, SelectItem } from '@carbon/react'
import { useI18n } from '@/components/I18nProvider'
import ArtworkStudioSearch from './ArtworkStudioSearch'
import { CatalogFeedback, named } from '@/components/admin/productCatalog/CatalogFields'
import StudioEditorial, { studioProductContent } from '@/components/admin/productCatalog/StudioEditorial'
import NativeCatalogBrowser from '@/components/admin/productCatalog/NativeCatalogBrowser'
import NativeConfigurator from '@/components/admin/productCatalog/NativeConfigurator'
import {artworkGeometry,variantOrientation} from '@/lib/productCatalog/configuration'
import {compatibleStudioPrints as compatibleArtworkPrints,expandStudioPrintPresentations as expandPrintPresentations} from '@/lib/productCatalog/studioPrints'
import { SHIPPING_COUNTRY_CODES } from '@/lib/shippingCountries'
import { studioValue, studioGroup,
  gelatoSeries, describeStudioVariant } from '@/lib/productCatalog/studioDiscovery'
import PrintBorderSelect from '@/components/admin/productCatalog/PrintBorderSelect'
import WallArtMockup from '@/components/admin/productCatalog/WallArtMockup'
import { callCatalog, useCatalog, useCatalogReads } from '@/components/admin/productCatalog/useCatalog'
import { supportsPrintBorder, wallArtFamilies, wallArtMoney } from '@/lib/productCatalog/wallArt'
import shared from '@/components/admin/productCatalog/ProductCatalog.module.css'
import styles from '@/components/admin/productCatalog/WallArtStudio.module.css'

const scenes = [['gallery','Galería','Gallery'], ['wall','Pared','Wall']]
const suppliers = {gelato:'Gelato',prodigi:'Prodigi'}

function amountMinor(value, currency) {
  return Math.round(Number(value) * 10 ** wallArtMoney(currency))
}

export default function UnifiedStudio({ initialProvider = 'all', artistWorkspace = false, initialArtwork = '', initialCountry = 'MX', initialPreset = '' }) {
  const { t, lang } = useI18n()
  const { run, busy, error } = useCatalog()
  const reads = useCatalogReads()
  const [step, setStep] = useState(0)
  const [context, setContext] = useState(null)
  const [session, setSession] = useState(null)
  const [providerFilter,setProviderFilter] = useState(initialProvider)
  const [destination,setDestination] = useState(initialCountry)
  const [sessions,setSessions] = useState([])
  const [sessionsLoading,setSessionsLoading] = useState(true)
  const [sessionsError,setSessionsError] = useState(false)
  const [handoffLoading,setHandoffLoading] = useState(Boolean(initialArtwork))
  const [handoffError,setHandoffError] = useState(false)
  const [handoffRetry,setHandoffRetry] = useState(0)
  const [confirmNewSession,setConfirmNewSession] = useState(false)
  const [currentGroup,setCurrentGroup] = useState(null)
  useEffect(()=>{
    let active=true
    const controller=new AbortController()
    const list = async () => {
      const all=[]
      for(let offset=0;;offset+=25) {
        const rows=await callCatalog('listSessions',{offset}, {signal:controller.signal})
        all.push(...rows)
        if(rows.length<25)return all
      }
    }
    list().then(rows=>{ if(active)setSessions(rows) }).catch(()=>{if(active)setSessionsError(true)}).finally(()=>{if(active)setSessionsLoading(false)})
    return ()=>{active=false;controller.abort()}
  },[])
  useEffect(()=>{
    // Coverage handoff preselects only; the Admin still confirms every Studio step.
    if(!initialArtwork)return
    let active=true
    const controller=new AbortController()
    callCatalog('artworkAssets',{artworkId:initialArtwork},{signal:controller.signal})
      .then(next=>{ if(active)setContext(next) })
      .catch(()=>{ if(active)setHandoffError(true) })
      .finally(()=>{ if(active)setHandoffLoading(false) })
    return ()=>{active=false;controller.abort()}
  },[initialArtwork,handoffRetry])
  const [results, setResults] = useState(null)
  const [selected, setSelected] = useState([])
  const [editorial, setEditorial] = useState({})
  const [books, setBooks] = useState([])
  const [bookId, setBookId] = useState('')
  const [costs, setCosts] = useState({})
  const [prices, setPrices] = useState({})
  const [margin, setMargin] = useState('40')
  const [saved, setSaved] = useState(null)
  const [repair,setRepair]=useState({})
  const [review,setReview]=useState({})
  const [skipped,setSkipped]=useState(0)
  const [pinErrors,setPinErrors]=useState({})
  const [progress,setProgress]=useState(null)
  const [published,setPublished]=useState({})
  const editDraft = useRef({editorial:{},prices:{},margin:'40'})
  const [editorValid,setEditorValid] = useState(true)
  const recordEditorDraft = useCallback(next=>{editDraft.current=next},[])
  function navigate(next) {
    if(step===5){
      const draft=editDraft.current
      setEditorial(draft.editorial);setPrices(draft.prices);setMargin(draft.margin)
    }
    setStep(next);window.scrollTo(0,0)
  }
  const artwork = context?.artwork
  const needsSessionConfirmation = initialArtwork && coverageNeedsNewSessionConfirmation(sessions, artwork?.id, destination)
  const relevantSessions = initialArtwork ? sessions.filter(row=>row.artwork_id===artwork?.id && row.criteria?.countries?.includes(destination)) : sessions
  const activeBook = books.find(book => book.id === bookId)
  const displayNames = new Intl.DisplayNames([lang || 'es'], { type: 'region' })
  const labels = [t('Obra y destino','Artwork and destination'),t('Analizar obra','Analyze artwork'), t('Descubrimiento','Discovery'),
    t('Configuración','Configuration'), t('Mockups e imágenes','Mockups and images'),
    t('Descripciones y precios','Descriptions and pricing'), t('Revisar y guardar','Review and save')]
  const groups = useMemo(()=>[...selected.reduce((grouped, row) => {
    grouped.set(row.series, [...(grouped.get(row.series) || []), row])
    return grouped
  }, new Map())],[selected])
  const activeGroup = results?.groups.find(item=>item.id===currentGroup)
  const asset=context?.assets.find(row=>row.processing_status==='ready' && row.public_url===artwork?.primary_image_url) ||
    context?.assets.find(row=>row.processing_status==='ready' && row.id===session?.source_asset_id)
  const geometry=artworkGeometry({widthPx:asset?.width_px || context?.sourceGeometry?.width_px,heightPx:asset?.height_px || context?.sourceGeometry?.height_px})
  const availablePrints=context?.availablePrints || []
  const eligibleSelection=row=>compatibleArtworkPrints(row.variant,availablePrints,geometry.orientation).some(print=>print.id===row.artworkPrintId)
  const hasUnsupportedSelection=selected.some(row=>!eligibleSelection(row))
  async function refreshMasters() {
    const refreshed=await callCatalog('artworkAssets',{artworkId:artwork.id})
    setReview({})
    setContext(previous=>previous?.artwork.id===refreshed.artwork.id ? {...previous,revisions:refreshed.revisions,assets:refreshed.assets,availablePrints:refreshed.availablePrints,sourceGeometry:refreshed.sourceGeometry} : previous)
  }
  const currencyLabel = (minor, currency) => new Intl.NumberFormat(lang, { style: 'currency', currency })
    .format(Number(minor) / 10 ** wallArtMoney(currency))

  async function initialize(workspace, artworkContext, country, rows = []) {
    reads.cancel()
    const read=reads.begin('workspace')
    const listed = await callCatalog('list',{}, {signal:read.signal})
    if(!read.current())return
    const preview=workspace.criteria?.previewImage
    setContext(preview?.artworkId===artworkContext.artwork?.id && preview.url ? {...artworkContext,artwork:{...artworkContext.artwork,primary_image_url:preview.url}} : artworkContext)
    setReview({});setSkipped(0)
    setSession(workspace)
    setSaved(null);setPinErrors({});setProgress(null);setPublished({})
    setDestination(country)
    const available=listed.books.filter(book=>book.country && ['active','draft'].includes(book.status))
    setBooks(available)
    setBookId(available.find(book=>book.country===country)?.id || '')
    setSelected(rows)
    setEditorial({})
    editDraft.current={editorial:{},prices:{},margin}
    setEditorValid(true)
    setResults(null)
    setPrices({})
    setCosts({})
    setStep(1)
    const enabled=workspace.criteria?.providers || Object.keys(suppliers)
    const supplier = providerFilter==='all' && enabled.length>1 ? 'all'
      : enabled.includes(providerFilter) ? providerFilter : enabled[0]
    setProviderFilter(supplier)
  }

  async function start(sourceAssetId) {
    const created=await callCatalog('createSession',{artworkId:artwork.id,sourceAssetId:sourceAssetId || undefined,
      providers:Object.keys(suppliers),countries:[destination],workflow:'wall_art',requireArtworkPrint:true})
    await initialize(created,context,destination)
  }

  async function resume(id) {
    const restored=await callCatalog('resumeSession',{sessionId:id})
    if (!restored.session.artwork_id || restored.session.state==='archived') return
    const artworkContext=await callCatalog('artworkAssets',{artworkId:restored.session.artwork_id})
    let unavailable=0
    const rows=restored.candidates.flatMap(candidate=>{
      if (candidate.product_discovery_selections?.length || candidate.compatibility?.status==='incompatible') return []
      const variant=candidate.catalog_snapshot?.mode==='native_v1' ? candidate.catalog_snapshot.variant : candidate.provider_catalog_variants?.specification
      if (!variant)return []
      const manifest=restored.session.criteria?.matrixSelections
      const choices=Array.isArray(manifest) ? manifest.filter(row=>row.candidateId===candidate.id) : [{configuration:candidate.catalog_snapshot?.configuration || {}}]
      return choices.flatMap(choice=>{
        if(variant.combinations?.length && !candidate.catalog_snapshot?.mode)return []
        const configuration=choice.configuration || {}
        const presentation=candidate.catalog_snapshot?.presentation?.version ? candidate.catalog_snapshot.presentation : {}
        const item=candidate.catalog_snapshot?.groupKey ? {...presentation,id:candidate.catalog_snapshot.groupKey,group:candidate.catalog_snapshot.family,provider:candidate.provider_code,externalId:candidate.external_id} : studioGroup(candidate.provider_code,{externalId:candidate.external_id,title:variant.title,variants:[variant]})
        if(!item)return []
        const sourceAttributes={...variant.attributes,...configuration}
        const resolved={...variant,externalId:candidate.external_id,configuration,sourceAttributes,attributes:candidate.catalog_snapshot?.mode==='native_v1' ? commercialAttributes(sourceAttributes,variant) : {...(candidate.provider_code==='gelato' && candidate.catalog_snapshot?.mode!=='native_v1' ? gelatoSeries(candidate.external_id).attributes : {}),...describeStudioVariant({...variant,attributes:sourceAttributes})}}
        const printId=choice.artworkPrintId
        const printPresentation=expandPrintPresentations(resolved,artworkContext.availablePrints).find(row=>row.artworkPrintId===printId)
        if (!printPresentation) {unavailable++;return []}
        Object.assign(resolved,printPresentation)
        return [{...item,id:candidate.id,artworkPrintId:printId,rowKey:candidate.id+':'+matrixConfigurationId(resolved),series:item.id,titles:presentation.titles,variant:resolved,requiresAttention:variantOrientation(resolved).conflict,fit:'contain',borderMm:printPresentation?.previewIsPrepared ? 0 : printPresentation?.presentationBorderMm || 0,scenes:['gallery'],primaryScene:'gallery'}]
      })
    })
    await initialize(restored.session,artworkContext,restored.session.criteria?.countries?.[0] || destination,rows)
    setSkipped(unavailable)
  }

  function addConfigurations(group,choices) {
    setReview({})
    setSelected(previous=>{
      const rows = new Map(previous.map(row=>[row.rowKey,row]))
      const existingGroup=new Map(previous.filter(row=>row.series===group.id).map(row=>[matrixConfigurationId(row.variant),row]))
      for (const {variant,fit,borderMm} of choices) {
        const key=matrixConfigurationId(variant)
        const existing=existingGroup.get(key)
        const rowKey=existing?.rowKey || group.id+':'+key
        rows.set(rowKey,{...group,...existing,id:existing?.id,artworkPrintId:variant.artworkPrintId,rowKey,variant,
          series:group.id,requiresAttention:false,fit,borderMm,scenes:existing?.scenes || ['gallery'],primaryScene:existing?.primaryScene || 'gallery'})
      }
      return [...rows.values()]
    })
  }

  async function pinSelections(rows) {
    // Previously pinned rows can be disabled in a different tab before quoting or saving.
    const current=await callCatalog('artworkAssets',{artworkId:artwork.id})
    const activeIds=new Set(current.availablePrints.map(print=>print.id))
    if(rows.some(row=>!activeIds.has(row.artworkPrintId))) {
      setContext(previous=>({...previous,availablePrints:current.availablePrints}))
      setReview(Object.fromEntries(rows.filter(row=>!activeIds.has(row.artworkPrintId)).map(row=>[row.rowKey,{status:'inactive',matches:[]}])))
      navigate(3)
      throw new Error(t('Hay especificaciones desactivadas. Revisa la selección antes de continuar.','Some specifications are disabled. Review the selection before continuing.'))
    }
    const byKey=new Map(rows.filter(row=>row.id).map(row=>[row.rowKey,row.id]))
    const pending=rows.filter(row=>!row.id)
    for(let start=0;start<pending.length;start+=12) {
      const batch=pending.slice(start,start+12)
      const outcome=await callCatalog('pinStudioVariants',{sessionId:session.id,rows:batch.map(row=>({
        provider:row.provider,catalogId:row.catalogId,presentationId:row.presentationId,country:destination,
        externalId:row.variant.externalId,variantId:row.variant.externalVariantId,artworkPrintId:row.artworkPrintId,
        selection:row.variant.native?.selection,configuration:row.variant.configuration || {},offset:row.variant.native?.offset,
      }))}).catch(error=>batch.map(()=>({error:error.code || 'catalog_unavailable'})))
      const results=new Map(batch.map((row,index)=>[row.rowKey,outcome[index]]))
      for (const [key,result] of results) if(result.id)byKey.set(key,result.id)
      setSelected(previous=>previous.map(row=>results.get(row.rowKey)?.id ? {...row,id:results.get(row.rowKey).id} : row))
      setPinErrors(previous=>({...previous,...Object.fromEntries(batch.map((row,index)=>[row.rowKey,outcome[index].error]))}))
      setProgress({done:Math.min(start+batch.length,pending.length),total:pending.length})
    }
    return byKey
  }

  async function publishSaved() {
    await run(async()=>{
      const batches=[]
      for (const productId of saved) {
        const rows=await callCatalog('studioPublicationRows',{productId})
        const pending=rows.filter(row=>row.status!=='active')
        setPublished(previous=>({...previous,...Object.fromEntries(rows.map(row=>[row.id,
          {...row,published:row.status==='active',problems:previous[row.id]?.problems}]))}))
        for(let start=0;start<pending.length;start+=12) batches.push({productId,rows:pending.slice(start,start+12)})
      }
      const total=batches.reduce((count,batch)=>count+batch.rows.length,0)
      let done=0
      setProgress({done,total})
      for(const {productId,rows} of batches) {
        const variantIds=rows.map(row=>row.id)
        const results=await callCatalog('publishStudioVariants',{productId,variantIds,confirm:true})
          .catch(error=>variantIds.map(variantId=>({variantId,published:false,problems:[error.code || 'catalog_unavailable']})))
        setPublished(previous=>({...previous,...Object.fromEntries(results.map(result=>[result.variantId,
          {...previous[result.variantId],...result}]))}))
        done+=rows.length
        setProgress({done,total})
      }
    })
  }

  const validateMatrixSelection=useCallback((series,candidates,selection)=>{
    const current=new Map(candidates.map(row=>[matrixConfigurationId(row),row]))
    setSelected(previous=>previous.map(row=>{
      if(row.series!==series || (selection && Object.entries(selection).some(([key,value])=>row.variant.sourceAttributes?.[key]!==value)))return row
      const updated=current.get(matrixConfigurationId(row.variant))
      return {...row,requiresAttention:!updated || variantOrientation(updated).conflict || JSON.stringify(Object.entries(updated.attributes || {}).sort())!==JSON.stringify(Object.entries(row.variant.attributes || {}).sort()) || updated && ['widthMm','heightMm'].some(key=>updated[key]>0 && row.variant[key]>0 && Math.abs(updated[key]-row.variant[key])>0.01)}
    }))
  },[])

  function removeSelection(keys) {
    const deleted=new Set(keys)
    setSelected(previous=>previous.filter(row=>!deleted.has(row.rowKey)))
  }

  function modify(id, fields) {
    setSelected(previous => previous.map(row => row.rowKey === id ? { ...row, ...fields } : row))
  }

  function changeScene(item, scene, checked) {
    const next = checked ? [...item.scenes, scene] : item.scenes.filter(value => value !== scene)
    if (!next.length) return
    modify(item.rowKey, { scenes: next, primaryScene: next.includes(item.primaryScene) ? item.primaryScene : next[0] })
  }

  function titleFor(item) {
    return item.titles ? item.titles[lang==='en' ? 1 : 0] : item.name || t(...wallArtFamilies[item.group])
  }

  function productContent(series, rows) {
    return studioProductContent(artwork,editorial,series,rows)
  }

  async function loadCosts(address) {
    const read=reads.begin('costs:'+bookId)
    const pins=await pinSelections(selected)
    const base=new Map()
    if (!address) for (const row of selected) {
      const cost=costs[bookId]?.[row.rowKey]
      if (pins.has(row.rowKey) && cost?.manufacturingMinor!=null &&
        ['flat','average'].includes(cost.shippingKind) && Date.parse(cost.shippingExpiry)>Date.now())
        base.set(pins.get(row.rowKey),cost)
    }
    const candidateIds=[...new Set(pins.values())].filter(id=>!base.has(id))
    for(let start=0;start<candidateIds.length && read.current();start+=12) {
      const response=await callCatalog('wallArtCosts',{sessionId:session.id,candidateIds:candidateIds.slice(start,start+12),
        country:activeBook.country,currency:activeBook.currency,destination:address},{signal:read.signal})
      for(const row of response)base.set(row.candidateId,row)
    }
    if(!read.current())return
    const results=Object.fromEntries(selected.map(row=>[row.rowKey,base.get(pins.get(row.rowKey))]))
    if (address) {
      const otherProviders=selected.filter(row=>row.provider!=='gelato' && pins.has(row.rowKey))
      for (let start=0; start<otherProviders.length && read.current(); start+=4) {
        await Promise.all(otherProviders.slice(start,start+4).map(async row=>{
          try {
            const quote=await callCatalog('quoteCandidate',{candidateId:pins.get(row.rowKey),quantity:1,
              currency:activeBook.currency,attributes:row.variant.configuration,
              destination:{line1:address.line1,city:address.city,postalCode:address.postalCode,region:address.region,country:activeBook.country}}, {signal:read.signal})
            results[row.rowKey]={...results[row.rowKey],...quote,manufacturingMinor:quote.currency===activeBook.currency
              ? quote.manufacturing_minor : results[row.rowKey]?.manufacturingMinor,shippingMinor:quote.shipping_minor,
              shippingCurrency:quote.currency,shippingExpiry:quote.expires_at,shippingKind:'address',shippingError:false}
          } catch {
            results[row.rowKey]={...results[row.rowKey],addressQuoteError:true}
          }
        }))
      }
    }
    if(read.current())setCosts(previous=>({...previous,[bookId]:results}))
  }


  async function inspectSelection(){
    const results={},seen=new Set()
    for(let start=0;start<selected.length;start+=100){
      const batch=selected.slice(start,start+100)
      const rows=batch.map(row=>({
        provider:row.provider,artworkPrintId:row.artworkPrintId,externalId:row.variant.externalId,
        variantId:row.variant.externalVariantId,configuration:row.variant.configuration || {},
      }))
      const response=await callCatalog('reviewStudioSelections',{sessionId:session.id,country:destination,rows})
      batch.forEach((row,i)=>{
        const key=studioIdentity(rows[i])
        results[row.rowKey]=seen.has(key)?{status:'repeated',matches:[]}:response[i]
        seen.add(key)
      })
    }
    setReview(results)
    return selected.every(row=>results[row.rowKey]?.status==='new')
  }
  function advance(){
    if(![2,3,5].includes(step))return navigate(step+1)
    run(async()=>{
      if(await inspectSelection())navigate(step+1)
      else navigate(3)
    })
  }
  const reviewLabels={new:t('Nueva','New'),existing:t('Existente','Existing'),conflict:t('Conflicto de identidad','Identity conflict'),
    incomplete:t('Existente incompleta','Existing, incomplete'),inactive:t('Artwork Print inactivo o ausente','Inactive or missing Artwork Print'),
    repeated:t('Repetida en esta selección','Repeated in selection')}
  const excluded=selected.filter(item=>review[item.rowKey] && review[item.rowKey].status!=='new')
  function submit() {
    run(async () => {
      if(!await inspectSelection()){navigate(3);return}
      const pins=await pinSelections(selected)
      if(pins.size!==selected.length) return
      const products = groups.map(([series, rows]) => {
        const { titleEs, titleEn, descriptionEs, descriptionEn } = productContent(series, rows)
        return { group: rows[0].group, titleEs, titleEn: titleEn || undefined, descriptionEs: descriptionEs || undefined,
          descriptionEn: descriptionEn || undefined, variants: rows.map(row => ({
            candidateId: pins.get(row.rowKey), artworkPrintId:row.artworkPrintId, configuration:row.variant.configuration, fit: row.fit, borderMm:row.borderMm, scenes: row.scenes, primaryScene: row.primaryScene,
            prices: books.flatMap(book => {
              const value = prices[book.id]?.[row.rowKey]
              return value == null || value === '' ? [] : [{ bookId: book.id, amountMinor: amountMinor(value, book.currency) }]
            }),
          })) }
      })
      const unpriced=products.flatMap(product=>product.variants).filter(row=>!row.prices.some(price=>books.some(book=>book.id===price.bookId && book.country===destination))).length
      if(unpriced && !window.confirm(unpriced+' · '+destination+' · '+t('variantes sin precio. Cancela para volver a Precios y aplicar el margen. ¿Guardar de todos modos?', 'variants without prices. Cancel to go back and apply a margin. Save anyway?'))){
        navigate(5)
        return
      }
      const ids=await callCatalog('saveWallArtDrafts', { sessionId: session.id, products, requireArtworkPrint:true })
      setSaved(ids)
      setProgress(null)
    })
  }

  const invalidPrices = books.some(book => selected.some(row => {
    const value = prices[book.id]?.[row.rowKey]
    const minor = amountMinor(value, book.currency)
    return value != null && value !== '' && (!Number.isSafeInteger(minor) || minor < 1 || minor > 999999999999)
  }))
  const invalidTitles = groups.some(([series, rows]) => !productContent(series, rows).titleEs.trim())
  const canContinue = step === 1 ? availablePrints.length > 0 : step === 2 || step === 3 ? selected.length > 0 && groups.length <= 6 && !hasUnsupportedSelection && !selected.some(row=>row.requiresAttention)
    : step === 5 ? editorValid : true

  return <div className={shared.shell}>
    <header>
      <h1>Product Studio</h1>
      <p>{t('Arte mural','Wall art')}</p>
      {initialArtwork && <Link href={'/admin/prints?coverage=1&artwork='+encodeURIComponent(initialArtwork)}>{t('Volver a cobertura de esta obra','Back to coverage for this artwork')}</Link>}
    </header>
    <div className={styles.progress}><ProgressIndicator currentIndex={step} spaceEqually>{labels.map(label => <ProgressStep key={label} label={label} />)}</ProgressIndicator></div>
    <CatalogFeedback busy={busy} error={error} />
    {artwork && step > 0 && <p><strong>{lang === 'en' ? artwork.title_en || artwork.title : artwork.title}</strong> · {artwork.sku}</p>}

    {step === 0 && <section className={shared.section}>
      <h2>{t('Selecciona una obra','Choose an artwork')}</h2>
      {!artistWorkspace && <Link href="/admin/products?new=1">{t('Crear un borrador sin obra vinculada','Create an unlinked draft')}</Link>}
      {handoffLoading && <p role="status">{t('Cargando la obra seleccionada…','Loading the selected artwork…')}</p>}
      {handoffError && <p role="alert">{t('No se pudo cargar la obra seleccionada.','The selected artwork could not be loaded.')} <Button kind="ghost" size="sm" onClick={()=>{setHandoffLoading(true);setHandoffError(false);setHandoffRetry(value=>value+1)}}>{t('Reintentar','Retry')}</Button></p>}
      <ArtworkStudioSearch artwork={artwork} disabled={busy || handoffLoading} onSelect={item =>
        run(async () => setContext(await callCatalog('artworkAssets', { artworkId: item.id })))
      } />
      {initialArtwork && sessionsLoading && <p role="status">{t('Revisando sesiones guardadas…','Checking saved sessions…')}</p>}
      {initialArtwork && sessionsError && <p role="alert">{t('No se pudieron comprobar las sesiones anteriores. Recarga antes de crear otro borrador para evitar duplicados.', 'Previous sessions could not be checked. Reload before creating another draft to avoid duplicates.')}</p>}
      {initialArtwork && relevantSessions.some(row=>row.wall_art_studio_saves?.product_ids?.length) && <p>{t('Esta obra ya tiene productos guardados para este país. Abre los borradores de sesiones anteriores para continuar su publicación sin generar otros.', 'This artwork already has saved products for this country. Open the drafts from previous sessions to continue publishing without generating others.')}</p>}
      {artwork?.primary_image_url && <form className={styles.controls} onSubmit={event => {
        event.preventDefault()
        if(initialArtwork && (sessionsLoading || sessionsError || (needsSessionConfirmation && !confirmNewSession)))return
        const asset = named(event, 'asset')
        if (session?.artwork_id === artwork.id && (session.source_asset_id || '') === asset && session.criteria?.countries?.[0] === destination) {
          setStep(1)
          return
        }
        run(() => start(asset))
      }}>
        <Select id="wall-art-asset" name="asset" labelText={t('Archivo de producción (opcional)','Production file (optional)')} defaultValue={session?.source_asset_id || ''}>
          <SelectItem value="" text={t('Usar imagen de la obra para las vistas previas','Use artwork image for previews')} />
          {context.assets.filter(asset => asset.asset_type === 'production_derivative').map(asset =>
            <SelectItem key={asset.id} value={asset.id} text={asset.width_px ? `${asset.width_px} × ${asset.height_px} px` : asset.id} />)}
        </Select>
        <Select id="studio-destination" labelText={t('País de entrega','Delivery country')}
          value={destination} onChange={event=>{setDestination(event.target.value);setConfirmNewSession(false)}}>
          {SHIPPING_COUNTRY_CODES.map(code=><SelectItem key={code} value={code} text={displayNames.of(code)} />)}
        </Select>
        {needsSessionConfirmation && <Checkbox id="studio-new-session-confirm" labelText={t('Ya revisé las sesiones existentes; quiero crear una selección adicional','I reviewed existing sessions; create an additional selection')} checked={confirmNewSession} onChange={(_,data)=>setConfirmNewSession(data.checked)} />}
        <Button type="submit" disabled={busy || !availablePrints.length || Boolean(initialArtwork && (sessionsLoading || sessionsError || (needsSessionConfirmation && !confirmNewSession)))}>{t('Elegir productos','Choose products')}</Button>
      </form>}
      {relevantSessions.some(row=>row.artwork_id && row.state!=='archived' && row.state!=='drafted') && <details>
        <summary>{t('Continuar una sesión anterior','Resume a previous session')}</summary>
        <ul className={styles.summary}>{relevantSessions.filter(row=>row.artwork_id && !['archived','drafted'].includes(row.state)).map(row=><li key={row.id}>
          <Button size="sm" kind="ghost" disabled={busy} onClick={()=>run(()=>resume(row.id))}>{row.artworks?.title || row.id}</Button>
        </li>)}</ul>
      </details>}
      {relevantSessions.some(row=>row.wall_art_studio_saves?.product_ids?.length) && <details>
        <summary>{t('Borradores de sesiones anteriores','Drafts from previous sessions')}</summary>
        <ul className={styles.summary}>{relevantSessions.flatMap(row=>(row.wall_art_studio_saves?.product_ids || []).map((id,index)=><li key={id}>
          <Link href={'/admin/products?id='+id}>{row.artworks?.title || t('Producto','Product')} · {index+1}</Link>
          <Button size="sm" kind="ghost" disabled={busy} onClick={()=>{
            setSelected([]);setPublished({});setSaved([id]);setStep(6)
          }}>{t('Continuar publicación','Continue publishing')}</Button>
        </li>))}</ul>
      </details>}
      {artwork && availablePrints.length===0 && <Link href={(artistWorkspace ? '/studio/artworks?id=' : '/admin/prints?artwork=')+artwork.id}>{t('Activa al menos una especificación en Artwork Prints para continuar','Activate at least one Artwork Print specification to continue')}</Link>}
      {artwork && !artwork.primary_image_url && <p>{t('Añade una imagen principal a esta obra para continuar.','Add a primary image to this artwork to continue.')}</p>}
    </section>}

    {step===1 && <section className={shared.section}>
      <h2>{t('Analizar obra','Analyze artwork')}</h2>
      <p>{geometry.known ? `${geometry.widthPx} × ${geometry.heightPx} px · ${geometry.orientation==='portrait' ? t('Vertical','Portrait') : geometry.orientation==='landscape' ? t('Horizontal','Landscape') : t('Cuadrada','Square')} · ${geometry.aspectRatio.toFixed(3)}:1`
        : t('Dimensiones en píxeles sin confirmar. Selecciona un archivo de producción con metadatos para estimar compatibilidad.','Pixel dimensions unconfirmed. Choose a production file with metadata to estimate compatibility.')}</p>
      <p>{availablePrints.length} {t('especificaciones activas en Artwork Prints. El maestro se requiere al preparar la fabricación.','active Artwork Print specifications. A master is required for production preparation.')}</p>
      <p>{t('El tamaño, recorte y resolución se revisarán para cada configuración. La orientación no cambia la identidad del producto.','Size, cropping and resolution are reviewed for each configuration. Artwork orientation does not change product identity.')}</p>
    </section>}
    {session && <NativeCatalogBrowser initialPreset={initialPreset} country={destination} key={session.id} providers={session.criteria?.providers || Object.keys(suppliers)}
      initialProvider={providerFilter} active={step===2} busy={busy} onConfigure={item=>{
        setResults({groups:[item]});setCurrentGroup(item.id);setStep(3);window.scrollTo(0,0)
      }} />}

    {step === 3 && <section className={shared.section}>
      <h2>{activeGroup ? titleFor(activeGroup) : t('Configuraciones seleccionadas','Selected configurations')}</h2>
      {activeGroup && <NativeConfigurator key={activeGroup.id} group={activeGroup} geometry={geometry} availablePrints={availablePrints}
        artworkId={artwork.id} onRefreshMasters={()=>run(refreshMasters)}
        image={artwork.primary_image_url} busy={busy} selected={selected} country={destination} currency={activeBook?.currency}
        onValidation={validateMatrixSelection}
        onRemove={id=>removeSelection(selected.filter(row=>row.series===activeGroup.id && matrixConfigurationId(row.variant)===id).map(row=>row.rowKey))}
        onClear={()=>removeSelection(selected.filter(row=>row.series===activeGroup.id).map(row=>row.rowKey))}
        onAddMany={choices=>addConfigurations(activeGroup,choices)}
        onBorderChange={(rowKey,borderMm)=>modify(rowKey,{borderMm})}
        onFitChange={(rowKey,fit)=>modify(rowKey,{fit})}
        onAdd={(variant,fit,borderMm)=>addConfigurations(activeGroup,[{variant,fit,borderMm}])} />}
      <h3>{t('Selección de esta sesión','Session selection')} · {selected.length}</h3>
      {!!selected.length && <Button size="sm" kind="tertiary" disabled={busy} onClick={()=>run(inspectSelection)}>{t('Verificar catálogo','Check catalog')}</Button>}
      {!!excluded.length && <p role="status">{t('Abre el producto para completar datos o mercados. Solo se crearán configuraciones nuevas.','Open the product to complete details or markets. Only new configurations can be created.')}
        <Button size="sm" kind="ghost" disabled={busy} onClick={()=>{removeSelection(excluded.map(item=>item.rowKey));setReview({})}}>
          {t('Omitir las marcadas','Skip flagged selections')} ({excluded.length})</Button></p>}
      {!artistWorkspace && [...new Map(excluded.flatMap(item=>item.provider==='gelato' && ['existing','incomplete'].includes(review[item.rowKey].status)
        ? review[item.rowKey].matches.filter(match=>match.missingPrice || match.missingMarket).map(match=>[match.productId,match.title]) : [])).entries()]
        .map(([id,title])=><p key={id}><Link target="_blank" rel="noopener noreferrer" href={'/admin/products?id='+id+'&market='+encodeURIComponent(destination)+'#market-pricing'}>
          {t('Cotizar y completar precios en lote','Quote and complete prices in bulk')} · {title} · {destination}
        </Link></p>)}
      <ul className={styles.summary}>{selected.map(item=><li key={item.rowKey}>
        {review[item.rowKey] && <><strong>{reviewLabels[review[item.rowKey].status]} · </strong>
          {review[item.rowKey].matches.map(match=><p key={match.variantId}>
            <Link target="_blank" rel="noopener noreferrer" href={(artistWorkspace?'/studio/products?id=':'/admin/products?id=')+match.productId}>{match.title} · {match.sku}</Link>
            {match.missingMarket && ' · '+t('Agregar mercado','Add market')+' '+destination}
            {match.missingPrice && ' · '+t('Falta precio activo','Missing active price')}
            {match.missingSize && ' · '+t('Falta tamaño','Missing size')}
            {match.missingFamily && ' · '+t('Familia sin registrar','Missing family attribute')}
            {match.draft && !artistWorkspace && item.provider==='gelato' && <Button size="sm" kind="ghost" disabled={busy} onClick={()=>run(async()=>{
              if(!window.confirm(t('¿Completar solo atributos físicos ausentes desde el snapshot de este borrador sin precios aprobados?', 'Fill only missing physical attributes from this unapproved draft snapshot?')))return
              const count=await callCatalog('completeStudioDraftAttributes',{variantId:match.variantId,confirm:true})
              setRepair(previous=>({...previous,[match.variantId]:count}))
              await inspectSelection()
            })}>{t('Completar atributos físicos','Fill physical attributes')}</Button>}
            {repair[match.variantId]!=null && <span role="status">{t('Atributos agregados','Attributes added')} {repair[match.variantId]}</span>}
          </p>)}</>}
        {(item.requiresAttention || !eligibleSelection(item)) && <strong>{t('Requiere verificar: configuración cambiada o no disponible.','Review required: configuration changed or unavailable.')} </strong>}{titleFor(item)} · {Object.values(item.variant.attributes).map(value=>t(...studioValue(value))).join(' · ')}
        <Button size="sm" kind="ghost" disabled={busy} onClick={()=>removeSelection([item.rowKey])}>
          {t('Quitar','Remove')}</Button>
      </li>)}</ul>
    </section>}

    {step === 4 && <section className={shared.section}>
      <h2>{t('Mockups e imágenes comerciales','Mockups and commercial images')}</h2>
      <p>{t('Las imágenes comerciales verificadas se cargan por variante en Product Manager después de guardar.','Upload verified commercial images by variant in Product Manager after saving.')}</p>
      <p>{t('Vistas previas de JBU. Revisa el encuadre antes de preparar el archivo de producción.','JBU previews. Review the crop before preparing the production file.')}</p>
      {groups.flatMap(([, rows]) => {
        const axes = matrixDimensions(rows.map(row => row.variant)).filter(key => !['size','orientation'].includes(key))
        const labels = rows.map(({ variant }) => {
          const attributes = variant.attributes || {}
          const physicalSize = variant.widthMm > 0 && variant.heightMm > 0
            ? `${variant.widthMm} × ${variant.heightMm} mm` : null
          const nominalSize = attributes.size && t(...studioValue(attributes.size))
          const size = nominalSize && physicalSize && !/[×x]/i.test(nominalSize)
            ? `${nominalSize} (${physicalSize})` : physicalSize || nominalSize
          return [size, attributes.orientation && t(...studioValue(attributes.orientation)),
            ...axes.map(key => attributes[key] && t(...studioValue(attributes[key])))].filter(Boolean).join(' · ')
        })
        return rows.map((item, index) => {
          const variantLabel = labels[index]
          const showSku = !variantLabel || labels.indexOf(variantLabel) !== labels.lastIndexOf(variantLabel)
          const asset = context.assets.find(row => row.id === session.source_asset_id)
          const dpi = asset?.width_px && asset.height_px && item.variant.widthMm && item.variant.heightMm
            ? Math.floor(25.4 * Math.min(asset.width_px / item.variant.widthMm, asset.height_px / item.variant.heightMm)) : null
          return <article className={shared.item} key={item.rowKey}>
            <h3>{variantLabel || item.variant.sku || item.variant.externalVariantId}</h3>
            <p>{titleFor(item)}{showSku && variantLabel && ` · ${item.variant.sku || item.variant.externalVariantId}`}</p>
            <p>{dpi == null ? t('Resolución de producción por confirmar','Production resolution to confirm')
              : t(`${dpi} ppp estimados antes del sangrado`,`Estimated ${dpi} dpi before bleed`)}
              {dpi != null && dpi < 240 && ' · ' + t('Revisar resolución','Review resolution')}</p>
            <div className={styles.controls}>
              <Select disabled={Boolean(item.artworkPrintId)} id={'fit-' + encodeURIComponent(item.rowKey)} labelText={t('Encuadre','Fit')} value={item.fit} onChange={event => modify(item.rowKey,{ fit:event.target.value })}>
                <SelectItem value="contain" text={t('Ajustar imagen completa','Fit whole image')} />
                <SelectItem value="cover" text={t('Rellenar con recorte','Fill with crop')} />
              </Select>
              {!item.artworkPrintId && supportsPrintBorder(item.group) && item.variant.widthMm > 0 && item.variant.heightMm > 0 &&
                <PrintBorderSelect id={'border-'+encodeURIComponent(item.rowKey)} variant={item.variant}
                  value={item.borderMm || 0} onChange={borderMm=>modify(item.rowKey,{borderMm})} />}
              <Select id={'primary-' + encodeURIComponent(item.rowKey)} labelText={t('Imagen principal','Primary image')} value={item.primaryScene} onChange={event => modify(item.rowKey,{ primaryScene:event.target.value })}>
                {scenes.filter(([code]) => item.scenes.includes(code)).map(([code, es, en]) => <SelectItem key={code} value={code} text={t(es,en)} />)}
              </Select>
            </div>
            <div className={styles.cards}>{scenes.map(([scene,es,en]) => <div className={styles.card} key={scene}>
              <WallArtMockup image={item.variant.presentationPreview} fallbackImage={artwork.primary_image_url} fallbackBorderMm={item.variant.presentationBorderMm} alt={artwork.title} variant={item.variant} fit={item.fit} borderMm={item.borderMm} scene={scene} framed={['framed_print','framed_canvas'].includes(item.group)} />
              <Checkbox id={scene + '-' + encodeURIComponent(item.rowKey)} labelText={t(es,en)} checked={item.scenes.includes(scene)}
                disabled={item.scenes.length === 1 && item.scenes.includes(scene)}
                onChange={(_event, { checked }) => changeScene(item,scene,checked)} />
            </div>)}</div>
          </article>
        })
      })}
    </section>}

    {step === 5 && <StudioEditorial key={session.id} artwork={artwork} groups={groups} selected={selected}
      books={books} bookId={bookId} onBookChange={setBookId} costs={costs} busy={busy}
      onLoadCosts={address=>run(()=>loadCosts(address))}
      onAddressChange={()=>{
        reads.cancel()
        setCosts({})
      }} initialDraft={{editorial,prices,margin}}
      onDraftChange={recordEditorDraft} onValidityChange={setEditorValid} />}

    {step === 6 && <section className={shared.section}>
      <h2>{saved ? t('Borradores guardados','Drafts saved') : t('Revisa los borradores','Review drafts')}</h2>
      {groups.map(([series,rows], index) => <article className={shared.item} key={series}>
        <h3>{productContent(series,rows).titleEs}</h3>
        <p>{productContent(series,rows).descriptionEs}</p>
        <ul className={styles.summary}>{rows.map(item => <li key={item.rowKey}>{titleFor(item)} · {item.scenes.length} {t('mockups','mockups')} · {
          books.map(book => {
            const price = prices[book.id]?.[item.rowKey]
            return price ? `${book.country} ${currencyLabel(amountMinor(price,book.currency),book.currency)}` : null
          }).filter(Boolean).join(' · ') || t('Sin precio','No price')
        } {pinErrors[item.rowKey] && <strong role="alert">{pinErrors[item.rowKey]}</strong>}</li>)}</ul>
        {saved?.[index] && <Link href={(artistWorkspace ? '/studio/products?id=' : '/admin/products?id=') + saved[index]}>{t('Abrir producto','Open product')}</Link>}
      </article>)}
    </section>}

    {progress && busy && <p role="status">{progress.done} / {progress.total} {t('variantes procesadas','variants processed')}</p>}
    {saved && !artistWorkspace && <section className={shared.section}>
      <Button disabled={busy || (Object.keys(published).length>0 && Object.values(published).every(row=>row.published))} onClick={publishSaved}>{Object.values(published).some(row=>row.published===false)
        ? t('Reintentar pendientes','Retry pending variants') : t('Autorizar y publicar','Approve and publish')}</Button>
      {!!Object.keys(published).length && <ul className={styles.summary}>{Object.values(published).map(row=><li key={row.id}>
        {row.title || row.sku} · {row.published ? t('Publicada','Published') : row.problems?.join(' · ') || t('Pendiente','Pending')}
      </li>)}</ul>}
    </section>}
    {!!skipped && !saved && <p role="status">{skipped} · {t('Selecciones inactivas o incompatibles omitidas al reabrir. Se conserva la sesión.','Inactive or incompatible selections skipped on resume. Session preserved.')}</p>}
    {step > 0 && !saved && <div className={styles.actions}>
      <Button type="button" kind="ghost" disabled={busy} onClick={() => navigate(step - 1)}>{t('Atrás','Back')}</Button>
      {step < 6 ? <Button type="button" disabled={busy || !canContinue} onClick={advance}>{t('Continuar','Continue')}</Button>
        : <Button type="button" disabled={busy || !selected.length || invalidPrices || invalidTitles || hasUnsupportedSelection || selected.some(row=>row.requiresAttention)} onClick={submit}>{groups.length===1 ? t('Crear borrador de producto','Create product draft') : t('Guardar borradores','Save drafts')}</Button>}
    </div>}
  </div>
}

