# Frente 01 · Motor y fuentes de Acordao 2.2

Actúa como Daniel. Entrega cálculos reutilizables para WhatsApp y el ERP. Lee en orden `AGENTS.md`, `PLAN_DE_TRABAJO.md`, `docs/PROPUESTA.md` y `web/lib/tipos.ts`; revisa después `web/lib/comercial/contrato.ts`. El MVP cubre venta y cobro. La planificación es una ampliación P2 condicionada a que el integrador confirme que P0 y sus integraciones pasaron, incluida la validación móvil pendiente del último ajuste.

**Límite de escritura.** Trabaja exclusivamente en `web/lib/motor/`, `web/lib/fuentes/` y `web/scripts/actualizar-odepa.py`. Ubica pruebas y documentación dentro de esas carpetas. Mantén el contrato compartido y las rutas de otros frentes sin cambios. Exporta los tipos de cálculo junto a sus funciones. El frente 02 mantiene las interfaces compartidas y el 03 las consume.

**Punto de partida.** El motor V2 ya evalúa, compara, simula, concilia y calcula saldos. Reutiliza `calculo-oferta.ts`, `comercial.ts`, sus convenciones de redondeo y pruebas del caso cebolla. La distribución sigue pendiente. El importador ODEPA ya valida boletines oficiales XLSX y actualiza una copia local. La consulta existente devuelve una referencia histórica por producto. Conserva sus consumidores.

**Entregas para el frente 03**, en este orden:

1. Exporta `calcularPlanificacion(entrada)` de `motor/planificacion.ts`. Recibe cultivo, hectáreas, kilos esperados y costos fijos, variables por kilo, transporte y comercialización con sus bases explícitas. Cada escenario conservador, base y optimista usa los supuestos que proporciona el agricultor. Devuelve por escenario ingresos, costos, margen, precio mínimo por kilo y producción mínima de equilibrio. Distingue CLP totales de precios unitarios. Informa datos faltantes o equilibrio inalcanzable si el margen unitario no cubre costos fijos. Compara alternativas con las mismas unidades. Estas estimaciones no predicen cosechas ni precios.
2. Exporta `consultarHistoricoOdepa(filtros)` de `fuentes/historico.ts`. Devuelve observaciones fechadas y ordenadas con producto, mercado, variedad/calidad, unidad, precio publicado, base tributaria disponible y URL oficial. Conserva huecos y procedencia. Evita mezclar envases, calidades o precios mayoristas y en predio. Importar dos veces el mismo boletín debe dejar el mismo resultado; una descarga fallida debe preservar la última copia válida.
3. Implementa `simularDistribucion(entrada)` en `motor/planificacion.ts` solo si se conocen existencias, compromisos, capacidad por comprador y reglas de flete y cargos. Devuelve asignaciones en kg, netos, remanente y supuestos. Verifica conservación de kilos y costos de cada viaje. Ante ambigüedad devuelve faltantes. La simulación jamás registra acuerdos.

**Aceptación y Git.** Prueba equilibrio exacto, margen unitario nulo, inputs incompletos, duplicados ODEPA y mercados incompatibles. Si habilitas distribución, prueba capacidades saturadas y producto comprometido. Desde `web/` ejecuta `node --experimental-strip-types --test "lib/motor/*.test.mjs" "lib/fuentes/*.test.mjs"`. Comparte con el frente 03 firmas, unidades, ejemplos y bloqueos. Parte de `integracion/acordao-2-2`, usa `daniel/motor-fuentes-2-2` y dirige el PR a la rama de integración. El integrador hará el merge. Sin push a `main` ni force push.

## Inicio y entrega

Desde el repositorio clonado, ejecuta una vez:

```sh
git fetch origin
git worktree add -b daniel/motor-fuentes-2-2 ../acordao-motor origin/integracion/acordao-2-2
cd ../acordao-motor
```

Haz commits pequeños. Publica con `git push -u origin HEAD`. Selecciona `integracion/acordao-2-2` como base de cada PR. Antes de la revisión final ejecuta `git fetch origin` y `git merge origin/integracion/acordao-2-2`. Orden de squash: contrato 02 → motor 01 → servicio 02 → experiencia 03. El integrador coordina la revisión de los dueños de carpeta y el único PR final a `main`. Puedes avanzar con pruebas aisladas mientras se revisan dependencias.
