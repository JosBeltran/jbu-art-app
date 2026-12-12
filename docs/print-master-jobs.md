# Generación de maestros en segundo plano

## Activación en Railway

1. En la base del ambiente de prueba aplicar primero `supabase/migrations/20270125_artwork_print_master_jobs.sql`. Añade una cola privada y dos funciones para el servidor. No cambia los archivos, aprobaciones ni revisiones existentes.
2. Desplegar la aplicación web. Por defecto Next.js inicia el trabajo después de enviar la respuesta de guardado. Este modo comparte CPU, memoria y límites de ejecución con la web. Para producción se recomienda el proceso separado del siguiente paso.
3. Crear un servicio sin dominio en el mismo entorno de Railway, con la misma rama y raíz. Usar Node 22 o posterior, instalar las dependencias de producción con Sharp y ejecutar `npm run worker:masters`. Configurar una réplica sin suspensión automática, reinicio al fallar y sin el health check HTTP de la web. Referenciar las mismas variables NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_SITE_URL y, si se usa, PRINT_MASTER_PROJECT_LIMIT_BYTES. No exponer la clave de servicio al navegador. Usar bases independientes para pruebas y producción.
4. Verificar en los logs que aparece Worker ready y que no hay errores de acceso a la cola. Solo entonces establecer `PRINT_MASTER_EXTERNAL_WORKER=true` en la web y volver a desplegarla. Sin ese proceso la cola no se consume en este modo.
5. Probar en una presentación sin maestro. Generar la vista previa, confirmar y guardar. Cambiar de obra y volver. Verificar que aparece un único archivo descargable y que la aprobación sigue siendo independiente. Verificar también el caso de dos pestañas y una interrupción. No enviar pedidos a proveedores.

## Operación

- La inspección de la vista previa y las cargas manuales siguen en su flujo original. El guardado desde la imagen principal pasa a la cola. El navegador consulta cada cinco segundos solo mientras espera. Los estados corresponden a datos del servidor y no estiman porcentajes.
- Se conserva una fila por Artwork Print. El proceso vuelve a verificar la revisión y la clave de la previsualización antes de renderizar. El archivo vinculado tiene prioridad sobre cualquier estado transitorio. Cada intento utiliza su propio identificador para que una ejecución anterior no sobrescriba la siguiente.
- Una reserva de generación de cinco minutos se renueva cada minuto mientras el proceso sigue vivo, con un límite de diez minutos. Los trabajos interrumpidos se pueden reintentar después de vencer la reserva. Una espera en cola de treinta minutos se considera interrumpida. Revisar el servicio y confirmar nuevamente para reintentar. El proceso dedicado sale con error si una tarea se bloquea durante once minutos.
- En modo integrado un reinicio puede dejar una solicitud en cola hasta que venza. Un proceso dedicado recoge las solicitudes pendientes al arrancar. Para volver al modo integrado, vaciar primero la cola, retirar PRINT_MASTER_EXTERNAL_WORKER y reiniciar la web. No borrar las tablas durante la reversión.
- Los fallos se registran con código e identificador de intento en los logs del servidor. Si el contenedor se detiene abruptamente, consultar también los eventos de Railway. La interrupción por sí sola no identifica su causa.

Consulta de diagnóstico sin datos privados de los archivos

```sql
select print_id, attempt, state, queued_at, started_at, expires_at, finished_at, error_code
from public.print_master_jobs
order by queued_at desc limit 30;
```
