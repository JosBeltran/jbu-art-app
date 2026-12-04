export const COOKIE_KEY = 'jbu-cookie-consent'
export const COOKIE_VERSION = '1.0'

// Scope temporary choices to this browser document, never to an SSR request.
const visitChoices = new WeakMap()
export function parseCookieConsent(raw) {
  try {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (value?.version !== COOKIE_VERSION || value.necessary !== true || typeof value.analytics !== 'boolean' || typeof value.marketing !== 'boolean' || !Number.isFinite(Date.parse(value.updated_at))) return null
    return value
  } catch { return null }
}
export function cookieChoice(analytics, marketing, now = new Date().toISOString()) {
  return { version: COOKIE_VERSION, necessary: true, analytics: analytics === true, marketing: marketing === true, updated_at: now }
}
export function readCookieConsent() {
  if (typeof window === 'undefined') return null
  const current = visitChoices.get(window)
  if (current) return current
  try { return parseCookieConsent(window.localStorage.getItem(COOKIE_KEY)) } catch { return null }
}
export function saveCookieConsent(analytics, marketing) {
  if (typeof window === 'undefined') return { consent: null, persisted: false }
  const consent = cookieChoice(analytics, marketing)
  // Latest explicit choice wins even when an older saved grant cannot be overwritten.
  visitChoices.set(window, consent)
  try {
    const raw = JSON.stringify(consent)
    window.localStorage.setItem(COOKIE_KEY, raw)
    return { consent, persisted: window.localStorage.getItem(COOKIE_KEY) === raw }
  } catch { return { consent, persisted: false } }
}
export function syncCookieConsent() {
  if (typeof window !== 'undefined') visitChoices.delete(window)
  return readCookieConsent()
}
export function allowsAnalytics() { return readCookieConsent()?.analytics === true }
