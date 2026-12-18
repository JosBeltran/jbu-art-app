import test from 'node:test'
import assert from 'node:assert/strict'
import { readPrintStage } from '../lib/printRead.js'

const timeout = {code:'57014',message:'canceling statement due to statement timeout'}

test('cold print index recovers once after the observed 10.29s cancellation', async t => {
  let now = 0
  t.mock.method(Date, 'now', () => now)
  let calls = 0
  const result = await readPrintStage('print_collection_page', async () => {
    if (++calls === 1) {
      now += 10290
      throw timeout
    }
    return 'ok'
  })
  assert.equal(result, 'ok')
  assert.equal(calls, 2)
})

for (const [elapsed, failure, expected] of [
  [10290, timeout, 2],
  [12000, timeout, 1],
  [10290, {...timeout, message:'canceling statement due to user request'}, 1],
  [10290, {code:'ETIMEDOUT', message:'AbortError'}, 1],
]) {
  test(elapsed + 'ms ' + failure.message + ' stays bounded', async t => {
    let now = 0
    t.mock.method(Date, 'now', () => now)
    let calls = 0
    await assert.rejects(readPrintStage('print_collection_page', async () => {
      calls++
      now += elapsed
      throw failure
    }), {code:failure.code, stage:'print_collection_page'})
    assert.equal(calls, expected)
  })
}
