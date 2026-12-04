import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readPromoStorage, writePromoStorage } from './promoStorage.js'

function withWindow(value, run) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { configurable: true, value })
  try { run() } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else delete globalThis.window
  }
}

for (const area of ['localStorage', 'sessionStorage']) {
  test(`${area} blocked property access does not throw`, () => {
    withWindow({ get [area]() { throw new DOMException('Access denied', 'SecurityError') } }, () => {
      assert.equal(readPromoStorage(area, 'jbu-welcome-promo-dismissed'), null)
      assert.equal(writePromoStorage(area, 'jbu-welcome-promo-dismissed', '1'), false)
    })
  })
  test(`${area} denied reads and quota writes do not throw`, () => {
    withWindow({ [area]: {
      getItem() { throw new DOMException('Access denied', 'SecurityError') },
      setItem() { throw new DOMException('Full', 'QuotaExceededError') },
    } }, () => {
      assert.equal(readPromoStorage(area, 'jbu-welcome-promo-dismissed'), null)
      assert.equal(writePromoStorage(area, 'jbu-welcome-promo-dismissed', '1'), false)
    })
  })
  test(`${area} available persistence reads back the stored dismissal`, () => {
    const values = new Map()
    withWindow({ [area]: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) } }, () => {
      assert.equal(readPromoStorage(area, 'jbu-welcome-promo-dismissed'), null)
      assert.equal(writePromoStorage(area, 'jbu-welcome-promo-dismissed', '1796396340000'), true)
      assert.equal(readPromoStorage(area, 'jbu-welcome-promo-dismissed'), '1796396340000')
    })
  })
}

test('SSR without window returns unavailable persistence', () => {
  assert.equal(typeof window, 'undefined')
  assert.equal(readPromoStorage('localStorage', 'dismissed'), null)
  assert.equal(writePromoStorage('sessionStorage', 'dismissed', '1'), false)
})
