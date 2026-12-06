# Frente 02 · Servicio comercial y confirmación bilateral

Actúa como Maxi, responsable del servicio comercial y Supabase. Lee en orden `AGENTS.md`, `PLAN_DE_TRABAJO.md`, `docs/PROPUESTA.md` y `web/lib/tipos.ts`. Para las rutas nuevas lee también `web/AGENTS.md`. Acordao 2.1 ya registra acuerdos y pagos, distingue lo informado por el agricultor de los respaldos y comparte información entre WhatsApp y el panel. La migración 0025 contiene la corrección de salidas históricas. Falta que un comprador pueda revisar una versión concreta de un trato y que el agricultor pueda recuperar una carpeta de temporada o un plan guardado.

1. **Desbloquea a tus compañeros primero.** Abre un PR pequeño que solo toque `web/lib/comercial/contrato.ts`. Acuerda con 01 y 03 las firmas para consultar temporada, guardar/recuperar un plan y emitir/responder una confirmación bilateral. Describe en el PR un ejemplo ficticio de petición y respuesta por operación, unidades, paginación y errores. Separa pagos informados y documentados. El contrato debe compilar con los consumidores actuales. Pide que el integrador haga squash de este PR antes de continuar la implementación en una rama limpia desde integración.
2. **Implementa la confirmación bilateral.** Eres el único escritor de `web/app/confirmar-trato/`, `web/app/api/comercial/confirmacion-bilateral/`, `web/lib/db/comercial/` y las nuevas migraciones y pruebas SQL. Comparte mediante un token opaco que venza, almacena su hash y vincúlalo a una versión concreta del acuerdo. Muestra únicamente los datos expresamente compartidos. El comprador puede aceptar o proponer una corrección. Conserva autoría, versión y fecha, invalida el enlace al cambiar el trato y haz idempotente un reintento. Una contrapropuesta exige decisión del agricultor. Describe el resultado como registro de confirmación comercial.
3. **Sirve la carpeta y los planes.** Reutiliza autenticación y repositorio existentes. Consulta por titular, fechas comerciales, producto y comprador, con orden estable y paginación. Entrega resultados del motor 01 con sus unidades y supuestos. Guarda un plan solo por petición explícita. Simular debe dejar intactas las ventas. El frente 03 implementa filtros, descargas y presentación.

**Aceptación.** En una base aislada prueba dos agricultores, acceso cruzado, token vencido, versión sustituida, dos clics simultáneos, reintento y consulta multipágina. Comprueba que abrir el enlace del comprador jamás da acceso al historial. Agrega migraciones incrementales desde 0026, conserva las anteriores y ejecuta las pruebas SQL y el build. Deja la aplicación en producción al integrador tras revisión. En el PR funcional incluye comandos, resultados, dependencias y un recorrido ficticio reproducible.

## Inicio y entrega

Desde el repositorio clonado, ejecuta una vez:

```sh
git fetch origin
git worktree add -b maxi/servicio-bilateral-2-2 ../acordao-servicio origin/integracion/acordao-2-2
cd ../acordao-servicio
```

Haz commits pequeños. Publica con `git push -u origin HEAD`. Selecciona `integracion/acordao-2-2` como base de cada PR. Antes de la revisión final ejecuta `git fetch origin` y `git merge origin/integracion/acordao-2-2`. Orden de squash: contrato 02 → motor 01 → servicio 02 → experiencia 03. Tras el squash del contrato, desde este worktree ejecuta `git fetch origin` y `git switch -c maxi/servicio-bilateral-impl-2-2 origin/integracion/acordao-2-2`. Publica la implementación como segundo PR. El integrador coordina la revisión de los dueños de carpeta y el único PR final a `main`. Puedes avanzar con pruebas aisladas mientras se revisan dependencias.
