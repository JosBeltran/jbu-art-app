import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {marketVariant} from './commerce.js'

// Run the real row projection without loading the Next server or a database.
const hooks=registerHooks({resolve(name,context,next){
  if(name==='server-only')return {url:'data:text/javascript,export {}',shortCircuit:true}
  if(name==='./service.js' && context.parentURL.endsWith('/commerce.server.js'))
    return {url:'data:text/javascript,export async function checked(q){return q.data}',shortCircuit:true}
  return next(name,context)
}})
const {hydrateFineArtVariants}=await import('./commerce.server.js')
hooks.deregister()

async function page(options,validTo=null){
  const book={id:'book',status:'active',currency:'MXN',country:'MX',channel:'storefront',priority:1}
  const row={id:'print',sku:'example',products:{family_code:'poster',artwork_products:[{artworks:{id:'art'}}]},
    wall_art_mockups:{width_mm:400,height_mm:500},provider_product_mappings:[],product_discovery_selections:[],
    product_variant_attribute_values:[],product_variant_assets:[{is_primary:true,verified_at:'2026-01-01',
      art_assets:{visibility:'public',processing_status:'ready',asset_type:'mockup',public_url:'https://example.org/img'}}]}
  const db={from(){return this},eq(){return this},in(){return this},select(fields){
    if(fields.includes('price_book_entries('))row.price_book_entries=[{id:'entry',status:'active',price_books:book,
      price_book_id:book.id,product_variant_id:row.id,amount_minor:328220,valid_to:validTo}]
    this.data=[row]
    return this
  }}
  const [item]=await hydrateFineArtVariants(db,{globalCountries:['MX','US']},[row.id],{compact:true,deferPriceValidity:true,...options})
  return item
}

test('wall suggestions retain the eligible price and reject other markets',async()=>{
  const item=await page({includePrices:true})
  assert.equal(marketVariant(item,'MX','MXN').amountMinor,328220)
  assert.equal(marketVariant(item,'US','USD'),null)
})
test('expired entries cannot surface in the wall',async()=>{
  assert.equal(marketVariant(await page({includePrices:true},'2020-01-01'),'MX','MXN'),null)
})
test('ordinary compact cards still omit price book details',async()=>{
  assert.deepEqual((await page({})).entries,[])
})
