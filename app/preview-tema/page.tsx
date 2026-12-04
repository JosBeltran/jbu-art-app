import type { Metadata } from 'next'
import ThemePreview from './ThemePreview'

export const metadata: Metadata = {
  title: 'Vista previa de tema — Arte original y prints',
  description: 'Propuesta visual independiente para la galería de originales y prints de Josué Beltrán Uresti.',
  robots: { index: false, follow: false },
  openGraph: {
    title: 'JBU — Vista previa de arte original y prints',
    description: 'Una propuesta visual independiente para revisar el diseño de la galería JBU.',
    type: 'website',
  },
  twitter: { card: 'summary_large_image' },
}

export default function PreviewTemaPage() { return <ThemePreview /> }
