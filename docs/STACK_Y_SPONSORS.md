# Stack y uso de sponsors

## Componentes

| Pieza | Implementación | Uso |
| --- | --- | --- |
| Web y API | Next.js en Vercel, con `web/` como directorio raíz | Sirve el panel privado, los comprobantes y el webhook del bot. |
| Datos e identidad | Supabase Postgres y Auth | Guarda expedientes y mensajes. Confirma por SMS el número durante el alta y admite el ingreso por teléfono y contraseña. La recuperación de una contraseña existente requiere una comprobación de identidad independiente. |
| Canal diario | Vonage Messages para WhatsApp | Recibe texto, audio y foto en `/api/vonage` y entrega la respuesta del bot. |
| Extracción y voz | Velum o Gemini para extracción. ElevenLabs para audio. | La IA identifica condiciones y líneas de liquidación y ayuda a redactar. Los importes se calculan en `web/lib/motor`. |

### Diagrama de uso

```text
Agricultor por WhatsApp → Vonage → bot de Acordao
                                     ├─ extracción y voz
                                     ├─ motor de comparación y conciliación
                                     └─ Supabase: acuerdos, liquidaciones, reclamos y mensajes registrados

Agricultor en Mi historial → Supabase Auth → panel privado → sus tratos y conversación guardada
```

El bot es el asesor del agricultor. El panel sirve para revisar sus tratos, abrir un expediente, descargar el PDF disponible y consultar los mensajes guardados. El simulador y los casos preparados se usan en ensayos.

### Cuidados técnicos

- **Canal.** Verifica el origen del webhook antes de procesar mensajes. La deduplicación usa el identificador del proveedor. Cada turno registrado puede agregar el mensaje entrante y las respuestas del bot.
- **Identidad.** La sesión usa cookies del proyecto. El servidor valida el UUID con Auth y la lectura comercial lo vincula a un único agricultor con teléfono confirmado y consentimiento vigente. La ruta privada continúa vacía hasta que el agricultor genere historial propio.
- **Medios.** El bot puede usar un audio o una foto para producir una respuesta o guardar datos extraídos. El historial solo puede mostrar lo que efectivamente quedó registrado. Un turno no implica que el archivo original siga disponible.
- **Credenciales.** La clave de servicio de Supabase se usa en el servidor. La base activa seguridad a nivel de fila. El código de demostración y las semillas quedan en entornos de ensayo.

## Sponsors

| Sponsor | Uso | Dueño |
| --- | --- | --- |
| **ElevenLabs** | Scribe transcribe audios y la síntesis permite responder con voz. | Aref |
| **Firecrawl** | Opción para leer precios que publique un comprador. Los precios mayoristas de ODEPA se obtienen de su boletín. | Daniel |
| **Croma** | Consulta fallos civiles por nombre y fuentes normativas. Una coincidencia de nombre requiere revisar homónimos. | Daniel |
| **Wispr Flow** | Herramienta de dictado del equipo durante el desarrollo. | Equipo |

### Etapa 1 de la propuesta

La señal de siembra forma parte de la visión del producto. La propuesta explica el uso futuro de datos comerciales agregados por zona. [Propuesta, sección 2b](PROPUESTA.md#2b-visión-completa-y-alcance-del-mvp)

## Variables de entorno

`web/.env.example` describe la configuración de la aplicación. La configuración del proveedor de SMS pertenece al proyecto de Supabase Auth. [Cómo correr Acordao](COMO_CORRER.md)
