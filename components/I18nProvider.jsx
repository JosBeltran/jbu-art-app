'use client'

import { useSearchParams } from 'next/navigation'
import { merchantContext, leaveMerchantContext } from '@/lib/market'

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabaseClient'

import { LANGUAGES, languageFromLocales } from '@/lib/localization'
import { INVENTORY_PREFERENCE_KEY } from '@/lib/adminArtworkInventory'
export { LANGUAGES, languageFromLocales, currencyFromLocales } from '@/lib/localization'
const I18nContext = createContext({
  lang: 'en',
  setLang: (_next) => {},
  toggleLang: () => {},
  t: (es, en) => en ?? es,
  locale: 'en-US',
  browserRegions: [],
  userPreferences: {},
  savePreference: async (_field, _value) => false,
  preferencesReady: false,
  authenticated: false,
  authUserId: null,
})
export function browserLocales() {
  if (typeof navigator === 'undefined') return []
  return navigator.languages?.length ? Array.from(navigator.languages) : [navigator.language].filter(Boolean)
}

export function I18nProvider({ children, initialLocales = [], initialLanguage = null }) {
  const [browserPreference, setBrowserPreference] = useState(() => languageFromLocales(initialLocales))
  const [browserRegions, setBrowserRegions] = useState(initialLocales)
  const [authUser, setAuthUser] = useState(null)
  const [userPreferences, setUserPreferences] = useState({})
  const [manualLang, setManualLang] = useState(null)
  const [preferencesReady, setPreferencesReady] = useState(false)

  useEffect(() => {
    const locales = browserLocales()
    setBrowserRegions(locales)
    setBrowserPreference(languageFromLocales(locales))
    let mounted = true
    const sync = async (user) => {
      if (!mounted) return
      setAuthUser(user || null)
      setUserPreferences(user ? {
        language: LANGUAGES.includes(user.user_metadata?.jbu_language) ? user.user_metadata.jbu_language : null,
        currency: ['MXN', 'USD'].includes(user.user_metadata?.jbu_currency) ? user.user_metadata.jbu_currency : null,
      } : {})
      setManualLang(null)
      setPreferencesReady(true)
      const savedLanguage = user?.user_metadata?.jbu_language
      if (LANGUAGES.includes(savedLanguage)) {
        document.cookie = `jbu-lang=${savedLanguage}; Path=/; Max-Age=31536000; SameSite=Lax`
      } else {
        document.cookie = 'jbu-lang=; Path=/; Max-Age=0; SameSite=Lax'
      }
    }
    supabase.auth.getUser().then(({ data }) => sync(data?.user)).catch(() => sync(null))
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') sync(session?.user)
    })
    return () => { mounted = false; listener?.subscription?.unsubscribe() }
  }, [])

  const savePreference = useCallback(async (field, value) => {
    if (!authUser) return false
    const key = {
      language: 'jbu_language',
      currency: 'jbu_currency',
      artwork_inventory: INVENTORY_PREFERENCE_KEY,
    }[field]
    if (!key) return false
    const { error } = await supabase.auth.updateUser({ data: { [key]: value } })
    if (error) console.error('Could not save account preference:', error.message)
    return !error
  }, [authUser])

  const merchant=merchantContext(useSearchParams())
  const lang = merchant?.lang || manualLang || userPreferences.language || (!preferencesReady && LANGUAGES.includes(initialLanguage) ? initialLanguage : browserPreference)
  const setLang = useCallback((next) => {
    if (!LANGUAGES.includes(next)) return
    leaveMerchantContext()
    setManualLang(next)
    setUserPreferences((current) => ({ ...current, language: next }))
    try { if (authUser) document.cookie = `jbu-lang=${next}; Path=/; Max-Age=31536000; SameSite=Lax` } catch { /* cookies unavailable */ }
    void savePreference('language', next)
  }, [savePreference, authUser])
  const toggleLang = useCallback(() => setLang(lang === 'es' ? 'en' : 'es'), [lang, setLang])
  const t = useCallback((es, en) => (lang === 'en' && en != null ? en : es), [lang])
  const locale = lang === 'es' ? 'es-MX' : 'en-US'
  useEffect(() => { document.documentElement.lang = lang }, [lang])

  const value = useMemo(() => ({
    lang, setLang, toggleLang, t, locale, browserRegions, userPreferences,
    savePreference, preferencesReady, authenticated: Boolean(authUser), authUserId: authUser?.id ?? null,
  }), [lang, setLang, toggleLang, t, locale, browserRegions, userPreferences, savePreference, preferencesReady, authUser])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n() {
  const context = useContext(I18nContext)
  return context
}

export function I18nLanguageOverride({ language, children }) {
  const current = useI18n()
  const value = useMemo(() => ({
    ...current,
    lang: language,
    locale: language === 'en' ? 'en-US' : 'es-MX',
    t: (es, en) => language === 'en' ? en ?? es : es,
  }), [current, language])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function localized(record, field, lang) {
  if (!record) return ''
  if (lang === 'en') {
    const en = record[`${field}_en`]
    if (en != null && String(en).trim() !== '') return en
  }
  return record[field] ?? ''
}

export function useLocalized() {
  const { lang } = useI18n()
  return useCallback((record, field) => localized(record, field, lang), [lang])
}
