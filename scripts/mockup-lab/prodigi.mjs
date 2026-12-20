import {pathToFileURL} from 'node:url'
// Probe only the collection for an existing sandbox asset. No response body is retained.
export async function probe(asset, key, request = fetch) {
  if (typeof asset !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(asset) || !/^sandbox_.+/.test(key))
    throw Error('Se requieren assetId y PRODIGI_API_KEY de sandbox')
  const response = await request('https://api.prodigi.com/v5/assets/'+asset+'/mockups',
    {headers:{'X-API-Key':key},redirect:'error',signal:AbortSignal.timeout(12000)})
  await response.body?.cancel()
  return {status:response.status,collectionAccessible:response.ok,variantImageVerified:false}
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(await probe(process.argv[2],process.env.PRODIGI_API_KEY)) }
  catch (error) { console.error(error.message); process.exitCode=1 }
}
