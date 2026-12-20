# Curaduría y Tu espacio · configuraciones bajo demanda

## Alcance y activación

Rama independiente sobre 85e7127. Solo pruebas locales. Antes de activar, aplicar la migración tras 20270301 en una base aislada. El nuevo lector por IDs también se usa en carrito y checkout, así que hay que instalar SQL antes del servidor. Para volver atrás, retirar primero el servidor nuevo y deshabilitar las tarifas, conservando las referencias de órdenes.

La migración deja curation_rates vacía. Para habilitar generación, un operador de base de datos debe revisar un modelo Gelato de Studio, su configuración y su cotización por unidad para el destino, y registrar source_id, quote_id, signature exacta de curation_specs, margin_bps, authorized_by y enabled. No conceder esta escritura a clientes. No hay renovación automática ni consola nueva. El precio aplica la fórmula de proposedWallArtPrice en centavos, con fabricación, envío e impuestos explícitos y redondeo hacia arriba. Al vencer la cotización o deshabilitar la tarifa, la oferta queda fuera de la compra. Tarifas activas previas del destino tienen prioridad. Sin autorización se conservan las coincidencias existentes. Prodigi y cualquier configuración sin soporte quedan fuera de la generación.

## Flujo

1. WallSpace usa opciones de la sesión por obra y mercado. styleKey resume identidad del proveedor, atributos, geometría y borde sin publicar el UID. El navegador comprueba vigencia, muestra coincidencias inmediatas y remite una sola solicitud por las restantes. El dato local no concede permisos. Una selección distinta cancela la respuesta pendiente. El editor mantiene su límite de 12 piezas. El servicio acepta 20 destinos.
2. POST /api/curation/match exige mismo origen y JSON acotado. Solo recibe IDs, país y moneda. El servidor deriva la identidad y agrupa por obra. El presupuesto admite 12 solicitudes por minuto por prefijo de hash de IP de Vercel. Fuera de Vercel el presupuesto es compartido. Los errores que revierten la transacción también revierten el contador. Añadir protección de perímetro antes de abrir tráfico.
3. match_curation usa permisos de servicio, valida obra y versión, edición abierta, disponibilidad, especificación, política de envío y permisos del mercado. Ordena los bloqueos por obra, vuelve a buscar coincidencias y respeta la identidad de Studio. Reutiliza producto padre y especificación. Sin una especificación exacta requiere misma orientación y proporción del formato colocado con tolerancia del 1,5 %. Es una aproximación mediante geometría de la pieza, sin leer píxeles del original. Solo genera con contain. Descarta referencias privadas. La imagen procede del destino y la geometría no vuelve a añadir el margen de una imagen preparada.
4. Al crear una especificación queda inactiva y sin disponibilidad independiente. Las variantes ready conservan el vínculo propio de Studio, atributos y mapping inhabilitado. curation_offers relaciona variante y tarifa de forma única. La generación no publica ni invalida las etiquetas generales. El trigger excluye los inserts privados de la reconstrucción de facetas activas. Publicar posteriormente sí la activa.
5. loadSpace recupera en lote las selecciones onDemand además de las opciones públicas. curation_purchase_ids controla el acceso comercial por ID explícito, sin vincularlo a una cuenta para admitir invitados y enlaces compartidos. Las tarifas privadas se proyectan como entradas temporales para resolvePrice. Checkout vuelve a verificar importe y destino. El snapshot conserva la especificación y la preparación pendiente. El flujo manual agrupado usa el mapping de la obra y exige validación y maestro antes de fabricar. No se llama a proveedores durante la igualación.
6. Las incompatibilidades previstas devuelven un resultado por obra. Un fallo SQL imprevisto revierte todo el lote transaccional. Permanecen las coincidencias aplicadas en memoria y las demás piezas conservan su configuración. La acción de alternativas selecciona la pieza en el editor.

![Prueba local aislada del panel React en Chrome, con estados simulados](curation-panel.png)

## Rendimiento medido en local

Tiempos p50 / p95 en ms. Variación de p50. HTTP y proveedor cuentan llamadas reales de los microbenchmarks, que ejecutan JS y PGlite directamente. SQL cuenta consultas superiores por ejecución, sin contar sentencias internas ni preparación de datos.

| Operación y obras incluida la referencia | Tiempo anterior | Tiempo nuevo | Consultas SQL | Solicitudes HTTP | Llamadas al proveedor | Variación |
|---|---:|---:|---:|---:|---:|---:|
| 1 · en memoria | 0.002 / 0.006 | 0.002 / 0.008 | 0 → 0 | 0 | 0 | — |
| 1 · mixta | 0.001 / 0.002 | 0 / 0 | 0 → 0 | 0 | 0 | — |
| 1 · faltantes | 0.001 / 0.001 | 0 / 0 | 0 → 0 | 0 | 0 | — |
| 2 · en memoria | 0.352 / 0.762 | 0.011 / 0.03 | 0 → 0 | 0 | 0 | -96.9% |
| 2 · mixta | 0.336 / 0.43 | 7.86 / 8.26 | 0 → 2 | 0 | 0 | 2239.3% |
| 2 · faltantes | 1.366 / 1.925 | 9.1 / 135.28 | 1 → 2 | 0 | 0 | 566.2% |
| 4 · en memoria | 1.046 / 1.664 | 0.027 / 0.051 | 0 → 0 | 0 | 0 | -97.4% |
| 4 · mixta | 2.109 / 2.67 | 11.84 / 12.64 | 1 → 2 | 0 | 0 | 461.4% |
| 4 · faltantes | 3.181 / 4.001 | 10.79 / 14.51 | 1 → 2 | 0 | 0 | 239.2% |
| 5 · en memoria | 1.031 / 1.547 | 0.017 / 0.064 | 0 → 0 | 0 | 0 | -98.4% |
| 5 · mixta | 2.925 / 4.198 | 15.39 / 24.32 | 1 → 2 | 0 | 0 | 426.2% |
| 5 · faltantes | 3.388 / 4.284 | 15.23 / 22.57 | 1 → 2 | 0 | 0 | 349.5% |
| 10 · en memoria | 2.526 / 3.293 | 0.015 / 0.019 | 0 → 0 | 0 | 0 | -99.4% |
| 10 · mixta | 5.47 / 6.638 | 28.19 / 40.36 | 1 → 2 | 0 | 0 | 415.4% |
| 10 · faltantes | 6.95 / 8.329 | 21.45 / 25.71 | 1 → 2 | 0 | 0 | 208.6% |
| 20 · en memoria | 5.39 / 6.368 | 0.035 / 0.05 | 0 → 0 | 0 | 0 | -99.4% |
| 20 · mixta | 8.464 / 9.775 | 26.38 / 31.05 | 1 → 2 | 0 | 0 | 211.7% |
| 20 · faltantes | 10.569 / 12.426 | 16.4 / 17.3 | 1 → 2 | 0 | 0 | 55.2% |

Son comparaciones de etapas, no de latencias completas. La base anterior resuelve 80 opciones por destino y consulta formatos sobre 8.500 especificaciones cuando faltan coincidencias. Antes se detenía con una advertencia. Para coincidencias precargadas se mide el nuevo filtro local con claves ya calculadas. En las demás filas se mide un ensayo conservador del lote SQL completo de coincidencia y compra, incluso para destinos ya resueltos localmente. El ensayo SQL utiliza 8.256 especificaciones de prueba al final del escenario de 20 faltantes, con una distribución distinta de productos. En la mezcla SQL se redondean hacia arriba los destinos con coincidencia. Una sola obra no requiere acción.

Los JSON [anterior](curation-before.json), [cliente](curation-client.json) y [SQL](curation-after.json) contienen la primera llamada de cada escenario, 20 repeticiones, RSS del proceso en bytes y tamaño de filas JSON antes de hidratación. Cold significa primer uso del escenario en la misma instancia. No se vació la caché del sistema. queued3 corresponde a la tercera operación de tres promesas simultáneas que PGlite serializa. El ensayo de cuatro mixtas genera dos variantes en las pruebas funcionales. En el benchmark mixto de cuatro hay dos destinos existentes y uno faltante.

El [plan](curation-plan.txt) muestra el tiempo de la función y el acceso a las especificaciones. Los scans secuenciales de relaciones pequeñas no justifican nuevos índices. No se observan bloques temporales en las líneas de ese plan. La función es opaca para EXPLAIN externo. Se reutilizan índices de variante, precio, especificación y la restricción única de oferta. Se redujo la validación repetida de destinos públicos usando el lector de IDs publicados y reservando la verificación de compra para el resultado. No se cachean importes del servidor fuera de su vigencia.

En la aplicación hay cero o un POST del navegador y un número acotado de lecturas de servidor por lote, incluidas políticas de envío, resolución, validación e hidratación con mockups. No se midieron red, PostgREST, SSR, coste de generar claves del catálogo, bytes de imágenes, Stripe real ni tiempos de staging o producción. No usar estos datos como objetivo de latencia de campañas.

## Reproducción en PowerShell

```powershell
node scripts/curation-baseline.mjs
node scripts/curation-baseline.mjs --client
$env:CURATION_BENCH='1'
node --test lib/productCatalog/catalog.database.test.js
Remove-Item Env:CURATION_BENCH
node --test lib/curation/marketSession.test.js lib/curation/scenePrices.test.js lib/productCatalog/commerce.test.js lib/productCatalog/commerceCheckout.test.js lib/productCatalog/gelatoGroup.test.js lib/productCatalog/physicalView.test.js lib/productCatalog/wallArtIdentity.test.js lib/productCatalog/wallPagePrices.test.js lib/productCatalog/wallPrintChoices.test.js lib/productCatalog/wallSpace.test.js lib/curation/loadSpace.test.js
```

37 pruebas de base de datos, 65 de regresión y una de reapertura con dependencias simuladas. El caso SQL de cuatro obras verifica cuatro previews distintas con margen, dos ofertas privadas, reutilización, ausencia de maestro, mercado incorrecto, incompatibilidad y revocación. El caso de checkout usa un doble de Stripe y cuatro líneas para invitado y cuenta, total de 90.000 centavos y rechazo tras expiración. Las pruebas de familias y fulfillment son de componentes separados.

## Pendientes antes de aprobar

- P0. Validar con esquema completo y rol service_role en PostgreSQL aislado, dos conexiones simultáneas, cambios concurrentes de precio y publicación, permisos, triggers de índice y límites de abuso. Comprobar matriz de tarifas, restricciones del proveedor, archivos y configuración de envío por país. Revisar el uso del formato colocado como aproximación a las proporciones.
- P0. Ejecutar de navegador a checkout de prueba en invitado y cuenta, restauración privada y pública y preparación manual de las nuevas líneas. Repetir con Canvas frontal, Framed Canvas y Acrylic. La captura muestra solo el panel React aislado. No acredita el recorrido completo.
- P1. Comparar bajo la misma carga HTTP y con cachés frías reales la página de prints, detalle, Studio, carrito, checkout y órdenes. Revisar planes internos en datos de cardinalidad representativa y límites de espera. La carga de escenas de espacios guardados sigue consultando por obra. El flujo de productos Stripe también hace lecturas por línea.
- P2. Definir revisión y caducidad operativa de registros sin uso, sin borrar referencias vendidas.

## Política permanente

Cada funcionalidad debe documentar impacto backend, consultas SQL, HTTP, caché, concurrencia, eliminación de trabajo redundante, regresiones y mediciones comparativas. Separar escenarios, indicar qué quedó sin medir y priorizar deuda preexistente sin ampliar el alcance del cambio.
