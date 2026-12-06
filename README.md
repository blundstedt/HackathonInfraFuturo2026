# HackathonInfraFuturo2026 · Acordao AI

Acordao acompaña al pequeño agricultor por WhatsApp. El bot revisa ofertas, guarda lo acordado y compara la liquidación con el trato para detectar cobros fuera de lo pactado. El agricultor puede llevar todo el proceso diario en ese chat, con audios y fotos.

**Flujo previsto para la demo.** Escribe **Mi historial** al bot de WhatsApp y toca el enlace privado que te responde. También puedes empezar desde **Mi historial** en la portada. Una vez dentro puedes leer tus mensajes y descargar los comprobantes de tus tratos. El panel muestra sólo lo que el bot guardó para tu número con tu consentimiento.

## Desarrollo local

```bash
cd web
npm ci
npm run dev
```

Copia `web/.env.example` a `web/.env.local` y completa las variables del entorno de desarrollo. Usa una base de pruebas para los casos sintéticos.

## Documentos

- [Configuración y pruebas](docs/COMO_CORRER.md)
- [Datos y API](docs/DATOS.md) y [contrato del expediente](web/supabase/EXPEDIENTE.md)
- [Propuesta](docs/PROPUESTA.md), [riesgos](docs/FALENCIAS.md) y [stack](docs/STACK_Y_SPONSORS.md)
- [Reglas de trabajo](AGENTS.md), [plan de trabajo](PLAN_DE_TRABAJO.md) y [guion de ensayo](DEMO.md)
