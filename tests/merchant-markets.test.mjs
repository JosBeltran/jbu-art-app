import test from 'node:test'
import assert from 'node:assert/strict'
import {buildMerchantFeed} from '../lib/googleMerchant.js'
import {marketFeed,markets,marketFor,merchantProduct} from '../lib/merchantMarkets.js'
import {merchantContext} from '../lib/market.js'

const art={id:'00000000-0000-4000-8000-000000000001',sku:'A-01',title:'Obra',title_en:'Artwork',
  status:'AVAILABLE',availability_status:'AVAILABLE',base_price_mxn:1500,primary_image_url:'/obra.jpg',allows_prints:true}
const included={id:'ship',method:'INCLUDED',amount_minor:0,countries:[],active:true,name_es:'Incluido',name_en:'Included'}
const fixed={...included,id:'fixed',method:'FIXED_RATE',amount_minor:20000}
const shipping={globalCountries:['MX','US','CA'],defaults:{original:['ship'],open_print:['ship']},policies:[included,fixed]}
function variant(i=1){
  const id='00000000-0000-4000-8000-00000000000'+i
  return {id,artworkId:art.id,artworkSku:art.sku,artworkTitle:art.title,artworkTitleEn:art.title_en,
    gallery:[{url:'/poster.webp'}],countries:['MX','US'],attributes:[],size:'A3',
    priceBooks:['MX','US'].map((country,k)=>({country,id:country,currency:k?'USD':'MXN',status:'active',channel:'storefront',priority:1})),
    entries:['MX','US'].map((price_book_id,k)=>({id:k,product_variant_id:id,price_book_id,amount_minor:k?11355:178900,status:'active'}))}
}
function feed(country='MX',rows=[],overrides={},config=shipping){
  return marketFeed({market:markets[country],catalog:{rows,excluded:[]},artworks:[{...art,...overrides}],
    images:new Map(),counts:new Map(),series:[],shipping:config,usdPerMxn:0.05})
}

test('original MX, inactive countries, sold, limited without inventory, price mismatch',()=>{
  assert.equal(feed().items[0].price,'1500.00 MXN')
  assert.equal(feed('US',[],{allowed_shipping_countries:['MX']}).items.length,0)
  assert.equal(feed('MX',[],{allowed_shipping_countries:['US']}).summary.reasons.NO_SHIPPING,1)
  for(const override of [{availability_status:'SOLD'},{reserved_order_id:'x'},{physical_edition_type:'LIMITED_EDITION'},
    {calculated_price_mxn:1},{is_historical_version:true},{committed:true}])assert.equal(feed('MX',[],override).items.length,0)
  assert.equal(marketFor('KR'),null)
})

for(const commercialFamily of ['fine_art_print','framed_fine_art','canvas','framed_canvas','acrylic']){
  test(commercialFamily+' uses the exact market variant, price, currency and included delivery',()=>{
    const row={...variant(),commercialFamily}
    for(const country of ['MX','US']){
      const item=feed(country,[row]).items.find(x=>x.id==='print-'+row.id)
      const {currency,lang}=markets[country]
      assert.equal(item.price,country==='MX'?'1789.00 MXN':'113.55 USD')
      assert.equal(item.shipping.price,'0.00 '+currency)
      assert.equal(item.shipping.country,country)
      const params=new URL(item.link).searchParams
      assert.equal(params.get('variant'),row.id)
      assert.deepEqual(merchantContext(params),{country,currency,lang})
      assert.equal(merchantProduct(item).offers.priceCurrency,currency)
      assert.match(buildMerchantFeed([item]),/<g:shipping>/)
      assert.throws(()=>buildMerchantFeed([{...item,sale_price:'5.00 EUR'}]))
      assert.throws(()=>buildMerchantFeed([{...item,shipping:{price:'0.00 EUR'}}]))
    }
  })
}

test('US-only, Canada without offers, expired or wrong currency, unusable links and IDs',()=>{
  const row=variant()
  assert.equal(feed('US',[{...row,countries:['US']}]).items.length,1)
  assert.equal(feed('MX',[{...row,countries:['US']}]).summary.reasons.MARKET_UNAVAILABLE,1)
  assert.equal(feed('CA',[{...row,countries:['CA']}]).items.length,0)
  assert.equal(feed('US',[{...row,entries:[]}]).summary.reasons.NO_PRICE,2)
  assert.equal(feed('US',[{...row,entries:row.entries.map(e=>({...e,valid_to:'2001-01-01'}))}]).items.length,0)
  assert.equal(feed('MX',[{...row,priceBooks:row.priceBooks.map(b=>({...b,currency:'USD'}))}]).summary.reasons.CURRENCY_MISMATCH,1)
  assert.equal(feed('MX',[row,row]).summary.reasons.DUPLICATE_ID,1)
  assert.equal(feed('MX',[{...row,gallery:[]}]).summary.reasons.PRINT_MISSING_IMAGE,1)
  assert.equal(feed('MX',[{...row,artworkSku:''}]).summary.reasons.PRINT_NO_PUBLIC_PAGE,1)
})

test('special transport respects inherited policies, quote, pickup and postal restrictions',()=>{
  const override={shipping_policy_ids:['fixed']}
  for(const item of feed('MX',[variant()],override).items)assert.equal(item.shipping.price,'200.00 MXN')
  assert.equal(feed('US',[variant()],override).items[0].shipping.price,'10.00 USD')
  for(const change of [{method:'LOCAL_PICKUP'},{method:'QUOTE_REQUIRED'},{postal_codes:['12345']},{amount_minor:0}]){
    assert.equal(feed('MX',[variant()],override,{...shipping,policies:[included,{...fixed,...change}]}).items.length,0)
  }
})
