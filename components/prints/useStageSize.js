'use client'
import {useLayoutEffect,useState} from 'react'

// Transforms consume these measurements; they must never drive the stage's layout.
export default function useStageSize(ref,identity) {
  const [size,setSize]=useState(null)
  useLayoutEffect(()=>{
    const node=ref.current
    if(!node)return
    let frame
    const observer=new ResizeObserver(([{contentRect:{width,height}}])=>{
      cancelAnimationFrame(frame)
      if(!(width>0 && height>0))return
      frame=requestAnimationFrame(()=>setSize(previous=>
        previous && Math.abs(previous[0]-width)<.25 && Math.abs(previous[1]-height)<.25
          ? previous : [width,height]))
    })
    observer.observe(node)
    return ()=>{observer.disconnect();cancelAnimationFrame(frame)}
  },[ref,identity])
  return size
}
