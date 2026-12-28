import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {setImmediate as turn} from 'node:timers/promises'
import {collectionQuery} from './printPage.js'

const fixture = `
  export const unstable_cache = fn => fn
  export const supabase = {}
  export const db = {}
  export const serviceClient = () => db
  export const checked = async request => {
    const {data,error} = await request
    if (error) throw error
    return data
  }
  export const requestMarketCountry = async country => country
  export const hydrateFineArtVariants = (...args) => db.hydrate(...args)
  export const customerPrintChoices = () => ({frame:'black',framing:'framed',frame_color:'black'})
  export const validateShippingDefaults = () => ({})
`
const url = 'data:text/javascript,' + encodeURIComponent(fixture)
const {db,supabase} = await import(url)
const hooks = registerHooks({resolve(name,context,next){
  if(name==='./productCatalog/commerce')return next('./productCatalog/commerce.js',context)
  if(name==='@/lib/shippingSettings.server')return next('./shippingSettings.server.js',context)
  if(name==='next/cache' || name==='server-only' || name.startsWith('@/lib/') || name.startsWith('./productCatalog/') ||
    name==='./shippingPolicies.js')return {url,shortCircuit:true}
  return next(name,context)
}})
const {getPublicPrintArtworks,getPublicPrintCollection} = await import('./publicPrintDiscovery.server.js')
hooks.deregister()

let settingsReads=0
db.from=table=>{
  assert.equal(table,'site_settings')
  return {select:fields=>{
    assert.equal(fields,'global_shipping_countries')
    return {eq:()=>({single:()=>{settingsReads++;return {data:{global_shipping_countries:['MX','US']}}}})}
  }}
}

test('empty and invisible artworks skip parent and shipping reads',async()=>{
  const before=settingsReads
  supabase.rpc=async()=>({data:[]})
  assert.deepEqual(await getPublicPrintArtworks([]),[])
  assert.deepEqual(await getPublicPrintArtworks(['private']),[])
  assert.equal(settingsReads,before)
})

test('bounded anonymous reads preserve order and only enrich visible IDs once',async()=>{
  const parents=[]
  let running=0,peak=0
  supabase.rpc=async(name,{_ids})=>{
    assert.equal(name,'public_print_artworks')
    assert.ok(_ids.length<=200)
    peak=Math.max(peak,++running)
    await turn()
    if(_ids[0]===0)await turn()
    running--
    return {data:_ids.filter(id=>id!==404).map(id=>({id}))}
  }
  supabase.from=table=>{
    assert.equal(table,'artworks')
    return {select:()=>({in:(_,ids)=>{
      assert.ok(ids.length<=200)
      parents.push(...ids)
      return {data:ids.map(id=>({id,allowed_shipping_countries:['MX']}))}
    }})}
  }
  const ids=[...Array.from({length:801},(_,i)=>i),0]
  const rows=await getPublicPrintArtworks(ids)
  assert.equal(peak,3)
  assert.deepEqual(rows.map(row=>row.id),ids.filter(id=>id!==404))
  assert.equal(parents.length,800)
  assert.ok(!parents.includes(404))
  assert.deepEqual(rows[0].effective_shipping_countries,['MX'])
})

test('concurrent offsets share an index, but hydrate separately and isolate markets and filters',async()=>{
  let calls=0,hydrations=0
  db.rpc=(name,args)=>({abortSignal:async()=>{
    assert.equal(name,'print_collection_page')
    assert.equal(args._offset,null)
    calls++
    await turn()
    const items=Array.from({length:60},(_,i)=>({id:String(i)}))
    items.splice(0,3,{id:'b',amount:12345},{id:'a',amount:null},{id:'c'})
    return {data:{items,
      total:60,countries:[args._country],facets:{}}}
  }})
  db.hydrate=async(client,shipping,ids,options)=>{
    hydrations++
    assert.equal(ids.length,24)
    assert.ok(['b','24'].includes(ids[0]))
    assert.equal(options.compact,true)
    assert.equal(typeof options.onPartialError,'function')
    return ['a','b','c'].map(id=>({id,gallery:id==='c'?[]:[{url:id}]}))
  }
  const read=(market='MX',offset=0,type='canvas',currency='MXN')=>
    getPublicPrintCollection(new URLSearchParams({country:market,type}),currency,'es',offset)
  const [page]=await Promise.all([read(),read(),read('US'),read('MX',24),read('MX',0,'poster'),read('MX',0,'canvas','USD')])
  assert.equal(calls,4)
  assert.equal(hydrations,5)
  assert.equal(page.key,collectionQuery(new URLSearchParams('type=canvas'),'MX','MXN','es'))
  assert.deepEqual(page.records.map(row=>[row.id,row.startingPrice]),[['b',123.45],['a',null]])
  assert.equal(page.partial,true)
  assert.equal(page.next,24)
  await read()
  assert.equal(calls,5)
})

test('failed requests can be retried and empty pages skip hydration',async()=>{
  db.rpc=()=>({abortSignal:async()=>({error:new Error('timeout')})})
  const read=()=>getPublicPrintCollection(new URLSearchParams('country=MX'),'MXN','es')
  await assert.rejects(read(),/timeout/)
  db.rpc=()=>({abortSignal:async()=>({data:{items:[],total:0,facets:{},countries:[]}})})
  db.hydrate=()=>assert.fail('empty page')
  assert.equal((await read()).next,null)
})
