import test from 'node:test'
import assert from 'node:assert/strict'
import {providerNativeService} from './providerNative.server.js'
import {gelatoAdapter,prodigiAdapter} from './providers.js'
import {nativeProducts,nativeGelatoFetch} from '../../tests/fixtures/nativeProviderCatalog.js'
import {artworkGeometry,configurationCompatibility,approvedConfigurations,attributeOptions,matchesAttributes} from './configuration.js'

function metadataDb() {
  const rows=new Map(),writes=[]
  return {rows,writes,from(table){
    assert.equal(table,'provider_metadata_cache','Discovery must never depend on supplier runs/entries/groups or create commerce records')
    let key='',provider='',fingerprint,mutation,ignore=false,updated
    const persist=value=>{writes.push(value);rows.set(value.provider_code+':'+value.cache_key,value)}
    return {select(){return this},eq(field,value){if(field==='cache_key')key=value;if(field==='provider_code')provider=value;if(field==='fingerprint')fingerprint=value;return this},
      update(value){mutation=value;return this},
      async maybeSingle(){
        const row=rows.get(provider+':'+key)
        if(!mutation)return {data:row || null}
        if(ignore && row || fingerprint && row?.fingerprint!==fingerprint)return {data:null}
        updated={...row,...mutation};persist(updated);return {data:updated}
      },
      upsert(value,options){
        if(options?.ignoreDuplicates) {
          mutation=value;key=value.cache_key;provider=value.provider_code;ignore=true;return this
        }
        persist(value);return Promise.resolve({data:null})
      },
      then(resolve){return this.maybeSingle().then(resolve)}}

  }}
}
const selection={PaperFormat:'A2',FrameColor:'black'}
const input={provider:'gelato',catalogId:'framed-posters',country:'MX',selection,externalId:nativeProducts[0].productUid,variantId:nativeProducts[0].productUid}

test('empty cache/no active revision: native catalogs, structured attributes and exact filtered variants work without SKU indexing',async()=>{
  const db=metadataDb(),calls=[]
  const service=providerNativeService(db,()=>gelatoAdapter('fixture-key',nativeGelatoFetch({calls})))
  const discovery=await service.nativeDiscover({provider:'gelato',category:'framed'})
  assert.equal(discovery.presentations.length,1)
  assert.equal(discovery.presentations[0].catalogId,'framed-posters')
  assert.equal(discovery.presentations[0].id,'jbu:framed_print:framed-posters')
  const config=await service.nativeConfigure({provider:'gelato',catalogId:'framed-posters',country:'MX',selection})
  assert.equal(config.candidates.length,1)
  assert.equal(config.candidates[0].externalVariantId,nativeProducts[0].productUid)
  assert.deepEqual(calls.find(row=>row.body && Object.keys(row.body.attributeFilters || {}).length)?.body.attributeFilters,{PaperFormat:['A2'],FrameColor:['black']})
  const resolved=await service.nativeResolve(input)
  assert.equal(resolved.snapshot.mode,'native_v1')
  assert.equal(resolved.snapshot.variant.widthMm,420)
  assert.equal(resolved.snapshot.groupKey,'native:gelato:framed-posters')
  assert.equal(db.writes.length,3) // Catalog list + definition + forced fresh definition; only metadata, never search rows.
  assert.ok(db.writes.every(row=>!('variants' in row.value)))
})

test('invalid pairs, forged UIDs, unsupported fields and unsupported destinations fail on fresh provider data',async()=>{
  const service=providerNativeService(metadataDb(),()=>gelatoAdapter('fixture-key',nativeGelatoFetch()))
  const invalid=await service.nativeConfigure({...input,selection:{PaperFormat:'A2',FrameColor:'natural-wood'}})
  assert.equal(invalid.candidates.length,0)
  await assert.rejects(service.nativeResolve({...input,selection:{PaperFormat:'A2',FrameColor:'natural-wood'}}),{code:'native_configuration_changed'})
  await assert.rejects(service.nativeResolve({...input,externalId:'invented_UID',variantId:'invented_UID'}),{code:'native_configuration_changed'})
  await assert.rejects(service.nativeConfigure({...input,selection:{NotAnAttribute:'anything'}}),{code:'native_attribute_invalid'})
  await assert.rejects(service.nativeResolve({...input,country:'GB'}),{code:'provider_variant_unavailable'})
})

test('metadata cache expiry refreshes, failures show stale metadata, and stale metadata never authorizes resolution',async()=>{
  let now=Date.parse('2026-11-20T12:00:00Z'),fail=false
  const calls=[],db=metadataDb()
  const adapter=()=>gelatoAdapter('fixture-key',nativeGelatoFetch({calls,failAll:fail}))
  const service=providerNativeService(db,adapter,{now:()=>now})
  await service.nativeDefinition(input)
  await service.nativeDefinition(input)
  assert.equal(calls.length,1)
  now+=25*3600000;fail=true
  const stale=await service.nativeDefinition(input)
  assert.equal(stale.cache.stale,true)
  await assert.rejects(service.nativeResolve(input),{code:'provider_rate_limited'})
  fail=false
  assert.equal((await service.nativeDefinition(input)).cache.stale,false)
})

test('cache storage outages do not turn metadata persistence into a required discovery index',async()=>{
  const db={from(){throw new Error('cache table unavailable')}}
  const service=providerNativeService(db,()=>gelatoAdapter('fixture-key',nativeGelatoFetch()))
  assert.equal((await service.nativeDiscover({provider:'gelato',category:'framed'})).presentations.length,1)
  assert.equal((await service.nativeResolve(input)).variant.externalVariantId,input.variantId)
})

test('changed provider attributes cannot silently replace a selected manufacturing configuration',async()=>{
  const changed=nativeProducts.map(row=>({...row,attributes:{...row.attributes,FrameColor:'natural-wood'}}))
  const service=providerNativeService(metadataDb(),()=>gelatoAdapter('fixture-key',nativeGelatoFetch({products:changed})))
  await assert.rejects(service.nativeResolve(input),{code:'native_configuration_changed'})
})

test('Prodigi uses native parents and reported combinations, not Gelato filtering or a Cartesian product',async()=>{
  const parent={id:'prod-framed-art',name:'Framed fine art',category:'wall-art/framed-prints',attributes:{framecolour:['black','natural'],glaze:['clear','matte']}}
  const variant={id:'REAL-SKU',sku:'REAL-SKU',dimensions:{width:{mm:297},height:{mm:420}},
    attributeOptions:parent.attributes,combinations:[{attributes:{framecolour:'black',glaze:'clear'}},{attributes:{framecolour:'natural',glaze:'matte'}}]}
  const calls=[]
  const adapter=()=>prodigiAdapter('fixture-key',async(url,options)=>{
    calls.push([url,options.body])
    return Response.json(url.includes('/variants?') ? {data:[variant],total:1} : url.includes('/products?') ? {data:[parent],total:1} : {data:parent})
  })
  const service=providerNativeService(metadataDb(),adapter)
  assert.equal((await service.nativeDiscover({provider:'prodigi',category:'framed_print'})).presentations[0].catalogId,parent.id)
  const config=await service.nativeConfigure({provider:'prodigi',catalogId:parent.id,country:'MX'})
  assert.equal(config.candidates.length,2)
  const discovery=await service.nativeDiscover({provider:'prodigi',category:'framed_print',complete:true})
  const presentation=discovery.presentationCandidates[0]
  const snapshot=await service.nativeMatrixSnapshot({provider:'prodigi',catalogId:parent.id,presentationId:presentation.id,country:'MX'})
  assert.equal(snapshot.matrix.complete,true)
  assert.equal(snapshot.matrix.candidates.length,2)
  const resolved=await service.nativeResolve({provider:'prodigi',catalogId:parent.id,externalId:parent.id,variantId:variant.id,
    configuration:{framecolour:'black',glaze:'clear'},selection:{framecolour:'black'},country:'MX'})
  assert.equal(resolved.snapshot.variant.sku,'REAL-SKU')
  await assert.rejects(service.nativeResolve({provider:'prodigi',catalogId:parent.id,externalId:parent.id,variantId:variant.id,
    configuration:{framecolour:'black',glaze:'matte'},country:'MX'}),{code:'native_configuration_invalid'})
  assert.ok(calls.every(([,body])=>body===undefined))
})

test('artwork geometry estimates crop/borders and DPI without changing supplier identity or certifying production',()=>{
  const art=artworkGeometry({widthPx:3000,heightPx:6000})
  assert.equal(art.orientation,'portrait')
  const contain=configurationCompatibility(art,{widthMm:300,heightMm:300},'contain')
  const cover=configurationCompatibility(art,{widthMm:300,heightMm:300},'cover')
  assert.equal(contain.borderFraction,0.5)
  assert.equal(cover.cropFraction,0.5)
  assert.equal(contain.effectiveDpi,508)
  assert.equal(cover.effectiveDpi,254)
  assert.equal(cover.requiresProductionValidation,true)
  assert.equal(configurationCompatibility(art,{}).known,false)
})

test('public configuration choices use only explicitly approved projections and never add provider-manufacturable combinations',()=>{
  const variants=[{id:'black',productId:'offer',attributes:[{code:'size',value:'A2'},{code:'frame_color',value:'black'}]},
    {id:'natural',productId:'offer',attributes:[{code:'size',value:'A3'},{code:'frame_color',value:'natural'}]}]
  const approved=approvedConfigurations(variants,'offer')
  assert.deepEqual(attributeOptions(approved,{size:'A2'}).frame_color,['black'])
  assert.equal(approved.filter(row=>matchesAttributes(row.attributes,{size:'A2',frame_color:'natural'})).length,0)
})

test('catalog body transport failures preserve safe retry diagnostics without persisting a commercial selection',async()=>{
  const db=metadataDb()
  const service=providerNativeService(db,()=>gelatoAdapter('secret-key',async()=>new Response(new ReadableStream({start(controller){
    controller.error(Object.assign(new Error('do not expose request credentials'),{cause:{code:'UND_ERR_BODY_TIMEOUT'}}))
  }}))))
  await assert.rejects(service.nativeDefinition(input),error=>{
    assert.equal(error.code,'provider_unreachable')
    assert.equal(error.failureKind,'timeout')
    assert.equal(error.failurePhase,'body')
    assert.ok(!JSON.stringify(error).includes('credentials'))
    return true
  })
  assert.equal(db.writes.length,0)
})

test('opaque provider identifiers resolve through native metadata without any Wall Art UID parser',async()=>{
  const uid='opaque-provider-reference-149-z'
  const service=providerNativeService(metadataDb(),()=>gelatoAdapter('fixture-key',nativeGelatoFetch({products:[{...nativeProducts[0],productUid:uid}]})))
  const resolved=await service.nativeResolve({...input,externalId:uid,variantId:uid})
  assert.equal(resolved.snapshot.family,'framed_print')
  assert.equal(resolved.variant.externalVariantId,uid)
})

// Acrylic identity is from the supplied audit. Attribute responses remain documented-shape fixtures.
const acrylicUid='acrylic_12x12-inch-300x300-mm_4-mm_4-0_hor'
const acrylicDefinition={catalogUid:'acrylic',title:'Acrylic',productAttributes:[
  {productAttributeUid:'Orientation',title:'Orientation',values:[{productAttributeValueUid:'hor',title:'Landscape'}]},
]}
const acrylicProduct={productUid:acrylicUid,attributes:{Orientation:'hor'},supportedCountries:['MX'],
  dimensions:{Width:{value:300,measureUnit:'mm'},Height:{value:300,measureUnit:'mm'}}}
function acrylicService({definition=acrylicDefinition,search={products:[acrylicProduct]},calls=[]}={}) {
  return providerNativeService(metadataDb(),()=>gelatoAdapter('fixture-key',async(url,options)=>{
    calls.push({url,body:options.body ? JSON.parse(options.body) : null})
    return Response.json(url.endsWith('/products:search') ? search : url.includes('/products/') ? acrylicProduct : definition)
  }))
}
test('the reported initial Acrylic request permits an empty selection and returns exact supplier candidates',async()=>{
  const calls=[]
  const result=await acrylicService({calls}).nativeConfigure({provider:'gelato',catalogId:'acrylic',selection:{},offset:0,country:'MX'})
  assert.equal(result.schema.family,'acrylic')
  assert.equal(result.candidates[0].externalVariantId,acrylicUid)
  assert.equal(result.candidates[0].widthMm,300)
  assert.deepEqual(calls[1].body,{limit:25,offset:0,attributeFilters:{}})
})
test('malformed Acrylic definitions identify the failing field without returning raw provider values',async()=>{
  for(const [definition,responseField] of [
    [{...acrylicDefinition,catalogUid:'secret-example'},'catalogUid'],
    [{...acrylicDefinition,productAttributes:null},'productAttributes'],
    [{...acrylicDefinition,productAttributes:[null]},'productAttributes[].productAttributeUid'],
    [{...acrylicDefinition,productAttributes:[{productAttributeUid:'Orientation',values:null}]},'productAttributes[].values'],
    [{...acrylicDefinition,productAttributes:[{productAttributeUid:'Orientation',values:[null]}]},'productAttributes[].values[].productAttributeValueUid'],
  ]) {
    await assert.rejects(acrylicService({definition}).nativeConfigure({provider:'gelato',catalogId:'acrylic',country:'MX'}),error=>{
      assert.equal(error.code,'invalid_provider_response')
      assert.equal(error.providerOperation,'catalog_definition')
      assert.equal(error.responseField,responseField)
      assert.ok(!JSON.stringify(error).includes('secret-example'))
      return true
    })
  }
})
test('malformed Acrylic search and pagination remain fail closed with a distinct operation',async()=>{
  for(const [search,responseField] of [
    [{products:null},'products'],[{products:[null]},'products[].productUid'],
    [{products:[acrylicProduct],nextOffset:0},'pagination'],
  ]) {
    await assert.rejects(acrylicService({search}).nativeConfigure({provider:'gelato',catalogId:'acrylic',country:'MX'}),error=>{
      assert.equal(error.code,'invalid_provider_response')
      assert.equal(error.providerOperation,'catalog_search')
      assert.equal(error.responseField,responseField)
      return true
    })
  }
})

test('Acrylic attributes without a values array use authoritative catalog-wide facets and resolve exact UIDs',async()=>{
  for(const missingValues of [undefined,null,{unexpected:'shape'}]) {
    const calls=[]
    const definition={...acrylicDefinition,productAttributes:[{productAttributeUid:'Orientation',title:'Orientation',values:missingValues}]}
    const search={products:[acrylicProduct],hits:{attributeHits:{Orientation:{hor:2,ver:0}}}}
    const service=acrylicService({definition,search,calls})
    const initial=await service.nativeConfigure({provider:'gelato',catalogId:'acrylic',selection:{},offset:0,country:'MX'})
    assert.deepEqual(initial.schema.attributes[0].values,[{id:'hor',title:'hor'}])
    assert.equal(initial.candidates[0].externalVariantId,acrylicUid)
    assert.deepEqual(calls.filter(row=>row.body).map(row=>row.body),[{limit:1,offset:0},{limit:25,offset:0,attributeFilters:{}}])
    const resolved=await service.nativeResolve({provider:'gelato',catalogId:'acrylic',country:'MX',selection:{Orientation:'hor'},externalId:acrylicUid,variantId:acrylicUid})
    assert.equal(resolved.variant.externalVariantId,acrylicUid)
    // A fresh definition at save time obtains fresh native facets as well.
    assert.equal(calls.filter(row=>row.body?.limit===1).length,2)
    await assert.rejects(service.nativeConfigure({provider:'gelato',catalogId:'acrylic',country:'MX',selection:{Orientation:'invented'}}),{code:'native_attribute_invalid'})
  }
})
test('missing values cannot be inferred from individual products or unvalidated facet counts',async()=>{
  const definition={...acrylicDefinition,productAttributes:[{productAttributeUid:'Orientation',values:null}]}
  for(const hits of [undefined,{},[],{hor:'2'},{hor:-1},{hor:0},{hor:1.5}]) {
    await assert.rejects(acrylicService({definition,search:{products:[acrylicProduct],hits:{attributeHits:{Orientation:hits}}}})
      .nativeDefinition({provider:'gelato',catalogId:'acrylic'}),{code:'invalid_provider_response',responseField:'productAttributes[].values'})
  }
})
test('multiple missing attribute lists share one bounded facet read; normal definitions need none',async()=>{
  const calls=[]
  const definition={...acrylicDefinition,productAttributes:[{productAttributeUid:'Orientation'},{productAttributeUid:'Thickness',values:null}]}
  const result=await acrylicService({definition,calls,search:{products:[acrylicProduct],hits:{attributeHits:{Orientation:{hor:1},Thickness:{'4-mm':1}}}}})
    .nativeDefinition({provider:'gelato',catalogId:'acrylic'})
  assert.equal(result.attributes.length,2)
  assert.equal(calls.length,2)
  assert.deepEqual(calls[1].body,{limit:1,offset:0})
  const normalCalls=[]
  await acrylicService({calls:normalCalls}).nativeDefinition({provider:'gelato',catalogId:'acrylic'})
  assert.equal(normalCalls.length,1)
})

test('complete matrices survive a new service instance, stay isolated by country, and survive failed refresh',async()=>{
  const db=metadataDb(),calls=[]
  let now=Date.parse('2026-11-20T12:00:00Z'),fail=false
  const adapter=()=>gelatoAdapter('fixture-key',nativeGelatoFetch({calls,failAll:fail}))
  const service=()=>providerNativeService(db,adapter,{now:()=>now})
  const request={provider:'gelato',catalogId:'framed-posters',presentationId:'jbu:framed_print:framed-posters',country:'MX'}
  const discovery=await service().nativeDiscover({provider:'gelato',category:'framed',country:'MX',complete:true})
  assert.equal(discovery.presentationCandidates.length,1)
  assert.equal(calls.filter(row=>row.url.endsWith('/products:search')).length,0)
  const [first, concurrent]=await Promise.all([service().nativeMatrixSnapshot(request),service().nativeMatrixSnapshot(request)])
  assert.deepEqual(concurrent.matrix,first.matrix)
  assert.equal(calls.filter(row=>row.url.endsWith('/products:search')).length,2)
  assert.ok(first.matrix.complete)
  assert.equal(first.matrix.candidates.length,2)
  const initialCalls=calls.length
  const reads=new Map()
  const pinned=await Promise.all(first.matrix.candidates.map(row=>service().resolveCachedMatrix({
    ...request,externalId:row.externalId,variantId:row.externalVariantId,configuration:row.configuration,
  },reads)))
  assert.deepEqual(pinned.map(row=>row.variant.externalVariantId),first.matrix.candidates.map(row=>row.externalVariantId))
  assert.equal(reads.size,1)
  await assert.rejects(service().resolveCachedMatrix({...request,externalId:'forged',variantId:'forged'},reads),
    {code:'native_configuration_changed'})
  assert.deepEqual((await service().nativeMatrixSnapshot(request)).matrix,first.matrix)
  assert.equal(calls.length,initialCalls)
  const gb=await service().nativeMatrixSnapshot({...request,country:'GB'})
  assert.deepEqual(gb.matrix.candidates,[])
  now+=7*3600000
  fail=true
  const saved=await service().nativeMatrixSnapshot(request)
  assert.equal(saved.cache.stale,true)
  assert.equal(saved.cache.fetchedAt,first.cache.fetchedAt)
  await assert.rejects(service().nativeMatrixSnapshot({...request,refresh:true}),{code:'provider_rate_limited'})
  assert.deepEqual((await service().nativeMatrixSnapshot(request)).matrix,first.matrix)
})

test('a large matrix resumes persisted offsets from another service instance and publishes only the complete snapshot',async()=>{
  const db=metadataDb(),offsets=[]
  const provider=gelatoAdapter('fixture-key',nativeGelatoFetch())
  const make=()=>providerNativeService(db,()=>({...provider,async search({offset}){
    offsets.push(offset)
    const original=(await provider.product(nativeProducts[0].productUid))
    const uid='framed-fixture-'+offset
    return {items:[{...original,externalId:uid,variants:original.variants.map(row=>({...row,externalVariantId:uid}))}],
      pagination:{offset,sourceCount:1,sourceIds:[uid],total:8}}
  }}))
  const request={provider:'gelato',catalogId:'framed-posters',presentationId:'jbu:framed_print:framed-posters',country:'MX'}
  const first=await make().nativeMatrixSnapshot(request)
  assert.ok(first.pending && !first.progress.complete)
  assert.equal(first.progress.pages,3)
  assert.equal(first.progress.candidates.length,3)
  assert.ok(![...db.rows.keys()].some(key=>key.includes('complete-matrix')))
  assert.equal((await make().nativeMatrixSnapshot({...request,resume:true})).pending,true)
  const complete=await make().nativeMatrixSnapshot({...request,resume:true})
  assert.equal(complete.matrix.complete,true)
  assert.deepEqual(offsets,[0,1,2,3,4,5,6,7])
  assert.equal(complete.matrix.candidates.length,8)
  assert.deepEqual((await make().nativeMatrixSnapshot({...request,selection:{}})).matrix,complete.matrix)
  assert.equal(offsets.length,8)
})

test('a 664-candidate legacy Canvas matrix is normalized without refetching the supplier', async () => {
  const db=metadataDb(),calls=[]
  const service=providerNativeService(db,()=>gelatoAdapter('fixture-key',nativeGelatoFetch({calls})))
  const input={provider:'gelato',catalogId:'framed-posters',presentationId:'jbu:framed_print:framed-posters',country:'MX'}
  await service.nativeMatrixSnapshot(input)
  const stored=db.writes.find(row=>row.cache_key.includes(':complete-matrix:'))
  assert.ok(stored)
  const canvas={...input,catalogId:'canvas',presentationId:'jbu:canvas:canvas'}
  const {createHash}=await import('node:crypto')
  const {matrixCacheKey,matrixDimensions,matrixConfigurationId,matrixCells}=await import('./dynamicMatrix.js')
  const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
  const definition=db.rows.get('gelato:v1:definition:framed-posters')
  db.rows.set('gelato:v1:definition:canvas',{...definition,value:{...definition.value,catalogId:'canvas'}})
  const key='v1:complete-matrix:'+hash([1,matrixCacheKey(canvas),stored.value.matrix.technical.definitionVersion])
  const original=Array.from({length:664},(_,index)=>{
    const landscape=index%2===1
    const sourceAttributes={Orientation:landscape ? 'hor' : 'ver',CanvasMaterial:'canvas'}
    if(index%4<2)Object.assign(sourceAttributes,{UnifiedCanvasFormat:'12x16-inch-300x400-mm',CanvasThicknessType:index%8<4 ? 'wood-fsc-slim' : 'wood-fsc-thick'})
    else Object.assign(sourceAttributes,{CanvasFormat:'16x20-inch-400x500-mm',CanvasFrame:'wood-fsc-thick'})
    return {externalId:'canvas-'+index,externalVariantId:'canvas-'+index,sku:'canvas-'+index,configuration:{},
      sourceAttributes,attributes:{orientation:sourceAttributes.Orientation},countries:['MX']}
  })
  db.rows.set('gelato:'+key,{...stored,cache_key:key,value:{matrix:{...stored.value.matrix,
    presentation:{id:canvas.presentationId,version:1,family:'canvas'},candidates:original,pages:30,sourceCount:704,unresolved:0}}})
  const before=calls.length
  const {matrix}=await service.nativeMatrixSnapshot(canvas)
  assert.equal(calls.length,before)
  assert.equal(matrix.pages,30)
  assert.equal(matrix.sourceCount,704)
  assert.equal(matrix.candidates.length,664)
  assert.deepEqual(matrix.candidates.map(matrixConfigurationId),original.map(matrixConfigurationId))
  assert.deepEqual(matrixDimensions(matrix.candidates),['size','orientation','stretcher_thickness','canvas_construction'])
  const [first,second,third]=matrix.candidates
  assert.equal(first.attributes.stretcher_thickness,'wood-fsc-slim')
  assert.equal(second.attributes.orientation,'hor')
  assert.equal(third.attributes.canvas_construction,'wood-fsc-thick')
  assert.equal(third.attributes.size,'16x20-inch-400x500-mm')
  assert.deepEqual(first.sourceAttributes,original[0].sourceAttributes)
  assert.equal(first.presentationId,canvas.presentationId)
  assert.equal(matrix.candidates.filter(row=>matchesAttributes(row.attributes,{orientation:'ver',stretcher_thickness:'wood-fsc-slim'})).length,83)
  assert.equal(matrixCells(matrix.candidates,{rowAxis:'size',columnAxis:'orientation',filters:{
    size:'16x20-inch-400x500-mm',stretcher_thickness:'wood-fsc-slim',
  }}).length,0)
})

test('framed discovery requests only the selected catalog, keeping technical family',async()=>{
  const ids=['framed-posters','fine-art-framed-poster','mounted-framed-posters','mounted-fine-art']
  const reads=[]
  const service=providerNativeService(metadataDb(),()=>({
    categories:async()=>ids.map(id=>({id})),
    definition:async id=>{
      reads.push(id)
      return {id,attributes:[{id:'FrameMaterial',values:[{id:'wood',title:'Wood'}]},
        {id:'UnifiedPaperType',values:[{id:'170-gsm-65lb-coated-silk',title:'170 gsm'}]},
        {id:'UnifiedPaperFormat',values:[{id:'a2',title:'A2'}]}]}
    },
  }))
  for(const id of ids){
    const result=await service.nativeDiscover({provider:'gelato',category:id==='framed-posters'?'framed':id,complete:true})
    assert.equal(result.categories.length,4)
    assert.deepEqual(result.presentationCandidates.map(p=>p.catalogId),[id])
    const card=result.presentationCandidates[0]
    assert.equal(card.family,'framed_print')
    if(id==='framed-posters'){
      assert.equal(card.stocks[0].id,'170-gsm-65lb-coated-silk')
      assert.equal(card.formats[0].id,'a2')
    }
  }
  assert.deepEqual(reads,ids)
})

test('framed paper filter survives matrix lookup for pinning, with no cross-filter cache fallback',async()=>{
  const calls=[]
  const service=providerNativeService(metadataDb(),()=>gelatoAdapter('fixture-key',nativeGelatoFetch({calls})))
  const request={provider:'gelato',country:'MX',catalogId:'framed-posters',presentationId:'jbu:framed_print:framed-posters',
    selection:{PaperType:'200-gsm-80lb-uncoated',PaperFormat:'A2'}}
  const result=await service.nativeMatrixSnapshot(request)
  assert.equal(result.matrix.candidates.length,1)
  assert.deepEqual(calls.find(row=>row.url.endsWith('/products:search')).body.attributeFilters,
    {PaperFormat:['A2'],PaperType:['200-gsm-80lb-uncoated']})
  const row={...request,externalId:input.externalId,variantId:input.variantId}
  const reads=new Map()
  assert.equal((await service.resolveCachedMatrix(row,reads)).variant.externalVariantId,input.variantId)
  await assert.rejects(service.resolveCachedMatrix({...row,selection:{PaperFormat:'A3'}},reads),{code:'studio_matrix_refresh_required'})
})

test('unfiltered framed discovery crosses page 33, resumes from storage and pins the final SKU',async()=>{
  const {readStudioMatrix}=await import('./dynamicMatrix.js')
  const db=metadataDb(), offsets=[], progress=[]
  const provider=gelatoAdapter('fixture-key',nativeGelatoFetch())
  const original=await provider.product(nativeProducts[0].productUid)
  const make=()=>providerNativeService(db,()=>({...provider,async search({offset}){
    offsets.push(offset)
    const items=Array.from({length:25},(_,i)=>{
      const uid='framed_poster_'+(i+offset)+'_wood'
      return {...original,externalId:uid,variants:original.variants.map(row=>({...row,externalVariantId:uid,
        attributes:{...row.attributes,Notes:'x'.repeat(2400),ProductStatus:offset+i<192?'deactivated':'activated'}}))}
    })
    return {items,pagination:{offset,sourceCount:25,sourceIds:items.map(row=>row.externalId),total:975}}
  }}))
  const request={provider:'gelato',catalogId:'framed-posters',presentationId:'jbu:framed_print:framed-posters',country:'US'}
  const result=await readStudioMatrix({input:request,loadSnapshot:async input=>{
    const data=await make().nativeMatrixSnapshot(input)
    if(data.progress && input.previous){
      assert.ok(data.progress.delta)
      assert.ok(data.progress.candidates.length<=75)
    }
    return data
  },onProgress:p=>progress.push(p)})
  assert.equal(progress.find(p=>p.pages===33).candidates.length,633)
  assert.equal(result.value.candidates.length,783)
  assert.equal(result.value.complete,true)
  assert.ok(Buffer.byteLength(JSON.stringify(result.value))>2000000)
  assert.ok(db.writes.every(row=>Buffer.byteLength(JSON.stringify(row.value))<2000000))
  assert.deepEqual(offsets,Array.from({length:39},(_,i)=>25*i))
  const uid='framed_poster_974_wood'
  const pin=await make().resolveCachedMatrix({...request,externalId:uid,variantId:uid},new Map())
  assert.equal(pin.variant.externalVariantId,uid)
})

test('incompressible snapshots split across rows, missing blocks cannot authorize a variant',async()=>{
  const {packMatrix,unpackMatrix}=await import('./matrixStorage.server.js')
  const {randomBytes,createHash}=await import('node:crypto')
  const matrix={complete:true,candidates:[{title:randomBytes(1800000).toString('base64')}]}
  const blocks=new Map()
  const value=await packMatrix(matrix,(key,value)=>blocks.set(key,{value}))
  assert.ok(blocks.size>1)
  const row={value,fingerprint:createHash('sha256').update(JSON.stringify({matrix})).digest('hex')}
  assert.deepEqual((await unpackMatrix(row,key=>blocks.get(key))).value.matrix,matrix)
  blocks.delete(value.refs[0])
  await assert.rejects(unpackMatrix(row,key=>blocks.get(key)),/matrix_block_missing/)
})

test('large complete matrices negotiate transport compression without altering the response',async()=>{
  const {matrixResponse}=await import('./matrixStorage.server.js')
  const {gunzipSync}=await import('node:zlib')
  const data={matrix:{complete:true,candidates:[{title:'á'.repeat(600000)}]}}
  for(const encoding of ['br, gzip','gzip;q=0']){
    const response=await matrixResponse(new Request('https://example.org',{headers:{'accept-encoding':encoding}}),data)
    assert.equal(response.headers.get('content-encoding'),encoding==='br, gzip'?'gzip':null)
    assert.deepEqual(encoding==='br, gzip'?JSON.parse(gunzipSync(await response.arrayBuffer())):await response.json(),data)
  }
})
