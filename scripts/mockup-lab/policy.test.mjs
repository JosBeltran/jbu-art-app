import {test} from 'node:test'
import assert from 'node:assert/strict'
import {identity,resolve} from './policy.mjs'
import {samples} from './samples.mjs'
import {inspect} from './gelato.mjs'
test('same inputs stable, physical differences invalidate',async()=>{
  const id = (spec,hash='a'.repeat(64))=>identity(spec,hash,'front','1')
  const s = samples[0], key = await id(s)
  assert.equal(key,await id(Object.fromEntries(Object.entries(s).reverse())))
  for (const delta of [samples[1],{mount:'screws'},{border:{unit:'percent',value:5}},
    {attrs:{...s.attrs,AcrylicProperties:'5-mm'}},{side:'mirror'},{profile:'black'}])
    assert.notEqual(key,await id({...s,...delta}))
  assert.notEqual(key,await id(s,'b'.repeat(64)))
  await assert.rejects(id({...s,uid:null}))
})
test('render surfaces and review gates',()=>{
  const r={key:'k',view:'front',rights:true,exact:true,current:true,primary:true,
    localPublicCopy:true,scaleVerified:true,status:'approved'}
  for (const surface of ['room','curation']) assert.equal(resolve(surface,'k',r),'dynamic')
  assert.equal(resolve('individual','k',r),'official')
  assert.equal(resolve('gallery','k',{...r,view:'scene'}),'official')
  for (const patch of [{view:'scene'},{view:'reference'},{status:'pending-review'},{key:'other'},
    {current:false},{primary:false},{localPublicCopy:false},{rights:false},{scaleVerified:false},{exact:false}])
    assert.equal(resolve('individual','k',{...r,...patch}),'jbu')
})
test('product-level preview is never attested for a UID and URLs stay private',async()=>{
  const uid=samples[0].uid
  const result=await inspect('shop','item',uid,'fake',async(url,opts)=>{
    assert.equal(url,'https://ecommerce.gelatoapis.com/v1/stores/shop/products/item')
    assert.equal(opts.redirect,'error')
    assert.equal(opts.method ?? 'GET','GET')
    return Response.json({previewUrl:'secret',variants:[{productUid:uid},{productUid:'other'}]})
  })
  assert.deepEqual(result,{matches:1,productPreview:true,externalPreview:false,variantImageVerified:false})
  await assert.rejects(inspect('..','x',uid,'fake'))
  await assert.rejects(inspect('shop','item',uid,'fake',async()=>new Response(null,{status:403})),/403/)
})

import {probe} from './prodigi.mjs'
test('Prodigi sandbox only, never follows downloads or exposes asset data',async()=>{
  await assert.rejects(probe('item','live_fake'))
  const result=await probe('item','sandbox_fake',async(url,opts)=>{
    assert.equal(url,'https://api.prodigi.com/v5/assets/item/mockups')
    assert.equal(opts.redirect,'error')
    assert.equal(opts.method ?? 'GET','GET')
    return Response.json({url:'secret'})
  })
  assert.deepEqual(result,{status:200,collectionAccessible:true,variantImageVerified:false})
})
