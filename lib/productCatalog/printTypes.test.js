import test from 'node:test'
import assert from 'node:assert/strict'
import {closestPrint,printGroups,printType} from './printTypes.js'
import {customerPrintOptions,resolveCustomerPrint} from './customerPrintConfiguration.js'
import {printMarketOptions,marketVariant} from './commerce.js'

function row(id,commercialFamily,widthMm=300,value=10){
  return {id,commercialFamily,artworkId:'V04',productId:id,size:widthMm+' mm',countries:['MX'],
    priceBooks:[{id:'book',status:'active',country:'MX',currency:'MXN',channel:'storefront',priority:0}],
    entries:[{id:'price'+id,status:'active',price_book_id:'book',product_variant_id:id,amount_minor:10000+id}],
    previewGeometry:{widthMm,heightMm:400,visual:{family:commercialFamily}},
    presentationBorder:{unit:'percent',value}}
}
test('a framed-only poster can switch directly to matching Canvas across parents',()=>{
  const poster=row(1,'framed_poster')
  const canvas={...row(2,'canvas'),size:'30 × 40 cm'}
  const rows=[poster,row(3,'canvas',500),row(4,'canvas',300,5),canvas,
    {...row(5,'metal'),countries:['US']},{...row(6,'acrylic'),entries:[]},{...row(7,'fine_art_print'),artworkId:'V03'}]
  const groups=printGroups(printMarketOptions(rows,'MX','MXN').options,poster)
  assert.deepEqual([...groups.keys()],['poster','canvas'])
  assert.equal(customerPrintOptions(groups.get('poster'),poster,'frame',true).some(o=>o.value==='unframed'),false)
  const next=closestPrint(groups.get('canvas'),poster)
  assert.equal(next,canvas)
  assert.equal(marketVariant(next,'MX','MXN').amountMinor,10002)
  assert.equal(closestPrint(groups.get('poster'),next),poster)
  assert.equal(resolveCustomerPrint(groups.get('canvas'),next,'frame','unframed',true),canvas)
})
test('types combine frame options and retain distinct physical controls',()=>{
  assert.deepEqual(['poster','framed_poster','fine_art_print','framed_fine_art','mounted_framed_fine_art',
    'canvas','framed_canvas','acrylic','metal'].map(commercialFamily=>printType({commercialFamily})),
    ['poster','poster','fineArt','fineArt','fineArt','canvas','canvas','acrylic','metal'])
  const slim=row(1,'canvas'), thick=row(2,'canvas')
  slim.previewGeometry.visual.depth=20
  thick.previewGeometry.visual.depth=40
  assert.equal(resolveCustomerPrint([slim,thick],slim,'depth','40',true),thick)
  const metal=row(3,'metal')
  metal.attributes=[{code:'finish',value:'brushed'}]
  assert.equal(customerPrintOptions([metal],metal,'finish',true)[0].value,'brushed')
})

test('Quantum Ruins V08 archival and coated posters retain their catalog family',()=>{
  const rows=['170-gsm-coated-silk','100-lb-cover-uncoated-offwhite-archival',
    '250-gsm-100lb-uncoated-offwhite-archival','250-gsm-uncoated-offwhite-archival'].map((paper,i)=>({
      ...row(i+1,'framed_poster'),artworkId:'V08',attributes:[{code:'paper',value:paper}],
    }))
  const groups=printGroups(rows,rows[0])
  assert.deepEqual([...groups.keys()],['poster'])
  assert.equal(customerPrintOptions(groups.get('poster'),rows[0],'paper',true).length,4)
})
