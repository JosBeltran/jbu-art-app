# Pie público de JBU

Capturas de Chrome local con el indicador de desarrollo de Next oculto y cookies opcionales rechazadas. Escritorio a 1440 × 960, recortado al elemento footer. Móvil a 390 × 844, con navegación fija visible.

[Inicio](0.png) · [Prints](1.png) · [Detalle de print](2.png) · [Original oscuro](3.png) · [Inicio móvil](mobile-contact.png) · [Prints móvil](mobile-production.png)

## Navegación y fuentes

- Accesos rápidos a /catalog, /prints, /#series y /curation. Para MX se añaden los filtros presentation=framed, canvas y acrylic del catálogo. Es una selección editorial estática por destino, sin garantía de stock en tiempo real. Actualizar la lista al cambiar la cobertura. Para otros destinos se conserva el catálogo general hasta verificar formatos.
- Explorar incorpora /catalog?sort=RECENT. Las colecciones se presentan como series de la portada. El explorador de evolución y las versiones se abren desde obras concretas.
- Coleccionistas enlaza /como-funciona, /info/tracking, /info/soporte, /terms, /como-funciona#cuenta y /claim. La navegación de cuenta mantiene acceso, perfil, salida y Admin condicionado al rol.
- Sobre JBU dirige a /about, /production, /collectors-gallery y /contact#projects. El proceso y preguntas frecuentes de impresión viven en /production. La página de soporte conserva sus condiciones por producto.
- Contacto reutiliza el correo josue.beltran.u@gmail.com y WhatsApp +52 81 2351 8298 de soporte, ahora en lib/studio.js. Monterrey, México es la ubicación general del artista. /contact usa asuntos de correo por tema y enlaza seguimiento.
- Franja legal con /terms, /privacy, /cookies, preferencias y controles existentes de mercado, moneda e idioma. El primer uso del selector monta su diálogo y prepara países. Se comprobó la apertura con Enter.
- Sin perfil social oficial verificable en el HTML de About, se omiten iconos y sameAs. No se usa el logo de Gelato ni se afirma certificación. Pendientes de contenido o infraestructura propia quedan accesibilidad, filosofía, proceso creativo, índice de evolución y suscripción con consentimiento comercial.
- Se probaron las 15 rutas base con GET anónimo sin redirección, todas devolvieron 200. /contact y /production figuran en sitemap, están fuera de las exclusiones de robots y son públicas en proxy. No se enviaron mensajes ni se reclamaron obras.

## Validación y coste

El shell React ya hidratado genera el footer en el HTML inicial y lo actualiza con idioma y destino. Se comprobó un solo footer con texto y enlaces sin ejecutar JavaScript. /contact expone Person, Organization y ContactPoint vinculados. Ejecutar con Next local y FOOTER_TEST_URL apuntando a su origen mediante node --test tests/global-footer.test.mjs.

Sin migración, llamadas de proveedor, lecturas nuevas ni trabajos concurrentes. Se elimina la consulta de rol de Home. El servidor proyecta el nombre del proveedor solo si todos los mapeos identifican Gelato. Se mantienen las claves y etiquetas de caché del detalle. Entradas anteriores pueden omitir el enlace hasta su renovación. La información institucional cambia con la compilación. No hay invalidación global.

Next dev Webpack sobre loopback, GET completo en ms, una petición de calentamiento y cinco medidas por ruta, percentiles por rango más próximo. HTML en bytes antes de compresión. Las colas con cinco observaciones son máximos, sensibles al estado de caché y red.

|Ruta|p50 antes → después|p95 antes → después|HTML antes → después|
|---|---:|---:|---:|
|Inicio|960 → 913|1295 → 4143|208832 → 204553|
|Prints MX|466 → 711|871 → 807|115387 → 121546|
|Detalle print US|218 → 252|359 → 269|625689 → 634977|
|Original|1136 → 1051|3882 → 1093|98587 → 104747|
|Catálogo|1257 → 1187|1270 → 1331|401373 → 407538|

Para aislar la variación, se alternó la presencia del footer en la misma versión local mediante un parámetro temporal, retirado antes del commit. Dos solicitudes de calentamiento, luego secuencia ABBA, con comprobación del HTML de cada respuesta. Prints MX con 20 muestras por grupo dio p50 441 → 435 y p95 904 → 671 ms. En el detalle US con 20 muestras dio 183 → 185 y 292 → 681. La repetición con 50 por grupo dio 180 → 178 y 586 → 284. El pico de inicio tampoco fue estable, en una segunda tanda el máximo fue 803 ms. No se infiere mejora de producción con estos resultados.

Chrome local, solicitudes observadas antes → después e invocaciones /api entre paréntesis. Inicio 40 → 42 (6 → 6), prints 34 → 42 (4 → 4), detalle 32 → 34 (4 → 4), original 57 → 64 (4 → 6). Ventanas de 3.5 y 5.5 segundos tras DOMContentLoaded respectivamente, con cookies de mercado en la segunda ronda y recursos externos de analítica y proveedores bloqueados. No son conteos controlados. El footer usa enlaces HTML sin precarga y no inicia solicitudes. JS de desarrollo decodificado en prints 52918267 → 52969734 bytes y detalle 92728959 → 92780825. Incluye herramientas de desarrollo.

Pendientes de medición en preview con build de producción quedan el peso comprimido, el recuento de SQL por petición, las llamadas repetidas a shipping y exchange-rate observadas en desarrollo y los percentiles con tráfico concurrente. Prioridad alta para confirmar los p95 y las solicitudes con idéntico mercado antes de campañas. No hay instrumentación SQL en esta prueba.
