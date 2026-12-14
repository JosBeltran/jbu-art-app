import {test} from 'bun:test'
import assert from 'node:assert/strict'
import {accountAccess,requireArtistWorkspace,ownArtwork,ownProduct} from './artistWorkspace.server.js'
import {artistCatalogCall} from './artistCatalog.server.js'
import {artistDraftPayload,artistArtworkFields} from './artistArtwork.js'
const actor='10000000-0000-4000-8000-000000000001'
const request=()=>new Request('https://example.org/api/artist',{headers:{authorization:'Bearer test-session'}})
function fakeDb(tables={}){
  const calls=[]
  return {calls,from(table){const filters=[],q={select(){return q},eq(k,v){filters.push([k,v]);calls.push([table,k,v]);return q},in(){return q},order(){return q},range(){return q},limit(){return q},ilike(){return q},maybeSingle(){q.singleRow=true;return q},then(resolve){const rows=(tables[table] || []).filter(row=>filters.every(([k,v])=>row[k]===v));return Promise.resolve({data:q.singleRow?rows[0] || null:rows,error:null}).then(resolve)}};return q}}
}
function options(roles,artist={profile_id:actor,is_active:true,approved_at:'2026-12-05'}){
  const client=fakeDb({user_roles:roles.map(role=>({role,user_id:actor}))})
  client.auth={getUser:async()=>({data:{user:{id:actor,email:'josue.beltran.u@gmail.com',user_metadata:{role:'admin'}}},error:null})}
  return {makeUserClient:()=>client,makeServiceClient:()=>fakeDb({artist_profiles:artist?[artist]:[]})}
}
test('email and editable metadata cannot grant Admin or artist access',async()=>{
  const result=await accountAccess(request(),options(['user']))
  assert.equal(result.isAdmin,false);assert.equal(result.isArtist,false)
  await assert.rejects(requireArtistWorkspace(request(),options(['user'])),e=>e.status===403)
})
test('artist role requires active approval',async()=>{
  assert.equal((await accountAccess(request(),options(['artist']))).isArtist,true)
  assert.equal((await accountAccess(request(),options(['artist'],{profile_id:actor,is_active:true,approved_at:null}))).isArtist,false)
  assert.equal((await accountAccess(request(),options(['artist'],{profile_id:actor,is_active:false,approved_at:'2026-12-05'}))).isArtist,false)
})
test('verified separate Admin role retains Admin access',async()=>{
  assert.equal((await accountAccess(request(),options(['admin'],null))).isAdmin,true)
})
test('artist cannot access another artists artwork or product by ID',async()=>{
  const db=fakeDb({artworks:[{id:'foreign',artist_profile_id:'other'}],products:[{id:'foreign',artist_profile_id:'other'}]})
  await assert.rejects(ownArtwork(db,actor,'foreign'),e=>e.status===404)
  await assert.rejects(ownProduct(db,actor,'foreign'),e=>e.status===404)
})
test('global catalog administration and publication are denied before service runs',async()=>{
  let calls=0
  for(const operation of ['activateBook','approvePrice','publishStudioVariants','submitFulfillment','gelatoGroup','supplierSyncStart','productDetails']){
    await assert.rejects(artistCatalogCall(fakeDb(),actor,operation,{}, {makeCatalog:()=>{calls++;return {}}}),e=>e.status===403)
  }
  assert.equal(calls,0)
})
test('search results are restricted to artist in all three search paths',async()=>{
  const db=fakeDb({artworks:[{id:'own',artist_profile_id:actor,title:'Photo'},{id:'foreign',artist_profile_id:'other',title:'Photo'}]})
  const rows=await artistCatalogCall(db,actor,'artworkSearch',{query:'Photo'})
  assert.deepEqual(rows.map(r=>r.id),['own'])
  assert.equal(db.calls.filter(c=>c[1]==='artist_profile_id' && c[2]===actor).length,3)
})
test('foreign session rejected before catalog side effects',async()=>{
  let calls=0
  await assert.rejects(artistCatalogCall(fakeDb({product_discovery_sessions:[{id:'foreign',created_by:'other',artwork_id:'art'}]}),actor,'saveWallArtDrafts',{sessionId:'foreign',products:[]},{makeCatalog:()=>{calls++;return {}}}),e=>e.status===404)
  assert.equal(calls,0)
})
test('cross-artwork print pin cannot reach provider calls',async()=>{
  let calls=0
  const db=fakeDb({product_discovery_sessions:[{id:'session',created_by:actor,artwork_id:'own'}],artworks:[{id:'own',artist_profile_id:actor}],artwork_prints:[{id:'print',artwork_id:'foreign'}]})
  await assert.rejects(artistCatalogCall(db,actor,'pinStudioVariants',{sessionId:'session',rows:[{artworkPrintId:'print'}]},{makeCatalog:()=>{calls++;return {}}}),e=>e.status===404)
  assert.equal(calls,0)
})
test('new artist photograph is a draft and cannot enable sale or assign a buyer',()=>{
  const fields=artistArtworkFields.parse({title:'Photo',artwork_kind:'PHOTOGRAPHY',year:2026,base_price_mxn:0})
  const payload=artistDraftPayload(fields,actor,'https://example.org/photo.jpg')
  assert.equal(payload.artist_profile_id,actor);assert.equal(payload.artwork_kind,'PHOTOGRAPHY');assert.equal(payload.status,'DRAFT');assert.equal(payload.allows_prints,false);assert.equal(payload.accepts_offers,false);assert.equal(payload.physical_edition_sales_enabled,false)
  assert.equal(artistArtworkFields.safeParse({...fields,current_owner_id:actor}).success,false)
})