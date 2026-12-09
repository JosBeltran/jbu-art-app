'use client'
import { catalogMoney, fineArtLineType } from '@/lib/productCatalog/commerce'
import { shippingCheckoutFetch, useShipping } from '@/components/shipping/ShippingProvider'

import { useMarket } from '@/components/market/MarketProvider'
import CartShippingNotice from '@/components/CartShippingNotice'
import { resolveShippingCountries, shippingErrorText } from '@/lib/shippingCountries'
import { useRouter } from 'next/navigation'
import { guestOnlyAllowed } from '@/lib/guestPrintCart'
import { authHeaders } from '@/lib/authHeaders'
import PaymentDelivery from '@/components/delivery/PaymentDelivery'
import WelcomePromoBadge from '@/components/promo/WelcomePromoBadge'
import { useCart } from '@/context/CartContext'
import { useState, useEffect } from 'react'
import { Button, InlineLoading, InlineNotification, Select, SelectItem } from '@carbon/react'
import { ShoppingCart, Login } from '@carbon/icons-react'
import { supabase } from '@/lib/supabaseClient'
import { useI18n } from '@/components/I18nProvider'
import { useCurrency, ExchangeNote } from '@/components/CurrencyProvider'
import styles from './Cart.module.css'

export default function CartDrawer() {
  const { globalCountries } = useShipping()
  const { t, locale } = useI18n()
  const { price: displayPrice, total: displayTotal, chargeCurrency } = useCurrency()
  const { cart, removeFromCart, clearCart, setFineArtQuantity } = useCart()
  const { country } = useMarket()
  const [paymentGroup, setPaymentGroup] = useState('catalog')
  const [user, setUser] = useState(null)
  const groups = { catalog: [], open: [], legacy: [] }
  for (const item of cart) {
    if (item.type === fineArtLineType) groups.catalog.push(item)
    else if (!user && item.type === 'PRINT' && item.variantId && item.edition_type === 'OPEN') groups.open.push(item)
    else groups.legacy.push(item)
  }
  const availableGroups = Object.keys(groups).filter(group => groups[group].length)
  const activeGroup = availableGroups.includes(paymentGroup) ? paymentGroup : availableGroups[0]
  const checkoutItems = groups[activeGroup] || []
  const catalogOnly = activeGroup === 'catalog'
  const hasFineArt = catalogOnly
  const openEditionOnly = checkoutItems.length > 0 && checkoutItems.every(
    item => item.type === 'PRINT' && item.variantId && item.edition_type === 'OPEN'
  )
  const canPayAsGuest = catalogOnly || guestOnlyAllowed(checkoutItems, false)
  const router = useRouter()
  const shipping = resolveShippingCountries(checkoutItems, globalCountries)
  const catalogCompatible = !hasFineArt || checkoutItems.every(item => item.currency === chargeCurrency && item.destination === country)
  const cartTotal = hasFineArt
    ? catalogCompatible ? { text:catalogMoney(checkoutItems.reduce((total,item)=>total+item.amountMinor*item.quantity,0),chargeCurrency,locale) } : { text:'—' }
    : displayTotal(checkoutItems)
  const marketCompatible = !country || !shipping.requiresShipping || shipping.countries.includes(country)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [checkingAuth, setCheckingAuth] = useState(true)

  useEffect(() => {
    async function checkUserSession() {
      const { data: { session } } = await supabase.auth.getSession()
      setUser(session?.user || null)
      setCheckingAuth(false)
    }
    checkUserSession()

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user || null)
    })

    return () => {
      subscription?.unsubscribe()
    }
  }, [])

  const handleCheckout = async () => {
    if (checkingAuth || !catalogCompatible) return
    if (!resolveShippingCountries(checkoutItems, globalCountries).compatible) return
    if (!user && !canPayAsGuest) {
      router.push('/login?redirect=' + encodeURIComponent('/cart'))
      return
    }


    setError('')
    setLoading(true)
    try {
      const res = await shippingCheckoutFetch(openEditionOnly ? '/api/checkout/open-edition' : '/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ cartItems: checkoutItems, ...(catalogOnly ? { destination: country } : {}), currency: chargeCurrency, locale: locale.startsWith('en') ? 'en' : 'es' }),
      })

      const data = await res.json()
      if (res.status === 401 && data.error === 'sign_in_required') {
        router.push('/login?redirect=' + encodeURIComponent('/cart'))
        return
      }
      if (data.url) {
        if (data.session_id && data.guest_access_token) {
          try { sessionStorage.setItem('jbu_open_print_access:' + data.session_id, data.guest_access_token) } catch {}
        }
        window.location.href = data.url
      } else {
        setError((data.error && shippingErrorText(data.error, t)) || t('Error al procesar el checkout', 'Error processing checkout'))
      }
    } catch (err) {
      console.error(err)
      setError(t('Error al conectar con la pasarela de pago', 'Error connecting to the payment gateway'))
    } finally {
      setLoading(false)
    }
  }

  if (checkingAuth) {
    return (
      <div className={styles.loading}>
        <InlineLoading description={t('Verificando sesión...', 'Checking session...')} />
      </div>
    )
  }

  if (cart.length === 0) {
    return (
      <div className={styles.empty}>
        <ShoppingCart size={32} className={styles.emptyIcon} />
        <p className={styles.emptyText}>{t('Tu carrito está vacío', 'Your cart is empty')}</p>
      </div>
    )
  }

  return (
    <div className={styles.page}>
      <CartShippingNotice items={checkoutItems} />
      {error && <InlineNotification kind="error" title={t('No se pudo procesar el pago', 'Could not process payment')} subtitle={error} onCloseButtonClick={() => setError('')} />}
      <div className={styles.header}>
        <h2 className={styles.heading}>
          {t('Tu Carrito', 'Your Cart')} ({cart.length})
        </h2>
        <button onClick={clearCart} className={styles.clearButton}>
          {t('Vaciar carrito', 'Empty cart')}
        </button>
      </div>

      <div className={styles.items}>
        {cart.map((item, idx) => (
          <div key={idx} className={styles.item}>
            {(item.image || item.image_url) ? (
              <img
                src={item.image || item.image_url}
                alt={item.title}
                className={styles.itemImage}
                onError={(e) => {
                  const fallback = item.primary_image_url
                  if (fallback && e.currentTarget.src !== fallback) e.currentTarget.src = fallback
                  else e.currentTarget.style.visibility = 'hidden'
                }}
              />
            ) : (
              <div className={styles.imagePlaceholder}>
                {t('Arte', 'Art')}
              </div>
            )}

            <div className={styles.itemInfo}>
              <p className={styles.itemTitle}>{item.title}</p>
              <p className={styles.itemSku}>SKU: {item.sku || item.id}</p>
              <p className={styles.itemPrice}>
                {item.type === fineArtLineType ? catalogMoney(item.amountMinor,item.currency,locale) : displayPrice(item.price || 0).text}
              </p>
            </div>

            {item.type === fineArtLineType && <Select id={'catalog-quantity-'+item.variantId}
              labelText={t('Cantidad','Quantity')} value={String(item.quantity)} disabled={loading}
              onChange={event=>setFineArtQuantity(item.variantId,Number(event.target.value))}>
              {Array.from({length:Math.max(10,item.quantity)},(_,index)=><SelectItem key={index} value={String(index+1)} text={String(index+1)} />)}
            </Select>}
            <button
              onClick={() => removeFromCart(item.id, item.type, item.variantId)}
              className={styles.removeButton}
              title={t('Eliminar', 'Remove')}
            >
              {t('Eliminar', 'Remove')}
            </button>
          </div>
        ))}
      </div>

      <div className={styles.footer}>
        {availableGroups.length > 1 && <Select id="cart-payment-group" className={styles.paymentGroup} labelText={t('Artículos para este pago','Items for this payment')} value={activeGroup}
          onChange={event=>{ setPaymentGroup(event.target.value);setError('') }} disabled={loading}>
          {groups.catalog.length > 0 && <SelectItem value="catalog" text={t('Presentaciones de Product Studio','Product Studio presentations')} />}
          {groups.open.length > 0 && <SelectItem value="open" text={t('Prints de edición abierta','Open edition prints')} />}
          {groups.legacy.length > 0 && <SelectItem value="legacy" text={t('Otros artículos del carrito','Other cart items')} />}
        </Select>}
        {!catalogCompatible && <p role="alert" className={styles.compatibility}>{t('Paga las presentaciones de Product Studio por separado, con el destino y la moneda que seleccionaste.','Check out Product Studio presentations separately in the original destination and currency.')}</p>}
        {user && !hasFineArt && <WelcomePromoBadge />}
        <div className={styles.subtotal}>
          <span className={styles.subtotalLabel}>
            {t('SUBTOTAL', 'SUBTOTAL')}
          </span>
          <span className={styles.subtotalValue}>
            {cartTotal.text}
            {cartTotal.approximate && <ExchangeNote />}
          </span>
        </div>

        {!user && !canPayAsGuest ? (
          <Button
            kind="tertiary"
            className={styles.checkoutButton}
            disabled={!shipping.compatible || !marketCompatible || !catalogCompatible}
            renderIcon={Login}
            onClick={handleCheckout}
          >
            {t('Inicia Sesión para Pagar', 'Sign In to Pay')}
          </Button>
        ) : (
          canPayAsGuest
          ? <Button className={styles.checkoutButton} onClick={handleCheckout} disabled={loading || !shipping.compatible || !marketCompatible || !catalogCompatible}>{t('Pagar reproducciones', 'Checkout prints')}</Button>
          : <PaymentDelivery items={checkoutItems} onOnline={handleCheckout} disabled={loading || !shipping.compatible || !marketCompatible || !catalogCompatible} onlineLabel={t('Proceder al pago','Proceed to payment')} />
        )}
      </div>
    </div>
  )
}
