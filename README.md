# HackathonInfraFuturo2026 · Acordao AI

Acordao acompaña al pequeño agricultor por WhatsApp. El bot revisa ofertas, guarda lo acordado y compara la liquidación con el trato para detectar cobros fuera de lo pactado. El agricultor puede llevar todo el proceso diario en ese chat, con audios y fotos.

En la portada, **Mi historial** abre el panel privado del mismo agricultor. Se ingresa con el número que usa con el bot y una contraseña. Al crear la primera contraseña se confirma el número con un código por SMS. Si la olvidas, el equipo de Acordao verifica tu identidad por una vía independiente del teléfono. El historial muestra los tratos y mensajes que Acordao guardó para ese número con el consentimiento vigente. Si aún no hay actividad, el historial aparece vacío.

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
