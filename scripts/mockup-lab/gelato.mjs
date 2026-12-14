// Optional server-side inspection of an existing store product. Never fetch or log image URLs.
import {pathToFileURL} from 'node:url'
export async function inspect(store, product, uid, key, request = fetch) {
  if (![store,product,uid].every(x => typeof x === 'string' && /^[a-zA-Z0-9_-]+$/.test(x)) || !key)
    throw Error('Se requieren store, product, UID y GELATO_API_KEY')
  const response = await request('https://ecommerce.gelatoapis.com/v1/stores/'+store+'/products/'+product,
    {headers:{'X-API-KEY':key},redirect:'error',signal:AbortSignal.timeout(12000)})
  if (!response.ok) throw Error('Gelato HTTP '+response.status)
  const data = await response.json()
  if (!Array.isArray(data.variants)) throw Error('Respuesta sin variantes')
  return {matches:data.variants.filter(v=>v.productUid === uid).length,
    productPreview:Boolean(data.previewUrl),externalPreview:Boolean(data.externalPreviewUrl),
    variantImageVerified:false}
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [store,product,uid] = process.argv.slice(2)
  try { console.log(await inspect(store,product,uid,process.env.GELATO_API_KEY)) }
  catch (error) { console.error(error.message); process.exitCode=1 }
}
