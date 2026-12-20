import {marketVariant} from '../productCatalog/commerce.js'

// One store per mounted editor. Each response contains every market for one artwork.
export function createMarketSession(seedIds,variants,load){
  let snapshot=new Map(seedIds.map(id=>[id,{rows:variants.filter(row=>row.artworkId===id)}]))
  let active=new Set(),waiting=[]
  const running=new Map(),listeners=new Set()
  function publish(next){
    snapshot=next
    for(const listener of listeners)listener()
  }
  function pump(){
    while(running.size<3 && waiting.length){
      const id=waiting.shift()
      const controller=new AbortController()
      running.set(id,controller)
      const timer=setTimeout(()=>controller.abort(),30000)
      async function run(){
        let entry
        try {
          const rows=await load(id,controller.signal)
          if(!Array.isArray(rows) || rows.some(row=>row.artworkId!==id))throw new Error('invalid_market')
          entry={rows}
        } catch {
          entry={error:true}
        } finally {
          clearTimeout(timer)
        }
        if(running.get(id)!==controller)return
        running.delete(id)
        publish(new Map(snapshot).set(id,entry))
        pump()
      }
      void run()
    }
  }
  function select(ids,retry=false){
    active=new Set(ids)
    for(const [id,controller] of running){
      if(active.has(id))continue
      running.delete(id)
      controller.abort()
    }
    const next=new Map(snapshot)
    for(const id of active){
      const value=next.get(id)
      if(!value)continue
      next.delete(id)
      if(!value.error || !retry)next.set(id,value)
    }
    // Retain at most three removed works for undo/re-add, even after long browsing.
    const inactive=[...next.keys()].filter(id=>!active.has(id))
    for(const id of inactive.slice(0,-3))next.delete(id)
    const previousIds=[...snapshot.keys()]
    if(next.size!==snapshot.size || [...next.keys()].some((id,i)=>id!==previousIds[i]))publish(next)
    waiting=[...active].filter(id=>!next.has(id) && !running.has(id))
    pump()
  }
  return {
    snapshot:()=>snapshot,
    subscribe(listener){listeners.add(listener);return ()=>listeners.delete(listener)},
    select,
    merge(rows){
      const next=new Map(snapshot)
      for(const row of rows){
        const current=next.get(row.artworkId)?.rows
        if(active.has(row.artworkId) && current)next.set(row.artworkId,{rows:[...current.filter(v=>v.id!==row.id),row]})
      }
      publish(next)
    },
    retry:()=>select([...active],true),
    stop(){
      waiting=[]
      for(const controller of running.values())controller.abort()
      running.clear()
    },
  }
}

export async function fetchMarketRows(artworks,signal){
  const response=await fetch('/api/curation/market?'+new URLSearchParams({artworks}),{signal,cache:'no-store'})
  if(!response.ok)throw new Error('market_unavailable')
  return (await response.json()).variants
}

export function availableStyle(source,options,country,currency){
  if(!source?.styleKey || !marketVariant(source,country,currency))return null
  return options.find(row=>row.styleKey===source.styleKey && marketVariant(row,country,currency)) || null
}
