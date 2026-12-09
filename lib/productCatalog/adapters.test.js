import assert from 'node:assert/strict'
import test from 'node:test'
import { gelatoAdapter, prodigiAdapter } from './providers.js'
import { resolvePrice, proposePrice, analyzeCompatibility } from './pricing.js'
import { operations } from './contracts.js'
import { productionEnabled, gelatoDraftEnabled } from './fulfillment.js'

const destination = { country: 'MX', line1: 'Fixture street', city: 'Monterrey', postalCode: '64000' }

test('Gelato sends the documented quote contract and preserves unreported tax', async () => {
  const api = gelatoAdapter('fixture-key', async (url, options) => {
    assert.equal(url, 'https://order.gelatoapis.com/v4/orders:quote')
    assert.equal(options.headers['X-API-Key'], 'fixture-key')
    assert.equal(options.redirect, 'error')
    const body = JSON.parse(options.body)
    assert.deepEqual(body.recipient, { country: 'MX', addressLine1: destination.line1, city: destination.city, postCode: '64000' })
    assert.equal(body.products[0].productUid, 'paper')
    return Response.json({ quotes: [{ products: [{ ...body.products[0], currency: 'MXN', price: 100 }],
      shipmentMethods: [{ currency: 'MXN', shipmentMethodUid: 'standard', price: 30, isPrivate: false }] }] })
  })
  const quote = await api.quote({ variantId: 'paper', destination, currency: 'MXN', quantity: 1 })
  assert.equal(quote.manufacturingMinor, 10000)
  assert.equal(quote.shippingMinor, 3000)
  assert.equal(quote.taxMinor, null)
})

test('Prodigi uses v5 catalogue variant IDs and retains supplier currency', async () => {
  const api = prodigiAdapter('fixture-key', async (url, options) => {
    assert.equal(url, 'https://api.prodigi.com/v5/quotes/order')
    const body = JSON.parse(options.body)
    assert.equal(body.items[0].catalogueVariantId, 'catalogue-variant')
    assert.equal(body.currencyCode, undefined)
    assert.equal(body.shippingAddress.countryCode, 'MX')
    const money = amount => ({ amount, currency: 'USD' })
    return Response.json({ data: { items: money('12.04'), shipping: money('5.00'), tax: money('0.12') } })
  })
  const quote = await api.quote({ variantId: 'catalogue-variant', destination, currency: 'MXN', quantity: 1 })
  assert.deepEqual([quote.currency,quote.manufacturingMinor,quote.shippingMinor,quote.taxMinor], ['USD',1204,500,12])
})

test('rate limits surface without retry and protected calls require explicit confirmation', async () => {
  let attempts = 0
  const api = prodigiAdapter('fixture-key', async () => {
    attempts++
    return new Response(null, { status: 429, headers: { 'Retry-After': '20' } })
  })
  await assert.rejects(api.categories(), { code: 'provider_rate_limited', retryAfter: '20' })
  assert.equal(attempts, 1)
  assert.equal(operations.submitFulfillment.schema.safeParse({ jobId: '10000000-0000-4000-8000-000000000001' }).success, false)
})

test('pricing prefers a country book, rejects ties and excludes reference prices', () => {
  const book = { status: 'active', channel: 'storefront', currency: 'MXN', priority: 0 }
  const variant = { id: 'v', status: 'active', allowed_countries: ['MX'] }
  const books = [{ ...book, id: 'global' }, { ...book, id: 'mx', country: 'MX' }]
  const entries = books.map((b, index) => ({ id: b.id, price_book_id: b.id, status: 'active', product_variant_id: 'v', amount_minor: 100 + index }))
  const input = { books, entries, variant, country: 'MX', currency: 'MXN' }
  assert.equal(resolvePrice(input).amountMinor, 101)
  assert.equal(resolvePrice({ ...input, country: 'US' }).explanation, 'variant_unavailable')
  assert.equal(resolvePrice({ ...input, entries: entries.map(row => ({ ...row, status: 'reference' })) }).explanation, 'no_price')
  assert.equal(resolvePrice({ ...input, entries: [...entries, { ...entries[1], id: 'tie' }] }).explanation, 'ambiguous_price')
})

test('margin calculations require valid landed costs and compatibility needs verified dimensions', () => {
  const now = Date.now()
  const quote = { currency: 'MXN', shippingMinor: 300, manufacturingMinor: 600, taxMinor: 100,
    expiresAt: new Date(now + 60_000).toISOString() }
  const input = { now, quote, currency: 'MXN', policy: { type: 'target_margin', value: 2000 } }
  assert.equal(proposePrice(input).retailMinor, 1250)
  assert.throws(() => proposePrice({ ...input, currency: 'USD' }), /fresh_exchange_rate_required/)
  const asset = { widthPx: 3000, heightPx: 3000 }
  const requirements = { widthMm: 200, heightMm: 200, bleedMm: 3, minimumDpi: 300 }
  assert.equal(analyzeCompatibility(asset, requirements).status, 'requires_validation')
  assert.equal(analyzeCompatibility(asset, { ...requirements, printableAreaVerified: true }).status, 'compatible')
})

test('Gelato discovery uses the catalog UID and finds canvas by its Spanish search term', async () => {
  const api = gelatoAdapter('fixture-key', async (url, options) => {
    if (url.endsWith('/catalogs')) return Response.json([{ catalogUid: 'wall-art', title: 'Wall Art' }])
    assert.equal(url, 'https://product.gelatoapis.com/v3/catalogs/wall-art/products:search')
    assert.deepEqual(JSON.parse(options.body), { limit: 25, offset: 0 })
    return Response.json({ products: [{ productUid: 'canvas_300x400' }, { productUid: 'poster_300x400' }] })
  })
  const [catalog] = await api.categories()
  const result = await api.search({ category: catalog.id, query: 'Lienzos' })
  assert.deepEqual(result.items.map(row => row.externalId), ['canvas_300x400'])
})

test('Gelato catalog search returns a specific error for an unknown catalog', async () => {
  const api = gelatoAdapter('fixture-key', async () => new Response(null, { status: 404 }))
  await assert.rejects(api.search({ category: 'Arte mural' }), { code: 'gelato_catalog_not_found' })
})

test('Gelato catalog list normalizes known envelopes and identifies malformed responses', async () => {
  const catalogs = [{ catalogUid: 'posters', title: 'Posters' }]
  for (const payload of [catalogs, { catalogs }, { data: catalogs }, { data: { catalogs } }]) {
    const api = gelatoAdapter('fixture-key', async () => Response.json(payload))
    assert.deepEqual(await api.categories(), [{ id: 'posters', title: 'Posters' }])
  }
  const invalidList = gelatoAdapter('fixture-key', async () => Response.json({ message: 'unexpected' }))
  await assert.rejects(invalidList.categories(), { code: 'gelato_catalog_invalid_list' })
  const invalidId = gelatoAdapter('fixture-key', async () => Response.json([{ title: 'Posters' }]))
  await assert.rejects(invalidId.categories(), { code: 'gelato_catalog_invalid_id' })
  const invalidJson = gelatoAdapter('fixture-key', async () => new Response('<html>'))
  await assert.rejects(invalidJson.categories(), { code: 'gelato_catalog_invalid_json' })
})

test('Gelato estimates a single-unit market cost without sending an address', async () => {
  const api = gelatoAdapter('fixture-key', async (url, options) => {
    assert.equal(url, 'https://product.gelatoapis.com/v3/products/poster-a3/prices?country=MX&currency=MXN')
    assert.equal(options.method, 'GET')
    assert.equal(options.body, undefined)
    return Response.json([
      { productUid: 'poster-a3', country: 'MX', currency: 'USD', quantity: 1, price: 1.70 },
      { productUid: 'poster-a3', country: 'MX', currency: 'MXN', quantity: 100, price: 17.10 },
      { productUid: 'poster-a3', country: 'MX', currency: 'MXN', quantity: 1, price: 130.5923, pageCount: null },
    ])
  })
  assert.deepEqual(await api.marketPrice({ variantId: 'poster-a3', country:'MX', currency:'MXN' }),
    { manufacturingMinor:13060, shippingMinor:null, taxMinor:null, country:'MX', currency:'MXN' })
})

test('wall art identification excludes cards returned within a poster catalog', async () => {
  const { wallArtGroup, proposedWallArtPrice } = await import('./wallArt.js')
  assert.equal(wallArtGroup({ externalId:'cards_pf_a4', title:'Poster' }), null)
  assert.equal(wallArtGroup({ externalId:'canvas_30x40-cm' }), 'canvas')
  assert.equal(wallArtGroup({ externalId:'museum-quality-matte-poster' }), 'fine_art_print')
  assert.equal(proposedWallArtPrice(12000,40),20000)
  assert.equal(proposedWallArtPrice(null,40),null)
})

test('Gelato batches residential standard shipping by country and prices a landed margin', async () => {
  const api = gelatoAdapter('fixture-key', async (url, request) => {
    assert.equal(url,'https://shipment.gelatoapis.com/v1/prices:search')
    assert.deepEqual(JSON.parse(request.body),{country:'MX',currency:'MXN',isPrivate:true,
      products:[{productUid:'a4',quantities:[1]},{productUid:'a3',quantities:[1]},{productUid:'missing',quantities:[1]}]})
    return Response.json({prices:[
      {productUid:'a4',quantities:[{quantity:1,methods:[
        {type:'express',minPrice:100,avgPrice:100,hasFlatRate:true},
        {type:'normal',minPrice:200,avgPrice:258.35,hasFlatRate:false},
      ]}]},
      {productUid:'a3',quantities:[{quantity:1,methods:[
        {type:'normal',minPrice:197.09,avgPrice:197.09,hasFlatRate:true},
      ]}]},
    ]})
  })
  const rates = await api.marketShipping({variantIds:['a4','a3','a4','missing'],country:'MX',currency:'MXN'})
  assert.equal(rates.a4.shippingKind,'average')
  assert.equal(rates.a4.shippingMinor,25835)
  assert.equal(rates.a3.shippingKind,'flat')
  assert.equal(rates.a3.shippingMinor,19709)
  assert.equal(rates.missing,undefined)
  const {proposedWallArtPrice} = await import('./wallArt.js')
  assert.equal(proposedWallArtPrice(16163+rates.a4.shippingMinor,40),69997)
  assert.equal(proposedWallArtPrice(27107+rates.a3.shippingMinor,40),78027)
})

test('Gelato reconciliation reads connected packages without marking a partial shipment delivered',async()=>{
  const first='57fd243b-f269-4f39-b582-d5b676e93a1b',second='4fabbbdf-a652-41d8-aedb-04cae33be01e'
  const provider=gelatoAdapter('fixture',async url=>{
    const primary=url.endsWith(first)
    const row={id:primary?first:second,orderReferenceId:'linked',fulfillmentStatus:primary?'shipped':'printed',
      ...(primary ? {connectedOrderIds:[second],shipment:{shipmentMethodName:'UPS',maxDeliveryDate:'2026-12-12',
        packages:[{trackingCode:'T1',trackingUrl:'https://example.test/track'}]}} : {})}
    return Response.json(row)
  })
  const result=await provider.orderStatus(first)
  assert.equal(result.status,'shipped_partially')
  assert.deepEqual(result.shipments,[{carrier:'UPS',number:'T1',url:'https://example.test/track',estimate:'2026-12-12'}])
})

test('Gelato recovers an exact reference, creates only a draft, and explicitly converts with a fresh file', async () => {
  const calls=[]
  const api=gelatoAdapter('fixture-key',async (url,options)=>{
    calls.push([new URL(url).pathname,options.method,JSON.parse(options.body)])
    return Response.json(calls.length===1 ? {orders:[]} : {id:'remote',orderType:calls.length===2?'draft':'order'})
  })
  assert.equal(await api.findOrder('job'),null)
  await api.saveDraft({reference:'job',customerReference:'order',itemReference:'line',variantId:'uid',
    quantity:2,address:{country:'MX'},recipient:{name:'Sample Recipient'},currency:'MXN',
    shippingMethod:'standard',printArea:'default',fileUrl:'https://files.test/old'})
  await api.convertDraft('remote','remote-item','https://files.test/fresh')
  assert.deepEqual(calls[0],['/v4/orders:search','POST',{orderReferenceId:'job',limit:10}])
  assert.equal(calls[1][2].orderType,'draft')
  assert.equal(calls[1][2].orderReferenceId,'job')
  assert.equal(calls[1][2].customerReferenceId,'order')
  assert.deepEqual(calls[1][2].items[0],{itemReferenceId:'line',productUid:'uid',quantity:2,
    files:[{type:'default',url:'https://files.test/old'}]})
  assert.deepEqual(calls[2],['/v4/orders/remote','PATCH',{orderType:'order',
    items:[{id:'remote-item',files:[{type:'default',url:'https://files.test/fresh'}]}]}])
})

test('Gelato does not take an unrelated search match as an order', async () => {
  const api=gelatoAdapter('fixture-key',async ()=>Response.json({orders:[{id:'other',orderReferenceId:'unrelated'}]}))
  await assert.rejects(api.findOrder('job'),/gelato_reference_ambiguous/)
})


test('manufacturing is restricted to live purchases from Production', () => {
  const env=process.env
  const submission=env.ENABLE_PRODUCT_PROVIDER_SUBMISSION
  const vercel=env.VERCEL_ENV
  try {
    env.ENABLE_PRODUCT_PROVIDER_SUBMISSION='true'
    env.VERCEL_ENV='preview'
    assert.equal(productionEnabled('cs_live_fake'),false)
    env.VERCEL_ENV='production'
    assert.equal(productionEnabled('cs_test_fake'),false)
    assert.equal(productionEnabled(undefined),false)
    assert.equal(productionEnabled('cs_live_fake'),true)
    env.ENABLE_PRODUCT_PROVIDER_SUBMISSION='false'
    assert.equal(productionEnabled('cs_live_fake'),false)
  } finally {
    for (const [key,value] of Object.entries({ENABLE_PRODUCT_PROVIDER_SUBMISSION:submission,VERCEL_ENV:vercel})) {
      if (value===undefined) delete env[key]
      else env[key]=value
    }
  }
})

test('Gelato edits an existing draft without submitting or creating another order', async () => {
  const api=gelatoAdapter('fixture-key',async (url,options)=>{
    assert.equal(url,'https://order.gelatoapis.com/v4/orders/remote')
    assert.equal(options.method,'PUT')
    assert.equal(JSON.parse(options.body).orderType,'draft')
    return Response.json({id:'remote',orderType:'draft'})
  })
  assert.equal((await api.saveDraft({reference:'job',customerReference:'order',itemReference:'line',
    variantId:'uid',quantity:2,address:{country:'MX'},recipient:{name:'Sample Recipient'},
    currency:'MXN',shippingMethod:'standard',printArea:'default',fileUrl:'https://files.test/fresh'},'remote')).orderType,'draft')
})


test('Preview can use the regular Gelato credential for drafts while manufacturing stays blocked', () => {
  const settings={VERCEL_ENV:'preview',GELATO_API_KEY:'fixture',ENABLE_GELATO_DRAFTS:'true',
    ENABLE_PRODUCT_PROVIDER_SUBMISSION:'true'}
  const previous=Object.fromEntries(Object.keys(settings).map(key=>[key,process.env[key]]))
  try {
    Object.assign(process.env,settings)
    assert.equal(gelatoDraftEnabled(),true)
    assert.equal(productionEnabled('cs_live_fixture'),false)
    process.env.ENABLE_GELATO_DRAFTS='false'
    assert.equal(gelatoDraftEnabled(),false)
  } finally {
    for (const [key,value] of Object.entries(previous)) {
      if (value===undefined) delete process.env[key]
      else process.env[key]=value
    }
  }
})
