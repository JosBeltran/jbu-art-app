import {mockupAppearance} from '../productCatalog/configuration.js'
import {visualFrameWidth,wallTransform,wallPoint} from '../productCatalog/roomScene.js'
import {wallItemDimensions} from '../productCatalog/wallSpace.js'
import {shareLayout} from './template.js'

async function decodeImage(url) {
  const img=new Image()
  img.crossOrigin='anonymous'
  img.src=url
  await img.decode()
  if(!img.naturalWidth)throw new Error('image_unavailable')
  return img
}

async function image(url,errorCode) {
  try {return await decodeImage(url)}
  catch {
    const src=new URL(url,window.location.href)
    if(src.protocol==='https:' && src.hostname.endsWith('.supabase.co') &&
      src.pathname.startsWith('/storage/v1/object/public/') && !src.username && !src.password) {
      // Reuse Next's configured public image optimizer for canvas-safe pixels.
      const params=new URLSearchParams({url:src.href,w:'1440',q:'85'})
      try {return await decodeImage('/_next/image?'+params)}
      catch { /* Report which image could not be loaded. */ }
    }
    throw new Error(errorCode)
  }
}
function canvas(w,h) {const c=document.createElement('canvas');c.width=Math.round(w);c.height=Math.round(h);return c}
function triangle(ctx,img,s,d) {
  const [a,b,c]=s,[p,q,r]=d
  const det=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1])
  const ax=((q[0]-p[0])*(c[1]-a[1])-(r[0]-p[0])*(b[1]-a[1]))/det
  const bx=((r[0]-p[0])*(b[0]-a[0])-(q[0]-p[0])*(c[0]-a[0]))/det
  const ay=((q[1]-p[1])*(c[1]-a[1])-(r[1]-p[1])*(b[1]-a[1]))/det
  const by=((r[1]-p[1])*(b[0]-a[0])-(q[1]-p[1])*(c[0]-a[0]))/det
  ctx.save();ctx.beginPath();ctx.moveTo(...p);ctx.lineTo(...q);ctx.lineTo(...r);ctx.closePath();ctx.clip()
  ctx.transform(ax,ay,bx,by,p[0]-ax*a[0]-bx*a[1],p[1]-ay*a[0]-by*a[1]);ctx.drawImage(img,0,0);ctx.restore()
}
function project(ctx,img,corners,w,h) {
  const transform=wallTransform(corners),steps=12
  for(let y=0;y<steps;y++)for(let x=0;x<steps;x++) {
    const points=[[x/steps,y/steps],[(x+1)/steps,y/steps],[(x+1)/steps,(y+1)/steps],[x/steps,(y+1)/steps]]
    const s=points.map(([u,v])=>[u*img.width,v*img.height])
    const d=points.map(([u,v])=>{const [a,b]=wallPoint(transform,u,v);return [a*w,b*h]})
    triangle(ctx,img,[s[0],s[1],s[2]],[d[0],d[1],d[2]])
    triangle(ctx,img,[s[0],s[2],s[3]],[d[0],d[2],d[3]])
  }
}
export async function renderScenePreview(scene,items) {
  if(!scene || !items.length || items.some(item=>!item.projection?.corners || !item.row.image))throw new Error('scene_not_ready')
  const scale=2400/Math.max(scene.width,scene.height)
  const stage=canvas(scene.width*scale,scene.height*scale),ctx=stage.getContext('2d')
  ctx.fillStyle='#f4f4f4';ctx.fillRect(0,0,stage.width,stage.height)
  if(scene.url)ctx.drawImage(await image(scene.url,'background_unavailable'),0,0,stage.width,stage.height)
  for(const {row,projection} of items) {
    const appearance=mockupAppearance(row.geometry,row.geometry.borderMm,row.geometry.framed)
    if(!appearance)throw new Error('invalid_geometry')
    const [w,h]=wallItemDimensions(row.geometry),frame=visualFrameWidth(row.geometry)
    const piece=canvas(1200,1200*h/w),paint=piece.getContext('2d')
    paint.fillStyle=appearance.frameColor || '#fff';paint.fillRect(0,0,piece.width,piece.height)
    const fx=frame/10/w*piece.width,fy=frame/10/h*piece.height
    paint.fillStyle='#fff';paint.fillRect(fx,fy,piece.width-2*fx,piece.height-2*fy)
    const ix=fx+(piece.width-2*fx)*appearance.insetX/100,iy=fy+(piece.height-2*fy)*appearance.insetY/100
    const iw=piece.width-2*ix,ih=piece.height-2*iy,source=await image(row.image,'print_image_unavailable')
    const ratio=row.geometry.fit==='cover'?Math.max(iw/source.width,ih/source.height):Math.min(iw/source.width,ih/source.height)
    paint.save();paint.beginPath();paint.rect(ix,iy,iw,ih);paint.clip()
    paint.drawImage(source,ix+(iw-source.width*ratio)/2,iy+(ih-source.height*ratio)/2,source.width*ratio,source.height*ratio);paint.restore()
    project(ctx,piece,projection.corners,stage.width,stage.height)
  }
  const out=canvas(1200,630),final=out.getContext('2d'),box=shareLayout(stage.width,stage.height)
  final.fillStyle='#f4f4f4';final.fillRect(0,0,1200,630);final.drawImage(stage,box.x,box.y,box.width,box.height)
  // No editor chrome, prices, selection outlines or calibration handles in the share image.
  for(const quality of [.92,.85,.75]) {
    const data=out.toDataURL('image/jpeg',quality)
    if(data.length<=900000)return data
  }
  throw new Error('preview_too_large')
}
