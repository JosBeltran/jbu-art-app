import { isGoogleUser, hasCurrentLegalConsent } from './lib/legalConsent'
import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || '',
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          response = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const url = request.nextUrl.clone()

  const publicConsentPaths = ['/', '/landing', '/contact', '/production', '/catalog', '/prints', '/track-order', '/guest-orders', '/collectors-gallery', '/series', '/artwork', '/terms', '/privacy', '/cookies', '/info', '/verify', '/auth', '/consent', '/reset-password']
  const publicPath = publicConsentPaths.some((path) => path === url.pathname || (path !== '/' && url.pathname.startsWith(`${path}/`)))
  if (user && isGoogleUser(user) && !publicPath) {
    const result = await supabase.rpc('get_my_legal_consent')
    if (result.error || !hasCurrentLegalConsent(result.data?.[0])) {
      const consentUrl = new URL('/consent', request.url)
      consentUrl.searchParams.set('next', `${url.pathname}${url.search}`)
      const redirect = NextResponse.redirect(consentUrl)
      response.cookies.getAll().forEach(cookie => redirect.cookies.set(cookie))
      return redirect
    }
  }

  // 1. Redirigir usuarios logueados lejos de /login y /signup
  if ((url.pathname === '/login' || url.pathname === '/signup') && user) {
    const requestedNext = url.searchParams.get('redirect') || url.searchParams.get('next')
    const destination = requestedNext?.startsWith('/') && !requestedNext.startsWith('//')
      ? requestedNext
      : '/profile'
    const destinationUrl = new URL(destination, request.url)
    url.pathname = destinationUrl.pathname
    url.search = destinationUrl.search
    return NextResponse.redirect(url)
  }

  // 2. Proteger la ruta de colección privada
  if (url.pathname.startsWith('/collection') && !user) {
    url.pathname = '/login'
    url.searchParams.set('redirect', `${request.nextUrl.pathname}${request.nextUrl.search}`)
    return NextResponse.redirect(url)
  }

  // Roles are verified in the separate role table through the session-scoped RPC.
  if (url.pathname.startsWith('/admin') && user) {
    const { data: isAdmin, error } = await supabase.rpc('is_jbu_admin')
    if (error || isAdmin !== true) {
      url.pathname = '/profile'
      url.search = ''
      return NextResponse.redirect(url)
    }
  }
  if (url.pathname.startsWith('/studio') && !user) {
    url.pathname = '/login'
    url.searchParams.set('redirect', `${request.nextUrl.pathname}${request.nextUrl.search}`)
    return NextResponse.redirect(url)
  }

  return response
}

export default proxy

// Agregamos '/admin/:path*' al matcher para que evalúe también el panel admin
export const config = {
  matcher: ['/((?!api|_next|.*\\..*).*)'],
}