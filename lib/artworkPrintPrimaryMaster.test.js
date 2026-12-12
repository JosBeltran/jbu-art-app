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
