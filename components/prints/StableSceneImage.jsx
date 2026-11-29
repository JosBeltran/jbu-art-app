'use client'
import {useLayoutEffect,useRef,useState} from 'react'
import OptimizedImg from '@/components/media/OptimizedImg'

// Retain the decoded image, including its DOM node, until its replacement is ready.
export default function StableSceneImage({src,style,...props}) {
  const [visible,setVisible]=useState(src)
  const requested=useRef(src)
  useLayoutEffect(()=>{
    requested.current=src
    return ()=>{requested.current=null}
  },[src])
  const layers=visible===src ? [visible] : [visible,src]
  return layers.filter(Boolean).map(source=>{
    const pending=source!==visible
    return <OptimizedImg {...props} key={source} src={source}
      style={pending ? {...style,position:'absolute',inset:0,visibility:'hidden'} : style}
      onLoad={async event=>{
        props.onLoad?.(event)
        const image=event.currentTarget
        await image.decode?.().catch(()=>{})
        if(pending && image.isConnected && requested.current===source)setVisible(source)
      }}
      onFinalError={source===src ? props.onFinalError : undefined} />
  })
}
