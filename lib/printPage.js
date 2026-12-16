export const pageSize=24
export function collectionQuery(params,country,currency,locale){
  return JSON.stringify(collectionParams(params,country,currency,locale))
}

export function collectionParams(params,country,currency,locale){
  const filters={}
  for(const key of ['q','type','size','series','edition','paper','border','frameColor','framing','sort']){
    const value=params.get(key)?.trim().slice(0,256)
    if(value)filters[key]=value
  }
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
