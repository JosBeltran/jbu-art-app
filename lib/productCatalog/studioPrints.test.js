import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compatibleStudioPrints,expandStudioPrintPresentations,searchStudioArtworks} from './studioPrints.js'
import {compatibleArtworkPrints} from '../printPresentation.js'
const photo={id:'photo-print',size_code:'A2',orientation:'portrait',is_active:false,border_unit:'none'}
const variant={widthMm:420,heightMm:594,attributes:{orientation:'portrait'}}
test('inactive photo print is usable for draft discovery without enabling public eligibility',()=>{
  assert.deepEqual(compatibleStudioPrints(variant,[photo]),[photo])
  assert.deepEqual(compatibleArtworkPrints(variant,[photo]),[])
  assert.equal(photo.is_active,false)
  assert.equal(expandStudioPrintPresentations(variant,[photo])[0]?.artworkPrintId,'photo-print')
})
test('draft discovery still requires normalized dimensions',()=>{
  assert.deepEqual(compatibleStudioPrints({...variant,widthMm:300},[photo]),[])
  assert.deepEqual(compatibleStudioPrints(variant,[{...photo,size_code:null}]),[])
})
test('draft discovery still rejects conflicting orientation',()=>{
  assert.deepEqual(compatibleStudioPrints(variant,[{...photo,orientation:'landscape'}]),[])
})
test('title lookup returns a draft photograph with no prints',async()=>{
  const work={id:'photo',title:'Cerro y Ciudad 01',title_en:null,sku:'foto-cerro-01',primary_image_url:'/photo.jpg'}
  const db={from(table){assert.equal(table,'artworks');return {
    select(columns){assert.equal(columns,'id,title,title_en,sku,primary_image_url');return this},
    ilike(column,pattern){this.found=String(work[column] || '').toLowerCase().includes(pattern.slice(1,-1).toLowerCase());return this},
    order(){return this},limit(){return Promise.resolve({data:this.found?[work]:[],error:null})},
  }}}
  assert.deepEqual(await searchStudioArtworks(db,'Cerro y Ciudad 01'),[work])
  assert.deepEqual(await searchStudioArtworks(db,'foto-cerro-01'),[work])
  assert.deepEqual(await searchStudioArtworks(db,'no existe'),[])
})
