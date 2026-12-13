import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {wallArtGroup,wallArtProductFamily} from './wallArt.js'
import {physicalVariant,commercialLabel,selectionCatalog} from './wallArtIdentity.js'
import {providerNativeService} from './providerNative.server.js'
import {presentationDefinitions,presentationCategories,categoryForCatalog,normalizeMatrixCandidate,presentationExclusion} from './presentations.js'
import {expandStudioPrintPresentations} from './studioPrints.js'
import {matrixCacheKey} from './dynamicMatrix.js'
import {catalogCartProjection} from './commerce.js'

const rows=JSON.parse(readFileSync(new URL('../../tests/fixtures/wallArtObserved.json',import.meta.url)))
const expected={'fine-art':'fine_art_print','framed-posters':'framed_poster','fine-art-framed-poster':'framed_fine_art',
  'mounted-framed-posters':'mounted_framed_poster','mounted-fine-art':'mounted_framed_fine_art',
  posters:'poster',canvas:'canvas','framed-canvas':'framed_canvas',acrylic:'acrylic',metallic:'metal'}
// Schema values observed, UID intentionally synthetic.
rows.push({cat:'metallic',uid:'fixture_metallic_print_product',attrs:{MetallicProperties:'3-mm-silver-brushed',MetallicGrainDirection:'hor-grain',MetallicEdge:'none'}})
for(const {cat,uid,attrs,w,h} of rows)test('Gelato classification and snapshot round trip '+cat,async()=>{
  const definition={provider:'gelato',catalogId:cat,family:presentationCategories[categoryForCatalog(cat)][0],filters:cat==='posters'?{PaperType:[attrs.PaperType]}:{}}
  const row={externalId:uid,externalVariantId:uid,attributes:attrs,widthMm:Number(w),heightMm:Number(h)}
  assert.equal(presentationExclusion(definition,row,row),null)
  const schema={attributes:cat==='posters'?[{id:'UnifiedPaperType',values:[{id:'200-gsm-uncoated'}]},{id:'PaperType',values:[{id:attrs.PaperType}]}]:[]}
  const product={externalId:uid,variants:[row],supportedCountries:['MX']}
  const service=providerNativeService({},()=>({definition:async()=>schema,search:async()=>({items:[product]}),product:async()=>product}))
  const input={provider:'gelato',catalogId:cat,presentationId:presentationDefinitions('gelato',cat,schema)[0].id,country:'MX'}
  const {candidates:[normalized]}=await service.nativeConfigure(input)
  const {snapshot}=await service.nativeResolve({...input,externalId:uid,variantId:uid,configuration:{}})
  assert.equal(snapshot.variant.commercialFamily,expected[cat])
  assert.deepEqual(snapshot.variant.attributes,attrs)
  assert.equal(snapshot.variant.externalVariantId,uid)
  assert.deepEqual((await service.nativeConfigure({...input,country:'US'})).exclusions,{market:1})
  const restored=normalizeMatrixCandidate(JSON.parse(JSON.stringify(normalized)),definition)
  assert.equal(restored.commercialFamily,expected[cat])
  assert.equal(restored.externalVariantId,uid)
  assert.deepEqual(restored.sourceAttributes,attrs)
  assert.equal(presentationExclusion(definition,row,{attributes:{...attrs,ProductStatus:'deactivated'}}),'inactive')
  if(cat==='metallic')assert.equal(restored.attributes.metallic_grain_direction,'hor-grain')
})
test('front, frame and print area are independent, contradictions quarantined',()=>{
  const raw={widthMm:452,heightMm:552,attributes:{Orientation:'ver',FrameSize:'452x552-mm',CanvasFormat:'400x500-mm'},printAreas:[{widthMm:460,heightMm:560}]}
  const resolve=r=>physicalVariant(r,'gelato','framed-canvas')
  const result=resolve(raw)
  assert.deepEqual(result.physical.exterior,{widthMm:452,heightMm:552})
  assert.deepEqual(result.physical.printAreas,raw.printAreas)
  assert.equal(result.physical.wrap,null)
  assert.deepEqual(expandStudioPrintPresentations(result,[true,false].map(is_active=>({id:is_active,size_code:'40X50CM',is_active,orientation:'portrait'}))).map(r=>r.artworkPrintId),[true])
  assert.equal(resolve({...raw,widthMm:552,heightMm:452}).exclusion,'orientation')
  assert.equal(resolve({...raw,attributes:{FrameSize:'452x552-mm'}}).exclusion,'incomplete_attributes')
  assert.deepEqual(resolve(result),result)
})
test('family signals and selective cache keys',()=>{
  assert.equal(wallArtGroup({externalId:'fine_arts_poster_geo'}),'fine_art_print')
  assert.equal(wallArtProductFamily(wallArtGroup({title:'Metallic Print'})),'metal')
  for(const catalogId of ['fine-art','metallic','framed-canvas','posters']){
    assert.equal(matrixCacheKey({provider:'gelato',catalogId}).includes('classification-v2'),['fine-art','metallic'].includes(catalogId))
  }
})
test('acrylic cart retains commercial SKU, market and amount without disclosing supplier',()=>{
  const v={id:'v',sku:'WALL-TEST',gallery:[{url:'/test'}],commercialFamily:'acrylic',supplierConfiguration:[{}],
    countries:['MX'],priceBooks:[{id:'b',status:'active',country:'MX',currency:'MXN',channel:'storefront',priority:0}],
    entries:[{id:'e',status:'active',price_book_id:'b',product_variant_id:'v',amount_minor:445392}]}
  const line=catalogCartProjection(v,'MX','MXN')
  assert.equal(line.sku,v.sku)
  assert.equal(line.variantId,v.id)
  assert.equal(line.amountMinor,445392)
  assert.equal(commercialLabel(line.commercialFamily,(_,en)=>en),'Acrylic')
  assert.equal(line.supplierConfiguration,undefined)
  assert.equal(catalogCartProjection(v,'US','USD'),null)
})

test('one-to-one and legacy discovery embeds resolve only the mapped catalog',()=>{
  const mapping={provider_code:'gelato',external_variant_id:'acrylic_print_product_af_500x700-mm_ap_4-mm_ae_none_cl_4-0_ver'}
  const row={product_discovery_candidates:{...mapping,catalog_id:'acrylic'}}
  for(const value of [row,[row],[null,row]])assert.equal(selectionCatalog(value,mapping),'acrylic')
  for(const value of [null,undefined,[],{}])assert.equal(selectionCatalog(value,mapping),null)
  assert.equal(selectionCatalog(row,{...mapping,provider_code:'prodigi'}),null)
  assert.equal(selectionCatalog(row,{...mapping,external_variant_id:'other'}),null)
})
