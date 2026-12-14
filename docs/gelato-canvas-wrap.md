# Canvas de Gelato sin marco

Aplicar 20270202_gelato_canvas_files.sql después de 20270201 y actualizar el worker print-master y el sitio juntos. La cola privada depende del proceso scripts/print-master-worker.mjs incluso si la web prepara maestros. Sin worker las solicitudes quedan en cola. Para revertir, detener los envíos de Canvas y restaurar ambas versiones anteriores conservando la tabla y los archivos.

En Producción y envío validar cada maestro y pulsar Preparar archivos Canvas. Consultar Actualizar preparación. El worker procesa una pieza por vez, recupera reservas caducadas tras 12 minutos y escribe un JPEG privado en print-masters/canvas-wrap. Reintentar el botón para errores. El proceso conserva la geometría de la cara a resolución original, recodifica a sRGB y agrega blanco exterior. No altera la revisión del maestro. Solo Crear o Actualizar borrador envía el derivado mediante URL temporal. No cambia borradores previos automáticamente.

Los ejemplos de [Gelato](https://support.gelato.com/en/articles/8996347-how-do-i-upload-my-design-for-a-canvas) indican 49 mm por lado para slim de 2 cm y 55 para thick de 4 cm incluyendo sangrado. Usamos esta regla por perfil de UID métrico. Confirmar las medidas de cada plantilla en Gelato antes de fabricar, especialmente tamaños duales mm/pulgadas. Los perfiles desconocidos bloquean el grupo.

Para especificar el tamaño total orientado de la plantilla centrada, configurar GELATO_CANVAS_TEMPLATES en el servicio web como objeto JSON indexado por UID exacto. Cada valor lleva widthMm y heightMm numéricos en milímetros, incluido el sangrado. Tiene prioridad sobre el perfil. Ejemplo para la plantilla slim de referencia 200 × 300 mm sustituyendo la clave por el UID correspondiente.

    {"UID_EXACTO":{"widthMm":298,"heightMm":398}}

Falta confirmar la plantilla para canvas_product_cf_400x500-mm_cm_canvas_cfrm_wood-fsc-3-cm_cl_4-0_ver. No usar el ejemplo para esta variante. Al cambiar la plantilla o la revisión se solicita otro archivo. Revisar en Mostrar detalles de impresión la posición de las cuatro aristas frontales antes de autorizar fabricación. Framed Canvas queda para revisión independiente.
