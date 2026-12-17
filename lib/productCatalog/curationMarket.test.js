import test from 'node:test'
import assert from 'node:assert/strict'
import {catalogCardOffer,curationConfiguration,curationCountry,curationCurrencies,quoteCuration} from '../curation/repricing.js'

function variant(id,country,currency,amount,overrides={}) {
  return {id,artworkId:'art',productId:id+'-product',artworkPrintId:'print',productFamily:'fine_art_print',
    previewGeometry:{widthMm:400,heightMm:500,borderMm:0},
    attributes:[{code:'paper',value:'cotton'}],countries:[country],
    priceBooks:[{id:'book',priority:1,status:'active',country,currency,channel:'storefront'}],
    entries:[{product_variant_id:id,price_book_id:'book',status:'active',amount_minor:amount}],...overrides}
}
const us=variant('us','US','USD',4200)
const mx=variant('mx','MX','MXN',139900)
const alternate=variant('other','MX','MXN',89000,{previewGeometry:{widthMm:300,heightMm:400,borderMm:0}})
const row={artworkId:'art',variant:us,center:[.2,.3],image:'/print.webp',geometry:us.previewGeometry}

test('reprices an equivalent configuration with the destination book and preserves the composition',()=>{
  const before=structuredClone(row)
  const result=quoteCuration([row,row],[us,mx,alternate],'MX','MXN')
  assert.equal(result.total,279800)
  assert.deepEqual(result.items.map(item=>item.offer.variant.id),['mx','mx'])
  assert.deepEqual(row,before)
  assert.equal(quoteCuration([row],[us,mx],'US','USD').total,4200)
})

test('an unavailable print keeps its alternatives and the composition has no complete total',()=>{
  const result=quoteCuration([row,{...row,artworkId:'second-art'}],[mx,alternate],'MX','MXN')
  assert.equal(result.total,null)
  assert.equal(result.items[1].offer,null)
  const incompatible=quoteCuration([row],[alternate],'MX','MXN')
  assert.equal(incompatible.items[0].offer,null)
  assert.deepEqual(incompatible.items[0].options,[alternate])
})

test('recovers exact saved configuration without silently choosing between ambiguous substitutes',()=>{
  const saved={artworkId:'art',unavailableVariantId:'old',savedConfiguration:curationConfiguration(us),savedArtworkPrintId:'print'}
  assert.equal(quoteCuration([saved],[mx],'MX','MXN').items[0].offer.variant.id,'mx')
  const anonymous={...saved,savedArtworkPrintId:null}
  const dup=variant('duplicate','MX','MXN',140000,{artworkPrintId:'another'})
  assert.equal(quoteCuration([anonymous],[mx,dup],'MX','MXN').total,null)
})

test('market preference takes precedence over geography and saved country; currency uses available books',()=>{
  assert.equal(curationCountry({preferred:'MX',requested:'US',detected:'CA',origin:'US',enabled:['US','MX','CA']}),'MX')
  assert.equal(curationCountry({detected:'CA',origin:'US',enabled:['CA','US']}),'CA')
  assert.equal(curationCountry({detected:'CA',origin:'US',enabled:['MX','US']}),'US')
  assert.deepEqual(curationCurrencies([mx,us],'MX'),['MXN'])
  assert.deepEqual(curationCurrencies([variant('ca','CA','USD',3000)],'CA'),['USD'])
})

test('a newly added card can quote only its exact active offer while options load',()=>{
  const card={artworkId:'art',variant:mx,cardMarket:{country:'MX',currency:'MXN',variantId:'mx'}}
  const offer=catalogCardOffer(card,'MX','MXN')
  assert.equal(offer.variant,mx)
  assert.equal(offer.price.amountMinor,139900)
  assert.equal(catalogCardOffer(card,'US','USD'),null)
  assert.equal(catalogCardOffer(card,'MX','USD'),null)
  for(const change of [
    {cardMarket:null},{variant:alternate},{artworkId:'another'},{savedConfiguration:{}},
    {variant:{...mx,entries:[{...mx.entries[0],valid_to:'2000-01-01'}]}},
    {variant:{...mx,entries:[...mx.entries,...mx.entries]}},
  ])assert.equal(catalogCardOffer({...card,...change},'MX','MXN'),null)
})
