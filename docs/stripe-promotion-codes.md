# Promociones en Checkout

## Activación en pruebas

1. Usar una base de pruebas aislada. Aplicar primero la migración 20270124_stripe_discounts.sql. El seguimiento consulta las nuevas columnas incluso para pedidos históricos.
2. En Railway usar una rama de pruebas, Stripe Sandbox y el secreto del endpoint de ese ambiente para /api/webhooks/stripe. Aislar las credenciales de proveedores y deshabilitar los procesos que envían órdenes. Mantener el envío de correos dirigido solo a un buzón de prueba.
3. En Dashboard crear un cupón y su código promocional activo. El campo se presenta en Checkout alojado. Stripe controla moneda, vigencia, uso, cliente, mínimos y elegibilidad. La cuenta JBU y el Customer de Stripe son identidades distintas. Los flujos actuales no vinculan un Customer preexistente al crear la sesión. Los códigos exclusivos de ese Customer podrían quedar inelegibles.
4. Para limitar a un print de Product Studio, iniciar primero un checkout de la variante. Buscar en Stripe el producto jbu_print_ seguido del UUID de variante sin guiones. Se genera una vez por ambiente y requiere permisos de lectura y creación de productos. Seleccionar ese producto al crear el cupón. Los productos dinámicos anteriores y los de los flujos clásicos no comparten ese ID. El título y la imagen del producto se fijan al crearlo. El precio se resuelve en cada compra.
5. No activar en producción antes de validar la matriz y revisar los permisos, restricciones de importes en la base real y los resultados del webhook.

## Alcance

Detalle, carrito y curaduría de catálogo comparten startFineArtCheckout. También se habilita la entrada en Open Edition anterior, edición física y compra ordinaria. Si JBU ya aplica su bienvenida automática en la ruta clásica, conserva prioridad y no se envían ambos parámetros. Se mantienen fuera las aportaciones de puntos y el servicio de subastas y ofertas con importes pactados, incluido Comprar ya de subasta.

El webhook firmado verifica envío, subtotal y suma descontada por línea. Los RPC siguen comprobando los precios originales. El recibo de servicio se guarda por sesión y el trigger posterior al de envío fija el pago neto dentro de la inserción. orders.stripe_subtotal y stripe_discount usan unidades mayores en charged_currency. charged_amount incluye envío. En pedidos sin descuento se conserva el esquema anterior. Un recibo sin orden puede indicar un fallo de conciliación y se debe investigar antes de reenviar el evento. Las sesiones gratuitas requieren estado completo, descuento total y cero cobrado. La configuración técnica de los artículos sigue en los snapshots existentes.

## Evidencia local

Ejecutar desde la raíz con Node y dependencias del proyecto.

```bash
node --test lib/{orderTracking,guestPrintPayment,checkoutShipping.server,stripeCharge,stripeDiscount,productCatalog/commerce,productCatalog/commerceCheckout,productCatalog/catalog.database,physicalEditionRecovery.server}.test.js
```

101 pruebas aprobadas. Se simularon importes del 10 %, 30 %, fijos MXN y USD, sin descuento, descuento completo y líneas inconsistentes. Se probaron plantilla de correo, acceso de invitados, producto estable y carrito. PostgreSQL local con PGlite ejecutó la migración, compra gratuita, repetición de la misma sesión y vinculación de maestro sin pedido externo. Estas pruebas no ejecutan la validación comercial de Stripe.

## Pendiente en Railway y Stripe Sandbox

- Repetir desde detalle, compra directa, carrito, curaduría con varios prints, invitado y usuario autenticado. Probar 10 %, 30 %, fijos MXN y USD, sin descuento, 100 % con envío incluido y 100 % con envío adicional.
- Intentar códigos vencidos, desactivados, agotados, de otra moneda, de otro cliente, por debajo del mínimo y para otro producto. Probar carrito mixto con solo una variante elegible. Confirmar la respuesta de Stripe.
- Comparar Checkout, webhook, orders, seguimiento y correo. Reenviar el mismo evento y verificar un pedido y una confirmación. Comparar SKU, medidas, marco, papel, maestro y cotizaciones de Gelato y Prodigi sin enviar a producción.
