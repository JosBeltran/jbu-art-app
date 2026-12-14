import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { prepareDiscoveryPreviews, generateArtworkPrintAssets, previewArtworkPrintAssets, printAssetOptions, printStagingPath } from './printAssetGeneration.server.js'
import { printLayoutPolicy } from './printAssetLayout.js'
import { renderPrintAsset } from './printAssetRender.server.js'
import { PRINT_ASSET_SIZES, PRINT_MASTER_BUCKET } from './printAssetPresets.js'
import { publicPrintOptions } from './publicPrintCollection.js'
import { publicCollectionNavigation } from './publicNavigation.js'
import { hydratePrintCart } from './guestPrintCart.js'

const artwork = { id: '10000000-0000-0000-0000-000000000001', title: 'Ink study', sku: 'ink-study', primary_image_url: '/assets/original.jpg', availability_status: 'SOLD' }
const admin = '20000000-0000-0000-0000-000000000001'
const requestId = '30000000-0000-0000-0000-000000000001'
const config = { supabaseUrl: 'https://project.supabase.co', siteUrl: 'https://jbu.example' }

function fixture(input, { failPreview = false, sqlError = null } = {}) {
  const calls = []
  let generation
  const db = {
    from(table) {
      let requestLookup = false
      const q = {
        select: () => q, order: () => q, in: () => q,
        eq(key) { if (key === 'request_id') requestLookup = true; return q },
        then(resolve) { return Promise.resolve({ data: table === 'print_asset_generations' && requestLookup && generation ? [generation] : [] }).then(resolve) },
      }
      return q
    },
    storage: { from(bucket) {
      return {
        upload: async (path, body) => {
          calls.push(['upload', bucket, path, body.length])
          return bucket === 'artworks' && failPreview ? { error: { code: 'fixture' } } : {}
        },
        download: async path => { calls.push(['download', bucket, path]); return { data: new Blob([input]) } },
        remove: async paths => { calls.push(['remove', bucket, ...paths]); return {} },
        getPublicUrl: path => ({ data: { publicUrl: 'https://example.test/' + path } }),
      }
    } },
    rpc: async (name, payload) => {
      calls.push(['rpc', name, payload])
      if (name === 'set_artwork_print_activity') return {data:{id:payload._id,is_active:payload._active}}
      if (sqlError) return { error: sqlError }
      generation = {
        print_id: payload._new_print, artwork_id: artwork.id, generated_by: admin, size: payload._size,
        preview_image_url: payload._preview, effective_dpi: payload._dpi, layout: payload._layout, production_file_path: payload._master,
        production_status: payload._master ? 'MASTER_READY' : 'PREVIEW_ONLY',
      }
      return { data: generation }
    },
  }
  return { db, calls }
}

const makeInput = (width, height) => sharp({ create: { width, height, channels: 3, background: '#9852c3' } }).png().toBuffer()
const policy = printLayoutPolicy({})
const options = (overrides = {}) => printAssetOptions({
  requestId, master: true, sizes: ['A2'], edition: 'OPEN', source: 'primary', replace: false, ...overrides,
}, policy)
const approve = async (db, plan, fetchSource) => ({
  ...plan, ...(await previewArtworkPrintAssets(db, artwork, admin, plan, config, policy, { fetchSource })),
  allowInterpolation: true, acceptLowDpi: true,
})
const render = async () => ({ master: Buffer.from('master'), preview: Buffer.from('preview') })

test('A2 uses the artwork primary source, persists separate artifacts, and a retried request does not generate again', async () => {
  const input = await makeInput(4900, 6500)
  const { db, calls } = fixture(input)
  const fetchSource = async (url, settings) => {
    assert.equal(url.href, 'https://jbu.example/assets/original.jpg')
    assert.equal(settings.redirect, 'error')
    return new Response(input)
  }
  const approved = await approve(db, options(), fetchSource)
  const [result] = await generateArtworkPrintAssets(db, artwork, admin, approved, config, { fetchSource, render, policy })
  assert.equal(result.ok, true)
  assert.equal(result.size, 'A2')
  assert.match(result.preview, /print-previews\/.+\/preview\.webp$/)
  assert.equal(calls[0][1], PRINT_MASTER_BUCKET)
  assert.equal(calls[1][1], 'artworks')
  assert.equal(calls[2][2]._price, null)
  assert.equal(calls[2][2]._source.kind, 'primary')
  assert.deepEqual(await generateArtworkPrintAssets(db, artwork, admin, options(), config, {
    fetchSource: () => { throw new Error('unexpected fetch') }, render,
  }), [result])
  assert.equal(calls.length, 3)
})

test('A1 uses the scoped staged upload and removes it after saving', async () => {
  const input = await makeInput(8400, 6400)
  const { db, calls } = fixture(input)
  const approved = await approve(db, options({ sizes: ['A1'], source: 'upload' }))
  const [result] = await generateArtworkPrintAssets(db, artwork, admin, approved, config, {
    policy,
    render: async (buffer, geometry) => {
      const assets = await renderPrintAsset(buffer, geometry)
      const master = await sharp(assets.master).metadata()
      assert.deepEqual([master.width, master.height, master.density], [9933, 7016, 300])
      assert.equal((await sharp(assets.preview).metadata()).width, 808)
      assert.deepEqual(assets.preview, Buffer.from(approved.previews[0].image.split(',')[1], 'base64'))
      return assets
    },
  })
  const staging = printStagingPath(artwork.id, admin, requestId)
  assert.deepEqual(calls[0], ['download', PRINT_MASTER_BUCKET, staging])
  assert.deepEqual(calls.at(-1), ['remove', PRINT_MASTER_BUCKET, staging])
  assert.equal(result.ok, true)
  assert.equal(calls.find(call => call[0] === 'rpc')[2]._source.kind, 'upload')
})

test('rejects untrusted sources, and cleans attempted outputs after storage or confirmed SQL failure', async () => {
  const input = await makeInput(4900, 6200)
  const { db } = fixture(input)
  await assert.rejects(generateArtworkPrintAssets(db, { ...artwork, primary_image_url: 'https://wrong.example/file.jpg' },
    admin, options(), config, { fetchSource: () => assert.fail('unexpected external fetch') }), { code: 'unsupported_source_location' })
  for (const failure of [{ failPreview: true }, { sqlError: { code: '23514' } }]) {
    const instance = fixture(input, failure)
    const fetchSource = async () => new Response(input)
    const approved = await approve(instance.db, options(), fetchSource)
    const [result] = await generateArtworkPrintAssets(instance.db, artwork, admin, approved, config, { fetchSource, render, policy })
    assert.equal(result.ok, false)
    assert.deepEqual(instance.calls.filter(call => call[0] === 'remove').map(call => call[1]), [PRINT_MASTER_BUCKET, 'artworks'])
  }
})

test('public collection deep links select variants on one artwork print page and retain safe images', () => {
  const variants = ['A1', 'A2'].map((size, index) => ({
    id: requestId.slice(0, -1) + index, artwork_id: artwork.id, size, edition_type: 'OPEN', price: 1500, is_active: true,
    resolved_print_image_url: '/preview-' + size + '.webp', production_file_path: '/secret/master.jpg', artwork,
  }))
  const cards = publicPrintOptions([artwork], { [artwork.id]: {
    variants: [...variants, { ...variants[0], id: 'draft', is_active: false }], gallery: [],
  } })
  assert.equal(cards.length, 2)
  assert.equal(cards[0].image, '/preview-A1.webp')
  assert.deepEqual(cards.map(card => card.href), variants.map(variant =>
    '/prints/' + encodeURIComponent(artwork.sku) + '?variant=' + variant.id))
  assert.doesNotMatch(JSON.stringify(cards), /secret|master\.jpg/)
  assert.equal(hydratePrintCart([{ id: artwork.id, variantId: variants[0].id, quantity: 1 }], variants, 'OPEN', (es) => es)[0].image,
    '/preview-A1.webp')
  assert.deepEqual(publicCollectionNavigation((es) => es).map(item => item.href), [
    '/catalog',
    '/prints',
    '/collectors-gallery',
    '/about',
  ])
})


test('replacing a limited edition does not require entering its original edition size', () => {
  const target = '40000000-0000-0000-0000-000000000001'
  assert.equal(options({ edition: 'LIMITED', targets: { A2: target }, replace: true }).limit, null)
  assert.throws(() => options({ edition: 'LIMITED' }), { code: 'invalid_options' })
})


test('generation checks a current preview, low DPI and interpolation before writing any assets', async () => {
  const input = await makeInput(2630, 3700)
  const { db, calls } = fixture(input)
  const fetchSource = async () => new Response(input)
  const context = { fetchSource, render, policy }
  const plan = options({ mode: 'coverage' })
  const run = overrides => generateArtworkPrintAssets(db, artwork, admin, { ...plan, ...overrides }, config, context)
  const { previewKey } = await previewArtworkPrintAssets(db, artwork, admin, plan, config, policy, { fetchSource })
  assert.equal(calls.length, 0)
  await assert.rejects(run({}), { code: 'preview_changed' })
  await assert.rejects(run({ previewKey }), { code: 'quality_confirmation_required' })
  await assert.rejects(run({ previewKey, acceptLowDpi: true }), { code: 'interpolation_confirmation_required' })
  assert.equal(calls.length, 0)
  const [saved] = await run({ previewKey, acceptLowDpi: true, allowInterpolation: true })
  assert.equal(saved.ok, true)
  const payload = calls.find(call => call[0] === 'rpc')[2]
  assert.equal(Math.round(payload._layout.effectiveDpi), 167)
  assert.ok(payload._layout.marginsMm.left >= 10)
})

test('A2 and A1 preview-only creation for a historical artwork does not render or store a master', async () => {
  const input = await makeInput(2200, 2850)
  const historical = { ...artwork, is_historical_version: true }
  const fetchSource = async () => new Response(input)
  for (const size of ['A2', 'A1']) {
    const { db, calls } = fixture(input)
    const plan = printAssetOptions({ requestId, sizes: [size], edition: 'OPEN', source: 'primary', replace: false }, policy)
    assert.equal(plan.master, false)
    const { previewKey } = await previewArtworkPrintAssets(db, historical, admin, plan, config, policy, { fetchSource })
    const [result] = await generateArtworkPrintAssets(db, historical, admin, { ...plan, previewKey, allowInterpolation: true },
      config, { fetchSource, policy, render: () => assert.fail('production rendering is disabled') })
    assert.equal(result.productionStatus, 'PREVIEW_ONLY')
    assert.deepEqual(calls.filter(call => call[0] === 'upload').map(call => call[1]), ['artworks'])
    const payload = calls.find(call => call[0] === 'rpc')[2]
    assert.equal(payload._master, null)
    assert.equal(payload._layout.size, size)
    assert.equal(payload._layout.algorithmVersion, 1)
    assert.equal(payload._layout.normalizedPlacement.width, payload._layout.artworkWidth / payload._layout.width)
    assert.equal(payload._layout.minimumEffectiveDpi, 240)
  }
})

test('A3 uses the existing render flow, while a low-resolution master is rejected before storage',async()=>{
  const input=await makeInput(3200,4500)
  const prepared=fixture(input)
  const fetchSource=async()=>new Response(input)
  const request=await approve(prepared.db,options({sizes:['A3']}),fetchSource)
  const [saved]=await generateArtworkPrintAssets(prepared.db,artwork,admin,request,config,{fetchSource,render,policy})
  assert.equal(saved.size,'A3')
  assert.equal(saved.productionStatus,'MASTER_READY')
  const small=await makeInput(400,560)
  const low=fixture(small)
  const fetchSmall=async()=>new Response(small)
  const approved=await approve(low.db,options({sizes:['A3'],mode:'coverage'}),fetchSmall)
  await assert.rejects(generateArtworkPrintAssets(low.db,artwork,admin,approved,config,{fetchSource:fetchSmall,render,policy}),
    {code:'insufficient_source_dpi'})
  assert.equal(low.calls.length,0)
})

test('coverage creates only selected previews, reuses a draft and retries activation without rewriting assets', async () => {
  const input = await makeInput(1000, 1400)
  const { db, calls } = fixture(input)
  const rpc = db.rpc
  const draft = {
    id: '40000000-0000-0000-0000-000000000001', size_code:'A1', finish:'FINE_ART', edition_type:'OPEN',
    orientation:'portrait', border_unit:'percent', border_value:5, is_active:false,
    preview_is_prepared:true, image_url:'https://example.test/prepared.webp',
  }
  const variants = [draft]
  db.from = table => {
    const q = {
      select:()=>q, eq:()=>q, order:()=>q,
      then:resolve=>Promise.resolve({data:table==='artwork_prints' ? variants : []}).then(resolve),
    }
    return q
  }
  let failActivation = true
  db.rpc = async (name, payload) => {
    if (name === 'set_artwork_print_activity') {
      const row = variants.find(row=>row.id===payload._id)
      if (row !== draft && failActivation) return { error:{ message:'temporary' } }
      row.is_active = true
      return { data:{ id:row.id,is_active:true } }
    }
    const result = await rpc(name,payload)
    variants.push({
      ...draft, id:result.data.print_id, size_code:payload._size, image_url:payload._preview, is_active:false,
      border_value:payload._layout.borderSpec.value,
    })
    return result
  }
  const request = { requestId, border:5, sizes:['A0','A1','A2'] }
  const service = (body, subject=artwork) => prepareDiscoveryPreviews(db, subject, admin, body, config, policy,
    { fetchSource:async()=>new Response(input) })
  const preview = await service({ ...request, action:'coverage_preview' })
  assert.deepEqual(preview.rows.map(row=>row.status), ['generate','activate','generate'])
  assert.ok(preview.rows[0].image.startsWith('data:image/webp'))
  assert.equal(preview.rows[1].image, draft.image_url)
  assert.equal(calls.length, 0)
  const save = { ...request, action:'coverage_save', previewKey:preview.previewKey, selected:['A1','A2'] }
  await assert.rejects(service({...save,previewKey:'other'}), {code:'preview_changed'})
  await assert.rejects(service(save,{...artwork,is_historical_version:true,allows_prints:false}), {code:'print_parent_disabled'})
  const first = await service(save)
  assert.deepEqual(first.rows.map(row=>[row.size,row.ok]), [['A1',true],['A2',false]])
  assert.equal(first.rows[1].error,'activation_failed')
  failActivation = false
  const retry = await service(save)
  assert.deepEqual(retry.rows.map(row=>[row.size,row.ok]), [['A1',true],['A2',true]])
  assert.equal(calls.length, 2)
  assert.equal(calls[0][1], 'artworks')
  assert.equal(calls[1][2]._size, 'A2')
  assert.equal(calls[1][2]._master, null)

  const custom = { ...request, requestId:'30000000-0000-0000-0000-000000000002', border:17.5, sizes:['A0','40X50CM','55X85CM'] }
  const customPreview = await service({ ...custom, action:'coverage_preview' })
  assert.ok(customPreview.rows[0].effectiveDpi > preview.rows[0].effectiveDpi)
  assert.deepEqual(customPreview.rows.map(row=>row.size),custom.sizes)
  const customResult = await service({ ...custom, action:'coverage_save', previewKey:customPreview.previewKey, selected:['40X50CM','55X85CM'] })
  assert.deepEqual(customResult.rows.map(row=>[row.size,row.ok]),[['40X50CM',true],['55X85CM',true]])
  assert.deepEqual([calls.at(-1)[2]._layout.paperWidthMm,calls.at(-1)[2]._layout.paperHeightMm],[550,850])
  assert.equal(calls.at(-1)[2]._layout.borderSpec.value,17.5)
  assert.equal(calls.at(-1)[2]._master,null)
  await assert.rejects(service({ ...custom, border:50, action:'coverage_preview' }), {code:'invalid_options'})
})

test('all photography previews can be prepared and saved in one batch with one source read per action', async () => {
  const sizes=['20X30CM','30X45CM','40X60CM','60X90CM','50X50CM','70X70CM','60X80CM','40X50CM','40X80CM']
  const input=await makeInput(1200,800)
  const {db,calls}=fixture(input)
  let reads=0
  const fetchSource=async()=>{reads++;return new Response(input)}
  const plan=options({sizes,mode:'preset',border_unit:'percent',border_value:10,master:false,orientation:'portrait'})
  const approved=await approve(db,plan,fetchSource)
  assert.equal(reads,1)
  assert.deepEqual(approved.previews.map(row=>row.size),sizes)
  assert.deepEqual(calls,[])
  const results=await generateArtworkPrintAssets(db,artwork,admin,approved,config,{
    fetchSource,policy,render:()=>{throw new Error('preview-only action must not render a master')},
  })
  assert.equal(reads,2)
  assert.deepEqual(results.map(row=>[row.size,row.productionStatus]),sizes.map(size=>[size,'PREVIEW_ONLY']))
  assert.equal(calls.filter(row=>row[0]==='upload' && row[1]===PRINT_MASTER_BUCKET).length,0)
  assert.deepEqual(calls.filter(row=>row[1]==='set_artwork_print_activity').map(row=>row[2]),
    results.map(row=>({_id:row.printId,_active:true})))
  assert.equal(calls.filter(row=>row[1]==='commit_print_asset_revision').length,sizes.length)

  const all=await previewArtworkPrintAssets(db,artwork,admin,{...plan,sizes:Object.keys(PRINT_ASSET_SIZES)},
    config,policy,{fetchSource})
  assert.equal(reads,3)
  assert.equal(all.previews.length,19)
  const bytes=Buffer.from(all.previews[0].image.split(',')[1],'base64')
  const thumbnail=await sharp(bytes).metadata()
  assert.equal(Math.max(thumbnail.width,thumbnail.height),560+88)
})

test('prepare missing 5% preview in place only after reviewing the same source and layout', async()=>{
  const {prepareMissingPreview}=await import('./printAssetGeneration.server.js')
  const source=await sharp({create:{width:500,height:700,channels:3,background:'black'}}).png().toBuffer()
  const print={id:requestId,artwork_id:artwork.id,image_url:artwork.primary_image_url,is_active:true,edition_type:'OPEN',
    size_code:'A1',border_unit:'percent',border_value:5,orientation:'portrait',preview_is_prepared:false}
  const writes=[]
  const db={from(){return this},select(){return this},eq(){return this},maybeSingle:()=>({data:print}),limit:()=>({data:[]}),
    storage:{from(bucket){assert.equal(bucket,'artworks');return {upload(path,buffer){writes.push(buffer);return {}},
      getPublicUrl(path){return {data:{publicUrl:'https://example.org/'+path}}}}}},
    rpc(name,args){assert.equal(name,'refresh_artwork_print_preview');assert.equal(args._print,print.id);return {data:0}}}
  const act=(previewKey)=>prepareMissingPreview(db,artwork,{printId:print.id,action:previewKey?'save_missing_preview':'review_missing_preview',previewKey},
    config,printLayoutPolicy(),{fetchSource:async()=>new Response(source)})
  const result=await act()
  print.border_value=10
  await assert.rejects(act(result.previewKey),{code:'preview_changed'})
  print.border_value=5
  print.is_active=false
  await assert.rejects(act(result.previewKey),{code:'preview_changed'})
  print.is_active=true
  assert.equal(writes.length,0)
  await act(result.previewKey)
  assert.equal(writes.length,1)
  assert.equal(writes[0].toString('base64'),result.image.split(',')[1])
  const {data,info}=await sharp(writes[0]).greyscale().raw().toBuffer({resolveWithObject:true})
  assert.ok(data[360*info.width+20]>248 && data[360*info.width+35]<8)
  print.preview_is_prepared=true
  print.image_url='/assets/previous.webp'
  const again=await act()
  assert.equal(again.image,result.image)
  print.border_unit='mm'
  await assert.rejects(act(again.previewKey),{code:'preview_changed'})
  assert.notEqual((await act()).image,result.image)
  print.print_gallery_image_id=requestId
  await assert.rejects(act(),{code:'preview_changed'})
})

test('a blocked preset stays saved and a replay never reactivates an existing print', async () => {
  const input = await makeInput(640, 800)
  const { db } = fixture(input)
  const fetchSource = async () => new Response(input)
  const plan = await approve(db, options({ mode:'preset', master:false, border_unit:'percent', border_value:5 }), fetchSource)
  const commit = db.rpc
  let attempts = 0
  db.rpc = async (name, payload) => {
    if (name !== 'set_artwork_print_activity') return commit(name, payload)
    attempts++
    return { error:{ message:'print_parent_disabled' } }
  }
  const generate = () => generateArtworkPrintAssets(db, artwork, admin, plan, config, { fetchSource, policy })
  const [saved] = await generate()
  assert.equal(saved.ok, true)
  assert.equal(saved.activationWarning, 'print_parent_disabled')
  assert.equal((await generate())[0].printId, saved.printId)
  assert.equal(attempts, 1)
})
