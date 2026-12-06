# Aceptación del panel comercial V2

La venta se puede gestionar desde WhatsApp. El panel usa la misma sesión privada que abre el enlace «Mi historial». La rama de Benja integra la interfaz mediante HTTP. La persistencia, los permisos y el cálculo corresponden al servicio comercial.

## Qué se puede revisar en esta rama

| Entrada | Recorrido |
|---|---|
| `/panel` | Con la configuración habitual abre el historial de WhatsApp. En modo comercial lleva al resumen de ventas y pagos. |
| `/panel/comercial` | Saldo conocido, ventas con saldo incierto, pendientes y recordatorios. En móvil se elige la sección con un selector. El escritorio ofrece siete secciones y tablas. Los filtros de producto, comprador y fechas van al servidor. El filtro de estado se aplica a la página visible. |
| `/panel/comercial/[id]` | Borrador, ofertas, versiones del acuerdo, entregas, liquidaciones, diferencias, pagos y respaldos. El agricultor puede registrar un pago informado, comparar ofertas o probar un supuesto sin guardarlo. |
| `/panel/historial` | Archivo de solo lectura, con paginación y comprobantes anteriores. |
| `/simulador` | Conversación ficticia, ejemplos opcionales y lectura en voz alta del navegador. Ante un límite de mensajes conserva el texto. Cancelar la espera no revierte un turno que ya recibió el servidor. |

El [fixture de cebolla y trigo](../../data/casos/panel_v2_dos_tratos.json) incluye dos casos, cuatro ofertas, un pago parcial documentado de $1.500.000, un descuento por aclarar, un ajuste favorable y condiciones pendientes del trigo. Ninguna ruta de uso real carga este archivo.

## Resultados locales

| Verificación | Resultado observado |
|---|---|
| `npm test` | 41 pruebas aprobadas, incluido el motor del caso dorado. |
| `npm run test:conversacion` | 97 pruebas aprobadas con los dobles del repositorio. |
| `node --experimental-strip-types --test tests/producto/cliente-comercial.test.mjs` | 11 pruebas aprobadas. Cubren la forma de los comandos y respuestas, la ausencia de identidad en la petición, la cancelación y los errores 401, 409 y 503. |
| `node --test tests/panel/sesion.test.mjs components/panel/recorrido.test.mjs` | 3 pruebas aprobadas para sesión, acceso personal, demo y comprobantes V1 con servicios de ensayo. |
| `npx tsc --noEmit` y `npm run build` | Ambos terminaron correctamente. |
| Edge con Playwright, `tests/producto/navegador.mjs` | Pasó contra el build local a 360 y 1280 px con HTTP interceptado. La página entra en ambos anchos. El selector móvil y la navegación por teclado del escritorio permiten abrir un borrador. |
| Cambios de venta en navegador | La oferta mantuvo su precio decimal y un rechazo desconocido. El escenario de rechazo solo envió un análisis. Un 409 conservó las notas y permitió revisar antes de guardar. Una respuesta perdida al registrar un pago produjo un reintento con exactamente el mismo comando e idempotencia. |
| Confirmación, papeles y sesión en navegador | Archivar requirió el resumen y un segundo clic que envió el token. Una descarga con 503 mostró un aviso en la venta y la siguiente descargó el CSV de ensayo de la versión solicitada. También se probaron una lista vacía, crear un borrador, el servicio caído y la sesión vencida. |
| Modo y disponibilidad | En el build local sin endpoint comercial, el panel mostró indisponibilidad. La demo bloqueó la ruta comercial. En el simulador se comprobaron el 429, la conservación del texto y la cancelación con transporte de ensayo. |

Para repetir el recorrido desde `web/`, compilar y arrancar en un entorno local de ensayo con `PANEL_MODO=comercial` y `npm run start -- --hostname 127.0.0.1 --port 43876`. Ejecutar `node --test tests/producto/navegador.mjs` en otra terminal. Si el runtime proporciona Playwright fuera del proyecto, indicar su directorio en `PLAYWRIGHT_MODULO` y su ejecutable de navegador en `PLAYWRIGHT_NAVEGADOR`. El test acepta un puerto local alternativo en `PANEL_URL_PRUEBA`. Los datos y respuestas de este recorrido son ficticios.

## Integración con el equipo

1. La base acordada es `c71262e468e564a23a2dc3985834b320a969e9f4`. El contrato tiene el mismo objeto Git que el de Daniel, `f313ecf6e1cb3d67cdf492a11b7088327f5e6bb2`.
2. Maxi conecta `crearServicioComercial(motorComercial)` al POST privado y a las descargas. Aref conecta el agente al mismo servicio y titular. El servidor debe devolver el caso creado, listas con cursor opcional y el resumen exacto del cambio al preparar una confirmación.
3. `PANEL_MODO` ya existe. Su valor habitual `real` conserva V1 y `demo` mantiene separado el simulador. `comercial` habilita la entrada V2 en todo el entorno. Probarlo primero en staging con las cuatro ramas integradas. Esta selección global requiere que el backend y el canal resuelvan la migración por titular antes de activar una población mixta.
4. Ante una caída del servicio comercial, mantener su entrada y usar «Historial anterior de WhatsApp» para consultar el archivo. Las escrituras, reintentos y confirmaciones siguen pasando por el servicio comercial. La persistencia y el procedimiento de reversión de titulares migrados deben probarse en staging.
5. Las descargas solicitan el original al GET privado de Maxi, con sesión, caso y versión o ID de evidencia. El panel solo ofrece adjuntar archivos a través del chat. Los pagos nuevos del panel se registran como informados. Promover un pago existente a confirmado necesita una operación idempotente respaldada por el servicio.

## Ensayo de aceptación pendiente

| Persona y tarea | Qué registrar |
|---|---|
| Agricultor mayor, sin tutorial. Dictar una venta, preguntar cuánto le deben, corregir un dato y pedir el comprobante por WhatsApp. | Objetivo de cuatro intervenciones iniciadas por el agricultor. Anotar los turnos adicionales de aclaración o confirmación, la cifra que entendió y si necesitó ayuda. La prueba con una persona está pendiente. |
| Agricultor en móvil. Abrir «Mi historial», identificar una venta con saldo incierto y consultar el respaldo. | Contar toques desde el enlace y comprobar lectura ampliada, lector de pantalla, foco y ausencia de cortes. Distinguir «saldo conocido» y «falta confirmar» sin ayuda. |
| Agricultor en escritorio. Abrir el borrador de trigo, editar una nota y preguntar por ella en el chat. | El recorrido con conflicto requirió cinco acciones desde la lista, además de escribir la nota: abrir, editar, guardar, revisar la versión nueva y volver a guardar. En staging anotar revisión y tiempo hasta que el bot lea el cambio. |
| Agricultor que registra un pago. Interrumpir la conexión tras el envío, volver al panel y revisar el saldo por voz. | Se verificó que el navegador repite el mismo ID. En staging comprobar un único pago persistido, su certeza y la respuesta del bot. |
| Dos titulares de ensayo. Abrir el comprobante propio, cerrar sesión y probar el enlace vencido. | Verificar en staging que el segundo titular y una sesión revocada carecen de acceso al caso, PDF, CSV y evidencia del primero. Registrar el resultado con los dos titulares y las dos sesiones. |

**P0 pendiente de integración.** Validar la sesión de 24 horas con la API V2, la migración y aislamiento por titular, la persistencia e idempotencia efectivas, los tokens de un solo uso y el recorrido completo panel ↔ WhatsApp.

**P1 pendiente.** Verificar las descargas de originales reales en staging, la incorporación de la respuesta del comprador por WhatsApp, el análisis con el motor integrado y la disponibilidad de referencias de mercado con calidad, IVA y fecha. El ensayo de comprensión con una persona mayor también queda pendiente.

**P2.** Quedan para después los gráficos históricos y la exportación consolidada por comprador o temporada.
