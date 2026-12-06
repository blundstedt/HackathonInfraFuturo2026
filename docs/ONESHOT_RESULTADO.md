# Acordao AI · Resultado del prototipo Baileys

**5 de diciembre de 2026, computador del equipo.** El bot está vinculado a WhatsApp con Baileys 7.1.0. Recibió un mensaje del segundo teléfono autorizado y WhatsApp aceptó su respuesta de eco. La misma cuenta se reconectó después de reiniciar el puente y pasó al modo comercial. El backend escucha en loopback y guarda los expedientes en la base local PostgreSQL 18 `acordao_prototipo`. La rama para revisión es [codex/prototipo-baileys](https://github.com/blundstedt/HackathonInfraFuturo2026/tree/codex/prototipo-baileys).

## Qué se comprobó

| Alcance de la prueba | Resultado |
| --- | --- |
| Dos teléfonos reales del equipo | Escaneo del QR, reapertura usando la sesión guardada y respuesta de eco a un mensaje entrante. Falta confirmar en el teléfono la reproducción del MP3 y el recorrido comercial completo con una foto enviada por WhatsApp. |
| Backend en marcha y PostgreSQL real | Se enviaron diez turnos de una venta sintética al mismo endpoint que usa el puente. Cada respuesta devolvió un MP3 y se recuperó de PostgreSQL. Se confirmó el acuerdo B, se leyó el PNG con OCR y se generó el borrador a petición del agricultor. |
| Decisión comercial | A dejaba $2.700.000. Con 4% de rechazo, B dejaba $2.757.600 después del flete. El embalaje de $86.400 bajó B a $2.671.200 y cambió cuál convenía. El umbral pasó de 5,88% a 3,59% al subir el flete a $250.000. El acuerdo conservó su flete original de $180.000. |
| Datos inciertos | El bot pregunta por condiciones faltantes y lee los datos extraídos antes de conciliarlos. Ante cargos cuya exclusión nadie había confirmado, pide aclaración. «Reclamo» devuelve un mensaje independiente, listo para que el agricultor decida si lo reenvía. |
| Voz y documentos | Vosk reconoció «sí» y «no» en OGG/Opus y WAV generados para las pruebas. Piper generó MP3 decodificable y se verificó la pronunciación del importe en pesos. Windows OCR leyó imágenes y un PDF de una página del caso de cebolla. Una lectura incompleta pide otra foto. |
| Regresión e infraestructura | Pasaron 38 pruebas en `web`, 8 en `whatsapp`, la suite HTTP, ESLint y el build de producción. Se verificaron autenticación, lista de remitentes, aislamiento PN/LID, límites de medios, caída y reintento, concurrencia y migraciones. |

El producto usa conversaciones de WhatsApp reales. Las pruebas automáticas usan identidades y documentos sintéticos. La voz y el OCR del computador funcionan sin acceso a proveedores externos. Las pruebas de errores de terceros usan respuestas controladas. Las ofertas se leen con reglas de español y preguntas de seguimiento. Anthropic quedó fuera por decisión del equipo.

## Cómo probarlo en el teléfono

1. Desde el segundo teléfono autorizado, envía **hola** a la cuenta que escaneó el QR. Escucha el consentimiento y responde **sí** con una nota de voz.
2. Dicta las dos ofertas. Por ejemplo, «Don Pato me ofrece cinco mil cuatrocientos pesos por malla de dieciocho kilos. Tengo nueve mil kilos de cebolla. Retira en mi predio. Sin flete. Paga todo. Sin cargos». Para la segunda, «Valle Sur ofrece trescientos cuarenta pesos por kilo. Entrego en bodega. Mi flete es ciento ochenta mil pesos. Paga solo lo aceptado. Sin otros cargos». Responde las preguntas sobre producto y rechazo. El supuesto del caso dorado es 4%.
3. Di **segunda**, escucha las condiciones y di **sí** para guardar el acuerdo. Envía la imagen sintética y confirma los datos que leyó el OCR. Di **reclamo** para obtener el borrador. La imagen puede enviarse como foto o documento. [Liquidación de prueba](../web/lib/ia/fixtures/liquidacion-cebolla.png)
4. Di «el flete subió a doscientos cincuenta mil pesos». Después, **mi acuerdo** permite comprobar el flete que quedó registrado. **Repetir** vuelve a leer la última respuesta.

## Operación local

Mantén encendidos **PostgreSQL**, el backend **Next** y el proceso **Baileys**. En este equipo ya están configurados. Para reiniciar, desde la raíz del checkout abre una terminal por proceso. Detén la instancia anterior antes de iniciar otra.

```powershell
cd web
npm ci
npm run build
npm start -- --hostname 127.0.0.1 --port 3176
```

```powershell
cd whatsapp
npm ci
npm start
```

La voz local requiere Python 3.12, FFmpeg y los modelos españoles de Vosk y Piper instalados en `web/.venv/`. En otro Windows, ejecuta `python lib/ia/local/instalar-voz.py` desde `web/` una vez. El OCR requiere el componente OCR de español de Windows y campos legibles de kilos, total y líneas. El límite es 3 MiB por archivo y 90 segundos por audio. La salida a WhatsApp es un archivo MP3. [Guía de voz](../web/lib/ia/local/README.md)

El puente llama a `POST /api/canal` con `Authorization: Bearer <BAILEYS_BACKEND_TOKEN>`. La URL y la lista de contactos consentidos están en `whatsapp/.env`. El backend lee su secreto y `CANAL_POSTGRES_URL` de `web/.env.local`. Para otro equipo, aplica las migraciones 0001 a 0003 en una base de prueba y configura un rol de aplicación limitado. [Migraciones](../web/supabase/migrations) · [Rol local](../web/supabase/rol_canal_local.sql)

Las claves de WhatsApp, el mapeo de contactos y la cola saliente persisten en `whatsapp/.auth/`, fuera de Git. `npm run pair` sirve para vincular una cuenta nueva. Para revocar la actual, selecciona el dispositivo en **WhatsApp → Dispositivos vinculados → Cerrar sesión**. El almacenamiento de claves en archivos está destinado a esta instancia local. Baileys es una integración no oficial y la cuenta puede sufrir restricciones o desconexiones. Una caída entre transmitir una respuesta y registrar la entrega en disco puede repetir esa respuesta. El backend conserva el resultado del turno para evitar duplicar el acuerdo. [Operación del puente](../whatsapp/README.md)

Para reproducir las verificaciones, instala las dependencias de ambos paquetes y los modelos locales. En `web/` ejecuta `npm test`, `npm run lint`, `npm run build` y `npm run test:flujo`. En `whatsapp/` ejecuta `npm test`. [Prueba SQL](../web/supabase/prueba_canal.sql) · [Prueba del endpoint con foto](../web/scripts/prueba-flujo.mjs)

## Servicios externos

- **Supabase.** Se configuraron las claves de servidor en el entorno privado. La consulta de solo lectura al proyecto remoto respondió `PGRST205` al consultar la tabla del canal. Faltan las migraciones en el proyecto remoto. La base que utiliza esta demo es PostgreSQL local. Los medios se procesan en memoria. El adaptador de Storage queda disponible para una futura política de conservación.
- **Vercel.** La CLI indicó que la sesión estaba cerrada. Al publicar la rama, GitHub registró el estado de Vercel «Deployment was blocked». No hay URL de preview verificada. El preview requiere acceso al proyecto, raíz `web/`, variables privadas y una base remota con las migraciones. El puente permanece en el PC. El OCR de Windows y los modelos locales requieren un proceso fuera de Vercel si se traslada el backend.
- **ElevenLabs.** Faltan la API key y el ID de voz para una prueba con el servicio. El flujo local usa Vosk y Piper.
- **Croma y precios.** Se comprobó el MCP de Croma durante el desarrollo. El adaptador REST del backend requiere una clave Croma autorizada. Una búsqueda por nombre no establece la identidad de un comprador. La consulta «precio de referencia» usa un dato guardado de ODEPA, con fecha 4 de diciembre de 2026, mercado Chillán y unidad malla de 18 kg con IVA. Firecrawl queda pendiente de seleccionar un comprador que publique precios. [Boletín ODEPA, pág. 5](https://www.odepa.gob.cl/wp-content/uploads/2026/12/Boletin_Semanal_Precios_Mayoristas_20261204.pdf#page=5) · [Ley 20.656](https://www.bcn.cl/leychile/navegar?idNorma=1048555)

## Módulos e iteraciones

| Prioridad | Responsable | Siguiente prueba o cambio | Módulos entregados |
| --- | --- | --- | --- |
| 1 | Aref | Completar en los dos teléfonos la secuencia de notas de voz, foto y reclamo, y comprobar cómo se reproduce el MP3. Afinar vocabulario con las transcripciones que el equipo autorice. | [Puente](../whatsapp), [endpoint](../web/app/api/canal), [conversación](../web/lib/canal), [voz y OCR](../web/lib/ia) |
| 1 | Benjamín | Ensayar con un agricultor la lectura de importes y las preguntas sobre cargos. Probar una liquidación legible, una borrosa y otra con un cargo acordado. Grabar el recorrido real. | [Caso dorado](../data/casos/caso_cebolla.json), [imagen sintética](../web/lib/ia/fixtures/liquidacion-cebolla.png) |
| 2 | Maxi | Habilitar el preview, aplicar las migraciones en Supabase de prueba y verificar permisos. Acordar dónde se ejecutarán OCR y voz cuando se traslade el backend. | [Persistencia](../web/lib/db), [PostgreSQL y Supabase](../web/supabase) |
| 2 | Daniel | Validar más estructuras de liquidación y contrastar los hallazgos con acuerdos explícitos. Verificar la REST de Croma y fechar nuevas referencias mayoristas. | [Motor](../web/lib/motor), [fuentes](../web/lib/fuentes) |
