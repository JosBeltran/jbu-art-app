import test from 'node:test'
import assert from 'node:assert/strict'
import {collectionParams,presentationOptions,changePrintFilters} from '../lib/printPage.js'

const choices=[
  ['fineArt','framed','black','percent:10'],
  ['poster','framed','white','percent:5'],
  ['poster','framed','black','10.074'],
  ['canvas','framedCanvas','black','0'],
  ['canvas','canvas',null,'percent:20'],
  ['acrylic','acrylic',null,'0'],
]
const selected={presentation:'framed',frameColor:'black',border:'percent:10'}
const filters=input=>collectionParams(new URLSearchParams(input),'MX','MXN','es').filters

test('initial preference travels in first request, including pagination',()=>{
  assert.deepEqual(filters('country=MX'),{initial:'1'})
  assert.deepEqual(filters('initial=1&offset=24'),{initial:'1'})
  assert.deepEqual(filters('type=canvas'),{type:'canvas'})
  assert.deepEqual(filters('q=azul'),{q:'azul'})
  assert.deepEqual(filters('framing=framed&frameColor=white'),{framing:'framed',frameColor:'white'})
})
test('only compatible colors and percentage margins are offered',()=>{
  const result=presentationOptions(choices,selected)
  assert.deepEqual(result.colors,['black','white'])
  assert.deepEqual(result.borders,['percent:10'])
  assert.ok(!result.kinds.includes('metal'))
  assert.deepEqual(presentationOptions(choices,{presentation:'framedCanvas'}).borders,['0'])
  assert.deepEqual(presentationOptions(choices,{presentation:'canvas'}).colors,[])
})
test('changes drop only incompatible child filters',()=>{
  const change=(field,value)=>filters(changePrintFilters('',selected,choices,field,value))
  assert.deepEqual(change('frameColor','white'),{presentation:'framed',frameColor:'white'})
  assert.deepEqual(change('presentation','acrylic'),{presentation:'acrylic'})
  assert.deepEqual(change('presentation','framedCanvas'),{presentation:'framedCanvas',frameColor:'black'})
  assert.deepEqual(change('size','A2'),{...selected,size:'A2'})
})
test('clear persists all instead of reapplying defaults',()=>{
  const url=changePrintFilters('q=a&lang=es',selected,choices)
  assert.equal(url.get('view'),'all')
  assert.equal(url.get('lang'),'es')
  assert.deepEqual(filters(url),{})
})

test('market changes resolve implicit preferences but preserve explicit choices and reset',()=>{
  const market=url=>filters(changePrintFilters(url,selected,choices,'country','US'))
  assert.deepEqual(market(''),{initial:'1'})
  assert.deepEqual(market('presentation=canvas'),{presentation:'canvas'})
  assert.deepEqual(market('view=all'),{})
})
