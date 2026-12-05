# Cuenta personal y espacio de artista

La cuenta personal reúne perfil/XP, colección, ofertas, curadurías, compras, subastas, aportaciones, favoritos y comentarios. Compras y favoritos abren los paneles existentes de CollectionView; no se reescribieron los tres primeros paneles. Certificados y reclamaciones y Compartir mi espacio siguen donde estaban, pendientes de evaluación posterior.

El engrane lleva al Admin verificado a /admin y al artista aprobado a /studio. El artista conserva su cuenta de collector. El Admin dispone de acceso a Artistas y solicitudes.

## Esta etapa
- /studio/artworks: tabla de obras propias, alta con imagen y tipo Pintura/Fotografía, edición de identidad/precio/descripción; alta siempre DRAFT. No asigna compradores ni modifica estado de venta/certificado.
- Preparación de tamaños normalizados: reutiliza artwork_prints, crea solo tamaños desactivados/no disponibles y conserva los activos existentes.
- /studio/products: productos propios y edición editorial de borradores no legacy.
- /studio/product-studio: reutiliza UnifiedStudio y permite discovery/preparación/guardado de borradores propios. Endpoint separado con operaciones permitidas explícitas, propiedad comprobada en cada obra/sesión/candidato/print y guardado atómico con autoría.
- /studio/payments: estado informativo de renta y conexión; NO conecta Stripe ni cobra renta.

## Pendiente
- Publicación autónoma del artista y gestión completa de variantes/precios/ediciones, alineada con Stripe Connect y producción. Las aprobaciones y publicación globales del Admin permanecen protegidas.
- Renta automática, onboarding Stripe Connect y reparto de ventas; no se activaron cargos.
- Reutilizar AdminDataGrid completo en inventario del artista (vistas personalizadas/selección masiva), sin permitir los cambios de estado de venta del Admin.
- Revisión futura de certificados/reclamaciones y Compartir mi espacio.

## Validación
54 pruebas pasan: roles separados, ausencia de permisos por correo/metadatos, rechazo de sesiones/obras/productos/prints ajenos, allowlist de catalogo, tamaños desactivados y preservación de activos, autoría atómica y navegación a paneles existentes. Compilación Next Webpack y tipos aprobados con claves ficticias locales para los servicios de pagos no disponibles.
Menús escritorio/móvil comprobados en fixture aislado de los componentes reales; endpoints reales rechazan sin sesión con 401. No fue posible probar alta→guardado→recarga con sesión auténtica: Lovable no puede emitir una sesión para este Supabase externo. No se pidieron credenciales.
