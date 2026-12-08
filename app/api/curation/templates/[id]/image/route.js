import sharp from 'sharp'
import {createElement} from 'react'
import {ImageResponse} from 'next/og'
import {shareDetails} from '@/lib/curation/shareDetails.server'
import {serviceClient} from '@/lib/offersAuth'
import {isCommerceId} from '@/lib/productCatalog/commerce'
export async function GET(request,{params}) {
  try {
    const {id}=await params
    if(!isCommerceId(id))return new Response(null,{status:404})
    const {data,error}=await serviceClient().from('curation_templates').select('preview_data,composition').eq('id',id).eq('published',true).maybeSingle()
    if(error)throw error
    if(!data)return new Response(null,{status:404})
    const original=Buffer.from(data.preview_data.split(',')[1],'base64')
    const query=new URL(request.url).searchParams
    if(query.get('view')==='scene')return new Response(original,{headers:{
      'Content-Type':'image/jpeg','Cache-Control':'public, max-age=60','X-Content-Type-Options':'nosniff',
    }})
    const info=await shareDetails(data.composition,query.get('country'),query.get('lang')).catch(()=>null)
    let image=original
    let decorated=false
    if(info) try {
      const caption=[info.price && info.price+' '+info.currency,info.shippingLabel].filter(Boolean).join(' · ')
      const band=new ImageResponse(createElement('div',{style:{
        display:'flex',flexDirection:'column',justifyContent:'center',gap:4,width:'100%',height:'100%',
        background:'#181321',color:'#fff',padding:'0 35px',fontSize:29,
      }},createElement('span',null,info.destination),
        caption && createElement('span',{style:{color:'#e9d9ff',fontSize:31}},caption)
      ),{width:1200,height:112})
      const overlay=Buffer.from(await band.arrayBuffer())
      const scene=await sharp(original).resize(1200,518,{fit:'contain',background:'#f4f4f4'}).toBuffer()
      image=await sharp({create:{width:1200,height:630,channels:3,background:'#181321'}})
        .composite([{input:scene,left:0,top:0},{input:overlay,left:0,top:518}]).jpeg({quality:88}).toBuffer()
      decorated=true
    } catch(error) {
      console.warn('[curation social image] caption unavailable',error?.name || 'Error')
    }
    return new Response(image,{headers:{'Content-Type':'image/jpeg','Cache-Control':decorated ? 'public, max-age=60' : 'no-store','X-Content-Type-Options':'nosniff'}})
  }catch{return new Response(null,{status:503,headers:{'Cache-Control':'no-store'}})}
}
