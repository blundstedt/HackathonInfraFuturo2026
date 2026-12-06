# WhatsApp, Mi historial y carpeta de temporada

Implementa la experiencia del agricultor en Acordao 2.2. Lee en orden `AGENTS.md`, `PLAN_DE_TRABAJO.md`, `docs/PROPUESTA.md` y `web/lib/tipos.ts`; consulta `web/AGENTS.md` antes de usar Next.js. Ejecuta `git fetch origin` y crea `aref/experiencia-temporada-2-2` desde `origin/integracion/acordao-2-2` en un worktree propio.

Trabaja exclusivamente en `web/lib/canal/agente-v2*`, `web/lib/ia/agente.ts`, `web/components/panel/`, `web/app/panel/`, `web/app/api/comercial/documento/` y las pruebas frontend y conversacionales citadas abajo. Ubica los helpers nuevos dentro de esas rutas. Coordina cambios de contrato con integración; Vonage, outbox, base de datos, motor y migraciones pertenecen a otros frentes.

1. **Entrega primero la carpeta comercial de temporada.** Desde WhatsApp permite pedir «mi carpeta de temporada», escuchar su resumen y obtener el acceso habitual a **Mi historial**. Conserva el enlace de un uso y la sesión de 24 horas. En el panel simple y el ERP comparte filtros de fechas comerciales, producto y comprador. Reutiliza el servicio comercial, `documento/descarga.ts` y `formatos.ts` para descargar un PDF legible y un CSV compatible con Excel. Incluye ventas, pagos informados y documentados, compradores, respaldos, costos conocidos y diferencias. Recorre todas las páginas; muestra los límites o faltantes. Protege contra fórmulas en CSV. Autoriza cada descarga y original con la sesión del titular, también tras cambiar filtros. Excluye enlaces privados reutilizables de los archivos.

2. **Integra los contratos probados.** Usa los puertos publicados del 02 para planes, temporada y confirmación bilateral. El 01 entrega `calcularPlanificacion` y `simularDistribucion` en `web/lib/motor/planificacion.ts`, y `consultarHistoricoOdepa` en `web/lib/fuentes/historico.ts`; muestra fecha y procedencia. Presenta supuestos, unidades y resultados del motor; deja las simulaciones sin efecto sobre acuerdos hasta la confirmación explícita. Conecta los recorridos del 02 en `/confirmar-trato/` y `/api/comercial/confirmacion-bilateral/` con versión, vencimiento y propuesta de corrección. El comprador solo accede al acuerdo compartido. Activa cada acción cuando exista su servicio probado. Si falta una dependencia, sigue con la carpeta y registra el bloqueo.

3. **Verifica los recorridos.** En `web/tests/conversacion/agente-v2.test.mjs` reproduce «Hola, ¿qué tengo pendiente?» como audio entrante y reentrega el mismo evento: una respuesta pertinente, ningún duplicado. Usa un audio de prueba autorizado y transporte local; distingue transcripción real de simulada. En `web/tests/panel/documentos-comerciales.test.mjs` prueba dos titulares, sesión vencida y exportación multipágina. En `web/tests/producto/navegador-real.mjs` verifica venta por WhatsApp → panel simple → modificación en ERP → consulta por WhatsApp. Ejecuta también la prueba existente `web/supabase/tests/tres_capas.test.mjs`. Envía mensajes externos solo con autorización expresa.

Integra los cambios recientes de la rama de integración, ejecuta pruebas dirigidas, lint, typecheck y build desde `web/`. Abre un PR hacia `integracion/acordao-2-2` con SHA, pruebas y bloqueos. Deja el merge al integrador.

## Inicio y entrega

Desde el repositorio clonado, ejecuta una vez:

```sh
git fetch origin
git worktree add -b aref/experiencia-temporada-2-2 ../acordao-experiencia origin/integracion/acordao-2-2
cd ../acordao-experiencia
```

Haz commits pequeños. Publica con `git push -u origin HEAD`. Selecciona `integracion/acordao-2-2` como base de cada PR. Antes de la revisión final ejecuta `git fetch origin` y `git merge origin/integracion/acordao-2-2`. Orden de squash: contrato 02 → motor 01 → servicio 02 → experiencia 03. El integrador coordina la revisión de los dueños de carpeta y el único PR final a `main`. Puedes avanzar con pruebas aisladas mientras se revisan dependencias.
