'use client'

import { useI18n } from '@/components/I18nProvider'
import { useMarket } from '@/components/market/MarketProvider'
import { useShipping } from '@/components/shipping/ShippingProvider'
import WallSpaceLauncher from '@/components/prints/space/WallSpaceLauncher'
import styles from '@/app/catalog/Catalog.module.css'

export default function CurationEntry() {
  const { t } = useI18n()
  const { country } = useMarket()
  const { globalCountries } = useShipping()
  const destination = country || (globalCountries.includes('MX') ? 'MX' : globalCountries[0]) || 'MX'

  return <main className={styles.content}>
    <h1>{t('Curaduría', 'Curate')}</h1>
    <WallSpaceLauncher initial={null} country={destination} curate openInitially />
  </main>
}
