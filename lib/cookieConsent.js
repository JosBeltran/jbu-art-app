export const COOKIE_KEY = 'jbu-cookie-consent'
export const COOKIE_VERSION = '1.0'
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
let temporaryConsent = null

function readConsentCookie() {
  try {
    const entry = document.cookie.split(';').map(part => part.trim())
      .find(part => part.startsWith(COOKIE_KEY + '='))
    return entry ? decodeURIComponent(entry.slice(COOKIE_KEY.length + 1)) : null
  } catch { return null }
}

export function readCookieConsent() {
  if (typeof window === 'undefined') return null
  if (temporaryConsent) return temporaryConsent
  let local = null
  try { local = parseCookieConsent(window.localStorage.getItem(COOKIE_KEY)) } catch {}
  const cookie = parseCookieConsent(readConsentCookie())
  return cookie && (!local || Date.parse(cookie.updated_at) >= Date.parse(local.updated_at)) ? cookie : local
}

export function saveCookieConsent(choice) {
  const raw = JSON.stringify(choice)
  temporaryConsent = null
  try {
    window.localStorage.setItem(COOKIE_KEY, raw)
    if (window.localStorage.getItem(COOKIE_KEY) === raw) {
      try { document.cookie = COOKIE_KEY + '=; Path=/; Max-Age=0; SameSite=Lax' } catch {}
      return true
    }
  } catch {}

  try {
    const secure = window.location.protocol === 'https:' ? '; Secure' : ''
    document.cookie = COOKIE_KEY + '=' + encodeURIComponent(raw) + '; Path=/; Max-Age=31536000; SameSite=Lax' + secure
    if (readConsentCookie() === raw) return true
  } catch {}

  temporaryConsent = cookieChoice(false, false)
  return false
}

export function allowsAnalytics() { return readCookieConsent()?.analytics === true }
