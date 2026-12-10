'use client'

import { useId } from 'react'
import { Button, InlineLoading, InlineNotification, Select, SelectItem } from '@carbon/react'
import { useMarket } from '@/components/market/MarketProvider'
import { useShipping } from '@/components/shipping/ShippingProvider'
import { useI18n } from '@/components/I18nProvider'
import { cartShippingAvailability, countryNames, shippingErrorText } from '@/lib/shippingCountries'

export function useCartShippingAvailability(items) {
  const shipping = useShipping()
  const { country } = useMarket()
  return cartShippingAvailability(items, shipping, country)
}

export default function CartShippingNotice({ availability }) {
  const { t, locale } = useI18n()
  const { country, setCountry } = useMarket()
  const destinationId = useId()
  const { status, requiresShipping, countries } = availability
  if (!requiresShipping) return null
  if (status === 'checking') return <InlineLoading description={t('Verificando disponibilidad…', 'Checking availability…')} />
  if (status === 'error') return <>
    <InlineNotification kind="error" lowContrast hideCloseButton title={shippingErrorText('shipping_unavailable', t)} />
    <Button kind="tertiary" size="sm" onClick={() => window.dispatchEvent(new Event('jbu:shipping-updated'))}>
      {t('Reintentar', 'Retry')}
    </Button>
  </>
  if (status === 'conflict') return <InlineNotification kind="error" lowContrast hideCloseButton
    title={shippingErrorText('shipping_country_conflict', t)} />
  if (status === 'unsupported') return <>
    <InlineNotification kind="error" lowContrast hideCloseButton
      title={t('Tu carrito no está disponible para el país seleccionado.', 'Your cart is unavailable in the selected country.')}
      subtitle={t(`Los productos de esta selección solo se envían a: ${countryNames(countries, locale)}.`,
        `The items in this selection can only ship to: ${countryNames(countries, locale)}.`)} />
    <Select id={destinationId} labelText={t('Cambiar país de entrega', 'Change delivery country')} value={country || ''}
      onChange={event => setCountry(event.target.value)}>
      <SelectItem value={country || ''} text={t('Selecciona otro país', 'Choose another country')} disabled />
      {countries.map(code => <SelectItem key={code} value={code} text={countryNames([code], locale)} />)}
    </Select>
  </>
  const destinations = countryNames(countries, locale)
  return <InlineNotification kind="info" lowContrast hideCloseButton
    title={t(`Envío disponible a: ${destinations}.`, `Shipping available to: ${destinations}.`)} />
}
