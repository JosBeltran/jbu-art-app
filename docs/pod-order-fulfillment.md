# Preparación de órdenes POD en JBU

Stripe registra el pedido pagado y sus líneas comerciales. La recepción del pago no crea un pedido en Gelato ni en Prodigi. Antes de este cambio, **Productos → Fulfillment** permitía preparar piezas indicando IDs manualmente. El webhook de Gelato actualiza el estado y los paquetes de un pedido ya vinculado.

## Preparar un pedido pagado

1. Abre **Administración → Órdenes → Producción y envío → Ver preparación**. Las líneas se agrupan por proveedor. Cada línea genera un fulfillment independiente y conserva la variante comercial, el UID, las especificaciones y la cantidad de la compra.
2. Si falta el maestro, abre **Artwork Prints** desde la pieza, carga y aprueba el archivo de producción. Regresa y usa **Validar maestro y preparar pieza**. JBU comprueba la geometría, resolución y borde con las reglas de Product Studio, vincula el maestro privado con el mapeo comercial y prepara la línea. Para un print histórico con revisión fijada, utiliza la preparación de impresión del pedido. Si el mapeo cambió desde la venta, hace falta resolver esa diferencia en administración.
3. Usa **Cotizar fabricación y envío**, revisa los importes y **Guardar cotización y método**. Se muestra el costo de referencia unitario del libro de precios si existe. El margen estimado compara los ingresos de la línea contra la cotización vigente en la misma moneda. Excluye comisiones y otros costos externos.
4. Para Gelato, usa **Crear borrador en Gelato**. JBU consulta primero la referencia exacta del fulfillment y registra el intento antes del POST. El borrador queda vinculado al pedido y a la línea. Puedes consultarlo y actualizarlo desde JBU con una cotización vigente, o revisar su ID en el panel de Gelato. La creación y actualización indican explícitamente `orderType: draft`.
5. En un pedido real, marca **Autorizo el envío a fabricación** y pulsa **Autorizar producción**. JBU revalida el maestro y la cotización, comprueba la configuración del borrador y firma de nuevo el archivo privado. Gelato v4 convierte el borrador mediante PATCH. Si hubo un timeout o una respuesta ambigua, usa **Buscar o consultar en Gelato** para recuperar la referencia. Un intento ambiguo de creación queda bloqueado para POST adicionales. Si Gelato nunca devuelve la referencia, se requiere investigación operativa antes de liberar la reserva.
6. Después del envío, **Consultar envío** actualiza estados y paquetes. En Gelato también lo hace el webhook de tracking. El envío a producción no equivale a fabricación confirmada. Los estados y paquetes confirmados alimentan el seguimiento del comprador. Prodigi conserva su envío manual y su consulta mediante v5. El flujo de borrador, edición y conversión de esta entrega corresponde a Gelato.

Aplicable a órdenes históricas de Stripe pagadas que conserven el mapeo original verificable. Los pedidos generados por el flujo existente usan el UUID del fulfillment como referencia externa. Los pedidos creados en Gelato a mano con otra referencia requieren conciliación operativa.

## Configuración y pruebas

Aplica `20270118_catalog_gelato_drafts.sql` después de `20270117_open_print_aftercare.sql`.

| Variable | Uso |
| --- | --- |
| `GELATO_API_KEY` | Credencial del proveedor para cotizaciones y operación real. |
| `ENABLE_GELATO_DRAFTS=true` | Habilita crear o actualizar borradores. Puede quedar apagada para preparación local. |
| `GELATO_TEST_DRAFT_API_KEY` | Credencial de una cuenta aislada para borradores de pedidos pagados mediante Stripe Test. Opcional. Si falta, la prueba puede llegar hasta cotizar y guardar la preparación local. El borrador remoto contiene la dirección y referencia de prueba. |
| `ENABLE_PRODUCT_PROVIDER_SUBMISSION=true` | Autoriza el botón de producción exclusivamente cuando Vercel identifica el deployment como producción y la sesión Stripe empieza con `cs_live_`. Mantener apagada hasta verificar el flujo. |
| `PRODIGI_API_KEY` | Credencial para cotización, envío autorizado y reconciliación de Prodigi v5. |
| `GELATO_TRACKING_WEBHOOK_SECRET` | Secreto del endpoint de tracking existente. Registrar `order_status_updated` en `/api/webhooks/gelato?key=<secreto>`. |

En Preview, usa Stripe Test, dirección sintética y producción desactivada. Con la credencial aislada puedes confirmar que aparece un borrador. El servidor bloquea autorizar la fabricación para pedidos de prueba incluso si se activa la opción de envío. Las URLs de maestro son privadas y firmadas por 24 h. Al actualizar o convertir el borrador, JBU emite un enlace nuevo.

Pruebas locales: contratos Gelato v4 con red simulada, preparación idempotente de líneas pagadas, reserva única de creación, validación de cotización caducada y destino modificado, seguimiento de paquetes y presentación comercial. La verificación contra cuentas de proveedores se realiza desde un entorno con credenciales configuradas.
