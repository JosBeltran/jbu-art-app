import ProfilePage from '@/components/account/ProfileView'
export const metadata={title:'Mis aportaciones | JBU',description:'Historial privado de aportaciones e impulsos a obras de arte.',robots:{index:false,follow:false}}
export default function ContributionsPage(){return <ProfilePage section="boosts"/>}