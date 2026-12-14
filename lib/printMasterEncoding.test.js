import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {renderPrintMaster} from './printAssetRender.server.js'

test('sequential master preserves asymmetric white margins, density, ICC and full chroma',async()=>{
  const input=await sharp({create:{width:320,height:400,channels:3,background:'#111111'}}).png().toBuffer()
  const image=await renderPrintMaster(input,{width:400,height:500,artworkWidth:320,artworkHeight:400,left:32,top:40,outputDpi:300})
  const meta=await sharp(image).metadata()
  assert.deepEqual([meta.format,meta.width,meta.height,meta.density,meta.chromaSubsampling,meta.hasProfile,meta.isProgressive],
    ['jpeg',400,500,300,'4:4:4',true,false])
  const pixels=await sharp(image).removeAlpha().raw().toBuffer()
  const red=(x,y)=>pixels[(y*400+x)*3]
  for(const [x,y] of [[31,240],[352,240],[200,39],[200,440]])assert.ok(red(x,y)>245)
  for(const [x,y] of [[32,240],[351,240],[200,40],[200,439]])assert.ok(red(x,y)<30)
})
