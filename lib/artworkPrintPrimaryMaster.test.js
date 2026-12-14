import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { artworkPrintMasterGeometry, artworkPrintPrimaryMaster } from './artworkPrintPrimaryMaster.server.js'

test('generation uses the saved landscape orientation and 5% border for A2', () => {
  const geometry = artworkPrintMasterGeometry({
    size_code: 'A2', orientation: 'landscape', border_unit: 'percent', border_value: 5,
  }, { width: 7200, height: 5000 })
  assert.deepEqual([geometry.paperWidthMm, geometry.paperHeightMm], [594, 420])
  assert.equal(geometry.outputDpi, 300)
  assert.ok(Object.values(geometry.marginsMm).every(mm => mm >= 20.9))
})

test('primary image generation waits for approval and commits to the existing Artwork Print', async () => {
  const image = await sharp({ create: { width: 1500, height: 1900, channels: 3, background: 'navy' } }).png().toBuffer()
  const uploads = []
  const commits = []
  const print = { id: 'print-under-review', artwork_id: 'artwork', size_code: 'A6', orientation: 'portrait',
    border_unit: 'percent', border_value: 5, paper_type: 'Fine Art' }
  const db = {
    from() {
      const query = {
        select: () => query, eq: () => query,
        single: async () => ({ data: { id: print.artwork_id, primary_image_url: '/assets/original.png' } }),
      }
      return query
    },
    storage: {
      getBucket: async () => ({ data: { public: false } }),
      from(bucket) {
        return {
          upload: async (path) => { uploads.push({ bucket, path }); return {} },
          getPublicUrl: path => ({ data: { publicUrl: 'https://project.supabase.co/' + path } }),
        }
      },
    },
    rpc: async (name, args) => { commits.push({ name, args }); return { data: { revisionId: 'generated' } } },
  }
  const config = { siteUrl: 'https://jbu.example', supabaseUrl: 'https://project.supabase.co' }
  const dependencies = { fetchSource: async url => {
    assert.equal(url.href, 'https://jbu.example/assets/original.png')
    return new Response(image)
  } }
  const inspect = await artworkPrintPrimaryMaster(db, print, null, 'admin', { action: 'inspect_primary' }, config, dependencies)
  assert.deepEqual(inspect.errors, [])
  assert.match(inspect.image, /^data:image\/webp;base64,/)
  await assert.rejects(artworkPrintPrimaryMaster(db, print, null, 'admin', {
    action: 'generate', key: 'stale', confirm: true,
  }, config, dependencies), { code: 'preview_changed' })
  assert.deepEqual(uploads, [])
  const result = await artworkPrintPrimaryMaster(db, print, null, 'admin', {
    action: 'generate', key: inspect.key, confirm: true,
  }, config, dependencies)
  assert.equal(result.printId, print.id)
  assert.equal(uploads[0].bucket, 'print-masters')
  assert.equal(commits[0].name, 'commit_prepared_print_files')
  assert.equal(commits[0].args._print, print.id)
  assert.equal(commits[0].args._layout.orientation, 'portrait')
  assert.equal(commits[0].args._source.kind, 'primary')
})

test('primary preset review reuses the saved preview but generation rechecks the file', async()=>{
  const {createHash}=await import('node:crypto')
  const config={siteUrl:'https://jbu.example',supabaseUrl:'https://project.supabase.co'}
  const artwork={id:'art',primary_image_url:'/assets/primary.png'}
  const db={from(){
    const q={select:()=>q,eq:()=>q,single:async()=>({data:artwork})}
    return q
  }}
  const print={id:'print',artwork_id:'art',size_code:'40X50CM',
    image_url:config.supabaseUrl+'/storage/v1/object/public/artworks/print-previews/art/40x50cm/request/attempt/preview.webp'}
  const revision={revision_id:'rev',print_id:print.id,artwork_id:'art',size:print.size_code,
    preview_image_url:print.image_url,production_status:'PREVIEW_ONLY',
    layout:{algorithmVersion:1,mode:'preset',interpolationApproved:true,fitStrategy:'contain',width:4724,height:5906,
      effectiveDpi:538,minimumEffectiveDpi:0,marginsMm:{left:60,right:60}},
    source_image_ref:{kind:'primary',url:artwork.primary_image_url,sha256:'a'.repeat(64)}}
  let reads=0
  const run=options=>artworkPrintPrimaryMaster(db,print,revision,'admin',options,config,{
    fetchSource:async()=>{reads++;return new Response(null,{status:404})},
  })
  const review=await run({action:'inspect_primary'})
  assert.equal(reads,0)
  assert.equal(review.image,print.image_url)
  assert.equal(review.key,createHash('sha256').update('rev').update('a'.repeat(64)).digest('hex'))
  assert.deepEqual(review.marginsMm,revision.layout.marginsMm)
  await assert.rejects(run({action:'generate',key:review.key,confirm:true}),e=>e.code==='source_unavailable')
  await assert.rejects(run({action:'inspect_primary',forceInspection:true}),e=>e.code==='source_unavailable')
  artwork.primary_image_url='/assets/replaced.png'
  await assert.rejects(run({action:'inspect_primary'}),e=>e.code==='source_unavailable')
  assert.equal(reads,3)
})


test('direct generation preserves actual source DPI on manual approval',async()=>{
  const {queuedReviewKey}=await import('./masterApproval.server.js')
  const image=await sharp({create:{width:220,height:330,channels:3,background:'navy'}}).png().toBuffer()
  const print={id:'p',artwork_id:'a',size_code:'A6',orientation:'portrait',border_unit:'percent',border_value:10}
  let committed
  const db={
    from(){
      const q={select:()=>q,eq:()=>q,single:async()=>({data:{id:'a',primary_image_url:'/assets/source.png'}})}
      return q
    },
    storage:{getBucket:async()=>({data:{public:false}}),from:()=>({upload:async()=>({}),
      getPublicUrl:()=>({data:{publicUrl:'https://project.supabase.co/preview'}})})},
    rpc:async(name,args)=>{committed=args;return {data:{revisionId:'saved'}}},
  }
  const run=options=>artworkPrintPrimaryMaster(db,print,null,'admin',options,
    {siteUrl:'https://jbu.example',supabaseUrl:'https://project.supabase.co'},{fetchSource:async()=>new Response(image)})
  const inspect=await run({action:'inspect_primary'})
  assert.deepEqual(inspect.errors,['insufficient_resolution'])
  const save=accept=>run({action:'generate',confirm:true,key:queuedReviewKey(inspect.key,'admin',accept)})
  await assert.rejects(save(false),{code:'insufficient_resolution'})
  assert.equal(committed,undefined)
  await save(true)
  assert.equal(committed._source.lowDpiApproval.sourceDpi,inspect.effectiveDpi)
  assert.equal(committed._source.sourceEffectiveDpi,inspect.effectiveDpi)
})
