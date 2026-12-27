import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

// Exercise the server loaders without Next or a live service-role connection.
function loader(file, name, dependencies) {
  const source = readFileSync(new URL('../lib/' + file, import.meta.url), 'utf8')
  return runInNewContext(source.replace(/^(?:import |export \{).*$/gm, '').replace(/^export /gm, '') + '\n' + name, dependencies)
}

test('Merchant requests prices in every compact batch and keeps ordinary reads lean', async () => {
  const ids = Array.from({length: 161}, (_, id) => ({id}))
  const sizes=[]
  const readPublicPrintCatalog = loader('publicPrintCatalog.server.js', 'readPublicPrintCatalog', {
    cache: fn => fn, unstable_cache: fn => fn, cachePrintDetail: (_, fn) => fn,
    serviceClient: () => ({rpc: () => ({range: () => ids})}),
    checked: value => value, loadShippingSettings: () => ({globalCountries:['MX']}),
    resolveMediaUrl: () => '', hydrateFineArtVariants: async (_, shipping, batch, options) => {
      if(options.purchase)sizes.push(batch.length)
      return batch.map(id => ({id, artworkShipping:{}, gallery:[], entries:options.includePrices ? [id] : []}))
    },
  })
  const merchant = loader('googleMerchant.data.js', 'loadInputs', {
    FEED_ARTWORK_FIELDS:'id', readPublicPrintCatalog, serviceClient:()=>({}), loadShippingSettings:()=>({}),
    supabase:{from:()=>({select:()=>({order:()=>({range:()=>({data:[]})})})})},
  })
  const {catalog}=await merchant()
  assert.deepEqual(sizes,[100,61])
  assert.equal(catalog.error, undefined)
  assert.deepEqual(Array.from(catalog.rows.filter(row=>row.entries.length), row => row.id), ids.map(row => row.id))
  const ordinary = await readPublicPrintCatalog()
  assert.equal(ordinary.rows.length, ids.length)
  assert.ok(ordinary.rows.every(row => !row.entries.length))
})
