import {deflateRaw,inflateRaw} from 'node:zlib'
import {promisify} from 'node:util'

const compress=promisify(deflateRaw)
const expand=promisify(inflateRaw)
// Base64 is ASCII and needs no JSON escaping. Leave room for Next's envelope.
const maxEncodedBytes=1_800_000

class SkipCache extends Error {
  constructor(rows){
    super('Commercial print data exceeds cache budget')
    this.rows=rows
  }
}

export function cacheCommercialRows(cacheDetail,load){
  const read=cacheDetail('commercial-deflate-v1',async artworkId=>{
    const rows=await load(artworkId)
    const payload=(await compress(JSON.stringify(rows),{level:3})).toString('base64')
    // Reject before unstable_cache schedules a write. Never cache a truncated list.
    if(payload.length>maxEncodedBytes)throw new SkipCache(rows)
    return payload
  })
  return async artworkId=>{
    try {
      const payload=await read(artworkId)
      return JSON.parse((await expand(Buffer.from(payload,'base64'))).toString('utf8'))
    } catch(error) {
      if(error instanceof SkipCache)return error.rows
      throw error
    }
  }
}
