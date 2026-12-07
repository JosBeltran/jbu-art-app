import UnifiedStudio from './UnifiedStudio'

export default async function ProductStudio({ searchParams }) {
  const query = await searchParams
  const initialProvider = query?.provider === 'gelato' || query?.provider === 'prodigi' ? query.provider : 'all'
  const initialArtwork = /^[0-9a-f-]{36}$/i.test(query?.artwork || '') ? query.artwork : ''
  const initialCountry = ['MX', 'US'].includes(query?.country) ? query.country : 'MX'
  return <UnifiedStudio initialProvider={initialProvider} initialArtwork={initialArtwork} initialCountry={initialCountry} initialPreset={query?.preset === 'usual' ? 'usual' : ''} />
}
