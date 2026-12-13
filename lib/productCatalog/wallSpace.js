import {outerSize} from './physicalView.js'
import {matchingRoomScenes,roomPlacement,roomPrintPlacement,roomWallScale,visualFrameWidth} from './roomScene.js'
import {parseCmDimensions} from '../dimensions.js'

export const maxWallItems=12

export function originalWallGeometry(dimensions) {
  const sizes=parseCmDimensions(dimensions)
  return sizes ? {widthMm:sizes[0]*10,heightMm:sizes[1]*10,framed:false} : null
}

export function wallItemDimensions(print) {
  if(print.visual?.family==='framed_canvas')return outerSize(print).map(mm=>mm/10)
  const frame=visualFrameWidth(print)*2
  return [(print.widthMm+frame)/10,(print.heightMm+frame)/10]
}

export function proportionalPhotoLength(photo,rectangle,axis,value) {
  const [left,top,right,bottom]=rectangle
  const width=(right-left)*photo.width
  const height=(bottom-top)*photo.height
  const length=Number(value)
  if(!(Number.isFinite(length) && length>0 && width>0 && height>0))return ''
  const other=axis==='width' ? length*height/width : length*width/height
  return Math.round(other*100)/100
}

export function estimatePhotoWallWidth(photo,rectangle,print) {
  if(!print)return 250
  const [left,top,right,bottom]=rectangle
  const width=right-left,height=bottom-top
  const [printWidth,printHeight]=wallItemDimensions(print)
  const aspect=width*photo.width/(height*photo.height)
  // Aim for 35% of the photo width while leaving clearance inside the marked area.
  return printWidth>0 && printHeight>0
    ? Math.max(printWidth*width/Math.min(.35,width*.7),printHeight*aspect/.7) : 250
}

export function photoRectanglePlacement(rectangle,widthCm,heightCm) {
  const [left,top,right,bottom]=rectangle
  return photoWallPlacement([[left,top],[right,top],[right,bottom],[left,bottom]],Number(widthCm),Number(heightCm))
}

export function estimatedPhotoPlacement(photo,rectangle,referenceWidth) {
  const [left,top,right,bottom]=rectangle
  const aspect=(right-left)*photo.width/((bottom-top)*photo.height)
  const maximum=Math.min(5000,5000*aspect)
  const minimum=Math.max(10,10*aspect)
  if(!(minimum<=maximum && Number.isFinite(referenceWidth)))return null
  const width=Math.max(minimum,Math.min(maximum,referenceWidth))
  const height=Math.max(10,Math.min(5000,width/aspect))
  return photoRectanglePlacement(rectangle,width,height)
}

export function photoWallPlacement(points,widthCm,heightCm) {
  if (points.length!==4) return null
  const center=points.reduce(([x,y],[u,v])=>[x+u/4,y+v/4],[0,0])
  const angle=([x,y])=>Math.atan2(y-center[1],x-center[0])
  const sorted=[...points].sort((a,b)=>angle(a)-angle(b))
  const start=sorted.reduce((best,point,index)=>
    point[0]+point[1]<sorted[best][0]+sorted[best][1] ? index : best,0)
  const corners=[...sorted.slice(start),...sorted.slice(0,start)]
  return roomPlacement({corners,center:[.5,.5],widthCm,heightCm})
}

export function calibratedWall(scene) {
  const plane=roomPlacement(scene?.placement)
  if (!plane?.widthCm) return null
  const [a,b,c,d]=plane.corners
  const frontal=a[1]===b[1] && c[1]===d[1] && a[0]===d[0] && b[0]===c[0]
  return plane.heightCm || (frontal && scene.width>0 && scene.height>0) ? plane : null
}

export function compositionRoomWall(scene) {
  if (!scene || calibratedWall(scene)) return scene
  const placement=roomPlacement(scene.placement)
  if (!placement || !(scene.width>0 && scene.height>0)) return scene
  const {planeWidth,planeHeight}=roomWallScale(scene,placement)
  const estimated=roomPlacement({...placement,widthCm:planeWidth,heightCm:planeHeight})
  return estimated ? {...scene,placement:estimated} : scene
}

export function retainWallItemCenters(items,anchor) {
  return items.some(row=>!row.center)
    ? items.map(row=>row.center ? row : {...row,center:anchor})
    : items
}

export function compositionRoomScenes(assigned, fallback, variant) {
  const ranked=matchingRoomScenes([...assigned,...fallback],variant)
  return ranked.filter((scene,index)=>ranked.findIndex(row=>row.id===scene.id)===index)
}

export function placeWallItem(scene,print,center) {
  const wall=calibratedWall(scene)
  if (!wall) return {reason:'uncalibrated'}
  const [widthCm]=wallItemDimensions(print)
  if (widthCm>wall.widthCm) return {reason:'tooWide'}
  const projection=roomPrintPlacement({...scene,placement:{...wall,center}},print)
  return projection?.fits ? {projection} : {reason:'outside'}
}

const wallItemGapCm=8

export function wallInsertionPosition(scene,items,activeId) {
  const wall=calibratedWall(scene)
  const anchor=wall?.center || [.5,.5]
  const reference=items.find(row=>row.instanceId===activeId) || items[0]
  if(!reference)return ()=>anchor

  const [x,y]=reference.center || anchor
  if(!wall)return ()=>[x<=.5 ? Math.min(.9,x+.2) : Math.max(.1,x-.2),y]

  const [topLeft,topRight,bottomRight]=wall.corners
  const heightCm=wall.heightCm || wall.widthCm*(bottomRight[1]-topLeft[1])*scene.height/
    ((topRight[0]-topLeft[0])*scene.width)
  const gapX=wallItemGapCm/wall.widthCm,gapY=wallItemGapCm/heightCm
  const extents=print=>{
    const [width,height]=wallItemDimensions(print)
    return [width/(2*wall.widthCm),height/(2*heightCm)]
  }
  const occupied=items.map(row=>({
    center:row.center || anchor,
    half:extents(row.geometry),
  }))

  return print=>{
    const [halfX,halfY]=extents(print)
    if(!(halfX>0 && halfY>0 && halfX<=.5 && halfY<=.5))return [.5,.5]

    // Leave room for rounding at an edge, including behind a perspective transform.
    const clampToWall=(value,half)=>{
      const inset=Math.min(.5,half+1e-9)
      return Math.min(1-inset,Math.max(inset,value))
    }
    const columns=[x,0,1],rows=[y,0,1]
    for(const {center:[u,v],half:[w,h]} of occupied) {
      columns.push(u+w+gapX+halfX,u-w-gapX-halfX)
      rows.push(v+h+gapY+halfY,v-h-gapY-halfY)
    }
    const ys=[...new Set(rows.map(v=>clampToWall(v,halfY)))]
    const xs=[...new Set(columns.map(u=>clampToWall(u,halfX)))]
    const candidates=ys.flatMap(v=>xs.map(u=>[u,v]))
    const rank=([u,v])=>[
      Math.abs(v-y)>1e-8 ? 1 : 0,
      Math.hypot((u-x)*wall.widthCm,(v-y)*heightCm),
      u<x ? 1 : 0,
    ]
    const ranked=candidates.map(center=>({center,score:rank(center)}))
      .sort((a,b)=>a.score[0]-b.score[0] || a.score[1]-b.score[1] || a.score[2]-b.score[2])
    const free=([u,v])=>occupied.every(({center:[px,py],half:[w,h]})=>
      Math.abs(u-px)+1e-8>=w+halfX+gapX || Math.abs(v-py)+1e-8>=h+halfY+gapY)
    const available=ranked.find(({center})=>free(center))
    if(available)return available.center

    // On a full wall, keep the new piece inside and minimize overlap.
    const overlap=([u,v])=>occupied.reduce((area,{center:[px,py],half:[w,h]})=>{
      const width=Math.min(u+halfX,px+w)-Math.max(u-halfX,px-w)
      const height=Math.min(v+halfY,py+h)-Math.max(v-halfY,py-h)
      return area+Math.max(0,width)*Math.max(0,height)
    },0)
    return ranked.map(({center})=>({center,area:overlap(center)}))
      .reduce((best,row)=>row.area<best.area ? row : best).center
  }
}

export function bundleWallPrints(items) {
  const counts=new Map()
  for(const row of items) {
    if(!row.variant) continue
    const line=counts.get(row.variant.id)
    counts.set(row.variant.id,{id:row.variant.artworkId,variantId:row.variant.id,quantity:(line?.quantity || 0)+1})
  }
  return [...counts.values()]
}

export function adjustPhotoRectangle(rectangle,corner,dx,dy) {
  const [left,top,right,bottom]=rectangle
  const limit=(value,min,max)=>Math.max(min,Math.min(max,value))
  if(corner===null) {
    const x=limit(dx,-left,1-right),y=limit(dy,-top,1-bottom)
    return [left+x,top+y,right+x,bottom+y]
  }
  const minSize=.04
  return [
    corner===0 || corner===3 ? limit(left+dx,0,right-minSize) : left,
    corner<2 ? limit(top+dy,0,bottom-minSize) : top,
    corner===1 || corner===2 ? limit(right+dx,left+minSize,1) : right,
    corner>=2 ? limit(bottom+dy,top+minSize,1) : bottom,
  ]
}

export function alignWallRow(scene,items,centerY,centerX=.5) {
  const wall=calibratedWall(scene)
  if(!wall || items.length<2)return null
  const widths=items.map(row=>wallItemDimensions(row.geometry)[0]/wall.widthCm)
  const gap=wallItemGapCm/wall.widthCm
  const total=widths.reduce((sum,width)=>sum+width,0)+gap*(items.length-1)
  if(total>1)return null
  let x=Math.max(0,Math.min(1-total,centerX-total/2))
  const positions=Object.fromEntries(items.map((row,index)=>{
    const center=[x+widths[index]/2,centerY]
    x+=widths[index]+gap
    return [row.instanceId,center]
  }))
  return items.every(row=>placeWallItem(scene,row.geometry,positions[row.instanceId]).projection)
    ? positions : null
}

export function arrangeWallDrop(scene,items,id,point) {
  const wall=calibratedWall(scene)
  const current=items.find(row=>row.instanceId===id)
  if(!wall || !current || !point.every(Number.isFinite))return null
  const centerOf=row=>row.center || wall.center
  const others=items.filter(row=>row!==current)
  const fits=(row,center)=>Boolean(placeWallItem(scene,row.geometry,center).projection)
  const swap=others.find(row=>{
    const [x,y]=centerOf(row)
    const width=wallItemDimensions(row.geometry)[0]/wall.widthCm
    return Math.abs(point[0]-x)<Math.min(.055,width*.3) && Math.abs(point[1]-y)<.05 &&
      fits(current,centerOf(row)) && fits(row,centerOf(current))
  })
  if(swap)return {positions:{[id]:centerOf(swap),[swap.instanceId]:centerOf(current)}}

  const row=others.filter(other=>Math.abs(centerOf(other)[1]-point[1])<.04)
    .sort((a,b)=>centerOf(a)[0]-centerOf(b)[0])
  const halfWidth=row=>wallItemDimensions(row.geometry)[0]/(2*wall.widthCm)
  const gaps=row.slice(1).map((right,index)=>{
    const left=row[index]
    const start=centerOf(left)[0]+halfWidth(left)
    const end=centerOf(right)[0]-halfWidth(right)
    return end>=start ? [index+1,(start+end)/2] : null
  })
  const insertion=gaps.find(gap=>gap && Math.abs(point[0]-gap[1])<.04)
  if(insertion) {
    const [index,guide]=insertion
    const ordered=[...row.slice(0,index),current,...row.slice(index)]
    const first=row[0],last=row.at(-1)
    const groupCenter=(centerOf(first)[0]-halfWidth(first)+centerOf(last)[0]+halfWidth(last))/2
    const positions=alignWallRow(scene,ordered,centerOf(row[index])[1],groupCenter)
    if(positions)return {positions,guide:[0,guide]}
  }

  const center=point.map((value,axis)=>{
    const nearby=others.map(row=>centerOf(row)[axis]).filter(edge=>Math.abs(edge-value)<.018)
    return nearby.reduce((best,edge)=>Math.abs(edge-value)<Math.abs(best-value) ? edge : best,nearby[0] ?? value)
  })
  if(fits(current,center)) {
    const axis=center.findIndex((value,index)=>value!==point[index])
    return {positions:{[id]:center},guide:axis<0 ? undefined : [axis,center[axis]]}
  }
  return fits(current,point) ? {positions:{[id]:point}} : null
}
