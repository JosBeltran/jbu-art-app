import ArtistGate from '@/components/artist/ArtistGate'
export const metadata={title:'Mi estudio | JBU',description:'Espacio privado del artista para sus obras y productos.',robots:{index:false,follow:false}}
export default function StudioLayout({children}){return <ArtistGate>{children}</ArtistGate>}