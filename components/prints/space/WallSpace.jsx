'use client'
import {useEffect,useId,useMemo,useRef,useState,useSyncExternalStore} from 'react'
import dynamic from 'next/dynamic'
import {useRouter} from 'next/navigation'
import {closestPrint,printGroups,printType,printTypeNames} from '@/lib/productCatalog/printTypes'
import StableSceneImage from '@/components/prints/StableSceneImage'
import useStageSize from '@/components/prints/useStageSize'
import {supabase} from '@/lib/supabaseClient'
import {ARTWORK_PLACEHOLDER} from '@/lib/artworkPlaceholder'
import {marketCurrency} from '@/lib/market'
import {authHeaders} from '@/lib/authHeaders'
import {useShipping} from '@/components/shipping/ShippingProvider'
import {availableStyle,createMarketSession,fetchMarketRows} from '@/lib/curation/marketSession'
import {catalogCardOffer,curationConfiguration,curationCountry,curationCurrencies,indexMarket,createQuoteSelector} from '@/lib/curation/repricing'
import {templatePath} from '@/lib/curation/template'
import {renderScenePreview} from '@/lib/curation/scenePreview'
import {roomPhotoData,saveSpace} from './savedSpace'
import PhotoCalibration from './PhotoCalibration'
import CompositionSummary from './CompositionSummary'
import {Button,Checkbox,ComposedModal,FileUploaderButton,Loading,InlineLoading,InlineNotification,ModalBody,ModalFooter,ModalHeader,Select,SelectItem,Tab,TabList,TabPanel,TabPanels,Tabs,TextInput,Tile,Toggle} from '@carbon/react'
import {useI18n} from '@/components/I18nProvider'
import {useCurrency} from '@/components/CurrencyProvider'
import {Add,AlignHorizontalCenter,ArrowLeft,Camera as CameraIcon,CenterToFit,Close,Copy,Cube,Grid,Home,Image,Maximize,Minimize,PaintBrush,Receipt,Ruler,SettingsAdjust,ShoppingCart,TrashCan,Undo,Upload,WarningAlt} from '@carbon/icons-react'
import OptimizedImg from '@/components/media/OptimizedImg'
import PhysicalSurface from '@/components/prints/PhysicalSurface'
import {layoutScenePrices} from '@/lib/curation/scenePrices'
import {mockupAppearance} from '@/lib/productCatalog/configuration'
import {customerPrintChoices,customerPrintLabel,customerPrintOptions,printChoiceOrder,resolveCustomerPrint} from '@/lib/productCatalog/customerPrintConfiguration'
import {resolveCartShipping} from '@/lib/shippingPolicies'
import {catalogMoney,fineArtLineType} from '@/lib/productCatalog/commerce'
import {roomPrintMatrix,roomPrintPlacement,roomSceneScope,visualFrameWidth,wallCoordinates,wallPoint,wallTransform} from '@/lib/productCatalog/roomScene'
import {alignWallRow,arrangeWallDrop,bundleWallPrints,calibratedWall,compositionRoomScenes,compositionRoomWall,estimatePhotoWallWidth,estimatedPhotoPlacement,maxWallItems,photoRectanglePlacement,placeWallItem,proportionalPhotoLength,retainWallItemCenters,wallInsertionPosition,wallItemDimensions} from '@/lib/productCatalog/wallSpace'
import JbuBrandLoader from '@/components/jbu/JbuBrandLoader'
import {sameWallSeries,wallPrintAffinity,wallPrintFields,wallPrintMatches,wallPrintSpecification} from '@/lib/productCatalog/wallPrintChoices'
import styles from './WallSpace.module.css'
import {CurationCanvasTools,CurationHeader,CurationLayout,CurationPiecePanel,CurationSummaryTile} from './CurationLayout'

const Camera=dynamic(()=>import('./WallCamera'),{ssr:false})
const fields={paper:['Papel','Paper'],frame:['Marco','Frame'],size:['Tamaño','Size'],border:['Borde blanco','White margin'],series:['Serie','Series'],orientation:['Orientación','Orientation']}
const pieceFields=['size','frame','border','paper']
const emptySources={}
const blankWall={id:'blank-wall',width:1200,height:800,
  placement:{corners:[[0,0],[1,0],[1,1],[0,1]],center:[.5,.5],widthCm:300,heightCm:200}}
const compactQuery='(max-width: 53.99rem)'
function subscribeCompact(notify) {
  if (!window.matchMedia) return ()=>{}
  const media=window.matchMedia(compactQuery)
  media.addEventListener('change',notify)
  return ()=>media.removeEventListener('change',notify)
}
const isCompact=()=>Boolean(window.matchMedia?.(compactQuery).matches)
const serverCompact=()=>false

const views=[['space','Espacio','Space',Image],['selection','Selección','Selection',Receipt]]
const fullPhoto=[0,0,1,1]
const defaultRectangle=[.18,.15,.82,.78]
const arrowSteps={ArrowLeft:[-.01,0],ArrowRight:[.01,0],ArrowUp:[0,-.01],ArrowDown:[0,.01]}
const clamp=(value,min=0,max=1)=>Math.max(min,Math.min(max,value))
const emptyVariants=[]

function printItem(variant,options,sources) {
  const choices=customerPrintChoices(variant)
  const source=variant.gallery.find(image=>image.illustration && image.primary)?.url || sources[variant.id] || variant.spaceImage || variant.gallery.find(image=>image.illustration)?.url
  return {
    variant,options,savedConfiguration:null,savedArtworkPrintId:null,savedProductId:null,artworkId:variant.artworkId,title:variant.artworkTitle,titleEn:variant.artworkTitleEn,image:source,
    geometry:{...variant.previewGeometry,framed:choices.framing==='framed',frameWidthMm:variant.frameProfile?.widthMm,
      attributes:{frame_color:choices.frame_color,frame_material:choices.frame_material}},
  }
}

function relativePoint(node,event) {
  const rect=node.getBoundingClientRect()
  return [clamp((event.clientX-rect.left)/rect.width),clamp((event.clientY-rect.top)/rect.height)]
}

function PieceAction({icon:Icon,label,disabled,onClick}) {
  return <button type="button" title={label} aria-label={label} disabled={disabled} onClick={onClick}>
    <Icon size={16} />
  </button>
}

function Layer({row,projection,stage,active,preview=false,disabled=false,busy=false,label,onActive,onMove,onEnd,onKeyDown}) {
  const pointer=useRef(null)
  const frame=row.geometry.visual ? 0 : visualFrameWidth(row.geometry)
  const [width,height]=wallItemDimensions(row.geometry)
  const appearance=mockupAppearance(row.geometry,row.geometry.borderMm,row.geometry.framed)
  const insetX=10*frame/width,insetY=10*frame/height
  const h=100*height/width
  return <button type="button" className={`${styles.layer} ${active ? styles.layerActive : ''} ${preview ? styles.layerPreview : ''}`} disabled={disabled} aria-busy={busy} aria-label={label} aria-keyshortcuts={onKeyDown ? "ArrowLeft ArrowRight ArrowUp ArrowDown" : undefined} aria-pressed={preview ? undefined : active}
    style={{width:100,height:h,overflow:row.geometry.visual ? "visible" : undefined,border:0,background:appearance?.frameColor || 'white',touchAction:'none',
      visibility:projection ? undefined : 'hidden',
      transform:projection ? roomPrintMatrix(projection.corners,...stage,100,h) : undefined}}
    onClick={onActive} onKeyDown={busy ? undefined : onKeyDown} onPointerDown={event=>{
      if(disabled || busy || event.button!==0 || pointer.current)return
      pointer.current={id:event.pointerId,x:event.clientX,y:event.clientY,moved:false}
      event.currentTarget.setPointerCapture(event.pointerId)
    }}
    onPointerMove={event=>{
      const start=pointer.current
      if(start?.id!==event.pointerId)return
      if(!start.moved && Math.hypot(event.clientX-start.x,event.clientY-start.y)<5)return
      start.moved=true
      onMove(event,start)
    }}
    onPointerUp={event=>{if(pointer.current?.moved)onEnd(event,pointer.current)}}
    onLostPointerCapture={()=>{pointer.current=null;onEnd()}}>
    <PhysicalSurface print={row.geometry} appearance={appearance}>
    <span className={styles.paper} style={{inset:`${insetY}% ${insetX}%`}}>
      <span className={styles.paper} style={{inset:`${appearance?.insetY || 0}% ${appearance?.insetX || 0}%`}}>
        <StableSceneImage src={row.image} alt="" draggable={false} className={styles.piece} style={{inset:0,objectFit:row.geometry.fit==='cover'?'cover':'contain'}} />
      </span>
    </span>
    </PhysicalSurface>
    {busy && <span className={styles.pieceBusy} aria-hidden="true"><Loading small withOverlay={false} /></span>}
  </button>
}

function ArrangementGuide({corners,guide:[axis,value]}) {
  const transform=wallTransform(corners)
  const [x1,y1]=axis===0 ? wallPoint(transform,value,0) : wallPoint(transform,0,value)
  const [x2,y2]=axis===0 ? wallPoint(transform,value,1) : wallPoint(transform,1,value)
  return <svg className={styles.guide} aria-hidden width="100%" height="100%">
    <line x1={x1*100+'%'} y1={y1*100+'%'} x2={x2*100+'%'} y2={y2*100+'%'} />
  </svg>
}

export default function WallSpace({initial,variants,roomScenes,country:preferredCountry,onClose,savedSpace=null,currency=null,requestedCountry=null,detectedCountry=null,saveMarketControls=null,shoppingTemplate=false,canManageTemplate=null,fullPage=false,onExit=onClose}) {
  const {authenticated,t,locale}=useI18n()
  const preference=useCurrency()
  const shipping=useShipping()
  const {globalCountries}=shipping
  const compactPage=useSyncExternalStore(subscribeCompact,isCompact,serverCompact) && fullPage
  const [market,setMarket]=useState(null)
  const [marketCurrencyChoice,setMarketCurrencyChoice]=useState(null)
  const control=useId()
  const router=useRouter()
  const restored=savedSpace?.saved.composition
  const initialPricing=useRef(null)
  const origin=initialPricing.current?.creationMarket.country || restored?.creationMarket?.country || restored?.country
  const country=curationCountry({preferred:market || preferredCountry,requested:requestedCountry,detected:detectedCountry,
    origin,enabled:globalCountries})
  const serial=useRef(restored?.items.length || 1)
  const saveId=useRef(savedSpace?.isTemplate ? null : savedSpace?.saved.id || null)
  const saving=useRef(false)
  const savedSnapshot=useRef(null)
  const stageRef=useRef(null)
  const photoInput=useRef(null)
  const photoUrl=useRef(null)
  const photoRequest=useRef(0)
  const xr=useRef(null)
  const xrModule=useRef(null)
  const colorSamples=useRef(new Map())
  const xrOverlay=useRef(null)
  const mounted=useRef(false)
  const [wallItems,setWallItems]=useState(()=>{
    if(!restored && !initial)return []
    if(!restored)return [{...(initial.variant ? printItem(initial.variant,variants,roomScenes?.sources || {}) : initial),instanceId:'piece-0',center:null}]
    return restored.items.map((item,index)=>{
      const options=variants.filter(row=>row.artworkId===item.artworkId && row.previewGeometry)
      const variant=options.find(row=>row.id===item.variantId)
      const artwork=savedSpace.artworks.find(row=>row.id===item.artworkId)
      const piece=variant ? printItem(variant,options,roomScenes?.sources || {}) : {
        artworkId:item.artworkId,unavailableVariantId:item.variantId,options,
        title:artwork?.title || item.title,titleEn:artwork?.titleEn || item.titleEn,
        image:artwork?.image || ARTWORK_PLACEHOLDER,geometry:item.geometry,
      }
      return {...piece,geometry:item.geometry,instanceId:'piece-'+index,center:item.center,
        savedConfiguration:item.configuration,savedArtworkPrintId:item.artworkPrintId,savedProductId:item.productId}
    })
  })
  const artworkKey=[...new Set(wallItems.map(row=>row.artworkId))].sort().join(',')
  const [marketSession]=useState(()=>createMarketSession(
    savedSpace?.partial===false && artworkKey ? artworkKey.split(',') : [],variants,fetchMarketRows))
  const catalog=useSyncExternalStore(marketSession.subscribe,marketSession.snapshot,marketSession.snapshot)
  const artworkIds=useMemo(()=>artworkKey ? artworkKey.split(',') : [],[artworkKey])
  useEffect(()=>{marketSession.select(artworkIds)},[marketSession,artworkIds])
  useEffect(()=>()=>marketSession.stop(),[marketSession])
  const [matching,setMatching]=useState(false)
  const optionsLoading=matching || artworkIds.some(id=>!catalog.has(id))
  const priceError=artworkIds.some(id=>catalog.get(id)?.error)
  const marketRows=useMemo(()=>artworkIds.flatMap(id=>catalog.get(id)?.rows || []),[catalog,artworkIds])
  // Re-evaluate scheduled price windows without fetching the catalog on a drag.
  const [priceClock,tickPrices]=useState(0)
  useEffect(()=>{
    if(!marketRows.length)return
    const timer=setInterval(()=>tickPrices(Date.now()),60000)
    return ()=>clearInterval(timer)
  },[marketRows])
  const marketVariants=useMemo(()=>marketRows.filter(row=>row.previewGeometry &&
    row.entries.some(entry=>!entry.valid_to || Date.parse(entry.valid_to)>priceClock)),[marketRows,priceClock])
  const currencies=useMemo(()=>curationCurrencies(marketVariants,country),[marketVariants,country])
  const preferredCurrency=marketCurrencyChoice?.country===country ? marketCurrencyChoice.currency
    : origin===country ? restored?.pricingSnapshot?.currency || currency || preference.chargeCurrency : currency || preference.chargeCurrency
  const chargeCurrency=currencies.includes(preferredCurrency) ? preferredCurrency : currencies[0]
  const offers=useMemo(()=>indexMarket(marketVariants,country,chargeCurrency),[marketVariants,country,chargeCurrency])
  const selectQuote=useMemo(()=>createQuoteSelector(offers),[offers])
  const quote=selectQuote(wallItems)
  const [confirmedPartial,setConfirmedPartial]=useState(null)
  const [activeInstanceId,setActiveInstanceId]=useState('piece-'+(restored?.activeIndex || 0))
  const [saveName,setSaveName]=useState(savedSpace?.saved.name || '')
  const [closeRequested,setCloseOpen]=useState(false)
  const closeOpen=closeRequested && (!fullPage || authenticated)
  const closeHeadingRef=useRef(null)
  const [saveStatus,setSaveStatus]=useState('')
  const [templateError,setTemplateError]=useState('')
  const [verifiedAdmin,setVerifiedAdmin]=useState(false)
  const canPublish=canManageTemplate ?? verifiedAdmin
  const [publishTemplate,setPublishTemplate]=useState(false)
  const [replaceTemplate,setReplaceTemplate]=useState(false)
  const [confirmPhoto,setConfirmPhoto]=useState(false)
  useEffect(()=>{if(canManageTemplate!==null)return;let active=true;supabase.rpc('is_jbu_admin').then(({data})=>{if(active)setVerifiedAdmin(data===true)}).catch(()=>{});return ()=>{active=false}},[canManageTemplate])
  const [space,setSpace]=useState(null)
  const [sourceSpace,setSourceSpace]=useState(null)

  const [scenesByArtwork,setScenesByArtwork]=useState({})
  const [relatedError,setRelatedError]=useState(false)
  const [retryPage,setRetryPage]=useState(0)
  const sceneChoice=restored?.sceneChoice
  const [pinnedScene,setPinnedScene]=useState(null)
  const [viewMode,setMode]=useState(['room','photo'].includes(restored?.viewMode) ? restored.viewMode : null)
  const [selectionOpen,setSelectionOpen]=useState(false)
  const [calibrating,setCalibrating]=useState(false)
  const [photo,setPhoto]=useState(()=>savedSpace?.saved.photo_data && restored?.photo
    ? {...restored.photo,url:savedSpace.saved.photo_data} : null)
  const [photoBusy,setPhotoBusy]=useState(false)
  const [photoError,setPhotoError]=useState(false)
  const [camera,setCamera]=useState(false)
  const [rectangle,setRectangle]=useState(restored?.rectangle || defaultRectangle)
  const [measurement,setMeasurement]=useState(null)
  const [panel,setPanel]=useState(initial ? 'piece' : 'prints')
  const [pricePreference,setPricePreference]=useState(null)
  const showPrices=pricePreference ?? !compactPage
  const [showGuides,setShowGuides]=useState(true)
  const [revealedPrint,setRevealedPrint]=useState(null)
  const [candidate,setCandidate]=useState(null)
  const cancelPlacementRef=useRef(null)
  const placing=Boolean(candidate)
  useEffect(()=>{
    if(closeOpen)closeHeadingRef.current?.focus()
    else if(placing)cancelPlacementRef.current?.focus()
  },[closeOpen,placing])
  const [drag,setDrag]=useState(null)
  const [previousPositions,setPreviousPositions]=useState(null)
  const [expandedWall,setExpandedWall]=useState(false)
  const [arrangeMessage,setArrangeMessage]=useState('')
  const [ar,setAr]=useState('checking')
  const [arStep,setArStep]=useState('')
  const [cartStatus,setCartStatus]=useState('')
  const [colors,setColors]=useState(null)
  const [filters,setFilters]=useState({})
  const [sameSpecification,setSameSpecification]=useState(false)
  const [page,setPage]=useState(null)
  const [specResult,setSpecResult]=useState(null)
  const sources=roomScenes?.sources || emptySources
  const active=wallItems.find(row=>row.instanceId===activeInstanceId) || wallItems[0]
  const [estimatedWidth,setEstimatedWidth]=useState(()=>photo
    ? Number(restored?.widthCm) || estimatePhotoWallWidth(photo,rectangle,active?.geometry) : null)


  const sourceArtworkId=initial?.artworkId || initial?.variant?.artworkId
  useEffect(()=>{
    mounted.current=true
    const request=new AbortController()
    async function detect() {
      try {
        const supported=window.isSecureContext && navigator.xr && await navigator.xr.isSessionSupported('immersive-ar')
        if (!supported) {if(!request.signal.aborted)setAr('unsupported');return}
        const engine=await import('./webxrWall')
        if (!request.signal.aborted) {xrModule.current=engine;setAr('ready')}
      } catch {if(!request.signal.aborted)setAr('unsupported')}
    }
    void detect()
    return ()=>{
      mounted.current=false;request.abort()
      if(photoUrl.current) URL.revokeObjectURL(photoUrl.current)
      void xr.current?.end().catch(()=>{})
    }
  },[])

  const sceneGroups=roomScenes?.scenes
  const fallbackScenes=space?.scenes || sourceSpace?.scenes
  const needsSource=!sceneGroups?.length && !sourceSpace && (!sourceArtworkId || !space)
  useEffect(()=>{
    if(!needsSource || !country || !chargeCurrency)return
    const request=new AbortController()
    const query=new URLSearchParams({country,currency:chargeCurrency,scope:'source'})
    if(sourceArtworkId)query.set('artwork',sourceArtworkId)
    fetch('/api/prints/space?'+query,{signal:request.signal})
      .then(response=>{if(!response.ok)throw new Error('space_unavailable');return response.json()})
      .then(data=>{if(!request.signal.aborted)setSourceSpace(data)})
      .catch(()=>{})
    return ()=>request.abort()
  },[needsSource,sourceArtworkId,country,chargeCurrency])
  const activeArtworkId=active?.artworkId || sourceArtworkId
  const activeProductId=active?.variant?.productId
  const referenceScenes=scenesByArtwork[activeArtworkId]
  useEffect(()=>{
    if(!country || !chargeCurrency || !activeArtworkId || activeArtworkId===sourceArtworkId || referenceScenes)return
    const request=new AbortController()
    const params=new URLSearchParams({reference:activeArtworkId,
      country,currency:chargeCurrency,scope:'scenes'})
    if(sourceArtworkId)params.set('artwork',sourceArtworkId)
    fetch('/api/prints/space?'+params,{signal:request.signal})
      .then(response=>{if(!response.ok)throw new Error('space_unavailable');return response.json()})
      .then(({referenceScenes:scenes})=>{
        if(!request.signal.aborted)setScenesByArtwork(previous=>({...previous,[activeArtworkId]:scenes || []}))
      })
      .catch(()=>{}) // Supplemental ambient scenes are optional.
    return ()=>request.abort()
  },[activeArtworkId,sourceArtworkId,country,chargeCurrency,referenceScenes])
  const sceneTarget=useMemo(()=>({artworkId:activeArtworkId,productId:activeProductId}),
    [activeArtworkId,activeProductId])
  const sceneScope=roomSceneScope(sceneTarget)
  const includeBlankWall=!sourceArtworkId || sceneChoice?.id===blankWall.id
  const blankWallName=t('Muro vacío','Blank wall')
  const availableScenes=useMemo(()=>{
    const rooms=compositionRoomScenes(sceneGroups || [],
      [...(fallbackScenes || []),...(referenceScenes || [])],sceneTarget)
    return includeBlankWall ? [{...blankWall,name:blankWallName},...rooms] : rooms
  },[sceneGroups,fallbackScenes,referenceScenes,sceneTarget,includeBlankWall,blankWallName])
  const chosen=pinnedScene || (sceneChoice && availableScenes.find(scene=>scene.id===sceneChoice.id)) || availableScenes[0]
  const selectableScenes=chosen && !availableScenes.some(scene=>scene.id===chosen.id) ? [chosen,...availableScenes] : availableScenes
  const mode=viewMode || (photo ? 'photo' : chosen ? 'room' : 'photo')
  const calculatedLength=photo && measurement
    ? proportionalPhotoLength(photo,rectangle,measurement.axis,measurement.value) : ''
  const widthCm=measurement
    ? (measurement.axis==='width' ? measurement.value : calculatedLength) : (restored?.widthCm || '')
  const heightCm=measurement
    ? (measurement.axis==='height' ? measurement.value : calculatedLength) : (restored?.heightCm || '')
  const photoPlacement=useMemo(()=>photo ? photoRectanglePlacement(rectangle,widthCm,heightCm) : null,
    [photo,rectangle,widthCm,heightCm])
  const displayPhotoPlacement=useMemo(()=>photoPlacement || (photo && estimatedWidth!==null
    ? estimatedPhotoPlacement(photo,rectangle,estimatedWidth) : null),[photoPlacement,photo,rectangle,estimatedWidth])
  const scene=useMemo(()=>mode==='photo' ? (photo ? {...photo,placement:photoPlacement} : null) : mode==='room' ? compositionRoomWall(chosen) : null,
    [mode,photo,photoPlacement,chosen])
  const sceneUrl=scene?.url
  const hasScene=Boolean(sceneUrl || scene?.id===blankWall.id)
  const wall=useMemo(()=>calibratedWall(scene),[scene])
  const estimatedRoom=mode==='room' && Boolean(wall) && (scene!==chosen || scene?.id===blankWall.id)
  const centerFor=row=>row.center || wall?.center || [.5,.5]
  const result=useMemo(()=>wallItems.map(row=>({row,...placeWallItem(scene,row.geometry,row.center || wall?.center || [.5,.5])})),
    [wallItems,scene,wall])
  const displayPlacement=mode==='photo' ? displayPhotoPlacement : wall
  const visibleResult=useMemo(()=>displayPlacement ? result.map(item=>{
    if(item.projection)return item
    const placement={...displayPlacement,center:item.row.center || displayPlacement.center}
    const projection=roomPrintPlacement({...scene,placement},item.row.geometry,{allowOverflow:true})
    return projection?.corners ? {...item,projection} : item
  }) : result,[displayPlacement,result,scene])
  const preparingPhoto=mode==='photo' && (!photoPlacement || calibrating)
  const insertionPosition=useMemo(()=>wallInsertionPosition(scene,wallItems,activeInstanceId),[scene,wallItems,activeInstanceId])
  const activeQuote=quote.items[wallItems.indexOf(active)]
  const selectedOptions=activeQuote?.options || emptyVariants
  const activeVariant=active?.variant
  const activeType=activeVariant && printType(activeVariant)
  const types=useMemo(()=>activeVariant ? printGroups(selectedOptions,activeVariant) : new Map(),[selectedOptions,activeVariant])
  const typeOptions=types.get(activeType) || emptyVariants
  const name=row=>t(row.title,row.titleEn || row.title)
  const priceLabel=price=>catalogMoney(price.amountMinor,price.currency,locale)

  const stage=useStageSize(stageRef,mode+'|'+(sceneUrl || scene?.id || '')+'|'+selectionOpen+'|'+camera)
  const hasVisiblePiece=visibleResult.some(item=>item.projection?.corners && item.row.image)
  const canBrowseEmptyWall=wall && !wallItems.length
  const canOpenPanels=!selectionOpen && !camera && !candidate && !expandedWall && !preparingPhoto
  const showPiecePanel=(hasVisiblePiece || (canBrowseEmptyWall && panel==='prints')) && canOpenPanels
  const showConfiguration=fullPage && Boolean(active) && canOpenPanels
  const showCatalog=fullPage && canOpenPanels && (Boolean(wall) || hasVisiblePiece)
  const catalogOpen=showCatalog && panel==='prints'
  const candidateCenter=candidate && (candidate.center || insertionPosition(candidate.row.geometry))
  const candidateProjection=wall && candidate && placeWallItem(scene,candidate.row.geometry,candidateCenter).projection
  const crampedWall=hasScene && stage?.[1]<120 && !expandedWall

  const seedImage=active?.image
  const seedId=active?.artworkId
  const activeGeometry=active?.geometry
  const target=useMemo(()=>wallPrintSpecification(activeVariant),[activeVariant])
  const matchingActive=Boolean(sameSpecification && target)
  // Keep catalog pagination tied to the work that opened the composition.
  const query=new URLSearchParams({country:country || '',currency:chargeCurrency || ''})
  if(sourceArtworkId)query.set('artwork',sourceArtworkId)
  for(const [field,value] of Object.entries(matchingActive ? {...filters,...target} : filters)) {
    if(value)query.set(field,value)
  }
  const searchKey=query.toString()
  const offset=page?.key===searchKey && space?.key===searchKey ? page.offset : 0
  const currentSearch=space?.key===searchKey ? space : null
  const browse=fullPage ? catalogOpen : panel==='prints' && showPiecePanel
  const needsCatalog=browse && (!currentSearch || currentSearch.offset!==offset)
  const loading=Boolean(country && chargeCurrency && (!currentSearch || currentSearch.offset!==offset) && relatedError!==searchKey+'|'+offset)
  useEffect(()=>{
    if(!country || !chargeCurrency || !needsCatalog)return
    const request=new AbortController()
    const timer=setTimeout(()=>request.abort('timeout'),20000)
    let current=true
    fetch('/api/prints/space?'+searchKey+'&offset='+offset,{signal:request.signal})
      .then(response=>{if(!response.ok)throw new Error('space_unavailable');return response.json()})
      .then(data=>{
        if(request.signal.aborted)return
        if(!offset)setPage(null)
        setSpace(previous=>({...data,key:searchKey,offset,emptyPage:!data.related.length,
          related:offset && previous?.key===searchKey ? [...previous.related,...data.related] : data.related,
          lineage:{...previous?.lineage,...data.lineage},
        }))
        setRelatedError(false)
      })
      .catch(()=>{if(current)setRelatedError(searchKey+'|'+offset)})
      .finally(()=>clearTimeout(timer))
    return ()=>{current=false;clearTimeout(timer);request.abort()}
  },[searchKey,offset,country,chargeCurrency,needsCatalog,retryPage])

  const moreRef=useRef(null)
  const nextOffset=currentSearch?.nextOffset
  useEffect(()=>{
    if(!browse || currentSearch?.emptyPage || nextOffset==null || loading || relatedError || !moreRef.current || !window.IntersectionObserver)return
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting))setPage({key:searchKey,offset:nextOffset})
    },{rootMargin:'180px'})
    observer.observe(moreRef.current)
    return ()=>observer.disconnect()
  },[browse,currentSearch,nextOffset,loading,relatedError,searchKey])

  const marketGroups=useMemo(()=>(currentSearch?.related || []).map(options=>({
    options,
    available:options.map(variant=>({variant,choices:{...customerPrintChoices(variant),series:variant.series}})),
  })),[currentSearch])
  const filterChoices=space?.facets || {}
  const filtered=useMemo(()=>{
    const applied=matchingActive ? {...filters,...target} : filters
    return marketGroups.flatMap(({options,available})=>{
      const matches=available.filter(entry=>wallPrintMatches(entry.choices,applied))
      return matches.length ? [{options,matches}] : []
    })
  },[marketGroups,matchingActive,filters,target])

  const colorCandidates=useMemo(()=>marketGroups.slice(0,18).map(({options:[variant]})=>
    [variant.artworkId,variant.spaceImage || variant.gallery.find(image=>image.illustration)?.url]),[marketGroups])
  useEffect(()=>{
    if(!colorCandidates.length || !seedImage)return
    let keep=true
    async function sampleColors() {
      const {roomImageColor}=await import('./localPhoto')
      const samples=[[seedId,seedImage],...colorCandidates.filter(([id])=>id!==seedId)]
      const values={}
      for(let i=0;i<samples.length && keep;i+=3) {
        const batch=samples.slice(i,i+3)
        const colors=await Promise.allSettled(batch.map(([,url])=>{
          if(!colorSamples.current.has(url))colorSamples.current.set(url,roomImageColor(url))
          return colorSamples.current.get(url)
        }))
        colors.forEach((result,index)=>{if(result.status==='fulfilled')values[batch[index][0]]=result.value})
      }
      if(keep)setColors({seedImage,values})
    }
    void sampleColors().catch(()=>{})
    return()=>{keep=false}
  },[colorCandidates,seedId,seedImage])

  const related=useMemo(()=>{
    const reference=activeGeometry ? {artworkId:seedId,variant:activeVariant,geometry:activeGeometry,
      series:(seedId===sourceArtworkId ? space?.sourceSeries : null) || activeVariant?.series,
      seriesId:activeVariant?.seriesId || (seedId===sourceArtworkId ? space?.sourceSeriesId : null)} : null
    return filtered.map(({options,matches})=>{
      let best=null
      for(const {variant,choices} of matches) {
        const score=wallPrintAffinity(variant,reference,space?.lineage || {},colors?.seedImage===seedImage ? colors?.values : null)+
          (target && wallPrintMatches(choices,target) ? 0.5 : 0)
        if(!best || score>best.score)best={variant,score}
      }
      return {...printItem(best.variant,options,sources),score:best.score,
        sameSeries:Boolean(reference && sameWallSeries(best.variant,reference))}
    }).sort((a,b)=>Number(b.sameSeries)-Number(a.sameSeries) || b.score-a.score || a.artworkId.localeCompare(b.artworkId))
  },[filtered,seedId,seedImage,activeVariant,activeGeometry,space,colors,sources,target,sourceArtworkId])

  function clearFilters() {
    setSameSpecification(false)
    setFilters({})
    setPage(null)
  }

  function setFilter(field,value) {
    setFilters(previous=>({...previous,...(matchingActive ? target : {}),[field]:value}))
    setSameSpecification(false)
    setPage(null)
  }

  const [actionId,setActionId]=useState(null)
  const hideActions=useRef(null)
  useEffect(()=>()=>clearTimeout(hideActions.current),[])
  function revealActions(id){
    clearTimeout(hideActions.current)
    setActionId(id)
  }
  function leaveActions(id){
    clearTimeout(hideActions.current)
    hideActions.current=setTimeout(()=>setActionId(current=>current===id ? null : current),180)
  }
  useEffect(()=>{
    if(!actionId)return
    function dismiss(event){
      if(!event.target.closest?.('[data-piece-tools]'))revealActions(null)
    }
    document.addEventListener('pointerdown',dismiss,true)
    return ()=>document.removeEventListener('pointerdown',dismiss,true)
  },[actionId])
  const actionPiece=wallItems.find(row=>row.instanceId===actionId)
  const actionTarget=actionPiece?.variant?.previewGeometry
  const requestRef=useRef(null)
  const selectionKey=JSON.stringify([country,chargeCurrency,wallItems.map(row=>[row.instanceId,row.variant?.id])])
  useEffect(()=>{
    const pending=requestRef.current
    if(pending && pending.key!==selectionKey)pending.controller.abort()
  },[selectionKey])
  useEffect(()=>()=>requestRef.current?.controller.abort(),[])

  async function applySpecification() {
    if(!actionTarget || optionsLoading || priceError || requestRef.current)return
    const targets=[]
    let applied=0
    const initial=wallItems.map((row,index)=>{
      if(!row.variant || row.instanceId===actionPiece.instanceId)return row
      const options=quote.items[index].options
      const match=availableStyle(actionPiece.variant,options,country,chargeCurrency)
      if(!match){targets.push(row);return row}
      applied++
      return {...row,...printItem(match,options,sources),unavailableVariantId:null}
    })
    setWallItems(initial)
    setCartStatus('')
    setSpecResult({outcomes:{},applied,country,currency:chargeCurrency})
    if(!targets.length)return
    const controller=new AbortController()
    const key=JSON.stringify([country,chargeCurrency,initial.map(row=>[row.instanceId,row.variant?.id])])
    requestRef.current={key,controller}
    setMatching(true)
    let results=[]
    try {
      const response=await fetch('/api/curation/match',{method:'POST',signal:controller.signal,
        headers:{'Content-Type':'application/json'},body:JSON.stringify({
          source:actionPiece.variant.id,targets:targets.map(row=>row.variant.id),country,currency:chargeCurrency,
        })})
      if(response.ok)results=(await response.json()).results
    } catch {
      // Preserve every current selection when the request is interrupted.
    } finally {
      requestRef.current=null
      setMatching(false)
    }
    if(controller.signal.aborted)return
    const outcomes={},updates=new Map()
    for(const row of targets){
      const result=results.find(r=>r.artwork===row.artworkId)
      if(result?.variant){
        const options=catalog.get(row.artworkId).rows.filter(v=>v.id!==result.variant.id)
        updates.set(row.instanceId,printItem(result.variant,[...options,result.variant],sources))
      }else outcomes[row.instanceId]={variantId:row.variant.id,status:result?.outcome || 'unknown'}
    }
    marketSession.merge(results.flatMap(result=>result.variant || []))
    setWallItems(previous=>previous.map(row=>updates.has(row.instanceId)
      ? {...row,...updates.get(row.instanceId),unavailableVariantId:null} : row))
    setSpecResult({outcomes,applied:applied+updates.size,country,currency:chargeCurrency})
    setCartStatus('')
  }

  const currentResult=specResult?.country===country && specResult?.currency===chargeCurrency ? specResult : null
  const hasFilters=matchingActive || Object.values(filters).some(Boolean)
  const selection=wallItems.map((row,index)=>{
    const outcome=currentResult?.outcomes[row.instanceId]
    const pending=outcome?.status==='pending' && outcome.variantId===row.variant?.id ? outcome : null
    const loading=!catalog.has(row.artworkId)
    const offer=pending ? null : loading ? catalogCardOffer(row,country,chargeCurrency) : quote.items[index].offer
    return {row,id:row.instanceId,title:name(row),pending,offer,price:offer?.price,
      pricing:loading && !offer,priceError:Boolean(catalog.get(row.artworkId)?.error)}
  })
  const activeLoading=Boolean(active && !catalog.has(active.artworkId))
  const priceLoading=matching || optionsLoading && selection.some(item=>!item.offer)
  const scenePieces=visibleResult.map(({row,projection})=>{
    const target=drag?.positions[row.instanceId]
    return {row,projection:target ? placeWallItem(scene,row.geometry,target).projection : projection}
  })
  const priceLabels=showPrices && !preparingPhoto && stage?.every(n=>n>0)
    ? layoutScenePrices(scenePieces.map(({row,projection})=>{
      const item=selection.find(entry=>entry.id===row.instanceId)
      const text=item?.pricing?'…':item?.priceError?t('Sin precio','No price'):
        item?.price ? priceLabel(item.price) : t('No disponible','Unavailable')
      return {id:row.instanceId,projection,text,title:name(row)}
    }),stage) : []
  const ready=selection.filter(item=>item.offer)
  const activePrice=ready.find(item=>item.id===active?.instanceId)?.price
  const purchasable=bundleWallPrints(ready.map(item=>({...item.row,variant:item.offer.variant})))
  const expectedAmounts=Object.fromEntries(ready.map(({offer})=>[offer.variant.id,offer.price.amountMinor]))
  const availableTotal=ready.reduce((sum,item)=>sum+item.price.amountMinor,0)
  const total=ready.length===wallItems.length ? availableTotal : null
  const partial=!optionsLoading && !priceError && ready.length>0 && total===null
  const partialKey=partial ? JSON.stringify([country,chargeCurrency,purchasable,expectedAmounts,selection.filter(item=>!item.offer).map(item=>item.id)]) : null
  const partialConfirmed=!partial || confirmedPartial===partialKey
  let shippingIncluded=false
  if(fullPage && shipping.loaded && !shipping.error && !optionsLoading && !priceError &&
    ready.length && (total!==null || (selectionOpen && partial && partialConfirmed))) {
    try {
      const {options}=resolveCartShipping({
        ...shipping, destination:country, locale, charge:{currency:chargeCurrency,usdPerMxn:preference.usdPerMxn},
        items:ready.map(({offer:{variant}})=>({
          id:variant.id,type:fineArtLineType,allowed_shipping_countries:[country],
          artwork:{allowed_shipping_countries:variant.countries,shipping_policy_ids:variant.shippingPolicyIds},
        })),
      })
      shippingIncluded=options.length>0 && options.every(option=>option.method==='INCLUDED')
    } catch {
      // Checkout owns shipping eligibility; omit the label when it cannot be confirmed.
    }
  }
  const shoppingTotal=partial && partialConfirmed ? availableTotal : total
  const marketName=new Intl.DisplayNames([locale],{type:'region'}).of(country)
  const requests=selection.filter(item=>item.pending).map(({pending})=>({
    variantId:pending.variantId,referenceVariantId:pending.referenceVariantId,
  }))
  const compositionSnapshot=JSON.stringify({
    name:saveName.trim(),viewMode,country,chargeCurrency,locale,sceneChoice:pinnedScene?.id || sceneChoice?.id,photo:photo?.url || null,
    rectangle,widthCm,heightCm,
    items:wallItems.map(row=>({artworkId:row.artworkId,variantId:row.variant?.id || row.unavailableVariantId || null,
      geometry:row.geometry,center:row.center})),
  })
  if(savedSnapshot.current===null)savedSnapshot.current=compositionSnapshot

  function cancelPreview() {
    setCandidate(null)
    setPanel('prints')
  }

  function continueEditing() {
    setCloseOpen(false)
    setSaveStatus('')
  }

  function requestClose() {
    if(saving.current)return false
    if(shoppingTemplate){onClose();return}
    if(closeOpen) {
      continueEditing()
      return false
    }
    if(((!savedSpace || savedSpace.isTemplate) && wallItems.length) || compositionSnapshot!==savedSnapshot.current) {
      setCloseOpen(true)
      return false
    }
    onClose()
  }

  function updateActive(row) {
    if(row.instanceId===active?.instanceId && (row.variant?.id!==active.variant?.id || row.artworkId!==active.artworkId))clearOutcome(row.instanceId)
    setWallItems(previous=>{
      const current=previous.find(item=>item.instanceId===row.instanceId)
      if(!current)return previous
      const sameCenter=current.center===row.center || (current.center && row.center &&
        current.center.every((value,index)=>Math.abs(value-row.center[index])<1e-7))
      if(sameCenter && Object.keys({...current,...row}).every(key=>key==='center' || current[key]===row[key]))return previous
      return previous.map(item=>item===current ? row : item)
    })
    setCartStatus('')
  }
  function insert(row,position) {
    if(mode==='room' && chosen)setPinnedScene(chosen)
    if(wallItems.length>=maxWallItems)return
    const instanceId=`piece-${serial.current++}`
    const center=position || insertionPosition(row.geometry)
    setWallItems(previous=>[...retainWallItemCenters(previous,wall?.center || [.5,.5]),{...row,instanceId,center}])
    setActiveInstanceId(instanceId);setCartStatus('')
  }
  function clearOutcome(id) {
    setSpecResult(previous=>{
      if(!previous?.outcomes[id])return previous
      const outcomes={...previous.outcomes}
      delete outcomes[id]
      return {...previous,outcomes}
    })
  }
  function discard(piece) {
    revealActions(null)
    setWallItems(previous=>previous.filter(row=>row.instanceId!==piece.instanceId))
    if(active?.instanceId===piece.instanceId)setActiveInstanceId(wallItems.find(row=>row.instanceId!==piece.instanceId)?.instanceId || '')
    clearOutcome(piece.instanceId)
    setCartStatus('')
  }
  function pointerCenter(event) {
    if(!wall || !stageRef.current)return null
    const point=wallCoordinates(wallTransform(wall.corners),relativePoint(stageRef.current,event))
    return point.every(Number.isFinite) ? point : null
  }
  function setCandidatePosition(point) {
    if(point && placeWallItem(scene,candidate.row.geometry,point).projection) {
      setCandidate(previous=>previous && {...previous,center:point})
    }
  }
  function dragCenter(row,event,start) {
    const point=pointerCenter(event),origin=pointerCenter({clientX:start.x,clientY:start.y})
    if(!point || !origin)return null
    const center=centerFor(row)
    return point.map((value,index)=>clamp(center[index]+value-origin[index]))
  }
  function applyPositions(positions,kind='move') {
    if(wallItems.some(row=>row.instanceId in positions && !catalog.has(row.artworkId)))return
    const centers=Object.fromEntries(wallItems.filter(row=>row.instanceId in positions)
      .map(row=>[row.instanceId,row.center]))
    setPreviousPositions({kind,centers})
    setWallItems(previous=>previous.map(row=>row.instanceId in positions ? {...row,center:positions[row.instanceId]} : row))
    setCartStatus('')
  }
  function arrangeRow() {
    const ordered=[...wallItems].sort((a,b)=>centerFor(a)[0]-centerFor(b)[0])
    const positions=alignWallRow(scene,ordered,.5)
    setArrangeMessage(positions ? '' : t('La fila no cabe en este muro.','The row does not fit on this wall.'))
    if(positions)applyPositions(positions,'align')
  }
  function rememberWallPositions() {
    if(displayPlacement)setWallItems(previous=>retainWallItemCenters(previous,displayPlacement.center))
  }

  function previewPrint(row,replacing=null) {
    const nextRoom=!wall && mode==='room' ? availableScenes.find(room=>calibratedWall(compositionRoomWall(room))) : null
    const nextScene=wall ? scene : compositionRoomWall(nextRoom)
    if(!nextScene) {
      setMode('photo')
      setCalibrating(true)
      setArrangeMessage(t('Calibra tu muro antes de probar el print.','Calibrate your wall before previewing the print.'))
      return
    }
    const center=replacing ? centerFor(replacing) : wallInsertionPosition(nextScene,wallItems,activeInstanceId)(row.geometry)
    if(!placeWallItem(nextScene,row.geometry,center).projection) {
      setArrangeMessage(t('El print no cabe en el muro con esta configuración.','The print does not fit on the wall with this configuration.'))
      return
    }
    if(nextRoom) {
      rememberWallPositions()
      setPinnedScene(nextRoom)
      setMode('room')
    } else if(mode==='room')setPinnedScene(chosen)
    setArrangeMessage('')
    setDrag(null)
    setCamera(false)
    const cardMarket={country,currency:chargeCurrency,variantId:row.variant?.id}
    setCandidate({row:{...row,cardMarket},center,replaceId:replacing?.instanceId})
  }
  function selectPiece(id) {
    if(mode==='room')setPinnedScene(chosen)
    setActiveInstanceId(id)
    setPanel('piece')
  }
  function undoPositions() {
    const {centers}=previousPositions
    setWallItems(previous=>previous.map(row=>row.instanceId in centers
      ? {...row,center:centers[row.instanceId]} : row))
    setPreviousPositions(null)
  }
  function putPhoto(data) {
    if(!mounted.current)return
    if (!data.blob?.size || data.blob.size>3*1024*1024) {setPhotoError(true);return}
    rememberWallPositions()
    if(photoUrl.current)URL.revokeObjectURL(photoUrl.current)
    const url=URL.createObjectURL(data.blob);photoUrl.current=url
    setPhoto({url,width:data.width,height:data.height})
    setEstimatedWidth(estimatePhotoWallWidth(data,defaultRectangle,active?.geometry))
    setPreviousPositions(null);setArrangeMessage('')
    setCandidate(null)
    setExpandedWall(false)
    setMode('photo');setPanel('piece');setCalibrating(true);setCamera(false);setRectangle(defaultRectangle);setMeasurement({axis:'width',value:''});setPhotoError(false)
  }
  async function upload(event) {
    const file=event.target.files?.[0]
    if(!file)return
    const request=++photoRequest.current
    setPhotoBusy(true);setPhotoError(false)
    try {
      const {prepareRoomPhoto}=await import('./localPhoto')
      const data=await prepareRoomPhoto(file)
      if(mounted.current && photoRequest.current===request)putPhoto(data)
    } catch {if(mounted.current && photoRequest.current===request)setPhotoError(true)}
    finally {if(mounted.current && photoRequest.current===request)setPhotoBusy(false)}
  }
  function fallback() {
    if(mounted.current){rememberWallPositions();setCandidate(null);setAr('failed');setMode('photo')}
  }
  async function launchAR() {
    if(!wallItems.length || !xrModule.current)return
    setAr('starting');setArStep('scan')
    const coords=wall && !estimatedRoom ? [wall.widthCm,wall.heightCm || wall.widthCm*(scene.height/scene.width)*
      ((wall.corners[3][1]-wall.corners[0][1])/(wall.corners[1][0]-wall.corners[0][0]))] : null
    try {
      await xrModule.current.runWallAR({items:wallItems.map(row=>({...row,center:centerFor(row)})),wall:coords,overlay:xrOverlay.current,
        onSession:session=>{
          if(!mounted.current)return false
          xr.current=session
          setAr('running')
          session.addEventListener('end',()=>{xr.current=null;if(mounted.current)setAr(previous=>previous==='failed'?'failed':'ready')},{once:true})
          return true
        },onWall:setArStep,onFailure:fallback})
    } catch {fallback()}
  }

  function captureComposition(rows) {
    return {version:1,sourceArtworkId:sourceArtworkId || rows[0]?.artworkId,viewMode:mode,country,currency:chargeCurrency,language:locale.startsWith('en')?'en':'es',
      rectangle,widthCm,heightCm,sceneChoice:chosen ? {scope:sceneScope,id:chosen.id} : null,
      activeIndex:Math.max(0,rows.findIndex(row=>row.instanceId===activeInstanceId)),
      photo:photo ? {width:photo.width,height:photo.height} : null,
      items:rows.map(row=>({...(row.variant?.onDemand ? {onDemand:true} : {}),artworkId:row.artworkId,variantId:row.variant?.id || row.unavailableVariantId || null,
        productId:row.variant?.productId || row.savedProductId || null,
        artworkPrintId:row.variant?.artworkPrintId || row.savedArtworkPrintId || null,
        configuration:row.savedConfiguration || curationConfiguration(row.variant),
        title:row.title,titleEn:row.titleEn,geometry:row.geometry,center:row.center})),
    }
  }

  function buySelection() {
    if(priceLoading || priceError || !partialConfirmed || (!purchasable.length && !requests.length) || cartStatus==='loading')return
    setCartStatus('loading')
    try {
      sessionStorage.setItem('jbu_curated_selection',JSON.stringify({
        lines:purchasable,requests:partial ? [] : requests,country,currency:chargeCurrency,expectedAmounts,locale,
        composition:ready.length ? captureComposition(ready.map(item=>({...item.row,variant:item.offer.variant}))) : null,
      }))
      router.push('/checkout/selection')
    } catch {
      setCartStatus('error')
    }
  }

  async function persistSpace(event) {
    event.preventDefault()
    if(saving.current || optionsLoading || priceError || !saveName.trim() || !wallItems.length)return
    saving.current=true
    setSaveStatus('saving')
    let savedPrivately=false
    try {
      const id=saveId.current || crypto.randomUUID()
      saveId.current=id
      const pricingSnapshot={country,currency:chargeCurrency,evaluatedAt:new Date().toISOString(),totalMinor:total,
        items:selection.map(({row,offer})=>({variantId:offer?.variant.id || row.variant?.id || row.unavailableVariantId || null,
          productId:offer?.variant.productId || row.variant?.productId || row.savedProductId || null,
          artworkPrintId:offer?.variant.artworkPrintId || row.variant?.artworkPrintId || row.savedArtworkPrintId || null,
          amountMinor:offer?.price.amountMinor ?? null}))}
      const keepOrigin=!savedSpace?.isTemplate || replaceTemplate
      const creationMarket=initialPricing.current?.creationMarket || (keepOrigin && restored?.creationMarket) ||
        {country:(keepOrigin && restored?.country) || country,
          currency:(keepOrigin && restored?.country && (restored.currency || marketCurrency(restored.country))) || chargeCurrency}
      const originalPricingSnapshot=initialPricing.current?.originalPricingSnapshot ||
        (keepOrigin && (restored?.originalPricingSnapshot || restored?.pricingSnapshot)) || pricingSnapshot
      const draft={
        id,name:saveName.trim(),
        composition:{...captureComposition(wallItems),creationMarket,originalPricingSnapshot,pricingSnapshot},
        photo_data:await roomPhotoData(photo),
      }
      const {data:{user}}=await supabase.auth.getUser()
      if(!user) {
        if(fullPage) {continueEditing();return}
        localStorage.setItem('jbu_curate_copy:'+(savedSpace?.templateId || 'standalone'),JSON.stringify({...draft,variantOptions:[...new Map(wallItems.flatMap((row,i)=>quote.items[i].options.length?quote.items[i].options:row.options || []).map(row=>[row.id,row])).values()]}))
        initialPricing.current={creationMarket,originalPricingSnapshot}
        savedSnapshot.current=compositionSnapshot
        setSaveStatus('local-saved')
        return
      }
      await saveSpace(draft)
      savedPrivately=true
      savedSnapshot.current=compositionSnapshot
      if(publishTemplate) {
        const preview=await renderScenePreview(scene,visibleResult)
        const response=await fetch('/api/curation/templates',{method:'POST',headers:{...await authHeaders(),'Content-Type':'application/json'},body:JSON.stringify({spaceId:id,preview,confirmPublicPhoto:confirmPhoto,...(replaceTemplate && savedSpace?.templateId ? {replaceTemplateId:savedSpace.templateId} : {})})})
        const template=await response.json().catch(()=>null)
        if(!response.ok || !template?.id)throw new Error(template?.error || 'template_publish_failed')
        onClose()
        router.push(templatePath(template.id))
      } else onClose()
    } catch(error) {
      if(savedPrivately)setTemplateError(error.message)
      setSaveStatus(!savedPrivately ? 'error'
        : error.message==='template_schema_missing' ? 'template-schema-missing' : 'template-error')
    }
    finally {saving.current=false}
  }

  function changeSpace(value) {
    rememberWallPositions()
    photoRequest.current++
    setPhotoBusy(false)
    setPhotoError(false)
    setCamera(false)
    setCalibrating(false)
    setDrag(null)
    setPreviousPositions(null)
    setArrangeMessage('')
    setPanel('piece')
    setExpandedWall(false)
    if(value==='photo') {
      if(mode==='room')setPinnedScene(chosen)
      setMode('photo')
    }
    else {
      setPinnedScene(selectableScenes.find(row=>row.id===value))
      setMode('room')
    }
  }

  const photoMessages=<>
    {ar==='failed' && <small className={styles.arNote} role="status">
      {t('AR no encontró el muro','AR could not find the wall')}
    </small>}
    {photoError && <InlineNotification kind="warning" lowContrast hideCloseButton
      title={t('Elige una foto JPEG, PNG o WebP de hasta 12 MB.','Choose a JPEG, PNG or WebP photo up to 12 MB.')} />}
  </>
  const photoControls=photo ? <>
    <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" hidden
      onChange={event=>{void upload(event);event.target.value=''}} />
    <Button kind="ghost" size="sm" hasIconOnly renderIcon={Upload} tooltipPosition="bottom"
      iconDescription={t('Cambiar foto','Change photo')} disabled={photoBusy} onClick={()=>photoInput.current?.click()} />
    <Button kind="ghost" size="sm" hasIconOnly renderIcon={CameraIcon} tooltipPosition="bottom"
      iconDescription={t('Tomar foto','Take photo')} disabled={photoBusy} onClick={()=>{setPhotoError(false);setCamera(true)}} />
  </> : <>
    <FileUploaderButton accept={['image/jpeg','image/png','image/webp']} buttonKind="tertiary" size={fullPage ? "md" : "sm"}
      labelText={t('Subir foto','Upload photo')} onChange={upload} disabled={photoBusy} />
    <Button kind="ghost" size="sm" disabled={photoBusy} onClick={()=>{setPhotoError(false);setCamera(true)}}>
      {t('Tomar foto','Take photo')}
    </Button>
  </>
  const arControl=['ready','starting','running'].includes(ar) &&
    <Button kind="ghost" size="sm" hasIconOnly renderIcon={Cube} tooltipPosition="bottom"
      iconDescription={t('Ver en AR','View in AR')}
      disabled={ar!=='ready'||!wallItems.length||photoBusy} onClick={launchAR} />
  const backToRoom=chosen && <Button kind="ghost" size="sm" hasIconOnly renderIcon={ArrowLeft} tooltipPosition="bottom"
    iconDescription={t('Volver al ambiente','Back to room')} onClick={()=>changeSpace(chosen.id)} />
  const spaceControls=mode==='room' ? <>
    <Button size="sm" renderIcon={Home} onClick={()=>changeSpace('photo')}>
      {t('Probar en tu espacio','Try in your space')}
    </Button>
    {selectableScenes.length>1 && <Select id={control+'-scene'} labelText={t('Cambiar ambiente','Change room')} hideLabel size="sm"
      value={chosen.id} onChange={event=>changeSpace(event.target.value)}>
      {selectableScenes.map(row=><SelectItem key={row.id} value={row.id} text={row.name} />)}
    </Select>}
  </> : <>{backToRoom}{photoControls}{arControl}</>
  const sceneSelector=fullPage && <Select id={control+'-header-scene'} size="sm" hideLabel
    labelText={t('Ambiente','Room')} value={mode==='photo' ? 'photo' : chosen?.id || ''}
    disabled={closeOpen || Boolean(candidate)} onChange={event=>{setSelectionOpen(false);changeSpace(event.target.value)}}>
    {!chosen && <SelectItem value="" text={t('Elegir ambiente','Choose room')} disabled />}
    {selectableScenes.map(row=><SelectItem key={row.id} value={row.id} text={row.name} />)}
    <SelectItem value="photo" text={t('Mi espacio','My space')} />
  </Select>
  const placementControls=candidate && <>
    <Button ref={cancelPlacementRef} kind="ghost" size="sm" hasIconOnly renderIcon={Close}
      iconDescription={t('Cancelar','Cancel')} onClick={cancelPreview} />
    <Button size="sm" disabled={!candidateProjection || (!candidate.replaceId && wallItems.length>=maxWallItems)}
      onClick={()=>{
        if(candidate.replaceId)updateActive({...candidate.row,instanceId:candidate.replaceId,center:candidateCenter})
        else insert(candidate.row,candidateCenter)
        setCandidate(null)
        setPanel('piece')
      }}>
      {t('Listo','Done')}
    </Button>
  </>
  const outsideArea=showPiecePanel && wall && result.find(item=>item.reason)
  const wallControls=<>
    {wallItems.length>0 && !preparingPhoto && <Button type="button" size="sm" kind={showPrices?'secondary':'ghost'}
      className={styles.priceToggle} aria-pressed={showPrices} onClick={()=>setPricePreference(!showPrices)}>
      {t('Precios','Prices')}
    </Button>}
    {outsideArea && <Button kind="ghost" size="sm" hasIconOnly renderIcon={WarningAlt}
      iconDescription={t('Hay piezas fuera del área. Ver opciones','Pieces are outside the area. See options')}
      onClick={()=>{setExpandedWall(false);setActiveInstanceId(outsideArea.row.instanceId);setPanel('piece')}} />}
    {!fullPage && canBrowseEmptyWall && !showPiecePanel && !calibrating && !expandedWall &&
      <Button kind="tertiary" size="sm" hasIconOnly renderIcon={Add}
        iconDescription={t('Añadir un print','Add a print')} onClick={()=>setPanel('prints')} />}
    {!expandedWall && mode==='photo' && wall && !calibrating &&
      <Button kind="ghost" size="sm" hasIconOnly renderIcon={Ruler}
        iconDescription={t('Calibrar muro','Calibrate wall')} onClick={()=>setCalibrating(true)} />}
    {!fullPage && !calibrating && <Button kind={crampedWall ? 'tertiary' : 'ghost'} size="sm" hasIconOnly
      renderIcon={expandedWall ? Minimize : Maximize} aria-expanded={expandedWall}
      iconDescription={expandedWall ? t('Volver a controles','Back to controls')
        : t('Ampliar muro','Expand wall')} onClick={()=>setExpandedWall(!expandedWall)} />}
    {(showPiecePanel || fullPage) && wall && wallItems.length>1 &&
      <Button kind="ghost" size="sm" hasIconOnly renderIcon={AlignHorizontalCenter}
        iconDescription={t('Alinear en fila','Align in a row')} disabled={optionsLoading} onClick={arrangeRow} />}
    {(showPiecePanel || fullPage) && wall && previousPositions &&
      <Button kind="ghost" size="sm" hasIconOnly renderIcon={Undo}
        iconDescription={previousPositions.kind==='align' ? t('Deshacer alineación','Undo alignment')
          : t('Deshacer movimiento','Undo move')} disabled={optionsLoading} onClick={undoPositions} />}
  </>
  const calibrationControls=photo && <div className={styles.section}>
    <p>{t('Ajusta las esquinas a tu zona de referencia. Ingresa solo el ancho o el alto real del área marcada en cm. Calcularemos la otra medida según la proporción del área y ajustaremos la escala de los prints.',
      'Adjust the corners to your reference area. Enter only the actual width or height of the marked area in cm. We’ll calculate the other measurement from the area’s proportions and scale the prints accordingly.')}</p>
    {displayPhotoPlacement && <p className={styles.scaleNote}>
      <strong>{photoPlacement ? t('Escala calibrada','Calibrated scale') : t('Escala estimada','Estimated scale')}</strong>
      {' · '}{[displayPhotoPlacement.widthCm,displayPhotoPlacement.heightCm]
        .map(value=>new Intl.NumberFormat(locale,{maximumFractionDigits:0}).format(value)).join(' × ')} cm
    </p>}
    <div className={styles.fields}>
      <TextInput id={control+'-w'} labelText={t('Ancho medido (cm)','Measured width (cm)')} type="number"
        placeholder={t('Se calcula si ingresas el alto','Calculated if you enter the height')}
        min={10} max={5000} step="any" value={widthCm} onChange={event=>{setCalibrating(true);setMeasurement({axis:'width',value:event.target.value})}} />
      <TextInput id={control+'-h'} labelText={t('Alto medido (cm)','Measured height (cm)')} type="number"
        placeholder={t('Se calcula si ingresas el ancho','Calculated if you enter the width')}
        min={10} max={5000} step="any" value={heightCm} onChange={event=>{setCalibrating(true);setMeasurement({axis:'height',value:event.target.value})}} />
    </div>
    <div className={styles.actions}>
      <Button kind="ghost" size="sm" onClick={()=>setRectangle(defaultRectangle)}>{t('Restablecer área','Reset area')}</Button>
      <Button kind="ghost" size="sm" onClick={()=>setRectangle(fullPhoto)}>{t('Usar foto completa de frente','Use the full front-facing photo')}</Button>
      <Button size="sm" disabled={!wall} aria-describedby={!wall ? control+'-scale-hint' : undefined}
        onClick={()=>{setEstimatedWidth(photoPlacement.widthCm);setCalibrating(false)}}>{t('Listo','Done')}</Button>
      {!wall && <span className={styles.scaleNote} id={control+'-scale-hint'}>
        {t('Ingresa un ancho o alto válido en cm para calibrar la escala de los prints.',
          'Enter a valid width or height in cm to calibrate the scale of the prints.')}
      </span>}
    </div>
    {(widthCm!=='' || heightCm!=='') && !photoPlacement && <InlineNotification kind="warning" lowContrast hideCloseButton
      title={t('Revisa las medidas del área marcada.','Check the dimensions of the marked area.')} />}
  </div>
  const Shell = fullPage ? CurationLayout : ComposedModal
  const Body = fullPage ? 'div' : ModalBody
  const Footer = fullPage ? 'footer' : ModalFooter
  const SummarySurface=fullPage ? CurationSummaryTile : 'div'
  const shellProps = fullPage
    ? {labelledBy:control+'-page-title'}
    : {open:true,size:'lg',className:styles.modal,onClose:requestClose,preventCloseOnClickOutside:true}
  const singleSummaryPrice=compactPage && showConfiguration && !catalogOpen && wallItems.length===1 &&
    !shoppingTemplate && !partial && !priceLoading && !priceError && activePrice && total===activePrice.amountMinor
  const compactChoices=compactPage && active?.variant ? customerPrintChoices(active.variant) : {}
  const catalogLabel=t('Más láminas','More prints')
  const catalogId=control+'-catalog'
  const toggleCatalog=()=>setPanel(catalogOpen ? 'piece' : 'prints')
  const pieceControls=active && <section className={`${styles.section} ${styles.pieceDetails}`} aria-label={t('Pieza activa','Active piece')}>
        <Select id={control+'-piece'} labelText={t('Pieza activa','Active piece')} value={active.instanceId} onChange={event=>selectPiece(event.target.value)}>
          {wallItems.map((row,index)=><SelectItem key={row.instanceId} value={row.instanceId} text={(index+1)+'. '+name(row)} />)}
        </Select>
        <p className={fullPage ? styles.pieceMeasure : undefined}>{wallItemDimensions(active.geometry).map(cm=>new Intl.NumberFormat(locale,{maximumFractionDigits:1}).format(cm)).join(' × ')} cm{activePrice && ' · '+priceLabel(activePrice)}</p>
        {activeLoading && <InlineLoading description={t('Cargando opciones del print…','Loading print options…')} />}
        {!optionsLoading && !priceError && !activeQuote?.offer && <p role="status">{t('Esta configuración no está disponible para el mercado seleccionado.','This configuration is unavailable in the selected market.')}</p>}
        {!activeQuote?.offer && selectedOptions.length>0 && <Select id={control+'-alternatives'} value=""
          labelText={t('Configuraciones alternativas','Alternative configurations')} onChange={event=>{
            const next=selectedOptions.find(row=>row.id===event.target.value)
            if(next)updateActive({...active,...printItem(next,selectedOptions,sources),unavailableVariantId:null})
          }}>
          <SelectItem value="" text={t('Elegir una alternativa','Choose an alternative')} />
          {selectedOptions.map(row=><SelectItem key={row.id} value={row.id} text={printChoiceOrder.map(field=>
            customerPrintLabel(field,customerPrintChoices(row)[field],t)).join(' · ')} />)}
        </Select>}
        {active.variant && activeQuote?.offer && types.size>0 && <div className={styles.printTypes}
          role="group" aria-label={t('Tipo de impresión','Print type')}>
          <span>{t('Tipo de impresión','Print type')}</span>
          {Object.keys(printTypeNames).filter(key=>types.has(key)).map(key=>
            <button key={key} type="button" aria-pressed={activeType===key} onClick={()=>{
              const next=closestPrint(types.get(key),active.variant)
              if(next && next.id!==active.variant.id)updateActive({...active,...printItem(next,selectedOptions,sources)})
            }}>{t(...printTypeNames[key])}</button>)}
        </div>}
        {active.variant && activeQuote?.offer && <div className={styles.section}>{(fullPage ? pieceFields : printChoiceOrder).map(field=>{
          const current=customerPrintChoices(active.variant)[field]
          const options=customerPrintOptions(typeOptions,active.variant,field)
          if(!options.length)return null
          return <Select key={field} id={control+'-'+field} size={fullPage ? 'sm' : undefined} labelText={t(...fields[field])} value={current || ''}
            onChange={event=>{
              const next=resolveCustomerPrint(typeOptions,active.variant,field,event.target.value)
              if(next)updateActive({...active,...printItem(next,selectedOptions,sources)})
            }}>
            {!current && <SelectItem value="" text={t('Seleccionar','Select')} />}
            {options.map(({value,compatible})=><SelectItem key={value} value={value} text={customerPrintLabel(field,value,t)+(options.length===1 || compatible ? '' : t(' \u00b7 Ajusta opciones',' \u00b7 Adjusts options'))} />)}
          </Select>
        })}</div>}
      </section>
  const catalogControls=<section className={styles.section} aria-label={catalogLabel}>
        {loading && <InlineLoading description={t('Buscando opciones…','Finding options…')} />}
        {relatedError===searchKey+'|'+offset && <><p role="status">{t('No se pudieron cargar las sugerencias. Puedes seguir usando la composición.','Suggestions could not be loaded. You can continue using the arrangement.')}</p>
          <Button kind="tertiary" size="sm" onClick={()=>{setRelatedError(false);setRetryPage(value=>value+1)}}>
            {t('Reintentar','Retry')}
          </Button></>}
        {Boolean(space) && <details className={styles.printFilters}>
          <summary>{t('Filtros','Filters')}{hasFilters && ' · '+t('Activos','Active')}</summary>
          {target && <Toggle id={control+'-same'} labelText={t('Misma configuración actual','Same current configuration')}
            labelA={t('Desactivado','Off')} labelB={t('Activado','On')} toggled={matchingActive}
            onToggle={value=>{
              setSameSpecification(value)
              setFilters(previous=>Object.fromEntries(Object.entries(previous).filter(([field])=>!printChoiceOrder.includes(field))))
              setPage(null)
            }} />}
          <div className={styles.fields}>{wallPrintFields.map(field=>{
            const value=(matchingActive && target[field]) || filters[field] || ''
            const options=[...new Set([...(filterChoices[field] || []),...(value ? [value] : [])])].sort()
            if(!options.length)return null
            return <Select key={field} id={control+'-filter-'+field} labelText={t(...fields[field])}
              value={value} onChange={event=>setFilter(field,event.target.value)}>
              <SelectItem value="" text={t('Cualquiera','Any')} />
              {options.map(option=><SelectItem key={option} value={option}
                text={field==='series' ? option : customerPrintLabel(field,option,t)} />)}
            </Select>
          })}</div>
          {hasFilters && <Button kind="ghost" size="sm" onClick={clearFilters}>{t('Limpiar filtros','Clear filters')}</Button>}
        </details>}
        {currentSearch && !related.length && !loading && !relatedError && <p role="status">{hasFilters
          ? t('Ningún print coincide con estos filtros.','No prints match these filters.')
          : t('Sin sugerencias en el destino y la moneda actuales.','No suggestions for the current destination and currency.')}</p>}
        <div className={styles.related}>{[...(initial?.variant && space?.original && !hasFilters ? [space.original] : []),...related].map(row=>
          <article key={row.artworkId} className={styles.card} data-revealed={revealedPrint===row.artworkId}>
            <OptimizedImg src={row.image} alt="" variant="medium" sizes="(max-width: 48rem) 85vw, 16rem"
              className={styles.cardImage} />
            <button type="button" className={styles.cardReveal}
              aria-label={t('Opciones del print','Print options')+' · '+name(row)} aria-expanded={revealedPrint===row.artworkId}
              onClick={()=>setRevealedPrint(previous=>previous===row.artworkId ? null : row.artworkId)} />
            <strong className={styles.cardTitle}>{name(row)}</strong>
            <div className={styles.cardAdd}>
              <Button kind="tertiary" size="md" hasIconOnly renderIcon={Add}
                tooltipPosition="top" iconDescription={t('Agregar al muro','Add to wall')}
                disabled={wallItems.length>=maxWallItems} onClick={()=>{setRevealedPrint(null);previewPrint(row)}} />
            </div>
            {fullPage && active && <Button kind="ghost" size="sm" className={styles.replacePrint}
              disabled={activeLoading} onClick={()=>previewPrint(row,active)}>{t('Reemplazar activa','Replace active')}</Button>}
          </article>)}</div>
        {currentSearch?.nextOffset!=null && !relatedError && <div ref={moreRef}><Button kind="tertiary" size="sm" disabled={loading}
          onClick={()=>setPage({key:searchKey,offset:currentSearch.nextOffset})}>
          {t('Ver más láminas','See more prints')}
        </Button></div>}
      </section>
  const pieceWarnings=<>
      {result.filter(item=>wall && item.reason).map(({row,reason})=><InlineNotification key={row.instanceId} kind="warning" lowContrast hideCloseButton
        title={name(row)} subtitle={reason==='tooWide'
          ? t('La pieza es más ancha que el muro calibrado.','This piece is wider than the calibrated wall.')
          : t('La pieza no cabe en la posición actual. Ajusta la posición o elige otro muro.','This piece does not fit at its current position. Adjust it or choose another wall.')} />)}
  </>
  const pieceOutcomes=<>
      {matching && <div role="status">
        <JbuBrandLoader compact />{t('Preparando tus piezas…','Preparing your pieces…')}
      </div>}
      {currentResult && <>
        <p role="status">{t('Piezas con la especificación aplicada','Pieces with specification applied')}: {currentResult.applied}</p>
        {wallItems.map((row,index)=>{
          const outcome=currentResult.outcomes[row.instanceId]
          if(!outcome || outcome.variantId!==row.variant?.id)return null
          const message={
            incompatible:t('La proporción no coincide.','The proportions do not match.'),
            unavailable:t('Esta presentación no está disponible para tu destino.','This presentation is unavailable for your destination.'),
            unknown:t('No pudimos confirmar esta presentación.','We could not confirm this presentation.'),
          }[outcome.status]
          return <div key={row.instanceId}>
            <InlineNotification kind="warning" lowContrast hideCloseButton title={(index+1)+'. '+name(row)}
              subtitle={message+' '+t('Conservamos la selección anterior.','We kept your previous selection.')} />
            <Button size="sm" kind="ghost" onClick={()=>selectPiece(row.instanceId)}>{t('Ver alternativas','View alternatives')}</Button>
          </div>
        })}
      </>}
  </>
  const panelStatus=<>
      {wallItems.some(row=>row.unavailableVariantId) && <InlineNotification kind="warning" lowContrast hideCloseButton
        title={t('Algunas presentaciones guardadas ya no están disponibles.','Some saved presentations are no longer available.')}
        subtitle={t('Puedes reemplazarlas por prints del catálogo.','You can replace them with prints from the catalog.')} />}
      {!optionsLoading && !priceError && total===null && <p role="status">
        {t('Los prints sin precio para tu destino o moneda siguen en la visualización.','Prints without a price for your destination or currency stay in the arrangement.')}
      </p>}
      {cartStatus==='error' && <InlineNotification lowContrast kind="error" hideCloseButton
        title={t('No se pudo abrir el pago de la selección.','Checkout could not be opened for this selection.')}
        subtitle={t('Revisa la disponibilidad, el destino y la moneda del carrito.','Check availability, delivery country and cart currency.')} />}
  </>
  const immersive=fullPage && mode==='room' && sceneUrl && !selectionOpen && !camera && !closeOpen
  return <Shell {...shellProps} data-mobile-curation-open="true">
    {immersive && <div className={styles.roomBackdrop} aria-hidden="true">
      <StableSceneImage src={sceneUrl} alt="" className={styles.roomFill} />
    </div>}
    {fullPage ? <CurationHeader titleId={control+'-page-title'} title={t('Curaduría','Curate')}
      backLabel={t('Volver','Back')} closeLabel={t('Cerrar curaduría','Close curation')}
      saveLabel={t('Guardar curaduría','Save curation')} onExit={onExit}
      onSave={authenticated ? ()=>setCloseOpen(true) : undefined}
      saveDisabled={!wallItems.length || closeOpen} exitDisabled={saveStatus==='saving'}
      scene={sceneSelector}
      catalog={!closeOpen && showCatalog && <Button kind="ghost" size="sm" renderIcon={Grid}
        aria-controls={catalogOpen ? catalogId : undefined} aria-expanded={catalogOpen}
        onClick={toggleCatalog}>{catalogLabel}</Button>} />
      : <ModalHeader title={t('Curaduría','Curate')} iconDescription={t('Cerrar','Close')} />}
    <Body className={styles.body}>
      {!closeOpen && <div className={styles.marketBar}><details className={styles.marketDetails}>
        <summary>{marketName} · {chargeCurrency}</summary>
        <div className={styles.saveMarketControls}>
          <Select id={control+'-market'} labelText={t('País de entrega','Delivery country')} value={country}
            onChange={event=>{setMarket(event.target.value);setConfirmedPartial(null);setCartStatus('')}}>
            {[...new Set([country,...globalCountries])].sort().map(code=><SelectItem key={code} value={code}
              text={new Intl.DisplayNames([locale],{type:'region'}).of(code)} />)}
          </Select>
          <Select id={control+'-currency'} labelText={t('Moneda','Currency')} value={chargeCurrency}
            onChange={event=>{setMarketCurrencyChoice({country,currency:event.target.value});setConfirmedPartial(null);setCartStatus('')}}>
            {currencies.map(code=><SelectItem key={code} value={code} text={code} />)}
          </Select>
        </div>
      </details>
      <small role="status">{origin && country!==origin && !optionsLoading && !priceError && ready.length>0
        ? t('Los precios se han actualizado para tu país.','Prices have been updated for your country.') : ''}</small></div>}
      {savedSpace?.isTemplate && !shoppingTemplate && <p role="status">{t('Estás editando una copia. La plantilla original no cambiará.','You are editing a copy. The original template will not change.')}</p>}
      <div ref={xrOverlay} style={ar==='running'?{position:'fixed',bottom:'1rem',left:'1rem',right:'1rem',background:'var(--cds-layer)',padding:'1rem'}:{display:'none'}}>
        <p role="status">{arStep==='placed'?t('Composición colocada','Arrangement placed'):arStep==='wall'?t('Toca para colocar las piezas','Tap to place the pieces'):t('Apunta a una pared vertical y mueve la cámara despacio','Aim at a vertical wall and move the camera slowly')}</p>
        <Button size="sm" onClick={()=>void xr.current?.end().catch(()=>{})}>{t('Salir de AR','Exit AR')}</Button>
      </div>
      {closeOpen && <form onSubmit={persistSpace} className={styles.closePrompt} aria-labelledby={control+'-close-heading'}>
        <h2 id={control+'-close-heading'} tabIndex={-1} ref={closeHeadingRef}>
          {wallItems.length ? t('¿Guardar esta curaduría?','Save this arrangement?') : t('¿Cerrar la curaduría?','Close this arrangement?')}
        </h2>
        <p>{wallItems.length
          ? t('Guárdala en tu perfil para retomarla después.','Save it to your profile to continue later.')
          : t('Los cambios se perderán al cerrar.','Your changes will be lost when you close.')}</p>
        {optionsLoading && <InlineLoading description={t('Cargando opciones del print…','Loading print options…')} />}
        {priceError && <Button kind="ghost" size="sm" onClick={marketSession.retry}>
          {t('Reintentar precios','Retry prices')}</Button>}
        {wallItems.length>0 && <>
          <TextInput id={control+'-space-name'} labelText={t('Nombre del espacio','Space name')}
            placeholder={t('Ej. Sala o Habitación 204','E.g. Living room or Room 204')} value={saveName}
            required maxLength={100} disabled={saveStatus==='saving'}
            onChange={event=>{setSaveName(event.target.value);setSaveStatus('')}} />
          {saveMarketControls && <fieldset disabled={saveStatus==='saving'} className={styles.saveMarketControls}>{saveMarketControls}</fieldset>}
          {canPublish && <Checkbox id={control+'-publish-template'} labelText={t('Publicar también como plantilla compartible','Also publish as a shareable template')} checked={publishTemplate} disabled={saveStatus==='saving'} onChange={(_, {checked})=>setPublishTemplate(checked)} />}
          {publishTemplate && <p>{t('La escena y sus prints serán públicos. Las personas podrán editar una copia, nunca esta plantilla.','The scene and its prints will be public. Visitors can edit a copy, never this template.')}</p>}
          {canPublish && publishTemplate && savedSpace?.isTemplate && savedSpace.templateId && <Checkbox id={control+'-replace-template'}
            labelText={t('Actualizar la plantilla pública original','Update the original public template')}
            checked={replaceTemplate} disabled={saveStatus==='saving'} onChange={(_, {checked})=>setReplaceTemplate(checked)} />}
          {publishTemplate && photo && <Checkbox id={control+'-confirm-public-photo'} labelText={t('Autorizo publicar esta foto de mi espacio','I authorize publishing this photo of my space')} checked={confirmPhoto} onChange={(_, {checked})=>setConfirmPhoto(checked)} />}
          {photo && !publishTemplate && <p>{t('La foto y la calibración se guardarán de forma privada en tu perfil.','The photo and calibration will be saved privately in your profile.')}</p>}
        </>}
        {['error','template-error','template-schema-missing'].includes(saveStatus) &&
          <InlineNotification kind="error" lowContrast hideCloseButton
            title={saveStatus==='error' ? t('No se pudo guardar el espacio.','The space could not be saved.')
              : t('La curaduría se guardó en privado.','The arrangement was saved privately.')}
            subtitle={saveStatus==='template-schema-missing'
              ? t('Falta habilitar la tabla de plantillas en Supabase.','The templates table still needs to be enabled in Supabase.')
              : saveStatus==='template-error'
                ? ({
                  scene_not_ready:t('Ajusta el muro y coloca todas las piezas antes de publicar.','Adjust the wall and place every piece before publishing.'),
                  background_unavailable:t('No se pudo cargar la imagen de fondo para generar la vista previa.','The background image could not be loaded for the preview.'),
                  print_image_unavailable:t('No se pudo cargar la imagen de uno de los prints para la vista previa.','A print image could not be loaded for the preview.'),
                  unavailable_print:t('Uno de los prints ya no está disponible en el catálogo público.','A print is no longer available in the public catalog.'),
                  invalid_composition:t('Para publicar, incluye solo prints del catálogo público en la composición.','Use only public catalog prints in the arrangement to publish it.'),
                  preview_too_large:t('La imagen para compartir excede el tamaño permitido.','The share image exceeds the allowed size.'),
                }[templateError] || t('No se pudo publicar la plantilla.','The template could not be published.'))
                : undefined} />}
        {saveStatus==='local-saved' && <InlineNotification kind="success" lowContrast hideCloseButton
          title={t('Tu copia se guardó en este dispositivo.','Your copy was saved on this device.')} />}
        <div className={styles.actions}>
          {wallItems.length>0 && <Button type="submit" size="sm" disabled={saveStatus==='saving'||optionsLoading||priceError||!saveName.trim()||(publishTemplate && photo && !confirmPhoto)}>
            {saveStatus==='saving' ? t('Guardando…','Saving…') : publishTemplate ? t('Guardar y publicar plantilla','Save and publish template') : t('Guardar y cerrar','Save and close')}
          </Button>}
          <Button type="button" size="sm" kind="secondary" disabled={saveStatus==='saving'} onClick={fullPage ? onExit : onClose}>
            {saveStatus==='local-saved' ? t('Cerrar','Close') : t('Cerrar sin guardar','Close without saving')}
          </Button>
          <Button type="button" size="sm" kind="ghost" disabled={saveStatus==='saving'} onClick={continueEditing}>
            {t('Seguir editando','Keep editing')}
          </Button>
        </div>
      </form>}
      <div className={styles.workspace} hidden={closeOpen} data-panel={!fullPage && showPiecePanel ? panel : ''} data-expanded={expandedWall}
        data-piece={showConfiguration} data-catalog={catalogOpen} data-summary={selectionOpen}>
      <div className={styles.workArea}>
      <div className={styles.sceneTabs}>
      <Tabs selectedIndex={selectionOpen ? 1 : 0}
        onChange={({selectedIndex})=>{setSelectionOpen(selectedIndex===1);setCamera(false);setDrag(null)}}>
        <div hidden={Boolean(candidate)}><TabList className={styles.viewTabs} aria-label={t('Vista de curaduría','Curate view')}>
          {views.map(([id,es,en,Icon])=><Tab key={id} aria-label={t(es,en)} title={t(es,en)}>
            <Icon size={20} aria-hidden="true" />
          </Tab>)}
        </TabList></div>
        <div className={styles.scenePanels}>
        <TabPanels>
          <TabPanel className={styles.viewPanel}>
            {!selectionOpen && <div className={styles.section}>
              {camera ? <Camera onPhoto={putPhoto} onClose={()=>setCamera(false)} /> : <>
              {mode==='photo' && !photo && <div className={styles.emptyPhoto}>
                <div className={styles.emptyWall} aria-hidden><span /></div>
                <p>{t('Agrega una foto de tu muro para ver los prints en tu espacio.','Add a photo of your wall to see the prints in your space.')}</p>
                {!fullPage && <div className={styles.photoActions}>{backToRoom}{photoControls}{arControl}</div>}
                {photoMessages}
              </div>}
              {hasScene && <div className={styles.canvas} data-short={stage?.[1]<88}
                style={{'--scene-ratio':scene.width/scene.height}}>
                <div className={styles.stage} data-calibrated={!preparingPhoto} ref={stageRef} style={{aspectRatio:scene.width/scene.height}}>
                  {/* Local blobs stay local; remote backgrounds retain their decoded image during replacement. */}
                  {sceneUrl && <StableSceneImage src={sceneUrl} className={styles.wallImage} alt={scene.name || t('Foto de la sala','Room photo')} />}
                  {mode==='photo' && !candidate && <PhotoCalibration rectangle={rectangle} onChange={setRectangle}
                    empty={preparingPhoto || !stage?.every(value=>value>0) || !hasVisiblePiece} />}
                  {stage?.every(value=>value>0) && scenePieces.map(({row,projection})=>{
                    if(!projection?.corners)return null
                    const id=row.instanceId
                    const busy=!catalog.has(row.artworkId)
                    const [left,right]=projection.corners
                    const x=(left[0]+right[0])*stage[0]/2
                    const y=Math.min(left[1],right[1])*stage[1]
                    return <div key={id} data-piece-tools={id} className={styles.pieceGroup}
                      onPointerEnter={event=>{if(event.pointerType!=='touch')revealActions(id)}}
                      onPointerDown={()=>revealActions(id)}
                      onPointerLeave={event=>{if(event.pointerType!=='touch')leaveActions(id)}}
                      onFocus={()=>revealActions(id)}
                      onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))leaveActions(id)}}
                      onKeyDown={event=>{if(event.key==='Escape')revealActions(null)}}>
                    <Layer row={row} busy={busy}
                      projection={projection}
                      stage={stage} active={row.instanceId===active?.instanceId} disabled={Boolean(candidate) || preparingPhoto} label={name(row)}
                      onActive={()=>selectPiece(row.instanceId)}
                      onKeyDown={event=>{
                        const delta=arrowSteps[event.key]
                        if(!delta || !wall)return
                        event.preventDefault()
                        const center=centerFor(row).map((point,index)=>point+delta[index])
                        if(placeWallItem(scene,row.geometry,center).projection)applyPositions({[row.instanceId]:center})
                      }}
                      onMove={(event,start)=>{
                        const center=dragCenter(row,event,start)
                        if(center)setDrag(arrangeWallDrop(scene,wallItems,row.instanceId,center))
                      }}
                      onEnd={(event,start)=>{
                        if(event) {
                          const center=dragCenter(row,event,start)
                          const drop=center && arrangeWallDrop(scene,wallItems,row.instanceId,center)
                          if(drop)applyPositions(drop.positions)
                        }
                        setDrag(null)
                      }} />
                    {actionId===id && !drag && !candidate && !preparingPhoto &&
                      <div className={styles.pieceActions} role="group" aria-label={name(row)}
                        style={{left:`clamp(5.25rem, ${x}px, 100% - 5.25rem)`,top:`max(2.75rem, ${y-3}px)`}}>
                        <PieceAction icon={PaintBrush} label={t('Aplicar estilo a las dem\u00e1s piezas','Apply style to other pieces')}
                          disabled={!actionTarget || optionsLoading || priceError || !wallItems.some(other=>other.variant && other.instanceId!==id)}
                          onClick={applySpecification} />
                        <PieceAction icon={Copy} label={t('Duplicar print','Duplicate print')}
                          disabled={busy || !row.variant || wallItems.length>=maxWallItems} onClick={()=>insert(row)} />
                        <PieceAction icon={CenterToFit} label={t('Centrar pieza','Center piece')}
                          disabled={busy || !wall || !placeWallItem(scene,row.geometry,wall.center).projection}
                          onClick={()=>applyPositions({[id]:wall.center})} />
                        <PieceAction icon={TrashCan} label={t('Quitar pieza','Remove piece')} onClick={()=>discard(row)} />
                      </div>}
                    </div>
                  })}
                  {priceLabels.map(({id,text,center,top,title})=><span key={id} data-piece-price={id}
                    className={styles.scenePrice} style={{left:center,top}}>
                    <span className="cds--visually-hidden">{title} · </span>{text}
                  </span>)}
                  {stage?.every(value=>value>0) && candidateProjection && <Layer row={candidate.row}
                    projection={candidateProjection} stage={stage} preview active={false}
                    label={t('Mover previsualización','Move preview')+' · '+name(candidate.row)} onActive={()=>{}}
                    onMove={event=>setCandidatePosition(pointerCenter(event))}
                    onKeyDown={event=>{
                      const delta=arrowSteps[event.key]
                      if(!delta)return
                      event.preventDefault()
                      setCandidatePosition(candidateCenter.map((point,index)=>point+delta[index]))
                    }} onEnd={()=>{}} />}
                  {(!fullPage || showGuides) && drag?.guide && <ArrangementGuide corners={wall.corners} guide={drag.guide} />}
                </div>
                {!fullPage && <>
                  {!candidate && !expandedWall && <div className={styles.wallSources}>{spaceControls}</div>}
                  <div className={styles.wallActions}>{candidate ? placementControls : wallControls}</div>
                </>}
              </div>}
              </>}
            </div>}
          </TabPanel>
          <TabPanel className={styles.viewPanel}>
            {selectionOpen && <SummarySurface className={styles.ticketSection}>
              {shoppingTemplate && <div className={styles.summaryActions}>
                <Button kind="ghost" size="sm" renderIcon={ArrowLeft} onClick={()=>setSelectionOpen(false)}>
                  {t('Volver al espacio','Back to the room')}
                </Button>
                <Button kind="ghost" size="sm" onClick={()=>{
                  setSelectionOpen(false)
                  setExpandedWall(false)
                  setPanel(active ? 'piece' : 'prints')
                }}>{t('Ajustar selección','Adjust selection')}</Button>
              </div>}
              <CompositionSummary items={selection} pricing={priceLoading} priceError={priceError} shopping={shoppingTemplate} />
              {partial && <Checkbox id={control+'-partial'} checked={partialConfirmed}
                labelText={t('Comprar solo los prints disponibles','Buy only the available prints')+' · '+catalogMoney(availableTotal,chargeCurrency,locale)}
                onChange={(_, {checked})=>setConfirmedPartial(checked ? partialKey : null)} />}
            </SummarySurface>}
          </TabPanel>
        </TabPanels>
        </div>
      </Tabs>
      </div>
      {fullPage && hasScene && !selectionOpen && !camera &&
        <CurationCanvasTools label={t('Controles del lienzo','Canvas controls')}
          view={!candidate && !calibrating ? {
            expanded:expandedWall,zoomLabel:t('Ampliar muro','Expand wall'),
            resetLabel:t('Restablecer vista del muro','Reset wall view'),onExpandedChange:setExpandedWall,
          } : undefined}
          guides={!candidate && wall ? {
            label:t('Guías de alineación','Alignment guides'),enabled:showGuides,disabled:wallItems.length<2,
            onToggle:()=>setShowGuides(value=>!value),
          } : undefined}>
          {candidate ? placementControls : wallControls}
        </CurationCanvasTools>}
      {!candidate && !selectionOpen && !camera && estimatedRoom &&
        <p className={styles.scaleNote}>{t('Escala estimada del ambiente','Estimated room scale')}</p>}
      {!candidate && !selectionOpen && !camera && preparingPhoto && photo &&
        <div className={styles.calibrationForm}>{calibrationControls}</div>}
      {!candidate && !selectionOpen && !camera && preparingPhoto && photoPlacement &&
        visibleResult.some(item=>item.projection?.fits===false) && <p role="status">
          {t('La pieza rebasa el área marcada.','A piece extends beyond the marked area.')}
        </p>}
      {!candidate && !selectionOpen && !camera && wall && !hasVisiblePiece && wallItems.length>0 &&
        <p role="status">{t('Ninguna pieza cabe en este espacio. Ajusta el muro o cambia de ambiente.','No pieces fit in this space. Adjust the wall or change the room.')}</p>}
      {candidate && <span className={styles.placementName} role="status">{name(candidate.row)}</span>}
      {!candidate && !selectionOpen && !camera && <>
        {photo && mode==='photo' && photoMessages}
        {arrangeMessage && <p role="status">{arrangeMessage}</p>}
      </>}
      {fullPage && panelStatus}
      </div>
      {showConfiguration && <CurationPiecePanel label={t('Configuración','Configuration')}
        summary={compactPage ? <span className={styles.pieceSummary}>
          <strong>{name(active)}</strong>
          {activePrice && !priceLoading && !priceError && <strong>{priceLabel(activePrice)}</strong>}
          <span>{['size','frame','border'].filter(field=>compactChoices[field]!=null && compactChoices[field]!=='')
            .map(field=>customerPrintLabel(field,compactChoices[field],t)).join(' · ') || t('Configuración','Configuration')}</span>
        </span> : undefined}>
        {pieceControls}{pieceWarnings}{pieceOutcomes}
      </CurationPiecePanel>}
      {catalogOpen && <aside id={catalogId} className={styles.catalogDrawer} aria-label={catalogLabel}>
        <Tile className={styles.catalogTile}>
          <div className={styles.drawerHeader}>
            <h2>{catalogLabel}</h2>
            <Button kind="ghost" size="sm" hasIconOnly renderIcon={Close}
              iconDescription={t('Cerrar catálogo','Close catalog')} onClick={toggleCatalog} />
          </div>
          {catalogControls}
        </Tile>
      </aside>}
      {!fullPage && showPiecePanel && <div className={styles.controlPanel} key={panel} tabIndex={0} role="region" aria-label={t('Controles de curaduría','Curate controls')}>
      <nav className={styles.panelTabs} aria-label={t('Panel de curaduría','Curate panel')}>
        {active && <Button kind="ghost" size="sm" hasIconOnly renderIcon={SettingsAdjust}
          iconDescription={t('Detalles de pieza','Piece details')} tooltipPosition="bottom"
          aria-pressed={panel==='piece'} onClick={()=>setPanel('piece')} />}
        <Button kind="ghost" size="sm" aria-pressed={panel==='prints'} onClick={()=>setPanel('prints')}>
          {catalogLabel}
        </Button>
      </nav>
      {pieceWarnings}
      {panel==='piece' && pieceControls}
      {pieceOutcomes}
      {panel==='prints' && catalogControls}
      {panelStatus}
      </div>}
      </div>
    </Body>
    {!closeOpen && <Footer className={styles.footer} data-room={mode==='room'} data-shopping={shoppingTemplate}>
      {fullPage && <div className={styles.spaceFooter}>
        {mode==='room' ? <Button className={styles.uploadWallButton} kind="tertiary" size="md" renderIcon={Upload} disabled={Boolean(candidate)}
          onClick={()=>{setSelectionOpen(false);changeSpace('photo')}}>{t('Subir mi pared','Upload my wall')}</Button>
          : photo ? <><Button className={styles.uploadWallButton} kind="tertiary" size="md" renderIcon={Upload} disabled={photoBusy || Boolean(candidate)}
            onClick={()=>{setSelectionOpen(false);photoInput.current?.click()}}>{t('Cambiar espacio','Change space')}</Button>
            <span className={styles.extraPhotoActions}>{photoControls}{arControl}</span></> : <>{photoControls}{arControl}</>}
      </div>}
      <div className={styles.footerInfo} aria-live="polite" aria-atomic="true">
        {fullPage && !shoppingTemplate && !singleSummaryPrice && <span className={styles.footerCaption}>{t('Total','Total')}</span>}
        {shoppingTemplate && <span className={styles.footerCaption}>
          {selectionOpen
            ? (partial && partialConfirmed ? t('Total de piezas disponibles','Total for available prints') : t('Total','Total'))
            : (wallItems.length===1 ? t('1 lámina','1 print') : wallItems.length+' '+t('láminas','prints'))+' · '+marketName}
        </span>}
        {!singleSummaryPrice && <strong className={styles.footerPrice}>
        {priceLoading ? <InlineLoading description={t('Actualizando precios…','Updating prices…')} />
          : priceError ? <Button kind="ghost" size="sm" onClick={marketSession.retry}>
            {t('Reintentar precios','Retry prices')}</Button>
          : (shoppingTemplate ? shoppingTotal : total)===null
            ? t('Selección no disponible completa','Full selection unavailable')
            : catalogMoney(shoppingTemplate ? shoppingTotal : total,chargeCurrency,locale)}
        </strong>}
        {shippingIncluded && <span className={styles.footerCaption}>{t('Envío incluido','Shipping included')}</span>}
      </div>
      {(shoppingTemplate || partial) && !selectionOpen ? <Button kind="primary" size="md" onClick={()=>setSelectionOpen(true)}>
        {t('Ver resumen','View summary')}
      </Button> : <Button kind="primary" size="md" renderIcon={fullPage ? ShoppingCart : undefined} disabled={priceLoading || priceError || !partialConfirmed || (!purchasable.length&&!requests.length)||cartStatus==='loading'} onClick={buySelection}>
        {purchasable.length || !requests.length ? (shoppingTemplate && !compactPage ? t('Comprar esta selección','Buy this selection') : t('Comprar','Buy')) : t('Enviar solicitudes','Submit requests')}
      </Button>}
    </Footer>}
  </Shell>
}
