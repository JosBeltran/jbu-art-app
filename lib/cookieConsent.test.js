import { test } from 'node:test'
import assert from 'node:assert/strict'
import { COOKIE_KEY, cookieChoice, readCookieConsent, saveCookieConsent, syncCookieConsent, allowsAnalytics } from './cookieConsent.js'
function withBrowser(storage, run) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: storage })
  try { run() } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else delete globalThis.window
  }
}
function memoryStorage() {
  const values = new Map()
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) }
}
const denied = { get localStorage() { throw new DOMException('Denied', 'SecurityError') } }
test('denied storage starts with no optional consent', () => withBrowser(denied, () => {
  syncCookieConsent()
  assert.equal(readCookieConsent(), null)
  assert.equal(allowsAnalytics(), false)
}))
test('necessary-only choice closes the decision with optional services off even if storage is denied', () => withBrowser(denied, () => {
  const saved = saveCookieConsent(false, false)
  assert.equal(saved.persisted, false)
  assert.equal(readCookieConsent()?.necessary, true)
  assert.equal(readCookieConsent()?.analytics, false)
  assert.equal(readCookieConsent()?.marketing, false)
}))
test('explicit acceptance works during the visit with denied storage', () => withBrowser(denied, () => {
  const saved = saveCookieConsent(true, true)
  assert.equal(saved.persisted, false)
  assert.equal(allowsAnalytics(), true)
  assert.equal(readCookieConsent()?.marketing, true)
}))
test('withdrawal overrides an older saved acceptance when writes fail', () => {
  const previousGrant = JSON.stringify(cookieChoice(true, true))
  withBrowser({ localStorage: { getItem: () => previousGrant, setItem() { throw new DOMException('Full', 'QuotaExceededError') } } }, () => {
    assert.equal(allowsAnalytics(), true)
    assert.equal(saveCookieConsent(false, false).persisted, false)
    assert.equal(allowsAnalytics(), false)
    assert.equal(readCookieConsent()?.marketing, false)
  })
})
test('configured categories remain independent when storage is denied', () => withBrowser(denied, () => {
  saveCookieConsent(false, true)
  assert.equal(allowsAnalytics(), false)
  assert.equal(readCookieConsent()?.marketing, true)
}))
test('a later explicit refusal disables a temporary grant', () => withBrowser(denied, () => {
  saveCookieConsent(true, true)
  saveCookieConsent(false, false)
  assert.equal(allowsAnalytics(), false)
  assert.equal(readCookieConsent()?.marketing, false)
}))
test('available storage persists and reads back consent after document memory is cleared', () => withBrowser({ localStorage: memoryStorage() }, () => {
  assert.equal(saveCookieConsent(true, false).persisted, true)
  assert.equal(syncCookieConsent()?.analytics, true)
  assert.equal(readCookieConsent()?.marketing, false)
}))
test('silently discarded writes are not reported as persisted', () => withBrowser({ localStorage: { setItem() {}, getItem: () => null } }, () => {
  assert.equal(saveCookieConsent(false, false).persisted, false)
  assert.equal(readCookieConsent()?.necessary, true)
}))
test('new browser documents do not inherit temporary consent', () => {
  withBrowser(denied, () => saveCookieConsent(true, true))
  withBrowser({ get localStorage() { throw new Error('Denied') } }, () => {
    assert.equal(allowsAnalytics(), false)
    assert.equal(readCookieConsent(), null)
  })
})
test('cross-tab withdrawal replaces the local cached acceptance', () => {
  const localStorage = memoryStorage()
  withBrowser({ localStorage }, () => {
    saveCookieConsent(true, true)
    localStorage.setItem(COOKIE_KEY, JSON.stringify(cookieChoice(false, false)))
    assert.equal(syncCookieConsent()?.analytics, false)
    assert.equal(allowsAnalytics(), false)
  })
})
test('SSR never stores or inherits browser consent', () => {
  assert.equal(typeof window, 'undefined')
  assert.deepEqual(saveCookieConsent(true, true), { consent: null, persisted: false })
  assert.equal(readCookieConsent(), null)
  assert.equal(allowsAnalytics(), false)
})
