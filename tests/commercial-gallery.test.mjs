import test from 'node:test'
import assert from 'node:assert/strict'
import {verifiedGallery} from '../lib/productCatalog/commercialGallery.js'

function variant(){
  const identity={art:'v03',family:'acrylic',print:'print-0',geometry:[500,400,0,'contain']}
  const link={
    asset_id:'photo',verified_at:'2026-12-20',is_primary:true,
    configuration_snapshot:{attributes:[{code:'jbu_border',value:'0 %'}],providerMappings:[{provider:'gelato',variant:'uid'}]},
    art_assets:{artwork_id:'v03',visibility:'public',processing_status:'ready',asset_type:'mockup',public_url:'full.webp'},
    commercial:{identity,authorized:true,origin:'gelato',card:'card.webp',thumb:'thumb.webp'},
  }
  return {
    products:{family_code:'acrylic',artwork_products:[{artworks:{id:'v03'}}]},
    artwork_print_id:'print-0',wall_art_mockups:{width_mm:500,height_mm:400,border_mm:0,fit:'contain'},
    product_variant_attribute_values:[{attribute_code:'jbu_border',text_value:'0 %'}],
    provider_product_mappings:[{provider_code:'gelato',external_variant_id:'uid'}],
    product_variant_assets:[link],
  }
}
test('compact cards use optimized images, full gallery keeps thumbnail and selection',()=>{
  const row=variant()
  assert.equal(verifiedGallery(row,true)[0].url,'card.webp')
  assert.equal(verifiedGallery(row)[0].thumb,'thumb.webp')
  assert.equal(verifiedGallery(row)[0].url,'full.webp')
  assert.ok(!verifiedGallery(row)[0].illustration)
})
test('reject stale or unauthorized commercial photos',()=>{
  for(const change of [
    r=>r.products.artwork_products[0].artworks.id='v02',
    r=>r.products.family_code='metal',
    r=>r.artwork_print_id='different',
    r=>r.wall_art_mockups.width_mm=400,
    r=>r.product_variant_attribute_values[0].text_value='10 %',
    r=>r.provider_product_mappings[0].provider_code='prodigi',
    r=>r.provider_product_mappings[0].external_variant_id='uid-2',
    r=>r.product_variant_assets[0].commercial.authorized=false,
    r=>r.product_variant_assets[0].art_assets.visibility='private',
    r=>r.product_variant_assets[0].art_assets.asset_type='production_derivative',
    r=>r.product_variant_assets[0].verified_at=null,
  ]){
    const row=variant()
    change(row)
    assert.deepEqual(verifiedGallery(row),[])
  }
})
test('verified legacy images remain usable and reset retains secondary photos',()=>{
  const row=variant()
  const link=row.product_variant_assets[0]
  delete link.commercial
  link.is_primary=false
  assert.equal(verifiedGallery(row,true)[0].url,'full.webp')
  row.product_variant_assets.push({...link,asset_id:'third',display_order:3},{...link,asset_id:'first',is_primary:true})
  assert.equal(verifiedGallery(row)[0].primary,true)
  for(const image of row.product_variant_assets)image.is_primary=false
  assert.equal(verifiedGallery(row).length,3)
  assert.equal(verifiedGallery(row).some(x=>x.primary),false)
})
