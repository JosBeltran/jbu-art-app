export const pageSize=24
export function collectionQuery(params,country,currency,locale){
  return JSON.stringify(collectionParams(params,country,currency,locale))
}

export function collectionParams(params,country,currency,locale){
  const filters={}
  for(const key of ['presentation','q','type','size','series','edition','paper','border','frameColor','framing','sort']){
    const value=params.get(key)?.trim().slice(0,256)
    if(value)filters[key]=value
  }
  if(!Object.keys(filters).length && params.get('view')!=='all')filters.initial='1'
  if(filters.framing==='unframed')delete filters.frameColor
  if(filters.sort==='title')filters.lang=locale?.startsWith('en')?'en':'es'
  return {country:country || null,currency:currency==='USD'?'USD':'MXN',filters}
}

export function appendPage(current,next){
  if(current.key!==next.key || current.next!==next.offset)return current
  const seen=new Set(current.records.map(row=>row.artworkSku))
  return {...next,partial:current.partial || next.partial,
    records:[...current.records,...next.records.filter(row=>!seen.has(row.artworkSku))]}
}

export const presentations=['unframed','framed','canvas','framedCanvas','acrylic','metal']
const canFrame=value=>!value || value==='framed' || value==='framedCanvas'

export function presentationOptions(choices, {presentation='',frameColor='',type=''}){
  const rows=choices.filter(([family])=>!type || type===family)
  const compatible=rows.filter(([,kind])=>!presentation || kind===presentation)
  const colors=compatible.filter(([,kind,color])=>canFrame(kind) && color && color!=='none').map(row=>row[2])
  const borders=compatible.filter(([,kind,color])=>!frameColor || (canFrame(kind) && color===frameColor))
    .map(row=>row[3]).filter(value=>value==='0' || /^percent:\d+(?:\.\d+)?$/.test(value))
  const pct=value=>Number(value.split(':').pop())
  return {
    kinds:presentations.filter(value=>rows.some(row=>row[1]===value)),
    colors:[...new Set(colors)].sort(),
    borders:[...new Set(borders)].sort((a,b)=>pct(a)-pct(b)),
  }
}

export function changePrintFilters(current, selection, choices, key, value){
  const next=new URLSearchParams(current)
  next.delete('page')
  if(!key){
    for(const field of ['q','type','size','edition','series','country','framing','frameColor','border','paper','presentation'])next.delete(field)
    next.set('view','all')
    return next
  }
  // Persist the actual fallback chosen for this market when refining the initial view.
  for(const field of ['presentation','frameColor','border']){
    if(key!=='country' && selection[field])next.set(field,selection[field])
  }
  if(value)next.set(key,value)
  else next.delete(key)
  if(key==='presentation' || key==='type'){
    next.delete('framing')
    if(key==='presentation' && !value)next.delete('frameColor')
    if(key==='type' && value && !choices.some(([family,kind])=>family===value && kind===next.get('presentation')))next.delete('presentation')
  }
  if(['presentation','type','frameColor'].includes(key)){
    if(!presentationOptions(choices,Object.fromEntries(next)).colors.includes(next.get('frameColor')))next.delete('frameColor')
    if(!presentationOptions(choices,Object.fromEntries(next)).borders.includes(next.get('border')))next.delete('border')
  }
  if(key!=='country' && ![...next.keys()].some(field=>['presentation','frameColor','border','framing','type','size','series','paper','edition','q','sort'].includes(field)))next.set('view','all')
  return next
}

