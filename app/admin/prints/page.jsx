import PrintManager from './PrintManager'

export default async function Page({ searchParams }) {
  const { artwork, variant, coverage } = await searchParams
  return <PrintManager initialCoverage={coverage === '1'} initialArtwork={typeof artwork === 'string' ? artwork : ''} initialVariant={typeof variant === 'string' ? variant : ''} />
}
