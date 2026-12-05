import CurationEntry from './CurationEntry'

export const metadata = {
  title: 'Curaduría',
  alternates: { canonical: '/curation' },
}

export default function CurationPage() {
  return <CurationEntry />
}
