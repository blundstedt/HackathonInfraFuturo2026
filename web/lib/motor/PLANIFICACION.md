# Uso desde WhatsApp, el panel y el servicio

La activación de planificación P2 requiere confirmación de P0 y su validación móvil por el integrador. Las tres consultas son puras. El servicio 02 gestiona el guardado explícito.

## Costos y equilibrio

Importar `calcularPlanificacion` y `EntradaPlanificacion` desde `motor/planificacion.ts`. Cada escenario describe todos los kg vendibles esperados y su precio. Las hectáreas son la superficie total del plan. Los costos fijos cubren esa superficie completa. Introducir costos, precios y alternativas con la misma base de IVA.

```ts
const resultado = calcularPlanificacion({
  cultivo: "cebolla", hectareas: 2, fijosClp: 900, variablesClpKg: 3,
  transporte: { base: "total_clp", valor: 100 },
  comercializacion: { base: "clp_por_kg", valor: 2 },
  escenarios: {
    conservador: { kilosEsperados: 100, precioClpKg: 5 },
    base: { kilosEsperados: 100, precioClpKg: 15 },
    optimista: { kilosEsperados: 200, precioClpKg: 15 }
  }
});
```

En el ejemplo ficticio, el escenario base ingresa $1.500 y cuesta $1.500. El equilibrio es 100 kg a $15/kg. El conservador devuelve `produccionMinimaKg: null` porque el margen unitario es cero y quedan costos fijos. Los umbrales se redondean hacia arriba a pesos por kg y kg enteros. Los ingresos y costos totales se redondean por separado al peso. Comparar los tres márgenes para la misma superficie. Son supuestos del agricultor.

## Historia mayorista

`consultarHistoricoOdepa({ producto: "cebolla", desde: "2026-11-01", hasta: "2026-12-04" })`, en `fuentes/historico.ts`, devuelve una lista de series. Cada serie contiene `observaciones` por fecha ascendente. Los filtros de dimensiones son exactos y las fechas ISO son inclusivas. Mostrar el precio junto a su envase publicado, mercado, variedad, calidad, IVA y enlace al boletín. Una lista vacía indica que no hay observaciones compatibles. Las fechas ausentes se dejan en blanco.

## Distribución por prioridad indicada

`simularDistribucion({ existenciasKg: 100, comprometidosKg: 20, prioridades })` recibe kg enteros. Cada elemento de `prioridades` contiene una `oferta` comercial, `capacidadViajeKg` y `cargosPorViaje: true`. Confirmar con el agricultor el orden de compradores, la capacidad de compra restante (`oferta.cantidadMaxKg`) y que cada viaje tiene el mismo flete y reglas de cargos, incluido el último viaje parcial. Un cargo único por venta requiere aclaración. Los valores cero conocidos se indican explícitamente.

Con capacidades de compra de 21 y 30 kg y viajes de 10 kg, se asignan 21 y 30 kg en tres viajes por comprador. Quedan 29 kg libres y 20 comprometidos. Con precio de $100/kg, flete de $30 y cargo fijo de $5 por viaje, el neto conjunto es $4.890. La lista de prioridades simula esa decisión del agricultor. La respuesta `faltan_datos` incluye los campos que debe aclarar el canal antes de usar un resultado.
