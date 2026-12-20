import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as turn} from 'node:timers/promises'
import {availableStyle,createMarketSession} from './marketSession.js'
import {indexMarket,matchCuration,createQuoteSelector} from './repricing.js'

test('keeps existing prices while missing works load and retries only failures',async()=>{
  const calls=[]
  const session=createMarketSession(['a'],[{artworkId:'a'}],async id=>{
    calls.push(id)
    if(id==='b' && calls.length===1)throw Error('network')
    return [{artworkId:id}]
  })
  session.select(['a','b','c'])
  assert.equal(session.snapshot().get('a').rows.length,1)
  await turn()
  assert.ok(session.snapshot().get('b').error)
  assert.equal(session.snapshot().get('c').rows.length,1)
  session.retry()
  await turn()
  session.select(['c'])
  session.select(['a','b','c'])
  assert.deepEqual(calls,['b','c','b'])
  assert.equal(session.snapshot().get('b').rows.length,1)
})

test('limits concurrent reads, coalesces duplicates and ignores removed responses',async()=>{
  const resolve=new Map()
  const session=createMarketSession([],[],id=>new Promise(done=>resolve.set(id,done)))
  session.select(['a','b','a','c','d'])
  assert.equal(resolve.size,3)
  session.select(['b','c','d'])
  assert.equal(resolve.size,4)
  resolve.get('b')([{artworkId:'b'}])
  await turn()
  assert.equal(session.snapshot().size,1)
  for(const [artworkId,done] of resolve)done([{artworkId}])
  await turn()
  assert.equal(session.snapshot().has('a'),false)
  assert.equal(session.snapshot().size,3)
})

test('limits removed artwork retention and isolates sessions',async()=>{
  const session=createMarketSession([],[],async()=>[])
  for(const id of ['a','b','c','d','e']){
    session.select([id])
    await turn()
  }
  assert.equal(session.snapshot().size,4)
  assert.ok(!session.snapshot().has('a'))
  assert.equal(createMarketSession([],[],async()=>[]).snapshot().size,0)
})

test('positions reuse indexed offers, duplicates and changes use exact market amounts',()=>{
  function variant(id,amount){
    return {id,artworkId:'a',productFamily:'poster',previewGeometry:{widthMm:400,heightMm:500},
      countries:['MX','US'],priceBooks:['MX','US'].map(country=>({id:country,country,
        currency:country==='MX'?'MXN':'USD',status:'active',channel:'storefront',priority:1})),
      entries:['MX','US'].map(country=>({id:country,product_variant_id:id,price_book_id:country,
        status:'active',amount_minor:country==='MX'?amount:amount/10}))}
  }
  const variants=[variant('a1',1000),variant('a2',2000)]
  const source={...variants[0],styleKey:'canvas'}
  const exact={...variants[1],styleKey:'canvas',onDemand:true}
  const session=createMarketSession(['a'],variants,async()=>[])
  session.select(['a'])
  session.merge([exact,{artworkId:'removed'}])
  assert.deepEqual(session.snapshot().get('a').rows,[variants[0],exact])
  assert.equal(session.snapshot().size,1)
  assert.equal(availableStyle(source,[variants[0],exact],'MX','MXN'),exact)
  assert.equal(availableStyle(source,[exact],'US','MXN'),null)
  assert.equal(availableStyle(source,[{...exact,styleKey:'framed_canvas'}],'MX','MXN'),null)
  const mx=indexMarket(variants,'MX','MXN')
  const row={artworkId:'a',variant:variants[0]}
  const select=createQuoteSelector(mx)
  const original=select([row])
  assert.equal(select([{...row,center:[0.2,0.3]}]),original)
  assert.equal(select([{...row,variant:variants[1]}]).total,2000)
  const first=original.items[0]
  const moved=matchCuration([{...row,center:[0.1,0.7]},row],mx)
  assert.equal(moved.items[0].offer,first.offer)
  assert.equal(moved.total,2000)
  assert.equal(matchCuration([row,{...row,variant:variants[1]}],mx).total,3000)
  assert.equal(matchCuration([row],indexMarket(variants,'US','USD')).total,100)
  assert.equal(matchCuration([row,{artworkId:'missing'}],mx).total,null)
})
