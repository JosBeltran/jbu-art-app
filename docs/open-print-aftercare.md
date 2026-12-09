# Posventa de Open Edition Prints

## Causas identificadas

- El carrito de Product Studio y los carritos mixtos dependían de validaciones distintas. Los PR #155 y #156 ya permiten pagar prints abiertos como invitado en las rutas de catálogo y Curaduría.
- El webhook de Product Studio usaba el correo de adquisiciones originales. El detalle de pedido ofrecía certificados sin revisar cada renglón. La confirmación de Open Edition tenía referencias a variables del componente de originales.
- La preparación del proveedor resolvía exclusivamente por `print_variant_id`. Product Studio guarda la variante y el mapeo verificado en `catalog_configuration_snapshot`.

## Implementación

- `lib/orderPresentation.js`, `app/orders/[id]` y el historial separan la clasificación comercial de la elegibilidad de certificado por renglón. Los nuevos artículos congelan su tipo en SQL. Artículos históricos usan sus referencias persistidas.
- `app/track-order` y `app/api/track-order` aceptan token privado o número completo (también el prefijo histórico de ocho caracteres) más correo. La proyección pública omite datos de cuenta, domicilio, costos y referencias internas del proveedor. Los enlaces nuevos expiran después de 90 días y los del flujo legado siguen funcionando. El acceso por correo está limitado en base de datos.
- Los webhooks de Stripe guardan la referencia al cliente cuando existe. El correo contextual se emite por pedido pagado, envío y entrega confirmados. Una reserva en base de datos y la idempotencia de Resend controlan reintentos. Las compras de invitados se consultan sin cuenta. En el historial de cuenta se admiten los pedidos propios y los pedidos de invitados cuando coincide un correo verificado; esta consulta no reasigna el comprador.
- La preparación en Admin sigue requiriendo variante y mapeo verificados, destino compatible, archivo maestro aprobado y cotización vigente. La reconciliación conserva estados y paquetes separados por trabajo, y Gelato consulta también sus órdenes conectadas. El checkout y los webhooks de seguimiento no envían órdenes a producción.

## Despliegue y pruebas

1. Aplicar `supabase/migrations/20270117_open_print_aftercare.sql` después de la migración de checkout invitado. La migración agrega clasificación, referencia Stripe, paquetes públicos, límite de intentos y deduplicación de correos.
2. Configurar `ORDER_TRACKING_SECRET` en cada entorno para firmar enlaces estables. El código usa la clave de servidor de Supabase como respaldo. Cambiar el secreto invalida los enlaces firmados con el valor anterior, pero el acceso con número y correo continúa.
3. Para Gelato, configurar un secreto aleatorio de al menos 32 caracteres en `GELATO_TRACKING_WEBHOOK_SECRET` y registrar `/api/webhooks/gelato?key=<secreto>` para `order_status_updated`. El callback provoca una lectura autenticada del pedido que ya está vinculado en JBU. Para Prodigi, la reconciliación usa **Consultar estado** hasta verificar y configurar su callback de producción.
4. Probar en la preview con Stripe Sandbox y una base aislada. `SEND_GUEST_PRINT_TEST_EMAILS=true` solo cuando se quiera enviar correo de las compras de prueba. Mantener deshabilitado el envío al proveedor en la preview salvo en un entorno de proveedor explícitamente destinado a pruebas.

Se ejecutan pruebas locales de checkout, SQL y adaptadores. Las entregas de correo, las altas de webhook y los estados con cuentas reales de Stripe, Gelato o Prodigi requieren validación en la preview. El seguimiento vincula cada trabajo a un renglón y admite varios trabajos y paquetes por pedido.
