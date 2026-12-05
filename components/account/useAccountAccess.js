'use client'
import {useEffect,useState} from 'react'
import {authHeaders} from '@/lib/authHeaders'
export function useAccountAccess(userId) {
  const [state,setState]=useState({userId:null,isAdmin:false,isArtist:false,loading:true})
  useEffect(()=>{
    if(!userId)return
    const controller=new AbortController()
    authHeaders()
      .then(headers=>fetch('/api/account/access',{headers,cache:'no-store',signal:controller.signal}))
      .then(async response=>{if(!response.ok)throw new Error('access_unavailable');return response.json()})
      .then(data=>setState({...data,userId,loading:false}))
      .catch(()=>{if(!controller.signal.aborted)setState({userId,isAdmin:false,isArtist:false,loading:false})})
    return ()=>controller.abort()
  },[userId])
  return state.userId===userId ? state : {isAdmin:false,isArtist:false,loading:Boolean(userId)}
}