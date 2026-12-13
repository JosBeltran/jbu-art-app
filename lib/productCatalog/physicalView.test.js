import test from 'node:test'
import assert from 'node:assert/strict'
import {physicalView,outerSize,surfaceBox} from './physicalView.js'
import {mockupAppearance} from './configuration.js'
import {wallItemDimensions} from './wallSpace.js'
import {roomPrintPlacement} from './roomScene.js'
import {printDisplayWidth} from './printDisplayScale.js'

test('V09 acrylic 4 mm, prepared margin stays in the source, mounting unknown',()=>{
  const visual=physicalView('acrylic',{},null,'acrylic_print_product_af_500x700-mm_ap_4-mm_ae_none_cl_4-0_ver')
  const p={widthMm:500,heightMm:700,visual}
  assert.equal(visual.depth,4)
  assert.equal(visual.mount,undefined)
  assert.equal(mockupAppearance(p,0,false).insetX,0)
  assert.deepEqual(outerSize(p),[500,700])
  assert.equal(physicalView('acrylic',{acrylic_properties:'6-mm'},null,'_ap_4-mm_').depth,6)
})
test('canvas depth and return are independent of front border',()=>{
  for(const border of [0,5,10]){
    const v=physicalView('canvas',{canvas_thickness_type:'wood-fsc-thick',side_finish:'black',border})
    assert.equal(v.depth,40)
    assert.equal(v.side,'black')
    assert.equal(physicalView('canvas',{border}).depth,null)
  }
})
test('framed canvas projects outer size while preserving the face and rim separately',()=>{
  const p={widthMm:400,heightMm:500,exteriorWidthMm:452,exteriorHeightMm:552,framed:true,
    visual:physicalView('framed_canvas',{canvas_frame:'wood-fsc-2-cm'},{widthMm:14,depthMm:32})}
  assert.equal(p.visual.depth,20)
  assert.deepEqual(wallItemDimensions(p),[45.2,55.2])
  assert.equal(surfaceBox(p).faceInset,2600/552+'% '+2600/452+'%')
  assert.equal(surfaceBox(p).rimInset,1400/552+'% '+1400/452+'%')
  const scene={width:1200,height:900,placement:{center:[.5,.5],corners:[[0,0],[1,0],[1,1],[0,1]],widthCm:240,heightCm:180}}
  const {corners:c}=roomPrintPlacement(scene,p)
  assert.ok(Math.abs((c[1][0]-c[0][0])*240-45.2)<1e-7)
  assert.ok(Math.abs((c[2][1]-c[0][1])*180-55.2)<1e-7)
  const variants=[{previewGeometry:p}]
  assert.equal(printDisplayWidth(p,variants),88*452/(1.25*552))
  assert.deepEqual(outerSize({...p,exteriorWidthMm:380}),[428,528])
})
test('synthetic Metal uses grain only when specified',()=>{
  const v=physicalView('metal',{metallic_properties:'3-mm-silver-brushed',metallic_grain_direction:'hor-grain'})
  assert.equal(v.depth,3)
  assert.equal(v.brushed,true)
  assert.equal(v.grain,'horizontal')
  assert.equal(physicalView('metal',{finish:'matte'}).matte,true)
  assert.equal(physicalView('metal',{}).grain,null)
})
test('paper and unknown families keep existing rendering',()=>{
  for(const family of ['fine_art_print','poster','framed_poster','framed_fine_art','unknown'])
    assert.equal(physicalView(family,{}),null)
})
