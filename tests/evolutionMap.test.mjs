import test from 'node:test'
import assert from 'node:assert/strict'
import {publicArtworkEvolution} from '../lib/artworkDetailPresentation.js'
import {evolutionMap} from '../lib/evolutionMap.js'

const original={id:'final',sku:'work',is_historical_version:false}
const state=(id,parent)=>({id,sku:'v-'+id,version_parent_id:parent,is_historical_version:true})

test('no explorer for a standalone work or hidden siblings',()=>{
  assert.deepEqual(publicArtworkEvolution(original),[])
  assert.deepEqual(publicArtworkEvolution({...original,version_family:[
    original,{...state('hidden','final'),status:'DRAFT'},
    {...state('pending','final'),version_kind:'SUCCESSOR'},
  ]}),[])
})

for(const count of [2,5,10,24]){
  test(count+' states keep editorial selection order and unique positions on both layouts',()=>{
    const siblings=Array.from({length:count-1},(_,i)=>state(String(i+1),i ? String(i) : original.id))
    const family=[original,...siblings,siblings[0]]
    const rows=publicArtworkEvolution({...siblings[0],version_family:family})
    assert.deepEqual(rows,[...siblings,original])
    for(const columns of [3,4]){
      const {nodes,paths,width,height}=evolutionMap(rows,columns)
      assert.equal(paths.length,count-1)
      assert.deepEqual(nodes.map(n=>n.row.id),rows.map(r=>r.id))
      assert.equal(new Set(nodes.map(n=>[n.x,n.y].join(','))).size,count)
      for(const {x,y} of nodes) assert.ok(x>0 && x<width && y>0 && y<height)
    }
  })
}

test('Memento Pop I uses recorded parents even when the curated order switches branches',()=>{
  const rows=['03','08','07','01','02','05','04','09','06'].map((id,index)=>
    state(id,['final','03','08','07','01','02','05','final','04'][index]))
  const {nodes,paths}=evolutionMap([...rows,original],4)
  assert.equal(paths.length,9)
  assert.equal(nodes[6].y,nodes[8].y)
  assert.equal(nodes[7].y,nodes[9].y)
  assert.ok(paths[8].endsWith('L'+nodes[6].x+' '+nodes[6].y))
  assert.ok(paths[7].endsWith('L'+nodes[9].x+' '+nodes[9].y))
  assert.deepEqual(evolutionMap([state('orphan','missing'),original],2).paths,[])
})
