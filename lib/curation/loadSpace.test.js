import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const aliases={
  '@/lib/shippingSettings.server':'export async function loadShippingSettings(){return {}}',
  '@/lib/productCatalog/commerce.server':'export const fineArtPublic=x=>x,loadFineArtVariants=(db,_,args)=>db.load(args)',
  '@/lib/productCatalog/roomScene.server':'export async function loadPrintRoomScenes(){return {scenes:[],sources:{}}}',
  '@/lib/productCatalog/commerce':'export const isCommerceId=id=>typeof id==="string"',
  '@/lib/productCatalog/wallSpace':'export const maxWallItems=12',
  '@/lib/artworkMedia':'export const resolveMediaUrl=x=>x',
}
const hook=registerHooks({resolve(name,context,next){
  return aliases[name]?{url:'data:text/javascript,'+encodeURIComponent(aliases[name]),shortCircuit:true}:next(name,context)
}})
const {loadSpace}=await import('./loadSpace.server.js')
hook.deregister()

test('private and shared spaces refresh explicit offers once and keep ordinary choices',async()=>{
  for(const isTemplate of [false,true]){
    const calls=[]
    const db={
      from:()=>({select:()=>({in:async()=>({data:[{id:'art'}]})})}),
      async load(opts){
        calls.push(opts)
        return opts.listing ? [{id:'listed',artworkId:'art'}] : [{id:'generated',artworkId:'art'}]
      },
    }
    const selected={artworkId:'art',variantId:'generated',onDemand:true}
    const composition={sourceArtworkId:'art',items:[selected,selected]}
    const restored=await loadSpace(db,{composition,isTemplate})
    assert.deepEqual(restored.variants.map(row=>row.id),['listed','generated'])
    assert.equal(calls.length,2)
    assert.deepEqual(calls[1].variantIds,['generated'])
    calls.length=0
    await loadSpace(db,{composition:{...composition,items:[{artworkId:'art',variantId:'listed'}]}})
    assert.equal(calls.length,1)
  }
})
