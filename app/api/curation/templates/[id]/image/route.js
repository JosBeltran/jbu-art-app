import sharp from 'sharp'
import {shareDetails} from '@/lib/curation/shareDetails.server'
import {serviceClient} from '@/lib/offersAuth'
import {isCommerceId} from '@/lib/productCatalog/commerce'
const escapeXml=value=>String(value).replace(/[&<>]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[char]))
export async function GET(request,{params}) {
  try {
    const {id}=await params
    if(!isCommerceId(id))return new Response(null,{status:404})
    const {data,error}=await serviceClient().from('curation_templates').select('preview_data,composition').eq('id',id).eq('published',true).maybeSingle()
    if(error)throw error
    if(!data)return new Response(null,{status:404})
    const original=Buffer.from(data.preview_data.split(',')[1],'base64')
    const query=new URL(request.url).searchParams
    const info=await shareDetails(data.composition,query.get('country'),query.get('lang')).catch(()=>null)
    let image=original
    if(info) {
      const caption=[info.price && info.price+' '+info.currency,info.shippingLabel].filter(Boolean).join(' · ')
      const svg=Buffer.from(`<svg width="1200" height="112"><rect width="1200" height="112" fill="#181321"/>
        <text x="35" y="43" fill="#fff" font-family="sans-serif" font-size="29">${escapeXml(info.destination)}</text>
        <text x="35" y="86" fill="#e9d9ff" font-family="sans-serif" font-size="31" font-weight="bold">${escapeXml(caption)}</text></svg>`)
      const scene=await sharp(original).resize(1200,518,{fit:'contain',background:'#f4f4f4'}).toBuffer()
      image=await sharp({create:{width:1200,height:630,channels:3,background:'#181321'}})
        .composite([{input:scene,left:0,top:0},{input:svg,left:0,top:518}]).jpeg({quality:88}).toBuffer()
    }
    return new Response(image,{headers:{'Content-Type':'image/jpeg','Cache-Control':'public, max-age=60','X-Content-Type-Options':'nosniff'}})
  }catch{return new Response(null,{status:503,headers:{'Cache-Control':'no-store'}})}
}
