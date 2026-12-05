import {test} from 'bun:test'
import assert from 'node:assert/strict'
import {accountSections,artistSections,collectionTab,activeAccountSection} from './accountNavigation.js'
test('collector has all eight requested activities plus profile',()=>{
  assert.deepEqual(accountSections.map(s=>s.key),['profile','collection','offers','curations','purchases','auctions','boosts','favorites','comments'])
})
test('purchases opens existing second panel and favorites the third',()=>{
  assert.equal(collectionTab('orders'),1);assert.equal(collectionTab('favorites'),2)
  assert.equal(activeAccountSection('/collection','orders'),'purchases')
  assert.equal(activeAccountSection('/collection','favorites'),'favorites')
  assert.equal(collectionTab('unknown'),0)
})
test('artist initial workspace has only requested management areas and payments',()=>{
  assert.deepEqual(artistSections.map(s=>s.href),['/studio/artworks','/studio/products','/studio/product-studio','/studio/payments'])
  assert.equal(artistSections.some(s=>s.href.startsWith('/admin')),false)
})