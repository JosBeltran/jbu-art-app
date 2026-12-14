'use client'

import { useCallback, useEffect, useState, useRef } from 'react'
import { authHeaders } from '@/lib/authHeaders'

export async function callCatalog(operation, input = {}, { signal } = {}) {
  const timeout = AbortSignal.timeout(['quoteStudioMarket','enableStudioMarket','publishStudioVariants','wallArtCosts','nativeDiscover','nativeConfigure','nativeMatrixPage','nativeMatrixSnapshot','saveWallArtDrafts','nativeResolve','addNativeCandidate'].includes(operation) ? 55000 : 25000)
  // Transport selection only. The artist endpoint independently verifies roles and every owned identifier.
  const endpoint = typeof window !== 'undefined' && window.location.pathname.startsWith('/studio/')
    ? '/api/artist/product-catalog' : '/api/admin/product-catalog'
  const request = await fetch(endpoint, {
    method: 'POST', signal: signal ? AbortSignal.any([signal,timeout]) : timeout,
    headers: { ...await authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ operation, input }),
  })
  const result = await request.json()
  if (!request.ok) {
    const error=new Error([result.error, ...(result.fields || [])].join(' · '))
    error.problems=result.problems
    error.code=result.error;error.providerOperation=result.providerOperation;error.responseField=result.responseField;error.status=request.status;error.retryAfter=request.headers.get('retry-after')
    throw error
  }
  return result
}

export function useCatalog() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false)
  async function run(work) {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    try { return await work() }
    catch (err) { if(err.name !== 'AbortError') setError(err.message);return false }
    finally { locked.current = false; setBusy(false) }
  }
  return { busy, error, run }
}

// Read-only discovery/cost requests have independent lifetimes. Never use this
// cancellation scope for create/save/publish mutations, whose outcome may commit.
export function useCatalogReads() {
  const requests=useRef(new Map())
  const cancel=useCallback(()=>{
    for(const controller of requests.current.values())controller.abort()
    requests.current.clear()
  },[])
  useEffect(()=>cancel,[cancel])
  const begin=useCallback(key=>{
    requests.current.get(key)?.abort()
    const controller=new AbortController()
    requests.current.set(key,controller)
    return {signal:controller.signal,current:()=>requests.current.get(key)===controller && !controller.signal.aborted}
  },[])
  return {begin,cancel}
}
