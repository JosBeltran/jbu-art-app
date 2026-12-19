'use client'

import { useEffect, useState } from 'react'
import Script from 'next/script'
import { useCookieConsent } from '@/components/consent/CookieConsent'
import { supabase } from '@/lib/supabaseClient'
import { consentDestination } from '@/lib/legalConsent.client'
import { offerGoogleAccount, skipOneTap } from '@/lib/googleOneTap'

const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID

export default function GoogleOneTap() {
  const { consent } = useCookieConsent()
  const [guest, setGuest] = useState(false)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!clientId || !consent || skipOneTap()) return
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') setGuest(!session)
      else if (session || event === 'SIGNED_OUT') setGuest(false)
    })
    return () => subscription.unsubscribe()
  }, [consent])

  useEffect(() => {
    if (!guest || !ready || !consent) return
    const googleId = window.google?.accounts?.id
    let live = true
    offerGoogleAccount({
      auth: supabase.auth, googleId, clientId, active: () => live,
      finish: async user => {
        const next = location.pathname + location.search + location.hash
        const target = await consentDestination(user, next)
        if (next === location.pathname + location.search + location.hash) location.replace(target)
      },
    }).catch(() => { /* Optional prompt may be blocked by the browser. */ })
    return () => { live = false; googleId?.cancel() }
  }, [guest, ready, consent])

  if (!clientId || !guest || !consent) return null
  return <Script src="https://accounts.google.com/gsi/client" strategy="afterInteractive"
    onReady={() => setReady(true)} onError={() => setGuest(false)} />
}
