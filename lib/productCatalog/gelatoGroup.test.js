import test from 'node:test'
import assert from 'node:assert/strict'
import {gelatoAdapter} from './providers.js'
import {groupAction} from './gelatoGroup.js'
import {orderFulfillment} from './orderFulfillment.js'

const cases=[['40x50',5,2],['40x50',10,1],['30x40',20,1],['50x70',20,1]]
function fixture(count=4){
  const orderId=crypto.randomUUID()
  const order={id:orderId,payment_status:'PAID',payment_method:'stripe',stripe_session_id:'cs_test_new',
    buyer_name:'Test Buyer',buyer_email:'buyer@example.test',charged_currency:'MXN',
    shipping_address:{country:'MX',city:'Monterrey',postal_code:'64000',line1:'Fixture'}}
  const rows=cases.slice(0,count).map(([size,border,quantity],i)=>{
    const uid='canvas-'+size
    const configuration={}
    return {id:crypto.randomUUID(),order_id:orderId,quantity,print_size_snapshot:size,
      catalog_configuration_snapshot:{variantId:'v'+i,sku:'canvas-'+i,amountMinor:10000,currency:'MXN',
        attributes:[{code:'border',value:border+'%'}],supplierConfiguration:[{provider:'gelato',variant:uid,configuration}]}}
  })
  const tables={orders:[order],gelato_groups:[],catalog_fulfillment_jobs:[],order_items:[...rows,
    {id:'original',order_id:orderId,quantity:1},{id:'other',order_id:orderId,quantity:1,
      catalog_configuration_snapshot:{variantId:'other',supplierConfiguration:[{provider:'prodigi'}]}}],
    product_variants:rows.map((row,i)=>({id:'v'+i,provider_product_mappings:[{provider_code:'gelato',
      id:'m'+i,external_variant_id:row.catalog_configuration_snapshot.supplierConfiguration[0].variant,external_configuration:{}}]}))}
  const calls=[]
  let remote,loseResponse=false
  const db={
    from(table){
      let values=tables[table],patch,single=false
      const q={select(){return q},eq(key,value){values=values.filter(row=>row[key]===value);return q},
        in(key,ids){values=values.filter(row=>ids.includes(row[key]));return q},
        single(){single=true;return q},maybeSingle(){single=true;return q},
        upsert(batch){for(const row of batch)if(!values.some(v=>v.file_key===row.file_key))values.push({...row,state:"queued"});return q},
        insert(row){values.push({...row,state:'quoted'});return q},update(row){patch=row;return q},
        then(resolve){if(patch)values.forEach(row=>Object.assign(row,patch));resolve({data:single?structuredClone(values[0]):values})}}
      return q
    },
    rpc(name,{_lines,_update}){
      assert.equal(name,'claim_gelato_group')
      const g=tables.gelato_groups[0]
      if(tables.catalog_fulfillment_jobs.length!==count || g.state!==(_update?'draft':'quoted'))return {error:new Error('blocked')}
      g.state=_update?'updating':'creating'
      return {data:Object.fromEntries(_lines.map(row=>[row.itemReferenceId,row.itemReferenceId+'.jpg']))}
    },
    storage:{from:()=>({createSignedUrl:path=>({data:{signedUrl:'https://fixture.test/'+path}})})},
  }
  const api=gelatoAdapter('fixture',async(url,options)=>{
    const body=options.body && JSON.parse(options.body)
    calls.push({url,body,method:options.method})
    if(url.endsWith(':quote'))return Response.json({quotes:[{products:body.products.map(row=>({...row,currency:'MXN',price:20*row.quantity})),
      shipmentMethods:[{shipmentMethodUid:'standard',currency:'MXN',price:30}]}]})
    if(url.endsWith(':search'))return Response.json({orders:remote?[remote]:[]})
    if(options.method==='GET')return Response.json(remote)
    remote={...body,id:'draft-1'}
    if(loseResponse)throw new Error('lost')
    return Response.json(remote)
  })
  const act=action=>groupAction(db,'admin',api,{orderId,action,method:'standard',quoteId:tables.gelato_groups[0]?.quote.id},true)
  const prepare=i=>tables.catalog_fulfillment_jobs.push({order_id:orderId,order_item_id:rows[i].id,provider_code:'gelato',mapping_id:'m'+i})
  return {db,tables,orderId,act,calls,prepare,rows,lose:()=>{loseResponse=true}}
}

for(const count of [1,4])test('one manual draft with '+count+' independently prepared Canvas lines',async()=>{
  const {db,orderId,act,calls,prepare,rows}=fixture(count)
  const quote=await act('quote')
  const units=count===4?5:2
  assert.equal(quote.manufacturingMinor,units*2000)
  assert.equal(quote.options[0].shippingMinor,3000)
  assert.equal((await orderFulfillment(db,orderId)).paidMinor,units*10000)
  assert.equal(calls.length,1)
  for(let i=0;i<count-1;i++)prepare(i)
  await assert.rejects(act('create'))
  prepare(count-1)
  assert.equal(calls.filter(c=>c.url.endsWith('/orders')).length,0)
  const attempts=await Promise.allSettled([act('create'),act('create')])
  assert.equal(attempts.filter(a=>a.status==='fulfilled').length,1,JSON.stringify(attempts))
  await assert.rejects(act('create'))
  await act('update')
  await act('check')
  const writes=calls.filter(c=>c.body?.orderType)
  assert.deepEqual(writes.map(c=>c.method),['POST','PUT'])
  for(const {body} of writes){
    assert.equal(body.orderType,'draft')
    assert.equal(body.orderReferenceId,orderId)
    assert.equal(body.items.length,count)
    assert.equal(body.items.reduce((n,item)=>n+item.quantity,0),units)
    for(const row of rows){
      const item=body.items.find(item=>item.itemReferenceId===row.id)
      assert.equal(item.productUid,'canvas-'+row.print_size_snapshot)
      assert.equal(item.quantity,row.quantity)
      assert.equal(item.files[0].url,'https://fixture.test/'+row.id+'.jpg')
    }
  }
})

test('lost draft response can only be recovered by reference',async()=>{
  const {act,calls,prepare,lose}=fixture(1)
  prepare(0)
  await act('quote')
  lose()
  await assert.rejects(act('create'))
  await assert.rejects(act('create'))
  assert.equal((await act('check')).state,'draft')
  assert.equal(calls.filter(c=>c.body?.orderType).length,1)
})

test('one quote request with split facilities requires a common shipping method and every item',async()=>{
  const lines=['a','b'].map(itemReferenceId=>({itemReferenceId,productUid:'same',quantity:1}))
  let omit=false
  const api=gelatoAdapter('fixture',async()=>Response.json({quotes:lines.slice(0,omit?1:2).map(row=>({
    products:[{...row,currency:'MXN',price:100}],
    shipmentMethods:[{currency:'MXN',shipmentMethodUid:'std',price:15}],
  }))}))
  const quote=()=>api.quote({lines,destination:{country:'MX'},currency:'MXN'})
  assert.equal((await quote()).shippingMinor,3000)
  omit=true
  await assert.rejects(quote(),e=>e.code==='quote_requires_manual_review')
})

test('linked shipments preserve item references and separate tracking codes',async()=>{
  const sibling='00000000-0000-4000-8000-000000000022'
  const api=gelatoAdapter('fixture',async url=>{
    const first=!url.endsWith(sibling)
    return Response.json({id:first?'remote':sibling,orderReferenceId:'jbu',connectedOrderIds:[sibling],
      fulfillmentStatus:first?'shipped':'delivered',items:[{itemReferenceId:first?'a':'b'}],
      shipment:{packages:[{trackingCode:first?'ABC':'XYZ'}]}})
  })
  const result=await api.orderStatus('remote')
  assert.deepEqual(result.itemStates.map(row=>[row.id,row.status,row.shipments[0].number]),
    [['a','shipped','ABC'],['b','delivered','XYZ']])
})

test('only the matching Canvas derivative is signed for create and update',async()=>{
  const {tables,rows,prepare,act,calls}=fixture(2)
  tables.gelato_canvas_files=[]
  const uid='canvas_product_cf_400x500-mm_cm_canvas_cfrm_wood-fsc-2-cm_cl_4-0_ver'
  rows.forEach((row,i)=>{
    const sale=row.catalog_configuration_snapshot
    sale.commercialFamily=i?'framed_poster':'canvas'
    const product=i?'framed_poster_fixture':uid
    sale.supplierConfiguration[0].variant=product
    tables.product_variants[i].provider_product_mappings[0].external_variant_id=product
    prepare(i)
    Object.assign(tables.catalog_fulfillment_jobs[i],{id:'job'+i,masterRevision:'rev'+i})
  })
  await act('quote')
  await act('wrap')
  await act('wrap')
  assert.equal(tables.gelato_canvas_files.length,1)
  await assert.rejects(act('create'))
  const [file]=tables.gelato_canvas_files
  Object.assign(file,{state:'ready',source_path:'wrong.jpg',storage_path:'wrapped.jpg'})
  await assert.rejects(act('create'))
  file.source_path=rows[0].id+'.jpg'
  await act('create')
  await act('update')
  for(const {body} of calls.filter(c=>c.body?.orderType)){
    const url=i=>body.items.find(x=>x.itemReferenceId===rows[i].id).files[0].url
    assert.equal(url(0),'https://fixture.test/wrapped.jpg')
    assert.equal(url(1),'https://fixture.test/'+rows[1].id+'.jpg')
  }
  tables.catalog_fulfillment_jobs[0].masterRevision='new'
  await assert.rejects(act('update'))
})

test('Framed Canvas never signs the front alone and requires the current verified plan',async()=>{
  const {db,tables,rows,prepare,act,calls}=fixture(1)
  const uid='framed_canvas_wood_w14xt32-mm_200x300-mm_ver_black_252x352-mm_wood-fsc-2-cm_canvas_4-0_canvas-mounting'
  const sale=rows[0].catalog_configuration_snapshot
  sale.commercialFamily='framed_canvas'
  sale.supplierConfiguration[0].variant=uid
  tables.product_variants[0].provider_product_mappings[0].external_variant_id=uid
  tables.gelato_canvas_files=[]
  prepare(0)
  Object.assign(tables.catalog_fulfillment_jobs[0],{id:'job',masterRevision:'rev'})
  const rpc=db.rpc
  let plans=[]
  db.rpc=(name,input)=>name==='gelato_framed_canvas_plans'?{data:plans}:rpc(name,input)
  await act('quote')
  await assert.rejects(act('create'))
  assert.equal(calls.length,1)
  plans=[{uid,plan:{width:200,height:300,fileWidth:260,fileHeight:360,edge:'mirror',verifiedAt:'fixture',minSourceDpi:150}}]
  await act('wrap')
  await act('wrap')
  assert.equal(tables.gelato_canvas_files.length,1)
  await assert.rejects(act('create'))
  Object.assign(tables.gelato_canvas_files[0],{state:'ready',source_path:rows[0].id+'.jpg',storage_path:'framed.jpg'})
  await act('create')
  assert.equal(calls.find(c=>c.body?.orderType).body.items[0].files[0].url,'https://fixture.test/framed.jpg')
  plans=[]
  await assert.rejects(act('update'))
})
