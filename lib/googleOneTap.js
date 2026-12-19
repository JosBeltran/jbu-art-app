const key = 'jbu:one-tap-shown'
let attempted = false

export function skipOneTap() {
  if (attempted || !window.crypto?.subtle || new URLSearchParams(window.location.search).has('code') ||
      /access_token=|error_description=/.test(window.location.hash)) return true
  try { return window.sessionStorage.getItem(key) === '1' } catch { return false }
}

export async function offerGoogleAccount({ auth, googleId, clientId, active, finish }) {
  if (!clientId || !googleId || skipOneTap()) return
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce))
  const hashed = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
  const signedOut = async () => {
    const { data, error } = await auth.getSession()
    return !error && !data.session && active()
  }
  if (!(await signedOut()) || skipOneTap()) return
  attempted = true
  try { window.sessionStorage.setItem(key, '1') } catch { /* document guard remains */ }
  let used = false
  googleId.initialize({
    client_id: clientId, nonce: hashed, auto_select: false,
    callback: async ({ credential }) => {
      if (!active() || used || !credential) return
      used = true
      try {
        if (!(await signedOut())) return
        const { data, error } = await auth.signInWithIdToken({ provider:'google', token:credential, nonce })
        if (error || !data.user) throw new Error('Sign-in failed')
        await finish(data.user)
      } catch {
        console.warn('[auth] Google One Tap unavailable. Manual sign-in remains available.')
      }
    },
  })
  googleId.prompt()
}
