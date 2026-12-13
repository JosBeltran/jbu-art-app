import {createHash} from 'node:crypto'
import {gzip,gunzip} from 'node:zlib'
import {promisify} from 'node:util'

const compress=promisify(gzip),decompress=promisify(gunzip)
const hash=value=>createHash('sha256').update(value).digest('hex')
const limit=512*1024

// Split before compression. Even incompressible base64 blocks fit the 2 MB jsonb check.
// Store small packs inline. Publish the manifest only after all overflow blocks exist.
export async function packMatrix(matrix,writeBlock) {
  const raw=Buffer.from(JSON.stringify({matrix}))
  if(raw.length<limit)return {matrix}
  const blocks=[]
  let length=0
  for(let i=0;i<raw.length;i+=limit){
    const data=(await compress(raw.subarray(i,i+limit),{level:1})).toString('base64')
    blocks.push(data)
    length+=data.length
  }
  if(length<1500000)return {encoding:'gzip-v1',blocks}
  const refs=[]
  for(const data of blocks){
    const key='v1:matrix-block:'+hash(data)
    await writeBlock(key,{data})
    refs.push(key)
  }
  return {encoding:'gzip-v1',refs}
}

export async function unpackMatrix(row,read) {
  if(row?.value?.encoding!=='gzip-v1')return row
  const {blocks,refs}=row.value
  const parts=[]
  for(const item of blocks || refs){
    const data=blocks ? item : (await read(item))?.value?.data
    if(!data || (!blocks && item!=='v1:matrix-block:'+hash(data)))throw new Error('matrix_block_missing')
    parts.push(await decompress(Buffer.from(data,'base64'),{maxOutputLength:limit}))
  }
  const raw=Buffer.concat(parts)
  if(hash(raw)!==row.fingerprint)throw new Error('matrix_snapshot_mismatch')
  return {...row,value:JSON.parse(raw.toString())}
}

// Browsers negotiate gzip for large final snapshots, including cached reads.
export async function matrixResponse(request,result){
  const headers={'Cache-Control':'private, no-store','Content-Type':'application/json','Vary':'Accept-Encoding'}
  const json=JSON.stringify(result)
  if(json.length>limit && (request.headers.get('accept-encoding') || '').split(',').some(item=>item.trim()==='gzip')){
    return new Response(await compress(json,{level:1}),{headers:{...headers,'Content-Encoding':'gzip'}})
  }
  return new Response(json,{headers})
}
