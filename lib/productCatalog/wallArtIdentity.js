import {wallArtGroup} from './wallArt.js'
import {variantOrientation} from './configuration.js'

export const familyNames={
  poster:['Póster','Poster'],fine_art_print:['Impresión Fine Art','Fine Art Print'],
  framed_poster:['Póster enmarcado','Framed poster'],framed_fine_art:['Fine Art enmarcado','Framed Fine Art'],
  mounted_fine_art:['Fine Art montado','Mounted Fine Art'],
  mounted_framed_fine_art:['Fine Art montado y enmarcado','Mounted framed Fine Art'],
  mounted_framed_poster:['Póster montado y enmarcado','Mounted framed poster'],
  canvas:['Lienzo','Canvas'],framed_canvas:['Lienzo enmarcado','Framed canvas'],
  acrylic:['Acrílico','Acrylic'],metal:['Metal','Metal'],wood:['Madera','Wood'],
}
export const commercialLabel=(family,t)=>t(...(Object.hasOwn(familyNames,family)?familyNames[family]:['Impresión','Print']))
const gelatoFamilies={
  posters:'poster','fine-art':'fine_art_print','fine-art-framed-poster':'framed_fine_art',
  'framed-posters':'framed_poster','mounted-framed-posters':'mounted_framed_poster',
  'mounted-fine-art':'mounted_framed_fine_art',canvas:'canvas','framed-canvas':'framed_canvas',
  metallic:'metal',metal:'metal',aluminium:'metal',acrylic:'acrylic',wood:'wood',
}
export function commercialFamily(provider,catalog,attrs={},uid='',fallback) {
  if(provider==='gelato'){
    if(catalog==='mounted-fine-art' && !attrs.FrameMaterial && !attrs.frame_material && !/^framed_/.test(uid))return 'mounted_fine_art'
    if(Object.hasOwn(gelatoFamilies,catalog))return gelatoFamilies[catalog]
    if(attrs.MetallicProperties || attrs.metallic_properties)return 'metal'
    if(/^framed_fine_arts?_poster/.test(uid))return uid.includes('_mounted_')?'mounted_framed_fine_art':'framed_fine_art'
    if(/^flat_product_pf_/.test(uid))return 'poster'
    if(/poster/.test(uid) && (attrs.fulfillment_service==='poster-mounting'||uid.includes('_mounted_')))return 'mounted_framed_poster'
  }
  const group=(provider==='gelato' && wallArtGroup({externalId:uid})) || fallback || wallArtGroup({externalId:uid})
  return group==='framed_print' ? 'framed_poster' : group
}

function format(value,landscape){
  const [,x,y,unit]=String(value).match(/(?:^|-)([\d.]+)x([\d.]+)-(mm|cm)(?:-|$)/i) ||
    String(value).match(/(?:^|-)([\d.]+)x([\d.]+)-(inch)(?:-|$)/i) || []
  if(!(x>0 && y>0))return null
  const scale={mm:1,cm:10,inch:25.4}[unit.toLowerCase()]
  const [short,long]=[x,y].map(n=>Number((n*scale).toFixed(3))).sort((a,b)=>a-b)
  return landscape ? {widthMm:long,heightMm:short} : {widthMm:short,heightMm:long}
}

// The reported rectangle may include the frame. Never infer bleed from that difference.
export function physicalVariant(row,provider,catalog){
  if(provider!=='gelato'||catalog!=='framed-canvas')return row
  const a=row.sourceAttributes || row.attributes || {}
  const reported=row.physical?.reported || {widthMm:row.widthMm,heightMm:row.heightMm}
  const {orientation,conflict}=variantOrientation({...reported,attributes:{orientation:a.Orientation}})
  const front=format(a.UnifiedCanvasFormat,orientation==='landscape') || format(a.CanvasFormat,orientation==='landscape')
  const exterior=format(a.UnifiedFrameSize,orientation==='landscape') || format(a.FrameSize,orientation==='landscape')
  const physical={reported,front,exterior,profile:a.FrameProperties,stretcher:a.CanvasFrame || a.CanvasThicknessType,
    printAreas:row.printAreas || null,wrap:a.Wrap || a.CanvasWrap || null}
  const exclusion=conflict?'orientation':!front||!orientation?'incomplete_attributes':
    exterior && (front.widthMm>exterior.widthMm || front.heightMm>exterior.heightMm)?'dimensions':null
  return {...row,widthMm:front?.widthMm,heightMm:front?.heightMm,physical,exclusion}
}

// PostgREST can embed a singleton when the foreign key is also the primary key.
// Older projects may still return an array. Never borrow a different UID's catalog.
export function selectionCatalog(selection,mapping){
  if(!mapping?.external_variant_id)return null
  const rows=Array.isArray(selection) ? selection : [selection]
  for(const row of rows){
    const candidate=row?.product_discovery_candidates
    if(candidate?.provider_code===mapping.provider_code && candidate.external_variant_id===mapping.external_variant_id)
      return candidate.catalog_id || null
  }
  return null
}
