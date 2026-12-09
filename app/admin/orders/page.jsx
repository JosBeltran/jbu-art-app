'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'
import Link from 'next/link'
import AdminDeliveryOrder from '@/components/delivery/AdminDeliveryOrder'
import OrderFulfillment from './OrderFulfillment'
import OrderConfirmationStatus from './OrderConfirmationStatus'
import {authHeaders} from '@/lib/authHeaders'
import {
  Tile,
  Checkbox,
  Button,
  TextInput,
  TextArea,
  Select,
  SelectItem,
  InlineLoading,
  InlineNotification,
  Tabs,
  TabList,
  Tab,
  Tag,
} from '@carbon/react'
import { Copy, ArrowLeft, Save, Launch } from '@carbon/icons-react'
import styles from './Orders.module.css'
import { useI18n } from '@/components/I18nProvider'

function getStatusTabs(t) {
  return [
    { id: 'ALL', label: t('Todas', 'All') },
    { id: 'PENDING_CONFIRMATION', label: t('Contra entrega pendiente', 'Pending local orders') },
    { id: 'CONFIRMED', label: t('Confirmadas', 'Confirmed') },
    { id: 'PAYMENT_RECEIVED', label: t('Pago confirmado', 'Payment confirmed') },
    { id: 'PROCESSING', label: t('En empaque', 'Packing') },
    { id: 'SHIPPED', label: t('Enviadas', 'Shipped') },
    { id: 'DELIVERED', label: t('Entregadas', 'Delivered') },
  ]
}

const STATUS_TAG_TYPE = {
  PAYMENT_RECEIVED: 'blue',
  PROCESSING: 'purple',
  SHIPPED: 'teal',
  DELIVERED: 'green',
  CANCELLED: 'red',
}

export default function AdminOrdersPage() {
  const router = useRouter()
  const { t, locale } = useI18n()
  const STATUS_TABS = getStatusTabs(t)

  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [checkingAuth, setCheckingAuth] = useState(true)
  const [filterStatus, setFilterStatus] = useState('ALL')
  const [updatingId, setUpdatingId] = useState(null)
  const [copiedId, setCopiedId] = useState(null)
  const [successMsg, setSuccessMsg] = useState('')
  const [errorMsg, setErrorMsg] = useState('')

  // Estado temporal para los campos de edición por orden
  const [editForms, setEditForms] = useState({})

  useEffect(() => {
    const fetchOrders = async () => {
      setCheckingAuth(false)

      // Cargar Órdenes con sus Ítems
      const { data: ordersData, error } = await supabase
        .from('orders')
        .select(`
          *,
          order_items (
            id,
            title_snapshot,
            sku_snapshot,
            unit_price_mxn,
            quantity,
            claim_token_snapshot,
            print_asset_revision_id
          )
        `)
        .order('created_at', { ascending: false })

      if (error) {
        setErrorMsg(t('Error al consultar las órdenes: ', 'Error querying orders: ') + error.message)
      } else if (ordersData) {
        setOrders(ordersData)

        // Inicializar los formularios de edición rápida para cada orden
        const initialForms = {}
        ordersData.forEach((ord) => {
          initialForms[ord.id] = {
            status: ord.status || 'PAYMENT_RECEIVED',
            courier_name: ord.courier_name || '',
            tracking_number: ord.tracking_number || '',
            tracking_url: ord.tracking_url || '',
            notes: ord.notes || '', shipping_status:ord.shipping_status||'PENDING',shipping_label_received:Boolean(ord.shipping_label_received),shipping_arrangement_validated:Boolean(ord.shipping_arrangement_validated),shipping_instructions:ord.shipping_instructions||''
          }
        })
        setEditForms(initialForms)
      }

      setLoading(false)
    }

    fetchOrders()
  }, [])

  const handleInputChange = (orderId, field, value) => {
    setEditForms((prev) => ({
      ...prev,
      [orderId]: {
        ...prev[orderId],
        [field]: value
      }
    }))
  }

  const handleSaveOrder = async (orderId) => {
    setUpdatingId(orderId)
    setSuccessMsg('')
    setErrorMsg('')

    const formData = editForms[orderId]

    const updatePayload = {
      status: formData.status,
      courier_name: formData.courier_name,
      tracking_number: formData.tracking_number,
      tracking_url: formData.tracking_url,
      notes: formData.notes,
      shipping_status:formData.shipping_status,shipping_label_received:formData.shipping_label_received,shipping_arrangement_validated:formData.shipping_arrangement_validated,shipping_instructions:formData.shipping_instructions,
      updated_at: new Date().toISOString()
    }

    if (formData.status === 'SHIPPED' && !orders.find(o => o.id === orderId)?.shipped_at) {
      updatePayload.shipped_at = new Date().toISOString()
    } else if (formData.status === 'DELIVERED' && !orders.find(o => o.id === orderId)?.delivered_at) {
      updatePayload.delivered_at = new Date().toISOString()
    }

    const response = await fetch(`/api/admin/orders/${orderId}`, {method:'PATCH',headers:{'Content-Type':'application/json',...(await authHeaders())},body:JSON.stringify(updatePayload)})
    const result = await response.json()
    const error = response.ok ? null : {message:result.error || 'save_failed'}

    if (error) {
      if (error.message === 'print_preparation_pending') {
        setErrorMsg(t('Prepara y aprueba los másteres del pedido antes de marcarlo como enviado.', 'Prepare and approve the order’s masters before marking it shipped.'))
      } else setErrorMsg(t(`Error al actualizar la orden #${orderId.slice(0, 8)}: `, `Error updating order #${orderId.slice(0, 8)}: `) + error.message)
    } else {
      setSuccessMsg(t(`Orden #${orderId.slice(0, 8).toUpperCase()} actualizada con éxito.`, `Order #${orderId.slice(0, 8).toUpperCase()} updated successfully.`))

      // Actualizar estado local
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? { ...o, ...result.order } : o))
      )
    }

    setUpdatingId(null)
  }

  const copyAddressToClipboard = (order) => {
    const address = order.shipping_address
    const formatted = t(
      `REMITENTE / DESTINATARIO:
Nombre: ${order.buyer_name}
Teléfono: ${order.buyer_phone || 'N/A'}
Dirección: ${address?.line1 || ''} ${address?.line2 || ''}
Ciudad/Municipio: ${address?.city || ''}
Estado: ${address?.state || ''}
CP: ${address?.postal_code || ''}
País: ${address?.country || ''}`,
      `SENDER / RECIPIENT:
Name: ${order.buyer_name}
Phone: ${order.buyer_phone || 'N/A'}
Address: ${address?.line1 || ''} ${address?.line2 || ''}
City: ${address?.city || ''}
State: ${address?.state || ''}
ZIP: ${address?.postal_code || ''}
Country: ${address?.country || ''}`
    )

    navigator.clipboard.writeText(formatted)
    setCopiedId(order.id)
    setTimeout(() => setCopiedId(null), 2000)
  }

  const filteredOrders = orders.filter((o) => {
    if (filterStatus === 'ALL') return true
    return o.status === filterStatus
  })

  if (checkingAuth || loading) {
    return (
      <div className={styles.loading}>
        <InlineLoading description={t('Cargando gestión de órdenes y envíos...', 'Loading order & shipping management...')} />
      </div>
    )
  }

  return (
    <div className={styles.shell}>
      <div className={styles.inner}>

        {/* ENCABEZADO */}
        <header className={styles.header}>
          <div className={styles.headerInfo}>
            <p className={styles.kicker}>{t('Panel Administrativo — Estudio JBU', 'Admin Panel — Estudio JBU')}</p>
            <h1 className={styles.title}>
              {t('Órdenes y Logística', 'Orders & Logistics')} ({orders.length})
            </h1>
          </div>

          <Button
            as={Link}
            href="/admin/artworks"
            kind="tertiary"
            size="sm"
            renderIcon={ArrowLeft}
          >
            {t('Volver a Inventario', 'Back to Inventory')}
          </Button>
        </header>

        {/* MENSAJES DE ALERTA */}
        {successMsg && (
          <InlineNotification
            kind="success"
            title={t('Orden actualizada', 'Order updated')}
            subtitle={successMsg}
            lowContrast
            onCloseButtonClick={() => setSuccessMsg('')}
          />
        )}

        {errorMsg && (
          <InlineNotification
            kind="error"
            title={t('Error de sistema', 'System error')}
            subtitle={errorMsg}
            lowContrast
            onCloseButtonClick={() => setErrorMsg('')}
          />
        )}

        <div><Button as={Link} href="/admin/orders/production" kind="secondary" size="sm">
          {t('Cola de preparación de prints', 'Print preparation queue')}
        </Button></div>

        {/* FILTROS POR ESTATUS */}
        <div className={styles.filters}>
          <Tabs
            selectedIndex={STATUS_TABS.findIndex((t) => t.id === filterStatus)}
            onChange={({ selectedIndex }) => setFilterStatus(STATUS_TABS[selectedIndex].id)}
          >
            <TabList aria-label={t('Filtrar órdenes por estatus', 'Filter orders by status')} contained>
              {STATUS_TABS.map((tab) => (
                <Tab key={tab.id}>{tab.label}</Tab>
              ))}
            </TabList>
          </Tabs>
        </div>

        {/* LISTADO DE ÓRDENES */}
        {filteredOrders.length === 0 ? (
          <Tile className={styles.empty}>
            <p>{t('No hay órdenes registradas con el filtro seleccionado.', 'No orders match the selected filter.')}</p>
          </Tile>
        ) : (
          <div className={styles.list}>
            {filteredOrders.map((order) => {
              const form = editForms[order.id] || {}
              const isSaving = updatingId === order.id

              return (
                <Tile key={order.id} className={styles.orderCard}>
                  {/* CABECERA DE LA ORDEN */}
                  <div className={styles.orderHead}>
                    <div className={styles.orderMeta}>
                      <div className={styles.orderIdRow}>
                        <span className={styles.orderId}>
                          #{order.id.slice(0, 8).toUpperCase()}
                        </span>
                        <Tag type={STATUS_TAG_TYPE[order.status] || 'cool-gray'} size="sm">
                          {order.status || 'PAYMENT_RECEIVED'}
                        </Tag>
                        <span className={styles.orderDate}>
                          {new Date(order.created_at).toLocaleString(locale)}
                        </span>
                      </div>
                      <p className={styles.buyer}>
                        {t('Comprador: ', 'Buyer: ')}<strong>{order.buyer_name}</strong> ({order.buyer_email})
                      </p>
                    </div>

                    <div className={styles.orderActions}>
                      <span className={styles.orderTotal}>
                        ${order.total_amount_mxn?.toLocaleString(locale)} MXN
                      </span>
                      <Button
                        as={Link}
                        href={`/orders/${order.id}`}
                        target="_blank"
                        kind="ghost"
                        size="sm"
                        renderIcon={Launch}
                      >
                        {t('Ver Vista del Cliente', 'View Customer View')}
                      </Button>
                    </div>
                  </div>

                  <div className={styles.columns}>

                    {/* COLUMNA IZQUIERDA: DIRECCIÓN Y PIEZAS */}
                    <div className={styles.column}>

                      {/* DIRECCIÓN DE ENVÍO */}
                      <div className={styles.panel}>
                        <div className={styles.panelHead}>
                          <span className={styles.panelLabel}>{t('Dirección de destino', 'Destination address')}</span>
                          <Button
                            onClick={() => copyAddressToClipboard(order)}
                            kind="ghost"
                            size="sm"
                            renderIcon={Copy}
                          >
                            {copiedId === order.id ? t('¡Copiada!', 'Copied!') : t('Copiar Dirección', 'Copy Address')}
                          </Button>
                        </div>

                        <div className={styles.address}>
                          <p className={styles.addressName}>{order.buyer_name}</p>
                          <p>{order.shipping_address?.line1} {order.shipping_address?.line2}</p>
                          <p>{order.shipping_address?.city}, {order.shipping_address?.state} CP {order.shipping_address?.postal_code}</p>
                          <p>{order.shipping_address?.country}</p>
                          {order.buyer_phone && (
                            <p className={styles.addressPhone}>{t('Tel: ', 'Phone: ')}{order.buyer_phone}</p>
                          )}
                        </div>
                      </div>

                      {order.shipping_snapshot&&<div className={styles.panel}>
                        <h3>{t('Envío seleccionado','Selected shipping')}</h3>
                        <p>{order.shipping_snapshot.displayName} · {order.shipping_amount} {order.shipping_currency}</p>
                        <p>{order.shipping_snapshot.country} · {order.shipping_method}</p>
                        {order.shipping_snapshot.minimumDays!=null&&<p>{t('Entrega estimada','Estimated delivery')}: {order.shipping_snapshot.minimumDays}–{order.shipping_snapshot.maximumDays} {t('días hábiles','business days')}</p>}
                        {(order.shipping_snapshot.groups||[]).map((group,i)=><p key={i}>{group.policy.fulfillment_provider}{group.policy.insurance_required?t(' · Seguro requerido',' · Insurance required'):''} · {locale==='en'?group.policy.instructions_en:group.policy.instructions_es}</p>)}
                      </div>}

                      {/* ÍTEMS EN LA ORDEN */}
                      <div className={styles.column} style={{ gap: '0.5rem' }}>
                        <span className={styles.panelLabel}>
                          {t('Piezas en el pedido', 'Items in order')} ({order.order_items?.length || 0})
                        </span>

                        <div className={styles.itemsList}>
                          {order.order_items?.map((item) => (
                            <div key={item.id} className={styles.item}>
                              <div className={styles.itemInfo}>
                                <span className={styles.itemSku}>[{item.sku_snapshot}]</span>
                                <span className={styles.itemTitle}>{item.title_snapshot}</span>
                                {item.print_asset_revision_id && <Link href={'/admin/orders/production?item=' + item.id}>
                                  {t('Preparación de impresión', 'Print preparation')}
                                </Link>}
                              </div>
                              <span className={styles.itemPrice}>
                                ${item.unit_price_mxn?.toLocaleString(locale)} MXN
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                    </div>

                    {/* COLUMNA DERECHA: FORMULARIO DE EDICIÓN DE ENVÍO */}
                    {order.payment_method === 'payment_on_delivery' ? <AdminDeliveryOrder order={order} onUpdate={updated=>setOrders(prev=>prev.map(o=>o.id===updated.id?{...o,...updated}:o))} /> : <div className={styles.form}>
                      <span className={styles.panelLabelAccent}>
                        {t('Actualizar estado y rastreo', 'Update status and tracking')}
                      </span>

                      {order.shipping_snapshot&&<>
                        <Select id={`arrangement-${order.id}`} labelText={t('Gestión logística','Fulfillment arrangement')} value={form.shipping_status} onChange={e=>handleInputChange(order.id,'shipping_status',e.target.value)}>{['PENDING','AWAITING_SHIPPING_LABEL','SHIPPING_LABEL_RECEIVED','READY_FOR_PICKUP','SHIPPED','DELIVERED'].map(state=><SelectItem key={state} value={state} text={({PENDING:t('Pendiente','Pending'),AWAITING_SHIPPING_LABEL:t('En espera de etiqueta','Awaiting shipping label'),SHIPPING_LABEL_RECEIVED:t('Etiqueta recibida','Shipping label received'),READY_FOR_PICKUP:t('Listo para recogida','Ready for pickup'),SHIPPED:t('Enviado','Shipped'),DELIVERED:t('Entregado','Delivered')})[state]}/>)}</Select>
                        <Checkbox id={`label-${order.id}`} labelText={t('Etiqueta de envío recibida','Shipping label received')} checked={form.shipping_label_received} onChange={(_,data)=>handleInputChange(order.id,'shipping_label_received',data.checked)}/>
                        <Checkbox id={`validated-${order.id}`} labelText={t('Acuerdo de transporte validado','Transportation arrangement validated')} checked={form.shipping_arrangement_validated} onChange={(_,data)=>handleInputChange(order.id,'shipping_arrangement_validated',data.checked)}/>
                        <TextArea id={`instructions-${order.id}`} labelText={t('Notas de recogida y logística','Collection and fulfillment notes')} value={form.shipping_instructions} onChange={e=>handleInputChange(order.id,'shipping_instructions',e.target.value)}/>
                      </>}

                      <div className={styles.formGrid}>
                        <Select
                          id={`status-${order.id}`}
                          labelText={t('Estatus del Envío', 'Shipping Status')}
                          value={form.status}
                          onChange={(e) => handleInputChange(order.id, 'status', e.target.value)}
                        >
                          <SelectItem value="PAYMENT_RECEIVED" text={t('PAYMENT_RECEIVED (Pago Recibido)', 'PAYMENT_RECEIVED (Payment Received)')} />
                          <SelectItem value="PROCESSING" text={t('PROCESSING (En Empaque)', 'PROCESSING (Packing)')} />
                          <SelectItem value="SHIPPED" text={t('SHIPPED (Enviado / Guía Generada)', 'SHIPPED (Shipped / Tracking Generated)')} />
                          <SelectItem value="DELIVERED" text={t('DELIVERED (Entregado)', 'DELIVERED (Delivered)')} />
                          <SelectItem value="CANCELLED" text={t('CANCELLED (Cancelado)', 'CANCELLED (Cancelled)')} />
                        </Select>

                        <TextInput
                          id={`courier-${order.id}`}
                          labelText={t('Paquetería', 'Courier')}
                          placeholder={t('Ej. DHL, FedEx, Estafeta', 'E.g. DHL, FedEx, UPS')}
                          value={form.courier_name}
                          onChange={(e) => handleInputChange(order.id, 'courier_name', e.target.value)}
                        />
                      </div>

                      <div className={styles.formGrid}>
                        <TextInput
                          id={`tracking-${order.id}`}
                          labelText={t('Número de Guía / Tracking', 'Tracking Number')}
                          placeholder={t('Ej. 1234567890', 'E.g. 1234567890')}
                          value={form.tracking_number}
                          onChange={(e) => handleInputChange(order.id, 'tracking_number', e.target.value)}
                        />

                        <TextInput
                          id={`url-${order.id}`}
                          labelText={t('URL Directa de Rastreo', 'Direct Tracking URL')}
                          placeholder="https://dhl.com/track/..."
                          value={form.tracking_url}
                          onChange={(e) => handleInputChange(order.id, 'tracking_url', e.target.value)}
                        />
                      </div>

                      <TextArea
                        id={`notes-${order.id}`}
                        labelText={t('Notas Internas de Empaque', 'Internal Packing Notes')}
                        rows={2}
                        placeholder={t('Ej. Caja reforzada con esquineros, incluir certificado impreso...', 'E.g. Reinforced box with corners, include printed certificate...')}
                        value={form.notes}
                        onChange={(e) => handleInputChange(order.id, 'notes', e.target.value)}
                      />

                      <Button
                        onClick={() => handleSaveOrder(order.id)}
                        disabled={isSaving}
                        kind="primary"
                        size="md"
                        renderIcon={Save}
                        className={styles.saveButton}
                      >
                        {isSaving ? t('Guardando Cambios...', 'Saving Changes...') : t('Guardar Cambios de la Orden', 'Save Order Changes')}
                      </Button>
                    </div>}

                  </div>
                  {order.payment_status === "PAID" && order.payment_method === "stripe" && <OrderFulfillment orderId={order.id} />}
                  {order.payment_status === "PAID" && order.payment_method === "stripe" && <OrderConfirmationStatus orderId={order.id} />}
                </Tile>
              )
            })}
          </div>
        )}

      </div>
    </div>
  )
}
