import { selectedCountry } from './countryAvailability.js'
export const MARKET_COOKIE = 'jbu-market'
export function cookieValue(header, name) {
  const value = String(header || '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(name + '='))
    ?.slice(name.length + 1)
  try {
    return value ? decodeURIComponent(value) : null
  } catch {
    return null
  }
}
export const marketFromCookies = (header) =>
  selectedCountry(cookieValue(header, MARKET_COOKIE))
// Existing JBU prices remain MXN. International markets use the existing USD
// conversion, never an invented SEK/EUR price or a relabelled numeric amount.
export const marketCurrency = (country) =>
  country === 'MX' ? 'MXN' : country ? 'USD' : null
export function browsingCountry(requested, market) {
  return requested === 'ALL'
    ? null
    : selectedCountry(requested) || selectedCountry(market)
}
export function checkoutDestination(body, cookieHeader) {
  return (
    selectedCountry(
      typeof body?.destination === 'string'
        ? body.destination.trim().toUpperCase()
        : null
    ) || marketFromCookies(cookieHeader)
  )
}

export function merchantContext(params){
  if(params.get('merchant')!=='1')return null
  const country=params.get('country')
  const currency=marketCurrency(country)
  if(!['MX','US','CA'].includes(country) || params.get('currency')!==currency)return null
  return {country,currency,lang:country==='MX'?'es':'en'}
}

// An explicit visitor choice ends the feed's initial presentation.
export function leaveMerchantContext(){
  const url=new URL(window.location.href)
  if(!merchantContext(url.searchParams))return
  for(const key of ['merchant','currency','lang'])url.searchParams.delete(key)
  window.history.replaceState(null,'',url)
}
