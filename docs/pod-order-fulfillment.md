# Preparación de órdenes POD en JBU

Stripe registra el pedido pagado y sus líneas comerciales. La recepción del pago no crea un pedido en Gelato ni en Prodigi. Antes de este cambio, **Productos → Fulfillment** permitía preparar piezas indicando IDs manualmente. El webhook de Gelato actualiza el estado y los paquetes de un pedido ya vinculado.

## Preparar un pedido pagado

1. Abre **Administración → Órdenes → Producción y envío → Ver preparación**. Las líneas se agrupan por proveedor. Cada línea tiene una preparación independiente y conserva la variante comercial, el UID, las especificaciones y la cantidad de la compra.
2. Si falta el maestro, abre **Artwork Prints** desde la pieza, carga y aprueba el archivo de producción. Regresa y usa **Validar maestro y preparar pieza**. JBU comprueba la geometría, resolución y borde con las reglas de Product Studio, vincula el maestro privado con el mapeo comercial y prepara la línea. Para un print histórico con revisión fijada, utiliza la preparación de impresión del pedido. Si el mapeo cambió desde la venta, hace falta resolver esa diferencia en administración.
3. En Gelato, pulsa **Cotizar fabricación y envío** en el encabezado. Se envían los UID y cantidades de todas las líneas del grupo en una [solicitud v4](https://dashboard.gelato.com/docs/orders/v4/quote/). Puedes intentarlo antes de preparar archivos. Si Gelato divide la respuesta, JBU exige que cubra cada pieza una vez y que haya un método común. La ventana local de la cotización dura 15 minutos. El margen usa los importes de las piezas, descontando promociones proporcionales cuando hay otros productos. Excluye cargos de envío al comprador, comisiones e impuestos adicionales no devueltos.
4. Prepara todos los maestros, selecciona el método y pulsa **Crear borrador en Gelato**. La referencia del grupo es el UUID del pedido. Cada línea conserva el UUID del artículo, UID, cantidad y un enlace firmado por 24 horas a su propio maestro. Revisa el [contrato de creación](https://dashboard.gelato.com/docs/orders/v4/create/).
5. Usa **Actualizar borrador en Gelato** para renovar los archivos y aplicar el método elegido. El [PUT v4](https://dashboard.gelato.com/docs/orders/v4/update/) reemplaza todas las líneas. Siempre se envía el tipo draft. Este flujo termina en el borrador. La autorización final de fabricación de Gelato se gestiona en su portal únicamente para pedidos reales. Nunca conviertas pedidos de prueba.
6. Si se pierde la respuesta, espera un minuto y usa **Buscar o consultar en Gelato**. JBU conserva la reserva y bloquea otros POST. Si la referencia sigue ausente, verifica la cuenta y los registros del proveedor antes de cualquier intervención manual. Un fallo confirmado antes de iniciar el envío permite reintentar.
7. Tras la fabricación, el webhook y la consulta manual leen los envíos conectados y sus números de rastreo. Prodigi conserva sus acciones por pieza.

## Configuración y pruebas

Aplica `20270201_gelato_groups.sql` después de las migraciones del catálogo y antes de desplegar. La tabla privada gelato_groups guarda la cotización y la referencia compartida por order_id. La unicidad existente del identificador de proveedor por trabajo impide repetirlo en varias filas. Los trabajos individuales conservan sus archivos y estados. La migración no modifica órdenes existentes.

| Variable | Uso |
| --- | --- |
| `GELATO_API_KEY` | Credencial del proveedor para cotizaciones y operación real. |
| `ENABLE_GELATO_DRAFTS=true` | Habilita crear, consultar y actualizar borradores en Preview y Production. Puede quedar apagada para preparación local. |
| `ENABLE_PRODUCT_PROVIDER_SUBMISSION=true` | Autoriza el botón de producción de Prodigi exclusivamente cuando Vercel identifica el deployment como producción y la sesión Stripe empieza con `cs_live_`. Mantener apagada hasta verificar el flujo. |
| `PRODIGI_API_KEY` | Credencial para cotización, envío autorizado y reconciliación de Prodigi v5. |
| `GELATO_TRACKING_WEBHOOK_SECRET` | Secreto del endpoint de tracking existente. Registrar `order_status_updated` en `/api/webhooks/gelato?key=<secreto>`. |

En Preview, usa Stripe Test, dirección sintética y producción desactivada. Configura GELATO_API_KEY en Preview para confirmar que aparece un borrador en tu cuenta Gelato habitual. El servidor bloquea autorizar la fabricación para pedidos de prueba incluso si se activa la opción de envío. Las URLs de maestro son privadas y firmadas por 24 h. Al actualizar el borrador, JBU emite un enlace nuevo.

Pruebas locales: contratos Gelato v4 con red simulada, preparación idempotente de líneas pagadas, reserva única de creación, validación de cotización caducada y destino modificado, seguimiento de paquetes y presentación comercial. La verificación contra cuentas de proveedores se realiza desde un entorno con credenciales configuradas.
