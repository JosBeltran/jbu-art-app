import test from 'node:test'
import assert from 'node:assert/strict'
import {adjustPhotoRectangle,alignWallRow,arrangeWallDrop,bundleWallPrints,calibratedWall,compositionRoomScenes,compositionRoomWall,estimatePhotoWallWidth,estimatedPhotoPlacement,originalWallGeometry,photoWallPlacement,placeWallItem,proportionalPhotoLength,retainWallItemCenters,wallInsertionPosition,wallItemDimensions} from './wallSpace.js'

import {roomPrintPlacement} from './roomScene.js'

const wall={width:1600,height:1000,placement:{corners:[[0,0],[1,0],[1,1],[0,1]],center:[.5,.5],widthCm:220,heightCm:170}}

test('monumental originals use published cm dimensions and report narrow walls',()=>{
  const piece=originalWallGeometry('185 × 125 × 4 cm')
  assert.deepEqual(wallItemDimensions(piece),[185,125])
  assert.equal(placeWallItem(wall,piece,[.5,.5]).projection.calibrated,true)
  assert.equal(placeWallItem({...wall,placement:{...wall.placement,widthCm:140}},piece,[.5,.5]).reason,'tooWide')
  assert.equal(placeWallItem(wall,piece,[.25,.5]).reason,'outside')
  assert.equal(originalWallGeometry('72 × 48 in'),null)
})

test('photos with perspective need both physical axes and a convex ordered wall',()=>{
  const perspective={...wall,placement:{...wall.placement,corners:[[.1,.1],[.8,.2],[.9,.9],[.1,.8]],heightCm:null}}
  assert.equal(calibratedWall(perspective),null)
  assert.ok(calibratedWall({...perspective,placement:{...perspective.placement,heightCm:170}}))
  assert.equal(calibratedWall({...wall,placement:{...wall.placement,corners:[[0,0],[1,1],[1,0],[0,1]]}}),null)
})

test('physical frame width affects fit and independently positioned copies keep their exact cart variant',()=>{
  const print={widthMm:410,heightMm:594,framed:true,frameWidthMm:20}
  assert.deepEqual(wallItemDimensions(print),[45,63.4])
  const left=placeWallItem(wall,print,[.25,.5]),right=placeWallItem(wall,print,[.75,.5])
  assert.ok(left.projection.corners[0][0]<right.projection.corners[0][0])
  const variant={id:'black-a2',artworkId:'print'}
  const other={id:'wood-a1',artworkId:'print'}
  assert.deepEqual(bundleWallPrints([{variant},{artworkId:'original'},{variant:other},{variant}]),
    [{id:'print',variantId:'black-a2',quantity:2},{id:'print',variantId:'wood-a1',quantity:1}])
})


test('photo corners can be marked left-to-right on both rows without losing the artwork',()=>{
  const points=[[.15,.12],[.83,.11],[.16,.62],[.85,.65]]
  const placement=photoWallPlacement(points,200,85)
  assert.deepEqual(placement.corners,[points[0],points[1],points[3],points[2]])
  assert.ok(placeWallItem({...wall,placement},originalWallGeometry('40 × 60 cm'),placement.center).projection)
  assert.equal(photoWallPlacement([points[0],points[0],points[2],points[3]],200,85),null)
})

test('new frames align with the active center and keep an 8 cm gap between outer edges',()=>{
  const geometry={widthMm:400,heightMm:600,framed:true,frameWidthMm:20}
  const existing=[{instanceId:'other',geometry,center:[.23,.25]},{instanceId:'active',geometry,center:[.5,.65]}]
  const [x,y]=wallInsertionPosition(wall,existing,'active')(geometry)
  assert.equal(y,.65)
  assert.ok(Math.abs((x-.5)*220-44-8)<1e-7)
})

test('a piece near an edge goes on the other side or shifts to fit a measured wall',()=>{
  const geometry={widthMm:400,heightMm:600}
  const current={instanceId:'active',geometry,center:[.85,.22]}
  const left=wallInsertionPosition(wall,[current],'active')(geometry)
  assert.ok(left[0]<current.center[0])
  assert.equal(left[1],.22)
  const tall={widthMm:400,heightMm:1200}
  const shifted=wallInsertionPosition(wall,[current],'active')(tall)
  assert.ok(shifted[1]>.22)
  assert.ok(placeWallItem(wall,tall,shifted).projection)
})


test('an assigned decorative room ranks above calibrated artwork and generic rooms',()=>{
  const variant={artworkId:'art',productId:'print',productFamily:'poster'}
  const generic={...wall,id:'generic',targets:[{}]}
  const artwork={...wall,id:'artwork',targets:[{artwork_id:'art'}]}
  const assigned={...wall,id:'assigned',targets:[{product_id:'print'}],
    placement:{...wall.placement,widthCm:null,heightCm:null}}
  const unrelated={...wall,id:'unrelated',targets:[{product_id:'other'}]}
  const fallback={...wall,id:'fallback',targets:[{}]}
  const rooms=compositionRoomScenes([generic,unrelated,artwork,assigned],[fallback,artwork],variant)
  assert.deepEqual(rooms.map(scene=>scene.id),['assigned','artwork','fallback','generic'])
  assert.equal(calibratedWall(rooms[0]),null)
})

test('photo calibration derives either length from the rectangle in image pixels',()=>{
  const photo={width:1600,height:800}
  const square=[.25,.25,.5,.75]
  assert.equal(proportionalPhotoLength(photo,square,'width','100'),100)
  const moved=adjustPhotoRectangle(square,null,.125,-.125)
  assert.equal(proportionalPhotoLength(photo,moved,'height','100'),100)
  const wider=adjustPhotoRectangle(square,2,.25,0)
  assert.equal(proportionalPhotoLength(photo,wider,'width','100'),50)
  assert.equal(proportionalPhotoLength(photo,wider,'height','100'),200)
  assert.equal(proportionalPhotoLength(photo,wider,'height',''), '')
})

test('a drag exchanges two wall positions or inserts a print between aligned neighbors',()=>{
  const geometry={widthMm:300,heightMm:400}
  const a={instanceId:'a',geometry,center:[.23,.5]}
  const b={instanceId:'b',geometry,center:[.48,.5]}
  const c={instanceId:'c',geometry,center:[.73,.5]}
  const items=[a,b,c]
  assert.deepEqual(arrangeWallDrop(wall,items,'c',a.center).positions,{c:a.center,a:c.center})
  const {positions,guide}=arrangeWallDrop(wall,items,'c',[.355,.5])
  assert.equal(guide[0],0)
  assert.ok(positions.a[0]<positions.c[0] && positions.c[0]<positions.b[0])
  assert.ok(Math.abs(positions.b[0]-positions.c[0]-(positions.c[0]-positions.a[0]))<1e-12)
  const oversized=items.map(row=>({...row,geometry:{widthMm:900,heightMm:600}}))
  assert.equal(alignWallRow(wall,oversized,.5),null)
})

test('photo estimate shows a piece before measurement and keeps one scale while resizing the marked wall',()=>{
  const photo={width:1600,height:1000}
  const rectangle=[.18,.15,.82,.78]
  const print={widthMm:420,heightMm:594}
  const width=estimatePhotoWallWidth(photo,rectangle,print)
  const first=estimatedPhotoPlacement(photo,rectangle,width)
  const wider=estimatedPhotoPlacement(photo,[.1,.15,.9,.78],width)
  const project=(placement,geometry=print)=>roomPrintPlacement({...photo,placement},geometry,{allowOverflow:true})
  const drawnWidth=projection=>projection.corners[1][0]-projection.corners[0][0]
  assert.equal(first.widthCm,wider.widthCm)
  assert.ok(drawnWidth(project(first))<=.35)
  assert.ok(drawnWidth(project(wider))>drawnWidth(project(first)))
  const larger=project(first,{widthMm:840,heightMm:1188})
  assert.ok(Math.abs(drawnWidth(larger)-2*drawnWidth(project(first)))<1e-9)
  const narrow={...first,widthCm:25,heightCm:25}
  assert.equal(project(narrow).fits,false)
  assert.ok(project(narrow).corners.every(point=>point.every(Number.isFinite)))
  assert.deepEqual(roomPrintPlacement({...photo,placement:narrow},print),{fits:false})
})

test('an unmeasured room supports two prints and keeps their wall-relative centers in a photo',()=>{
  const room={...wall,placement:{...wall.placement,widthCm:null,heightCm:null,center:[.35,.6]}}
  const geometry={widthMm:420,heightMm:594}
  const scene=compositionRoomWall(room)
  const anchor=calibratedWall(scene).center
  assert.equal(calibratedWall(room),null)
  assert.deepEqual(placeWallItem(scene,geometry,anchor).projection.corners,roomPrintPlacement(room,geometry).corners)

  const first={instanceId:'first',geometry,center:null}
  const nextCenter=wallInsertionPosition(scene,[first],first.instanceId)(geometry)
  const second={instanceId:'second',geometry,center:nextCenter}
  const prints=retainWallItemCenters([first,second],anchor)
  assert.deepEqual(prints[0].center,[.35,.6])
  assert.equal(prints[1],second)
  assert.ok(nextCenter[0]>anchor[0])
  assert.equal(nextCenter[1],anchor[1])

  const photo={...wall,placement:{...wall.placement,center:[.5,.5]}}
  for(const print of prints) {
    assert.ok(placeWallItem(scene,print.geometry,print.center).projection)
    const {corners}=placeWallItem(photo,print.geometry,print.center).projection
    assert.ok(Math.abs((corners[0][0]+corners[2][0])/2-print.center[0])<1e-8)
    assert.ok(Math.abs((corners[0][1]+corners[2][1])/2-print.center[1])<1e-8)
  }
})
