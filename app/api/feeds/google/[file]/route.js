import {merchantResponse} from '@/lib/googleMerchant.data'

export const maxDuration=120

export async function GET(request,{params}){
  const {file}=await params
  const code=/^([a-z]{2})\.xml$/.exec(file)?.[1]
  return merchantResponse(code?.toUpperCase())
}
