import test from 'node:test'
import assert from 'node:assert/strict'
import {layoutScenePrices} from './scenePrices.js'

const item={id:'a',text:'$500',projection:{corners:[[0,0],[1,0],[.7,.6],[.1,.5]]}}
test('price follows the lower projected edge',()=>{
  const [label]=layoutScenePrices([item],[500,300])
  assert.equal(Math.round(label.center),200)
  assert.equal(label.top,186)
})
test('nearby pieces keep separate prices inside the scene',()=>{
  const [a,b]=layoutScenePrices([item,{...item,id:'b',text:'$600'}, {...item,projection:null}],[150,100])
  assert.ok(Math.abs(a.top-b.top)>=22)
  assert.ok(b.top>=0 && b.top+22<=100)
  assert.equal(b.text,'$600')
})
