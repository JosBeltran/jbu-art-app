# Versiones de obra y procedencia

En el editor de una obra, **Versiones de la obra** permite estas operaciones.

| Operación | Resultado |
| --- | --- |
| Reemplazar fotografía | Edita la misma ficha con su SKU e historial. |
| Registrar versión anterior | Crea una ficha histórica con una foto propia o la foto principal ya guardada. La obra de origen sigue vigente. |
| Crear versión sucesora | Crea un borrador con una foto nueva y un SKU propio. Al publicarlo, la ficha anterior pasa a histórica y deja de venderse como original. La venta de la sucesora requiere una selección explícita y un precio público guardado. |

| Convertir en obra independiente | Separa una sucesora en borrador sin compromisos comerciales. La ficha conserva su SKU, imágenes, configuración e inventario numerado. |

Las versiones reutilizan `artworks` y un vínculo a la ficha de origen. La procedencia registra la etapa, la nota y, si se seleccionó, el ID de un evento de la obra de origen en los metadatos administrativos. Las versiones se pueden encadenar sin duplicar un certificado, comprador, orden, inventario o variante de print. Si la ficha anterior ya tenía prints, conservan su obra, identificadores y reglas de compra. Para ofrecer prints de una versión recién registrada, hay que configurarlos en esa ficha.

Las versiones históricas salen de portada, catálogo, series, la lista general de prints y el índice de buscadores. Su ficha sigue accesible desde la familia pública de la obra, con un enlace a sus prints cuando tiene variantes activas. El registro de un original vendido o certificado se puede documentar con una versión anterior. La sucesión comercial se limita a originales únicos publicados y sin venta, reserva, certificado, subasta activa u oferta con pago pendiente.

## Convertir una edición física

En la ficha de la sucesora, abre **Versiones de la obra** y confirma **Convertir en obra independiente**. La ficha queda en borrador y conserva el tamaño de edición y las unidades existentes. La nota del antiguo vínculo queda como un evento administrativo en la ficha convertida.

Para publicarla para venta, selecciona **Disponible** en el estatus del catálogo y en la disponibilidad de la ficha y guarda los cambios. En **Edición física**, revisa los requisitos y confirma **Activar ventas** cuando se cumplan. La conversión y la activación requieren acciones separadas del administrador.

## Despliegue

1. Aplicar `20261123_artwork_versions.sql` y después `20261124_artwork_version_save_compatibility.sql` en staging antes del despliegue de la aplicación. En una instalación que ya tenga la primera migración, basta con aplicar la segunda. Verificar que el rol Admin de Supabase y la ruta de subida `artwork-images/versions/` estén habilitados.
2. Crear una versión histórica y una sucesora a partir de una obra de prueba con prints. Revisar la visibilidad pública, confirmar que los prints conservan sus datos y probar en Stripe una compra desde la ficha histórica.
3. Retirar del tráfico de compra el original que vaya a sucederse antes de publicar si puede tener checkouts de Stripe ya abiertos. El flujo actual no reserva originales cuando se genera una sesión. Un checkout previo puede aceptar el pago y requerir conciliación si se completa después del retiro del original.

Aplicar también `20261204_detach_artwork_successor.sql` después de `20261203_physical_edition_experience.sql` y antes de desplegar la interfaz de conversión. La migración instala la operación para que el administrador la ejecute desde la ficha correspondiente.

Las pruebas automatizadas usan PostgreSQL embebido. La migración se prueba contra un fixture con la estructura requerida y debe verificarse también en staging.


Si el guardado devuelve una referencia, búscala en los logs del servidor bajo `[artwork versions] database error`. El registro incluye el código de base de datos sin datos de la ficha. Prueba primero con la fotografía guardada, sin nota y sin evento vinculado. Si el guardado confirma éxito y la lista falla al actualizarse, recarga la ficha para ver la versión creada.

## Organizar familias desde Inventario

En **Asignar fotos a versiones**, abre **Organizar familias · ampliar área**. La bandeja de fotos se oculta sin vaciarse. El árbol representa vínculos de una misma pieza física; las posiciones son el orden público, no las relaciones del árbol.

- **Mover a…**: trasladar solo un estado o su rama completa. En modo solo estado, sus hijos se vuelven a conectar a su padre anterior.
- Arrastrar un estado hacia otro abre la confirmación de traslado de rama; nunca guarda sin confirmación.
- **Separar…**: crea un grupo histórico pendiente de reasignar. Sus fichas y prints se ocultan públicamente hasta reconectarlo a una obra final pública; no se borra ningún registro.
- **Convertir en estado anterior…** (o **Unir esta familia…** para grupos ya históricos): el administrador elige el destino de la misma pieza; no se deduce por parecido visual. La obra final del destino se conserva. Los estatus manuales Disponible, Borrador o Vendido no bloquean la conversión: se comprueban operaciones reales del original, propietarios, reservas, reclamaciones, certificados y compromisos de subastas/ofertas. Los pedidos de prints no cuentan como venta del original. Las ediciones físicas limitadas siguen separadas, porque representan varias piezas. La ficha convertida recibe numeración histórica y queda no vendible como original. Se conserva el estatus de catálogo y se retiran solo las marcas de propiedad y reclamación sin operación vinculada, registrando los valores anteriores sin revelar tokens en la auditoría privada.
- Las etiquetas V anteriores se conservan aunque al corregir grupos puedan repetirse; la posición pública y el SKU distinguen los registros. El contador evita reutilizar esas cifras para nuevos estados.

Solo Admin puede guardar. Cada operación verifica la familia completa esperada, bloquea ciclos y registra auditoría privada. Los SKU, imágenes y prints no se trasladan a nuevos registros. No se traslada un propietario ni se modifica el historial comercial. Migraciones: `20270111_artwork_version_organization.sql` y `20270112_artwork_version_editorial_conversion.sql`. La sucesión comercial del editor de ficha conserva sus reglas independientes: esta corrección solo afecta la organización editorial de registros existentes.
