import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {canvasPlan,canvasRequest} from './canvasFiles.js'
import {wrapFront} from '../canvasWorker.server.js'

const thick='canvas_s_product_cf_400x500-mm_cm_canvas_cthck_wood-fsc-thick_cl_4-0_ver'
const medium='canvas_product_cf_400x500-mm_cm_canvas_cfrm_wood-fsc-3-cm_cl_4-0_ver'
const cases=[
  [thick,5,55],
  ['canvas_400x500-mm-16x20-inch_canvas_wood-fsc-thick_4-0_ver',10,55],
  ['canvas_product_cf_400x500-mm_cm_canvas_cfrm_wood-fsc-2-cm_cl_4-0_ver',15,49],
  ['canvas_300x400-mm-12x16-inch_canvas_wood-fsc-slim_4-0_ver',20,49],
  ['canvas_500x700-mm-20x28-inch_canvas_wood-fsc-thick_4-0_ver',20,55],
  ['canvas_500x700-mm-20x28-inch_canvas_wood-fsc-slim_4-0_ver',10,49],
]
for(const [uid,percent,extra] of cases)test('front '+percent+'% '+uid,async()=>{
  const plan=canvasPlan(uid)
  const {width,height}=plan
  const margin=width*percent/100
  const bytes=await sharp({create:{width:width-2*margin,height:height-2*margin,channels:3,background:'black'}})
    .extend({top:margin,left:margin,bottom:margin,right:margin,background:'white'}).png().toBuffer()
  const layout={paperWidthMm:width,paperHeightMm:height}
  const result=await wrapFront(bytes,layout,plan)
  const {data,info}=await sharp(result).greyscale().raw().toBuffer({resolveWithObject:true})
  assert.deepEqual([info.width,info.height],[width+extra*2,height+extra*2])
  const x=info.width/2,y=info.height/2
  for(let i=0;i<info.width;i++)assert.equal(data[y*info.width+i]<128,i>=extra+margin && i<info.width-extra-margin)
  for(let i=0;i<info.height;i++)assert.equal(data[i*info.width+x]<128,i>=extra+margin && i<info.height-extra-margin)
  await assert.rejects(wrapFront(bytes,{...layout,paperWidthMm:20},plan),/front_dimensions/)
})
test('unknown templates fail closed, exact override, landscape, framed and provider exclusion',()=>{
  assert.equal(canvasPlan(medium,'{}'),null)
  assert.equal(canvasPlan(medium,JSON.stringify({[medium]:{widthMm:502,heightMm:602}})).fileWidth,502)
  assert.equal(canvasPlan(thick.replace('_ver','_hor')).width,500)
  const line={family:'canvas',job:{id:'job',provider_code:'gelato',mapping_id:'m'},masterRevision:'one',mappings:[{id:'m',uid:thick}]}
  assert.notEqual(canvasRequest(line).file_key,canvasRequest({...line,masterRevision:'two'}).file_key)
  assert.equal(canvasRequest({...line,family:'framed_canvas'}).state,'unverified')
  assert.equal(canvasRequest({...line,job:{...line.job,provider_code:'prodigi'}}),null)
})

const framed='framed_canvas_wood_w14xt32-mm_400x800-mm_ver_black_452x852-mm_wood-fsc-2-cm_canvas_4-0_canvas-mounting'
const fixturePlan={width:400,height:800,fileWidth:460,fileHeight:860,edge:'mirror',verifiedAt:'fixture',minSourceDpi:150}

test('framed UID needs its own plan even on a legacy canvas line',()=>{
  const line={family:'canvas',job:{provider_code:'gelato',id:'j',mapping_id:'m'},masterRevision:'r',mappings:[{id:'m',uid:framed}]}
  const request=plan=>canvasRequest(line,new Map([[framed,plan]]))
  assert.equal(canvasRequest(line).state,'unverified')
  assert.equal(request({...fixturePlan,verifiedAt:null}).state,'unverified')
  assert.notEqual(request(fixturePlan).file_key,request({...fixturePlan,edge:'white'}).file_key)
  assert.ok(request(fixturePlan).file_key)
})

for(const [width,height] of [[200,300],[400,500],[400,800],[500,700],[600,800],[600,900],[800,400],[400,400]]){
  test('mirror preserves all four corners and front '+width+'x'+height,async()=>{
    const bytes=await sharp({create:{width,height,channels:3,background:'black'}})
      .composite([{input:{create:{width:20,height:20,channels:3,background:'white'}},left:0,top:0}]).png().toBuffer()
    const file=await wrapFront(bytes,{paperWidthMm:width,paperHeightMm:height},
      {...fixturePlan,width,height,fileWidth:width+60,fileHeight:height+60})
    const {data,info}=await sharp(file).greyscale().raw().toBuffer({resolveWithObject:true})
    assert.deepEqual([info.width,info.height],[width+60,height+60])
    const pixel=(x,y)=>data[y*info.width+x]
    assert.ok(pixel(20,20)>220 && pixel(39,39)>220)
    assert.ok(pixel(4,4)<30 && pixel(width+54,4)<30 && pixel(4,height+54)<30 && pixel(width+54,height+54)<30)
    assert.ok(pixel(55,55)<30)
  })
}
