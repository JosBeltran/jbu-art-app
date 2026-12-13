# Wall Art · revisión de identidad y medidas

Base 61841783. Comparación con JBU_Auditoria_Gelato.xlsx. Lectura de producción y repetición local, sin refrescar catálogos ni crear pedidos.

## Cobertura medida

| Catálogo | Familia comercial | Resultado |
| --- | --- | --- |
| posters | poster | El stock permitido permanece filtrado por PaperType. Se distingue de la familia técnica fine_art_print. |
| fine-art | fine_art_print | De 0 a 106 aceptados por clasificación entre 116 registros. Diez siguen desactivados. |
| framed-posters | framed_poster | Identidad separada en framed_print. |
| fine-art-framed-poster | framed_fine_art | Se preservan modelo, papel, color y perfil. |
| canvas | canvas | Se mantienen dimensiones del proveedor y construcción del bastidor. |
| framed-canvas | framed_canvas | De 0 a 231 coincidencias de tamaño y orientación entre 702 configuraciones. De ellas 12 encajan con los formatos verticales revisados para V09. 33 conflictos de orientación y 438 sin coincidencia. |
| acrylic | acrylic | La variante pública de Quantum Ruins V09 está activa y el padre publicado. La proyección local reproduce el SKU comercial y MXN 4,453.92 con los datos leídos. |
| metallic | metal | Modelo y atributos de definición observados. Las matrices indican 288 fuentes por consulta, con firma final vacía. No se recuperó un UID auténtico para confirmar la causa por fila. |
| mounted-framed-posters, mounted-fine-art | mounted_framed_poster, mounted_framed_fine_art o mounted_fine_art | Se conserva el montaje con el snapshot. Se comprobó el caso montado con marco. |

La expresión singular de Fine Art dejaba pasar la palabra poster como clasificación. Metallic tampoco coincidía con metal y su persistencia terminaba en merchandise. En Framed Canvas el rectángulo de 452 × 552 mm se comparaba con un formato frontal de 400 × 500 mm. La ficha y tarjeta tenían texto fijo. El carrito omitía el SKU en su proyección. Los conteos anteriores a precio y mercado no certifican que una variante pueda fabricarse o venderse.

## Decisiones

- wallArtIdentity.js separa el nombre comercial del grupo técnico. presentations.js y wallArt.js reconocen familia y atributos, y providers.js conserva las áreas suministradas. El UID se mantiene sin reconstruirlo. El nombre comercial se guarda en commercial_family mediante el diccionario de atributos existente. Para datos anteriores commerce.server.js consulta el catálogo del candidato coincidente antes del UID. Las referencias internas siguen en servidor.
- providerNative.server.js, dynamicMatrix.js y NativeConfigurator.jsx cuentan exclusiones. Las cotizaciones se informan al cotizar y los duplicados se validan en la transacción. studioDiscovery.js, supplierCatalog.js y supplierIndex.server.js cubren el índice secundario. studioPrints.js exige un formato activo. service.js conserva el snapshot y la referencia del Artwork Print, incluido su borde.
- Se conserva el rectángulo reportado, el frontal de CanvasFormat o UnifiedCanvasFormat, el exterior de FrameSize o UnifiedFrameSize, el perfil y la construcción. roomScene.js usa el exterior medido una sola vez. No se deduce el wrapping del ancho de marco. Un área requerida desconocida o distinta impide dar por validado el archivo de un nuevo Framed Canvas. No se genera ningún archivo.
- publicPrintCatalog, publicPrintDetail y publicPrintDiscovery propagan la familia. PrintCollection, CommercialPresentations y PrintDetail localizan la etiqueta. customerPrintConfiguration, commerce, commerceCheckout y la proyección del carrito conservan las referencias y los precios. No se añade el UID privado del proveedor al cliente.

## Reconciliación y operación

Ejecutar scripts/audit-wall-art-identity.sql exclusivamente como SELECT. De 9,112 variantes únicas, 7,089 corresponden a framed_fine_art, 1,863 a poster, cuatro a framed_poster, 51 a acrylic y 99 a canvas. Seis sin catálogo requieren revisión. Estas cifras incluyen borradores y archivados. Alta confianza indica que catálogo y referencia coinciden, sin certificar precios ni disponibilidad. El CSV por variante se entrega fuera del repositorio.

La migración 20270126_wall_art_identity.sql se probó solo en PGlite. Revisar primero en staging sobre la secuencia hasta 20270125. Registra metal en la tabla de familias, amplía la resolución de mockups vigente, protege las áreas de fabricación y añade control de duplicados. No contiene una reclasificación del inventario. El mismo guardado devuelve sus IDs. Otra sesión con el mismo Artwork Print, proveedor, producto, variante y configuración revierte el lote con studio_variant_exists. Retirar las selecciones repetidas y guardar las restantes. No fusiona padres ni escribe sobre variantes publicadas. Distintos IDs de Artwork Print con especificaciones iguales requieren revisión independiente.

Tras aprobación, comparar de nuevo cada snapshot y UID contra el diagnóstico. Cualquier cambio o falta de evidencia exige revisión manual. Si se opta por materializar el dato histórico, preparar otro cambio con lista explícita de IDs, insertar solo atributos faltantes y comparar recuentos, referencias, SKU, estado, precios y elegibilidad antes de confirmar. Sin autorización no ejecutar ese paso.

Las claves de matrices afectadas de fine-art, metallic y mounted-fine-art cambian al consultarse. Una matriz vacía no permite recuperar filas descartadas. Se reutilizan definiciones y las matrices de framed-canvas con sus atributos originales. No limpiar ni reindexar en bloque. El índice persistente de Gelato sigue en queued, sin revisión activa, página 536, índice de catálogo 7, offset 4450, cinco errores, último provider_unreachable. Revisar por separado programación del worker, conectividad y checkpoint antes de autorizar una reanudación. La causa de la falta de avance no quedó confirmada.

## Verificación

Ejecutar `node --test lib/productCatalog/*.test.js lib/printDetailCache.test.js tests/catalogPrintDiscovery.test.mjs lib/guestPrintCart.test.js`. Pasaron 195 pruebas. wallArtIdentity.test.js usa muestras de tests/fixtures/wallArtObserved.json y un caso sintético de Metal para configuración, resolución, mercado, inactividad y recuperación de atributos. catalog.database.test.js cubre las ocho familias en PGlite con medidas A2 simuladas, idempotencia, rollback y referencias. roomScene.test.js valida las medidas exteriores. ESLint sin errores en los archivos JavaScript y JSX modificados. Compilación local con credenciales ficticias, sin acceso de la aplicación a la base real.

Antes de aprobar, verificar una página real de metallic con acceso autorizado a Gelato, incluyendo ProductStatus, ProductModel, propiedades, grano y acabado. Validar en staging el detalle y el carrito en ES y EN con la misma variante de V09, el rechazo de mercados no habilitados y la resolución de un maestro con área y wrapping documentados. No se probó compra real ni se cambiaron mockups, imágenes, maestros o renderizado de materiales.
