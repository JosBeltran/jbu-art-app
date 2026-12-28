import {test} from 'node:test'
import assert from 'node:assert/strict'
import {catalogOrder, catalogIndexes} from './catalogOrder.js'

const series = [
  {id:'z',title:'Zulu',home_order:1,main_artwork_id:'sold'},
  {id:'a',title:'Alpha',home_order:2},
  {id:'b',title:'Beta',home_order:0},
]
const art = [
  {id:'none',created_at:'2026-05-01'},
  {id:'legacy',series:' zulu ',created_at:'2025-03-01'},
  {id:'sold',series_id:'z',series:'Alpha',created_at:'2024-01-01',availability_status:'SOLD'},
  {id:'two',series_id:'a',created_at:'2026-01-01'},
  {id:'one',series_id:'a',created_at:'2026-01-01'},
  {id:'beta',series:'Beta'},
  {id:'gamma',series:'Gamma'},
]
const ids = (order, rows=art) => catalogOrder(rows,series,order).map(a=>a.id)

test('curated order honors FK, legacy, main sold work and unranked groups before unclassified',()=>{
  assert.deepEqual(ids(),['sold','legacy','one','two','beta','gamma','none'])
  assert.deepEqual(ids(undefined,[...art].reverse()),ids())
})
test('alphabetical ignores editorial priority and date orders keep missing dates last',()=>{
  assert.deepEqual(ids('SERIES'),['one','two','beta','gamma','sold','legacy','none'])
  assert.deepEqual(ids('OLDEST'),['sold','legacy','one','two','none','beta','gamma'])
  assert.deepEqual(ids('RECENT'),['none','one','two','legacy','sold','beta','gamma'])
})

test('server indexes reference each card once and retain ties across pages',()=>{
  const rows = catalogOrder(art,series)
  const keys = catalogIndexes(rows,series)
  for(const positions of Object.values(keys))
    assert.deepEqual([...positions].sort(),rows.map((_,i)=>i))
  assert.deepEqual(keys.OLDEST.map(i=>rows[i].id),ids('OLDEST'))
  assert.deepEqual(keys.SERIES_es.map(i=>rows[i].id),ids('SERIES'))
})
