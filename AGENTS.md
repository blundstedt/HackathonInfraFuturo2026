# AGENTS.md: reglas comunes para todos (Codex, Claude y humanos)

Este archivo lo leen Codex y Claude al empezar. Somos 4: **Aref, Benjamín, Daniel y Maxi**. El objetivo es avanzar en paralelo sin pisarnos.

## Antes de escribir código
1. Lee, en este orden: este archivo, `PLAN_DE_TRABAJO.md` (busca tu tarea), `docs/PROPUESTA.md` y `web/lib/tipos.ts`.
2. Trabaja **solo en las carpetas de tu tarea** (tabla de dueños más abajo). Si necesitas algo de otra carpeta, pídelo en el grupo; no lo edites tú.
3. Si una decisión no está en los documentos, pregunta en el grupo antes de inventarla.

## Dueños de carpetas
| Carpeta | Dueño | Qué hay |
|---|---|---|
| `web/app/api/vonage/`, `web/app/api/kapso/`, `web/lib/canal/`, `web/lib/ia/` | Aref | Webhook de WhatsApp, orquestación, ElevenLabs y extracción con IA |
| `web/lib/motor/`, `web/lib/fuentes/` | Daniel | Cálculo determinista, conciliación, Firecrawl y Croma |
| `web/supabase/`, `web/lib/db/`, `web/lib/tarjetas/`, `web/app/api/resumen/`, `web/app/simulador/`, `web/app/panel/` | Maxi | Base de datos, tarjetas en imagen, resumen en audio, simulador interno e historial privado del agricultor |
| `docs/`, `data/casos/`, `DEMO.md`, `README.md` | Benjamín | Producto, casos de prueba, demo, pitch y posts |
| `web/lib/tipos.ts` | **Compartido** | Contrato. Se cambia solo con un PR que toque únicamente este archivo, avisando en el grupo |
| `AGENTS.md`, `PLAN_DE_TRABAJO.md` | Compartido | Se cambian avisando en el grupo |

## Git
- Una rama por tarea: `nombre/tarea` (ej. `daniel/motor-comparar`). Nunca trabajes directo en `main`.
- Commits pequeños, uno por paso que funcione, con mensaje en español que diga qué cambió.
- Antes de abrir un PR: `git pull origin main`, `npm run build` dentro de `web/` sin errores, y `git status` sin archivos personales ni `.env`.
- PR chico hacia `main`. Basta con que otro integrante lo mire 2 minutos y lo apruebe. Se hace merge con squash.
- Prohibido: `push --force` a `main`, subir `.env*` (excepto `.env.example`), commitear `node_modules`.
- Tus archivos personales de IA (`CLAUDE.md`, `.claude/`, configuraciones locales de Codex) **no se suben**. Para ignorarlos solo en tu computador, agrégalos a `.git/info/exclude`.

## Código
- Stack: Next.js + TypeScript en `web/` (desplegado en Vercel) y Supabase. Ver `docs/STACK_Y_SPONSORS.md`.
- Esta versión de Next.js es nueva: lee `web/AGENTS.md` y la documentación en `web/node_modules/next/dist/docs/` antes de usar APIs de Next.
- Usa los tipos de `web/lib/tipos.ts`. No dupliques tipos en tu módulo.
- **La IA nunca calcula montos.** Extrae datos y redacta; los cálculos los hace `web/lib/motor/`.
- Cambios mínimos: nada de refactors, reformateos ni dependencias nuevas sin motivo. Si agregas una dependencia, dilo en el PR.
- Secretos solo en `web/.env.local` y en Vercel. Si agregas una variable, súmala sin valor a `web/.env.example`.
- Prueba cada API externa con un script mínimo antes de integrarla. Si una API se bloquea más de 20 minutos, usa un mock con los datos de `data/casos/` y avisa.
- No refactorices lo que ya funciona.

## MCP opcional
- Kapso tiene un servidor MCP (`https://api.kapso.ai/mcp`) que pueden conectar Claude o Codex para consultar conversaciones y enviar mensajes de prueba. Es opcional. La clave va solo en tu `.env` local o en la configuración local de tu agente, nunca en git.

## Para quién diseñamos
El agricultor es el único usuario del producto y el bot es su asesor. Diseñamos para agricultores mayores. Los usuarios de INDAP tienen 56 años en promedio y el 47% no terminó la educación básica. Entre las personas de 60 años o más, el 86,6% usa smartphone y el 20,5% usó un computador en la última semana. [Fuentes en la propuesta](docs/PROPUESTA.md#4-usuario-y-comprador)

El flujo diario vive en WhatsApp, con audio corto, una línea con la cifra clave y confirmaciones simples como **Sí**, **No** y **Repetir**. **Mi historial** es una consulta web opcional de las ventas y los mensajes registrados para su propio número de WhatsApp. El acceso habitual usa ese número y una contraseña. El alta confirma el número por SMS. Para recuperar una contraseña, el equipo verifica la identidad por una vía independiente del número. Los casos ficticios se usan en pruebas aisladas.

## Prioridades de la hackathon
1. Un flujo de punta a punta que funcione (caso dorado de `data/casos/caso_cebolla.json`).
2. Que se vea claro en la demo.
3. Recién después, más funcionalidades.

Hitos del domingo 6 de diciembre: **10:00** se congelan las funcionalidades, **12:00** se graba el video de respaldo y **13:00** es la entrega.

## Cómo reportar
Al terminar una tarea, escribe en el grupo 2 o 3 líneas: qué cambió, si el build y los tests pasan y qué falta. Explica en español simple.
