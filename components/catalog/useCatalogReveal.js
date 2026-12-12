'use client'

import {useCallback,useEffect,useRef} from 'react'

const batchSize = 24

/** @param {number} total @param {string} query */
export function useCatalogReveal(total, query) {
  const requested = Number(new URLSearchParams(query).get('page'))
  const batches = Number.isSafeInteger(requested) && requested > 0 ? requested : 1
  const shown = Math.min(batches*batchSize,total)
  const hasMore = shown < total
  const sentinel = useRef(/** @type {HTMLDivElement | null} */ (null))

  const reveal = useCallback(()=>{
    if (!hasMore) return
    const url = new URL(window.location.href)
    // An old observer should not reveal results for a newly changed filter.
    if (url.searchParams.toString() !== query) return
    url.searchParams.set('page',String(batches+1))
    window.history.replaceState(null,'',url.pathname+url.search+url.hash)
  },[batches,hasMore,query])

  useEffect(()=>{
    if (!hasMore || !sentinel.current || typeof IntersectionObserver==='undefined') return
    const observer = new IntersectionObserver(entries=>{
      if (entries.some(entry=>entry.isIntersecting)) reveal()
    },{rootMargin:'0px 0px 240px 0px'})
    observer.observe(sentinel.current)
    return ()=>observer.disconnect()
  },[hasMore,reveal])

  return {shown,hasMore,sentinel,reveal}
}
