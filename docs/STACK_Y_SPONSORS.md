# Stack y uso de sponsors

## Veredicto: Supabase + Vercel sí sirven
| Pieza | Decisión | Por qué |
|---|---|---|
| Frontend y API | **Next.js en Vercel** (carpeta `web/`, Root Directory = `web`) | El panel y el webhook de WhatsApp viven en el mismo proyecto, se despliegan con cada push y no requieren servidor propio. |
| Base de datos y archivos | **Supabase** (Postgres + Storage) | Tablas relacionales para el expediente, Storage para fotos y audios y panel web para revisar datos en vivo. El esquema está en `web/supabase/migrations/0001_init.sql`. |
| Canal | **WhatsApp Cloud API con el número de prueba de Meta** | Es gratis y no requiere verificar la empresa. Límite: conversa con hasta 5 números registrados ([Meta, Get Started](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started)). Respaldo: simulador web en `/simulador`. |
| IA | **Claude API** (modelo con visión) para extraer ofertas y liquidaciones y redactar respuestas | Usa salidas estructuradas que siguen los tipos de `web/lib/tipos.ts`. **La IA nunca calcula montos**: eso lo hace el motor. |

### Cuidados técnicos
- **Webhook:** responder 200 a Meta de inmediato y procesar después (por ejemplo con `after()` de Next.js). Meta reintenta si demoramos, así que `mensajes.wa_message_id` es único y evita duplicados.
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

### Alternativa a evaluar (decisión de Aref antes de las 21:00 del sábado)
Los **ElevenLabs Agents** se conectan directo a WhatsApp, transcriben los audios entrantes y llaman a herramientas propias ([anuncio](https://elevenlabs.io/blog/elevenlabs-agents-whatsapp-support), [docs](https://elevenlabs.io/docs/eleven-agents/whatsapp)). Así ElevenLabs quedaría en el centro del producto. Riesgo: requiere importar una cuenta de WhatsApp Business y no está claro que funcione con el número de prueba. Si no está funcionando a las 21:00, seguimos con el webhook propio.

## Variables de entorno
Están en `web/.env.example`. Cada uno copia ese archivo a `web/.env.local` y pide los valores reales por el chat privado del equipo, nunca por git.
