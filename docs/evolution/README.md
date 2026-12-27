# [Ficha unificada y mediciones actuales](redesign/README.md)

El informe que sigue documenta la primera iteración del PR, anterior al rediseño.

# Explorador de evolución artística

## Memento Pop I

[Escritorio antes](before.png) · [Escritorio ahora](after.png) · [Móvil antes](before-mobile.png) · [Mapa móvil](after-mobile.png) · [V03 desde el print de V09](state-mobile.png)

La tira mezclaba el orden editorial con la disponibilidad heredada de allows_prints. Una selección abría otra ficha completa. Ahora cada línea corresponde a version_parent_id devuelto por public_artwork_versions. No se deduce cronología de los SKU ni del título. La posición numérica y las flechas siguen el orden curado de publicArtworkEvolution. El SVG agrupa ramas contiguas aunque el orden de lectura salte de una rama a otra.

- Rama larga, desde el original hacia sus estados documentados previos, V03 → V08 → V07 → V01 → V02 → V05 → V04 → V06.
- V09 enlaza directamente al original. Diez nodos públicos en total. No se presume fecha de transformación a partir de la publicación.
- La ficha inferior sigue vinculada al SKU de entrada, con sus acciones, comunidad, historia y certificado. El panel contiene la selección temporal. Compartir o abrir la ficha completa usa su propio SKU y mantiene idioma y destino. El historial del navegador no se llena de selecciones.
- El mapa recibe las filas y una selección por separado. Se pueden añadir selecciones múltiples por ID sin duplicar los datos. No se escribe en curaduría.

## Lecturas y caché

La consulta de familia sigue siendo una RPC por ficha de obra. Se solapan procedencia, familia y otras lecturas independientes. Ya no se hidratan todas las variantes comerciales en el SSR de familias para decidir un enlace. Las obras individuales conservan ese camino. El detalle del print histórico usa su indicador existente. Para un print del original se comprueba la familia en paralelo con escenas.

GET /api/artwork/evolution recibe un UUID. Sin país se consulta artworks_discoverable, seguido en paralelo por artwork_images y artwork_provenance_public. Proyecciones públicas explícitas, tres lecturas por estado nuevo y ninguna al revisitarlo en el mismo explorador. El estado inicial reutiliza la ficha. La selección tardía no sustituye al estado activo. Los fallos permiten reintentar.

Con país y moneda se resuelve la familia pública del original mediante getPrintVersions y la caché de detalle de 24 h. Se usa print_collection_page con edition OPEN para exigir precio del destino. Se cruzan IDs del índice por lotes de 200, concurrencia máxima de tres, con productos primarios de la familia. Sólo se hidratan los representantes coincidentes. El precio desde proviene del mínimo del índice, que puede ser otra variante. Se valida el representante con marketVariant y se abre el configurador por SKU. No hay checkout nuevo. La presentación y el material son un ejemplo, no el inventario completo. Si sólo hay oferta histórica ajena al índice o falla la validación del representante puede faltar el CTA. El configurador conserva la validación final.

Índice 30 min, países 5 min, etiqueta existente public-print-detail para cambios de publicación, precio y visibilidad. Respuesta HTTP privada sin almacenamiento. Solicitudes simultáneas iguales comparten promesa en el proceso. La oferta del panel se renueva al cambiar el mercado o volver a montar la página. No hay suscripción a cambios de precio durante una sesión abierta. Sin tablas, migraciones, modificaciones de datos o llamadas a proveedores.

## Evidencia local

Next dev Webpack en Windows conectado a Supabase en lectura, MX. Por URL se descartó la primera respuesta y se cronometraron cinco GET secuenciales hasta completar el HTML, lang=en, percentil por rango más próximo. El p95 aquí es el máximo. Bytes de la tercera respuesta caliente sin comprimir. Medición durante la integración, antes de los últimos ajustes visuales.

| Ruta | p50 antes → después ms | p95 antes → después ms | Bytes antes → después |
|---|---:|---:|---:|
| /artwork/poptotems-09 | 2762 → 1399 | 3300 → 1724 | 108264 → 114281 |
| /artwork/ver-806432f53630f39e | 1691 → 972 | 1817 → 1044 | 92536 → 99125 |
| /prints/ver-c5218b9bc7af38f2 | 1127 → 1069 | 1197 → 1219 | 134935 → 135059 |

Chrome aislado en español, 1440×960 y 390×844, una navegación por dispositivo. DOMContentLoaded pasó de 6483 a 3937 ms y de 3839 a 3346 ms. A los 3,3 s posteriores se contaron 29 → 50 y 28 → 52 peticiones de navegador, incluidas rutas API 4 → 6 en ambos. La pantalla anterior seguía cargando al contar. Los recuentos no equivalen al total al terminar ni a consultas SQL. Hay más recursos iniciales visibles y se debe validar transferencia en build de producción. El módulo nuevo en desarrollo midió 494355 bytes, 96146 gzip con código de desarrollo y dependencias. Fuentes JS nuevas 14079 bytes, 5292 gzip. No se midió el delta neto de bundles de producción.

Cambios por clic hasta disponer de ficha textual, sin esperar decodificación de imagen, V04, V09, V03, V09 y V04. Escritorio 1114, 412, 321, 76 y 79 ms. Móvil 455, 603, 654, 106 y 161 ms. Antes requerían navegar a otra ficha, sin cronometraje de clic comparable. No hubo llamadas a Gelato o Prodigi. Una lectura caliente de ofertas para diez estados dio 1127 bytes en 793 ms. V04 devolvió 697 bytes en 252 ms. ID mal formado devolvió 400.

EXPLAIN ANALYZE BUFFERS en lectura sobre la RPC pública de familia dio 84,228 ms. La proyección de ficha por ID dio 0,480 ms y una muestra del cruce de representante con producto y obra primaria dio 0,298 ms con índices. Sin bloques temporales escritos en estas muestras. No equivalen al plan completo de PostgREST ni a la carga concurrente. Falta instrumentación para contar SQL interno antes y después por request. No se justifica un índice adicional con estas muestras.

## Pruebas y pendientes

- node --test tests/evolutionMap.test.mjs pasó 6 casos. Familias sintéticas de 2, 5, 10 y 24 nodos para geometría, orden y enlaces. Sólo la de diez se probó con datos reales en navegador.
- Chrome verificó navegación por teclado, zoom y ajuste, selección sin recarga, vuelta a estados ya abiertos, entrada directa V04, print V09 → explorador V09 → V03 → configurador V03 y ausencia del mapa en Relics of Innocence. Sin desbordamiento horizontal de página.
- ESLint limpio en módulos nuevos y resto del alcance salvo ArtworkDetailClient.tsx, con 28 errores frente a 29 previos. Pendiente limpiar tipos y hooks heredados y revisar el aviso de hidratación observado antes del cambio al entrar con lang=en.
- Antes de aprobar, comparar build aislado, tráfico concurrente, recuento SQL por traza, LCP y recursos al terminar. Revisar tema oscuro, iOS real, sesión larga, familias con más ramas y disponibilidad limitada fuera del índice comercial. No se ejecutaron compras ni cambios de propiedad.
