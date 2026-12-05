'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabaseClient'
import { getUserLevelInfo } from '@/lib/userLevels'
import { useI18n } from '@/components/I18nProvider'
import { useCurrency } from '@/components/CurrencyProvider'
import { Rocket } from '@carbon/icons-react'
import { Button, InlineLoading, InlineNotification, ProgressBar, Select, SelectItem } from '@carbon/react'
import styles from '@/app/(account)/profile/Profile.module.css'

export default function ProfilePage({section='overview'}) {
  const { t, locale, lang, setLang } = useI18n()
  const { currency, setCurrency } = useCurrency()
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [transactions, setTransactions] = useState([])
  const [readError, setReadError] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function loadUserData() {
      const { data: { user: authUser } } = await supabase.auth.getUser()
      if (!authUser) { setLoading(false); return }
      setUser(authUser)
      let { data: profileData } = await supabase.from('profiles').select('xp, full_name').eq('id', authUser.id).maybeSingle()
      if (!profileData) {
        const { data } = await supabase.from('profiles').select('xp, full_name').ilike('email', authUser.email).maybeSingle()
        profileData = data
      }
      if (!profileData) {
        const { data } = await supabase.from('users').select('user_xp as xp, display_name').eq('id', authUser.id).maybeSingle()
        profileData = data
      }
      if (profileData) setProfile(profileData)
      const {data:txData,error:txError}=await supabase.from('transactions').select('id, points_added, amount_paid_mxn, package_name, created_at, artwork_id').eq('user_id', authUser.id).eq('status', 'COMPLETED').order('created_at', {ascending:false})
      setTransactions(txData || [])
      setReadError(Boolean(txError))
      setLoading(false)
    }
    loadUserData()
  }, [])

  if (loading) return <div className={styles.loading}><InlineLoading description={t('Cargando perfil de coleccionista...', 'Loading collector profile...')} /></div>
  if (!user) return <div className={styles.signedOut}><h1>{t('Inicia sesión', 'Sign in')}</h1><p>{t('Accede para consultar tu nivel, compras e impulsos.', 'Sign in to check your level, purchases and boosts.')}</p><Button as={Link} href="/login">{t('Iniciar sesión', 'Sign in')}</Button></div>

  const userXP = profile?.xp || profile?.user_xp || 0
  const { currentLevel, nextLevel, progressPercentage, xpNeeded } = getUserLevelInfo(userXP)
  const displayName = profile?.full_name || profile?.display_name || user.email?.split('@')[0]

  return <main className={styles.page}><div className={styles.shell}>
    <p className={styles.eyebrow}>{section==='boosts'?t('Mis aportaciones e impulsos','My contributions and boosts'):t('Mi perfil y XP','My profile and XP')}</p>
    <header className={styles.hero}>
      <div><h1 className={styles.title}>{displayName}</h1><p className={styles.role}>{t('Coleccionista privado', 'Private collector')}</p><p className={styles.email}>{user.email}</p></div>
      <div className={styles.level}><p className={styles.levelKicker}>{t('Estatus de membresía', 'Membership status')}</p><p className={styles.xp}>{userXP.toLocaleString(locale)} <span>XP</span></p><p className={styles.levelLabel}>{t('Nivel', 'Level')} {currentLevel.level} — {currentLevel.name || currentLevel.title}</p></div>
    </header>

    {section==='overview' && <section aria-labelledby="preferences-heading" className={styles.preferences}>
      <h2 id="preferences-heading">{t('Preferencias', 'Preferences')}</h2>
      <p>{t('Tus elecciones se guardan en tu cuenta y se aplican en todos tus dispositivos.', 'Your selections are saved to your account and applied across devices.')}</p>
      <div className={styles.preferenceControls}>
        <Select id="profile-language" labelText={t('Idioma', 'Language')} value={lang} onChange={(event) => setLang(event.target.value)}>
          <SelectItem value="es" text="Español" />
          <SelectItem value="en" text="English" />
        </Select>
        <Select id="profile-currency" labelText={t('Moneda', 'Currency')} value={currency} onChange={(event) => setCurrency(event.target.value)}>
          <SelectItem value="MXN" text="MXN" />
          <SelectItem value="USD" text="USD" />
        </Select>
      </div>
    </section>}

    {section==='overview' ? <>
          <section className={styles.progressTile} aria-labelledby="progress-title"><div className={styles.progressHeader}><p id="progress-title">{t('Progreso de nivel', 'Level progress')}</p><p className={styles.helper}>{nextLevel ? t(`Faltan ${xpNeeded.toLocaleString(locale)} XP para nivel ${nextLevel.level}`, `${xpNeeded.toLocaleString(locale)} XP left for level ${nextLevel.level}`) : t('Rango máximo alcanzado', 'Maximum rank reached')}</p></div><ProgressBar label={t('Progreso al siguiente nivel', 'Progress to next level')} hideLabel value={progressPercentage} /></section>
    </> : <section className={styles.panel}>
      {readError && <InlineNotification kind="error" hideCloseButton title={t('No se pudo cargar el historial de aportaciones','Contribution history could not be loaded')}/>}
<div className={styles.sectionHeader}><h2>{t('Impulsos realizados', 'Boosts made')}</h2><Rocket size={20}/></div>{readError ? null : transactions.length === 0 ? <div className={styles.empty}><Rocket size={32}/><strong>{t('Aún no has impulsado una obra', "You haven't boosted an artwork yet")}</strong><p>{t('Tu actividad de apoyo al artista aparecerá aquí.', 'Your support activity for the artist will appear here.')}</p></div> : <div className={styles.list}>{transactions.map(tx => <article className={styles.row} key={tx.id}><div><p className={styles.rowTitle}>{tx.package_name || t('Paquete de puntos', 'Points package')}</p><p className={styles.rowMeta}>{new Date(tx.created_at).toLocaleDateString(locale,{day:'numeric',month:'long',year:'numeric'})}</p></div><div className={styles.rowValue}><strong>+{Number(tx.points_added || 0).toLocaleString(locale)} pts</strong><span>${Number(tx.amount_paid_mxn || 0).toLocaleString(locale)} MXN</span></div></article>)}</div>}    </section>}
  </div></main>
}
