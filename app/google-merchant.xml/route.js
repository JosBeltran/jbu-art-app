import {merchantResponse} from '@/lib/googleMerchant.data'

// Keep the original source URL and its product IDs for Mexico.
export const maxDuration=120

export async function GET(){
  return merchantResponse('MX')
}
