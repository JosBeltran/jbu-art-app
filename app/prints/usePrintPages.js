'use client'
import {useEffect,useRef,useState} from 'react'
import {appendPage} from '@/lib/printPage'

export function usePrintPages(initial,key){
  const [page,setPage]=useState(initial)
  const [pending,setPending]=useState(null)
  const [error,setError]=useState(null)
  const sentinel=useRef(null)
  const current=page.key===key
  const failed=error===key
  const offset=current?pending:0
  const loading=!failed && offset!==null
  const next=current?page.next:null
  useEffect(()=>{
    if(!loading)return
    const controller=new AbortController()
    const timer=setTimeout(async()=>{
      try{
        const {country,currency,filters}=JSON.parse(key)
        const params=new URLSearchParams({...filters,country:country || 'ALL',currency,offset:String(offset)})
        if(!Object.keys(filters).length)params.set('view','all')
        const response=await fetch('/api/prints/collection?'+params,{signal:controller.signal})
        if(!response.ok)throw new Error('collection_unavailable')
        const result=await response.json()
        if(result.key!==key || result.offset!==offset)throw new Error('page_mismatch')
        if(controller.signal.aborted)return
        setPage(previous=>offset===0?result:appendPage(previous,result))
        setPending(null)
        setError(null)
      }catch{
        if(!controller.signal.aborted)setError(key)
      }
    },offset===0?250:0)
    return ()=>{clearTimeout(timer);controller.abort()}
  },[key,offset,loading])
  useEffect(()=>{
    if(next===null || loading || failed || !sentinel.current || !window.IntersectionObserver)return
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting))setPending(next)
    },{rootMargin:'0px 0px 240px'})
    observer.observe(sentinel.current)
    return ()=>observer.disconnect()
  },[next,loading,failed,key])
  return {page,records:current?page.records:[],loading,failed,
    reveal:{shown:page.records.length,total:page.total,hasMore:next!==null && !loading && !failed,
      sentinel,reveal:()=>setPending(next)},retry:()=>setError(null)}
}

