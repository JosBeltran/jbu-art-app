import assert from 'node:assert/strict'
import {test} from 'node:test'
import {printDisplayWidth} from './printDisplayScale.js'

test('product preview preserves physical scale across sizes and orientations', () => {
  const a3={widthMm:297,heightMm:420}
  const a1={widthMm:594,heightMm:841}
  const landscape={widthMm:841,heightMm:594}
  const variants=[a3,a1,landscape].map(previewGeometry=>({previewGeometry}))
  assert.equal(printDisplayWidth(a1,variants),2*printDisplayWidth(a3,variants))
  assert.ok(printDisplayWidth(landscape,variants)<=88)
  assert.equal(printDisplayWidth({widthMm:297},variants),null)
})
