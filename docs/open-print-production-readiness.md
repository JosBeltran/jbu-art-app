# JBU · Guest checkout de Open Edition Prints

## Hallazgos

El carrito lateral reconocía los productos de Product Studio al calcular el subtotal, pero su condición de sesión solo reconocía líneas PRINT antiguas marcadas OPEN. Así podía enviar al comprador invitado a login antes de consultar el catálogo. El carrito completo también dependía de esa marca para las líneas antiguas. El checkout general ahora deriva un carrito invitado compuesto por líneas PRINT a la rutina Open Edition existente, que valida la edición real en Supabase. Los carritos de Product Studio y curadurías usan `startFineArtCheckout`, que resuelve edición, mercado, variante, precio y cantidad en servidor. Los carritos con sistemas de catálogo distintos siguen usando grupos separados. Una selección que incluya originales o ediciones limitadas conserva las restricciones de su flujo.

El webhook de pago ya llama al servicio de confirmación, incluso si el comprador no vuelve a JBU. En Stripe Test, la ausencia de `SEND_GUEST_PRINT_TEST_EMAILS=true` hacía que el servicio terminara sin enviar ni registrar un intento. Ausencia de la clave de Resend o desactivación transaccional también podían omitir el correo. El caso histórico requiere verificar el evento y el entorno para distinguir estas condiciones de un rechazo de Resend. El campo `sent_at` significa aceptación por Resend. La entrega final, rebote o bloqueo se verifica en Resend usando su identificador.

## Variables de entorno

Usar las variables en el ámbito de cada deployment y volver a desplegar tras configurarlas.

| Variable | Consumidor | Preview | Production y ausencia |
| --- | --- | --- | --- |
| `STRIPE_SECRET_KEY` | Checkout, webhook y recuperación | Clave secreta o restringida de prueba con permisos requeridos | Clave live con los permisos requeridos. Obligatoria. El flujo crea importes en Checkout desde el precio verificado, sin IDs fijos de Stripe Product o Price para prints. |
| `STRIPE_WEBHOOK_SECRET` | `app/api/webhooks/stripe/route.js` | Secreto `whsec_…` del endpoint de prueba | Secreto del endpoint live. Obligatorio para verificar firmas. El webhook rechaza eventos de un modo distinto al de la clave cuando su prefijo identifica el modo. |
| `NEXT_PUBLIC_SITE_URL` | Checkout y `lib/orderTracking.server.js` | URL HTTPS del entorno donde inicia la prueba | URL canónica HTTPS. Configurar explícitamente. Los checkouts tienen fallback local en ciertas rutas y el seguimiento tiene fallback a la URL pública JBU. |
| `NEXT_PUBLIC_SUPABASE_URL` | Cliente Supabase y rutas server | Proyecto de prueba | Proyecto de producción. Obligatoria y coherente con las claves. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `lib/supabaseClient.js` | Clave pública del proyecto Preview | Clave pública del proyecto Production. Obligatoria para sesión cliente. |
| `SUPABASE_SERVICE_ROLE_KEY` | Checkout, webhook y rutas admin | Clave de servidor del proyecto Preview | Clave de servidor del proyecto Production. Obligatoria. Mantener solo en servidor. |
| `ENABLE_GUEST_OPEN_EDITION_CHECKOUT` | `app/api/checkout/open-edition/route.js` | `true` para probar prints del modelo anterior | `true` para habilitarlos. Si falta, el endpoint devuelve 503. Product Studio y curaduría no usan este flag. |
| `RESEND_API_KEY` | `lib/emails/orderPrintNotifications.server.js` | Clave Resend con remitente verificado si se prueba correo | Clave autorizada para el dominio. Obligatoria para envío; su ausencia genera error al intentar enviar una confirmación elegible. |
| `RESEND_FROM_EMAIL` | Servicio de correo | Remitente verificado | Remitente verificado con formato `JBU <direccion@dominio>`. Por defecto `JBU <notifications@josuebeltranuresti.com>`. |
| `RESEND_REPLY_TO_EMAIL` | Servicio de correo | Opcional | Dirección de respuesta. Si falta, se omite. |
| `DISABLE_TRANSACTIONAL_EMAILS` | Servicio de correo | Dejar ausente o `false` al probar correo | Ausente o `false` para enviar. `true` desactiva el envío. |
| `SEND_GUEST_PRINT_TEST_EMAILS` | Confirmación de prints | `true` para enviar confirmaciones de Stripe Test a destinatarios de prueba | Ausente o `false`. Solo se evalúa para pagos Stripe Test; los pagos live siguen su flujo normal. |
| `ORDER_TRACKING_SECRET` | `lib/orderTrackingAccess.server.js` | Secreto independiente y estable | Secreto estable de al menos 32 bytes. Si falta, el código usa la clave de servicio de Supabase. Mantenerlo estable para que enlaces existentes sigan funcionando. |
| `GELATO_API_KEY` | Adaptador Gelato | Clave autorizada si se van a probar borradores reales | Obligatoria para cotizar y usar Gelato. |
| `ENABLE_GELATO_DRAFTS` | `lib/productCatalog/fulfillment.js` | `true` al probar borradores | `true` al operar borradores; si falta, se bloquea su creación. |
| `ENABLE_PRODUCT_PROVIDER_SUBMISSION` | Autorización de fabricación | `false` | Mantener `false` hasta completar pruebas. Activar `true` solo si se desea habilitar autorización manual con Stripe Live. |
| `VERCEL_ENV` | Autorización POD | Vercel asigna `preview` | Vercel asigna `production`. La fabricación exige ese entorno, flag explícito y sesión live. |
| `GELATO_TRACKING_WEBHOOK_SECRET` | `app/api/webhooks/gelato/route.js` | Opcional para probar seguimiento | Secreto de al menos 32 caracteres. Registrar `order_status_updated` en el endpoint con `?key=...`. |
| `PRODIGI_API_KEY` | Adaptador Prodigi | Solo si se va a usar Prodigi | Credencial para cotizar, autorizar manualmente y consultar. Ausencia impide operar Prodigi. Este flujo no configura callback automático de Prodigi. |

## Despliegue

1. En Supabase, confirmar que se aplicó el historial de migraciones del repositorio en orden. Revisar especialmente `20261119_guest_open_print_checkout_PROPOSED.sql`, `20270114_curated_guest_checkout.sql`, `20270116_guest_catalog_checkout.sql`, `20270117_open_print_aftercare.sql`, `20270118_catalog_gelato_drafts.sql` y la nueva `20270119_print_notification_attempts.sql`. Aplicar la nueva antes del despliegue. Los registros de checkout y de notificación se consultan y escriben desde servidor con rol de servicio. Los invitados usan enlace firmado o la combinación de referencia y correo para seguimiento. No se crea una cuenta.
2. En Stripe, crear o verificar el endpoint live HTTPS `/api/webhooks/stripe` y seleccionar `checkout.session.completed` y `checkout.session.async_payment_succeeded`. Conservar `checkout.session.expired` para liberar reservas de otros flujos que lo gestionan. El handler comprueba `payment_status === paid` antes de procesar. Para métodos asíncronos, confirmar que el evento de éxito posterior llega y que un pago rechazado o pendiente no crea orden de producción.
3. En Resend, verificar el dominio de From y los permisos de la clave. Si Preview usa remitente de prueba o una cuenta restringida, probar solo con los destinatarios que Resend permite.
4. En Vercel, verificar ámbito de cada variable y desplegar. En Supabase revisar precios activos por moneda y destino, disponibilidad, impuestos y políticas de envío. En Gelato, dejar el pedido como borrador durante la prueba. Un pago por sí solo no genera fabricación.
5. Comprobar que el endpoint del webhook está accesible desde Stripe, especialmente si Preview tiene Deployment Protection. Mantener separados proyecto y credenciales de prueba y de producción.

## Prueba controlada y recuperación

- En Preview, probar un print y varios prints desde carrito completo y lateral, y una curaduría propia y compartida en incógnito. Repetir con sesión iniciada. Probar un original, una edición limitada y una selección mixta. Confirmar que el correo Open Edition omite certificados y que las órdenes con piezas elegibles los muestran en contexto.
- Probar cada mercado y moneda habilitados. Comparar el importe de Stripe, lo persistido, el correo y el seguimiento. Reenviar un webhook de prueba y confirmar una orden y una aceptación de correo. Simular un rechazo de Resend, corregir la configuración y usar **Órdenes → Confirmación de compra → Reintentar confirmación**.
- En Production, con la fabricación bloqueada, el operador puede completar una compra controlada de una variante conocida con su propio correo. Validar webhook live, orden pagada, destinatario, aceptación de Resend, bandeja de entrada y enlace firmado abierto en incógnito. Revisar la orden como invitado y en el perfil si se probó con sesión. Cancelar o reembolsar la operación de prueba por el proceso operativo.
- Si existe pago sin orden, buscar el evento en Stripe, revisar el código devuelto y reenviar el evento tras solucionar el problema. Reconciliar por la sesión Stripe original. Si existe la orden y falta correo, usar el reintento administrativo sobre esa orden. Si Resend ya lo aceptó, verificar entrega o rebote con su ID. La aplicación no vuelve a emitir una confirmación ya aceptada.
- Una respuesta ambigua de Resend puede requerir revisar su historial antes de reintentar fuera de su ventana de idempotencia. El webhook permite reintentos, pero esta entrega no agrega una cola de reintento autónoma. Revisar en Stripe Radar y Vercel la política antiabuso antes de abrir tráfico. La validación de líneas y límites de unidades no sustituye al control de frecuencia de creación de sesiones.

Las pruebas automatizadas son de código y base de datos simulada. La autenticación real en Vercel, el evento live, la entrega final de correo y la operación en todos los mercados requieren credenciales y una compra controlada del operador.

## Cobertura registrada

| Escenarios | Verificación |
| --- | --- |
| Carrito de invitado y selección de varias piezas | Pruebas del checkout comercial invitado y de normalización del carrito. Falta recorrer ambos accesos del navegador con Stripe Test. |
| Curaduría y curaduría compartida | Prueba del checkout de composición invitada y persistencia de la selección privada. Falta abrir y pagar desde un enlace compartido real. |
| Usuario registrado, originales y Limited Editions | El checkout de catálogo prueba la sesión registrada y rechazo de Limited Edition de invitado. Las líneas originales conservan su requisito de sesión. Falta la compra de extremo a extremo de cada modalidad. |
| Carrito mixto y certificados | Pruebas de clasificación por línea y elegibilidad. Los grupos comerciales incompatibles conservan pagos separados. Falta verificar el correo de una orden mixta real. |
| Entrega de correo, invitado y registrado | Falta el evento real y verificar aceptación y entrega en Resend. |
| Seguimiento, presentación y perfil | Pruebas de proyección de seguimiento y clasificación. Falta comprobar navegación invitada y perfil en Preview. |
| Reintento y falla temporal | Pruebas SQL de reserva, rechazo de concurrencia, nuevo intento y deduplicación tras aceptación. Falta simular un fallo real de red y reenviar desde Stripe. |
| Cancelación, rechazo y mercados | Pruebas de precio y moneda verificados. Los webhooks exigen pago marcado como pagado. Falta la matriz de métodos, mercados y monedas habilitadas y los casos de cancelación de extremo a extremo. |
