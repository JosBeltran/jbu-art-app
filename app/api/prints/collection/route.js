import {getPublicPrintCollection} from '@/lib/publicPrintDiscovery.server'
import {pageSize} from '@/lib/printPage'

export async function GET(request){
  const params=new URL(request.url).searchParams
  const offset=Number(params.get('offset'))
  if(!Number.isSafeInteger(offset) || offset<0 || offset>1000000 || offset%pageSize)
    return Response.json({error:'invalid_page'},{status:400})
  try{
    const page=await getPublicPrintCollection(params,params.get('currency'),params.get('lang'),offset)
    return Response.json(page,{headers:{'Cache-Control':'private, no-store'}})
  }catch(error){
    console.error('[prints] Page failed',error.code || error.name)
    return Response.json({error:'collection_unavailable'},{status:503})
  }
}
