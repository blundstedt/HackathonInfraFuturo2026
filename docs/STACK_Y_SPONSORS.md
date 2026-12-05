# Stack y uso de sponsors

## Veredicto: Supabase + Vercel sí sirven
| Pieza | Decisión | Por qué |
|---|---|---|
| Frontend y API | **Next.js en Vercel** (carpeta `web/`, Root Directory = `web`) | El panel y el webhook de WhatsApp viven en el mismo proyecto, se despliegan con cada push y no requieren servidor propio. |
| Base de datos y archivos | **Supabase** (Postgres + Storage) | Tablas relacionales para el expediente, Storage para fotos y audios y panel web para revisar datos en vivo. El esquema está en `web/supabase/migrations/0001_init.sql`. |
| Canal | **Kapso** sobre la API oficial de WhatsApp ([docs](https://docs.kapso.ai)) | El plan Free trae un número +1 verificado y 2.000 mensajes al mes. Con un número real **no hay tope de 5 destinatarios**, porque el jurado escribe primero. Kapso entrega los mensajes por webhook, con la URL del archivo y la transcripción del audio, y trae una bandeja de entrada que se puede incrustar. El sandbox de Kapso sirve solo para desarrollar. **Plan B:** simulador web en `/simulador` y el número de prueba de Meta. |
| IA | **Claude API** (modelo con visión) para extraer ofertas y liquidaciones y redactar respuestas | Usa salidas estructuradas que siguen los tipos de `web/lib/tipos.ts`. **La IA nunca calcula montos**: eso lo hace el motor. |

### Diagrama de uso
```
Agricultor (WhatsApp, número +1 de Kapso)
      │ texto / audio / foto
      ▼
Kapso ──webhook──► Vercel: web/app/api/kapso  ── 200 en <10 s, luego after()
                          │
                          ├─ ElevenLabs Scribe: audio → texto (respaldo: transcript.text de Kapso)
                          ├─ Claude con visión: texto o foto → Oferta / Liquidación (pide confirmar)
                          ├─ Motor (web/lib/motor): compara ofertas, concilia la liquidación
                          ├─ Croma: juicios del comprador (PJUD) y Ley 20.656
                          ├─ Precios: ODEPA semanal + Firecrawl (comprador), cacheados
                          ├─ Supabase: expediente vivo, mensajes, fotos y audios
                          └─ ElevenLabs TTS: respuesta en audio
      ▲                   │
      └── SDK de Kapso ◄──┘  texto + audio de vuelta

Lo que vuelve al chat: audio + texto corto, botones Sí/No, tarjetas en imagen (Next ImageResponse)
Resumen semanal en audio: Vercel Cron → /api/resumen → agricultor y persona de confianza
Plan B: /simulador (misma lógica) y número de prueba de Meta
Solo B2B y opcional: /panel para asesores, con la bandeja de Kapso en iframe (no sale en la demo)
```

### Cuidados técnicos
- **Webhook `/api/kapso`:** responder 200 en menos de 10 s y procesar después con `after()` de Next.js. Usar el encabezado `X-Idempotency-Key` (guardado en `mensajes.wa_message_id`, que es único) para no procesar reintentos. Descargar fotos y audios desde `media_url` y responder con el SDK `@kapso/whatsapp-cloud-api` ([message-events](https://docs.kapso.ai/docs/platform/webhooks/event-types), [webhooks avanzados](https://docs.kapso.ai/docs/platform/webhooks/advanced)). La documentación no dice qué algoritmo usa `X-Webhook-Signature`: probarlo antes de exigir la firma.
- **Audios:** la transcripción principal sigue siendo ElevenLabs Scribe con *keyterms*. La que trae Kapso (`transcript.text`) queda como respaldo.
- **El agricultor no usa web.** Todo lo que recibe va al chat: audio, texto corto, botones interactivos de WhatsApp y tarjetas PNG generadas con `ImageResponse` de Next. El resumen semanal sale con Vercel Cron (en el plan Hobby, cron diario).
- **Panel (solo B2B, opcional):** si sobra tiempo, el panel del asesor incrusta la bandeja de Kapso con un iframe ([inbox embebido](https://docs.kapso.ai/docs/inbox/embedded)). No sale en la demo.
- **Activar el número hoy:** Meta pide datos de la empresa y un sitio HTTPS (sirve la URL de Vercel), y su revisión puede tardar ([instant setup](https://docs.kapso.ai/docs/whatsapp/instant-setup), [precios](https://docs.kapso.ai/docs/pricing-faq)).
- **Duración de funciones en Vercel:** en el plan Hobby, el trabajo dentro de `after()` tiene hasta 300 s. Hay que configurar `maxDuration` en la ruta.
- **Supabase gratis** se pausa tras 7 días sin uso. No afecta el fin de semana, pero sí al proyecto después.
- **Orden de integración:** esquema y webhook con eco → audio con Scribe → foto con visión y auditoría → TTS → Croma → precios cacheados → panel y simulador.
- **Claves:** solo en el servidor (variables de Vercel y `.env.local`). Nunca usar `NEXT_PUBLIC_` para claves secretas.
- **Supabase:** el servidor usa la service role key. RLS queda activado sin políticas públicas, así que nadie puede leer la base desde el navegador.

## Sponsors: cada uno tiene que ser imprescindible o queda fuera
| Sponsor | Uso en el producto | ¿Imprescindible? | Dueño |
|---|---|---|---|
| **ElevenLabs** | Speech-to-text (Scribe) de los audios del agricultor, con *keyterms* como flete, bins, embalaje y humedad. Text-to-speech de la respuesta, para escucharla mientras trabaja. **Ojo:** el TTS entrega opus sin contenedor OGG, así que hay que probarlo como nota de voz de WhatsApp y tener MP3 de respaldo. | **Sí.** Sin voz, el flujo no sirve para alguien que no escribe. | Aref |
| **Firecrawl** | ODEPA ya publica sus precios para descargar ([boletín semanal](https://www.odepa.gob.cl/wp-content/uploads/2026/10/Boletin_Semanal_Precios_Mayoristas_20261030.pdf)), así que no hace falta Firecrawl ahí: esos se leen directo como **precio de referencia semanal**. Firecrawl se usa para leer los **precios que publican los compradores** (por ejemplo COTRISA o molinos si el producto es trigo; por confirmar). El plan gratis trae 1.000 créditos al mes y cada página en JSON cuesta 5, así que todo queda **cacheado en `precios_referencia`**. | Sí, si encontramos un comprador que publique precios. Si no, se descarta y se dice por qué. | Daniel |
| **Croma** | Para Chile cubre Poder Judicial, Ley Chile, Dirección del Trabajo, CMF y otras ([llms.txt](https://usecroma.com/llms.txt)). **No consulta RUT ni situación tributaria en SII** (solo fallos y circulares). Usos: (1) buscar al comprador en fallos civiles: "tiene N juicios por cumplimiento de contrato", advirtiendo que puede haber homónimos; (2) citar la **Ley 20.656** sobre transacciones de productos agropecuarios y su reglamento por producto, para decir "este descuento no está en el reglamento". Hay que confirmar con el sponsor si existe API REST además del MCP. | **Sí** para verificar al comprador y respaldar el reclamo. | Daniel |
| **Wispr Flow** | Es una app de dictado por voz. La usamos **para desarrollar más rápido** (dictar prompts y documentos), no dentro del producto. | No. Se declara como herramienta del equipo y no se presenta como parte del producto. | Todos |

### Etapa 1 (siembra): fuera del MVP, sin componentes nuevos
No se agrega nada a la arquitectura para la etapa 1. A futuro se apoyaría en lo que ya existe: las tablas `ofertas`, `acuerdos` y `liquidaciones` (agregadas de forma anónima por zona y producto) y `precios_referencia` (series de ODEPA). Por eso el esquema guarda producto, fecha y comprador en cada paso. Ver `docs/PROPUESTA.md`, sección 2b.

### Alternativa descartada
Los **ElevenLabs Agents** también se conectan a WhatsApp ([docs](https://elevenlabs.io/docs/eleven-agents/whatsapp)), pero requieren importar una cuenta de WhatsApp Business. Elegimos Kapso como canal y ElevenLabs para la voz.

## Variables de entorno
Están en `web/.env.example`. Cada uno copia ese archivo a `web/.env.local` y pide los valores reales por el chat privado del equipo, nunca por git.
