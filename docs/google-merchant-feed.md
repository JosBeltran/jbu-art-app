# Google Merchant Center · auditoría y migración

27 de diciembre de 2026. Implementación local. No se modificaron fuentes, campañas, productos, políticas, precios, inventario ni datos de producción.

## Diagnóstico

El [XML público](https://www.josuebeltranuresti.com/google-merchant.xml) descargado durante la revisión tenía 6.704 artículos, los 6.704 con MXN y ninguno con g:shipping. Los prints fijaban MX, MXN, es y variante. El original enlazaba sólo por SKU, quedando expuesto a preferencias de la visita. La fuente anterior no tenía precios separados por destino. No es posible deducir del XML qué países adicionales eligió Google o el administrador de la cuenta.

El checkout admite precios de variante de libros activos MXN y USD, valida el ID y vuelve a comprobar el importe. Las obras físicas mantienen precio de origen MXN. No se publican originales en USD mediante una conversión independiente. El checkout de ediciones consulta existencias por unidad. La versión anterior no proyectaba physical_edition_type, omitía la comprobación de ventas habilitadas y no comprobaba la política de transporte.

Se confirmaron 32 destinos globales de envío, incluidos MX, US y CA, sin KR. La única política activa observada fue envío incluido. La consulta a libros storefront devolvió 7.609 variantes con libro y entrada activos en MX/MXN y 2.790 en US/USD. Estas cifras preceden a la selección pública, vigencia, restricciones e inventario. No hubo libro canadiense activo. Una consulta completa adicional a public_fine_art_variant_ids superó el tiempo de espera. No forma parte de la generación. Se usa el índice de publicación ya existente y la validación de especificación del checkout.

Las alertas de moneda y envío son compatibles con una fuente MXN asignada a países adicionales o un servicio de cuenta en otra moneda. Sólo una inspección de la cuenta confirmaría esas asignaciones. El aviso coreano corresponde al destino KR. [Google requiere registro y precios en won para anuncios en Corea](https://support.google.com/merchants/answer/12565963?hl=en). Omitir KR del XML no desactiva los destinos elegidos en la cuenta.

## Fuentes previstas tras desplegar

| URL | Destino | Idioma | Moneda | Estado local |
|---|---|---|---|---|
| https://www.josuebeltranuresti.com/google-merchant.xml | MX | es | MXN | Alias compatible, conservar la fuente |
| https://www.josuebeltranuresti.com/api/feeds/google/mx.xml | MX | es | MXN | 6.765 ofertas |
| https://www.josuebeltranuresti.com/api/feeds/google/us.xml | US | en | USD | 2.532 ofertas |
| https://www.josuebeltranuresti.com/api/feeds/google/ca.xml | CA | en | sin ofertas | HTTP 422, no registrar |

La lista de destinos de Merchant es explícita en lib/merchantMarkets.js. CA usa el criterio internacional USD de JBU únicamente para evaluar candidatos. No se inventó CAD. Habilitar CA requiere precios canadienses, envío efectivo y verificar moneda admitida o conversión de Merchant. Otros códigos devuelven 404. Se devuelve 503 sin caché si la lectura es parcial o falta la tasa que habilita el cobro en USD. Una evaluación sin ofertas devuelve 422 y el resumen, nunca un XML vacío con éxito.

## Evidencia XML y migración de IDs

[Muestra real anterior](google-merchant-before.sample.xml) · [México corregido](google-merchant-mx.sample.xml) · [Estados Unidos](google-merchant-us.sample.xml) · [Altas y exclusiones por ID](google-merchant-id-diff.csv).

Fragmento anterior de First Current — Natural Wood Edition

~~~xml
<g:id>ver-6625aefc2acdd63c</g:id>
<g:link>https://www.josuebeltranuresti.com/artwork/ver-6625aefc2acdd63c</g:link>
<g:price>3800.00 MXN</g:price>
~~~

Fragmento corregido

~~~xml
<g:id>ver-6625aefc2acdd63c</g:id>
<g:link>https://www.josuebeltranuresti.com/artwork/ver-6625aefc2acdd63c?country=MX&amp;lang=es&amp;merchant=1&amp;currency=MXN</g:link>
<g:price>3800.00 MXN</g:price>
<g:shipping>
  <g:country>MX</g:country>
  <g:service>Envío incluido</g:service>
  <g:price>0.00 MXN</g:price>
</g:shipping>
~~~

Se conservaron 6.657 IDs de la descarga pública. Salieron 46 variantes de especificación inactiva y epoxi-11, cuya edición tiene ventas pausadas aunque conserva existencias. Las 108 altas ya estaban en la ejecución local del generador anterior, que produjo 6.812 artículos frente a los 6.704 públicos. Esta diferencia entre instantáneas no se atribuye a una causa concreta.

Se mantienen SKU y print-UUID, marca JBU, identificador inexistente para obra propia sin identificadores comerciales, agrupación sólo por atributos distinguibles y tipo de producto. Sin GTIN, MPN, categoría de Google ni precios promocionales inventados. Si una obra de otro autor dispone de identificadores comerciales propios deben revisarse marca y exención antes de incluirla. Se omiten vídeos y enlaces firmados, se deduplican las imágenes adicionales y se limitan a diez. El generador no hace una petición HTTP por recurso.

## Arquitectura y controles

- app/google-merchant.xml/route.js y app/api/feeds/google/[file]/route.js usan merchantResponse. lib/googleMerchant.data.js pagina la vista pública, aplica la proyección explícita de obras y verifica subastas, reservas, ofertas e inventario con lecturas agrupadas.
- lib/publicPrintCatalog.server.js reutiliza public_listed_fine_art_variant_ids y hydrateFineArtVariants. Sólo el feed pide verificación de compra y precios en lotes de 100 con tres concurrentes. No publica ofertas privadas de curaduría. Para estados históricos se sigue la cadena de padres visibles en memoria. Sin consultas por familia ni llamadas a Gelato o Prodigi.
- lib/merchantMarkets.js combina marketVariant con resolveCartShipping, igual que checkout. Para una unidad se elige la opción válida de menor costo. Cero sólo para INCLUDED. Tarifa fija positiva usa chargeFor y la misma tasa de checkout. Se excluyen recogida, transporte a cargo del comprador, entrega local, opciones sólo por código postal y cotización manual si no hay alternativa nacional.
- lib/googleMerchant.js serializa RSS y rechaza moneda de promoción o envío inconsistente. La ficha con merchant=1 recibe país, idioma y moneda explícitos. La de print también incluye la variante. El precio se vuelve a resolver en servidor, nunca se toma de la URL. La preferencia explícita del visitante puede terminar ese contexto. Los enlaces normales conservan el flujo habitual.
- /admin/merchant y /api/admin/merchant/prints?country=MX usan la misma evaluación. La API requiere sesión de administrador y admite MX, US o CA. El diagnóstico público se limita a conteos en X-Merchant-Summary. Los registros descartados tienen una causa primaria por fila.

## Validación

| Mercado | Evaluados | Incluidos | Excluidos |
|---|---:|---:|---:|
| MX | 9.804 | 6.765 | 3.039 |
| US | 9.804 | 2.532 | 7.272 |
| CA | 9.804 | 0 | 9.804 |

En MX se excluyeron 2.348 variantes por destino, 274 sin cadena pública válida, 48 con especificación inactiva, 81 sin imagen, 201 estados históricos como originales, 86 obras no disponibles y una edición pausada. En US los nueve originales disponibles no tenían precio propio en USD. Las restricciones de destino se comprueban antes de buscar precio. Una variante fuera de mercado no se contabiliza dos veces.

| Ficha | Precio confirmado | Comprobación |
|---|---:|---|
| First Current — Natural Wood Edition | 3.800 MXN | 20 unidades disponibles |
| Chromatic District Nº 01 | 4.322 MXN | SKU archaeologyoftheliving-21223 |
| Watermelon Set One, Sandias Set Uno en es | 3.500 MXN | 50 unidades disponibles |
| DECO TROPICAL | 344 MXN | SKU deco2-121 |
| Ruinas Cuánticas V08 | 2.941,15 MXN | Chrome MX |
| Artifact I — Signal Bear V09 | 106,29 USD | Chrome US |

Seis páginas locales respondieron 200 y coincidieron en ID, precio y moneda del Product/Offer con el feed. Las seis imágenes públicas respondieron 200 con tipo de imagen. Chrome mostró los dos prints con idioma y moneda correctos pese a cookies de otro mercado. Se analizaron ambos XML completos, sin IDs duplicados, discrepancias monetarias ni enlaces sin país o variante requeridos. No se rastreó cada URL, no se completaron pagos ni se verificó la aprobación en Google.

Ejecutar node --test lib/googleMerchant.test.js tests/merchant-prices.test.mjs tests/merchant-markets.test.mjs. Pasaron 27 pruebas, incluidas las cinco familias, destinos exclusivos, precios por país, inventario, tarifa fija y restricciones especiales.

## Rendimiento

Next dev con Webpack y lecturas remotas. El generador anterior local tardó 34,48 s en la primera petición, 8.896.614 bytes. La primera ejecución con lotes nuevos de 100 y comprobación de compra tardó 29,32 s en MX, con índices compartidos ya utilizados. No son arranques idénticos. Los 9.507 candidatos requieren 96 lotes frente a 119 de 80, además del índice, metadatos e imágenes de respaldo. No se midió el total de sentencias internas de PostgreSQL.

| Mercado | p50 caliente | p95 caliente | Bytes XML |
|---|---:|---:|---:|
| MX | 1.891 ms | 2.491 ms | 10.068.418 |
| US | 1.794 ms | 2.250 ms | 3.720.144 |

Cinco GET por mercado, p95 igual al máximo de la muestra. Las peticiones simultáneas comparten la lectura en proceso. CDN configurada a 300 s, sin caché de errores. La caché de catálogo conserva sus etiquetas public-print-detail y commercial-variant-ID y revalidación de 24 h. La vigencia se comprueba al generar. Revisar invalidación tras cambios de precios, país, publicación y especificaciones. Comprobar tiempo máximo, tamaño de respuesta y caché en el alojamiento antes de apuntar Google a una ruta nueva.

## Migración propuesta

1. Exportar fuentes, países, idioma, etiquetas, reglas de envío y diagnóstico actual. Verificar el idioma y la etiqueta de la fuente histórica. Mantener ambos para preservar la identidad en Merchant. Si el idioma actual no es español, resolver esa diferencia antes del cambio. No borrar la fuente.
2. En Configuración → Fuentes de datos, revisar [países de destino](https://support.google.com/merchants/answer/14989390?hl=es) y limitar la fuente histórica a México. Revisar también campañas, exposición automática y envíos de cuenta. Retirar Corea si aparece como destino no autorizado. No ingresar un número de registro ficticio.
3. Verificar [envío de cuenta](https://support.google.com/merchants/answer/12577710?hl=es) en MXN para MX y USD para US. Revisar tiempos reales. La tarifa por producto puede sustituir la de cuenta. Evitar reglas generales gratuitas para obras de transporte especial.
4. Tras aprobación y despliegue, comprobar los XML públicos, imágenes y ofertas en las páginas. Mantener la URL antigua para MX o cambiar la misma fuente a mx.xml, sin registrar ambas. Solicitar actualización y revisar las exclusiones antes de ampliar campañas.
5. Crear una fuente de URL programada independiente para US, idioma inglés, etiqueta US y destino sólo Estados Unidos. Los 184 IDs compartidos entre MX y US conservan su valor. Verificar [etiquetas](https://support.google.com/merchants/answer/14994087?hl=es), [monedas admitidas](https://support.google.com/merchants/answer/160637?hl=es) y segmentación de campañas. No registrar CA mientras responda 422.
6. Revisar la siguiente evaluación de Google y comparar errores por país. Ante anomalías, detener la nueva fuente US y revertir la versión del generador conservando la configuración exportada. No borrar productos ni regenerar IDs.
