import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { offerGoogleAccount } from '../lib/googleOneTap.js'

test('Google One Tap guards and single-use nonce', async t => {
  const storage = new Map()
  globalThis.window = { crypto:globalThis.crypto, location:{search:'?code=oauth',hash:''},
    sessionStorage:{getItem:k=>storage.get(k), setItem:(k,v)=>storage.set(k,v)} }
  t.after(()=>{delete globalThis.window})
  let config, session=null, calls=0, prompts=0, payload, finished
  const options = {
    clientId:'client', active:()=>true,
    auth:{
      getSession: async()=>({data:{session}}),
      signInWithIdToken: async input=>{calls++;payload=input;return {data:{user:{id:'user'}}}},
    },
    googleId:{initialize:input=>{config=input},prompt:()=>{prompts++}},
    finish:user=>{finished=user.id},
  }
  await offerGoogleAccount(options)
  window.location.search=''
  session={user:{}}
  await offerGoogleAccount(options)
  session=null
  await offerGoogleAccount({...options,active:()=>false})
  await offerGoogleAccount({...options,clientId:''})
  assert.equal(prompts,0)
  await Promise.all([offerGoogleAccount(options),offerGoogleAccount(options)])
  assert.equal(prompts,1)
  assert.equal(config.auto_select,false)
  assert.equal(calls,0)
  await config.callback({credential:'test-token'})
  await config.callback({credential:'duplicate'})
  assert.equal(calls,1)
  assert.equal(payload.token,'test-token')
  assert.equal(payload.provider,'google')
  assert.equal(createHash('sha256').update(payload.nonce).digest('hex'),config.nonce)
  assert.equal(finished,'user')
})
