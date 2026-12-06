# Motor comercial de Acordao

Maxi puede importar `motorComercial` desde `@/lib/motor/comercial` y pasarlo a `crearServicioComercial(motorComercial)` en la composición del servidor. El servicio debe entregar el caso autorizado de ese agricultor. Aref y el endpoint del panel consumirán ese mismo servicio. V1 sigue activa hasta que el equipo pruebe el recorrido completo. El motor opera en memoria sobre los argumentos de cada consulta.

## Ofertas y escenarios

- `evaluar` acepta una sola oferta. `comparar` devuelve `datos.ofertas` en el orden de entrada, con `ofertaId`, `bruto`, `costos`, `neto`, `supuestos`, certezas y fechas disponibles. `mejoresIds` incluye los empates. Para recomendar entre ofertas se exige el mismo producto y base de IVA conocida.
- Los montos totales se redondean a pesos y el precio por unidad admite decimales. Para malla, caja o saco, quien registra el acuerdo debe confirmar `kgPorUnidad`. El contrato congelado transmite ese factor como número. Un cargo porcentual usa una fracción entre 0 y 1 sobre el bruto en CLP. Un cargo por kilo requiere la base entregada o aceptada. Un flete positivo que también figura como cargo requiere aclaración.
- Un neto desconocido se omite. Si lo único que falta para calcularlo es el rechazo, la fila muestra los extremos ilustrativos bajo rechazo de 0% y 100%. Los cruces de `umbrales` indican cambios de ganador al variar un rechazo común antes de redondear a pesos. Cada neto puntual conserva el rechazo de su oferta.
- `simular` recibe un `escenario` con `ofertaId`. Puede cambiar precio, cargos, flete o rechazo de esa oferta. `cantidadKg` establece el volumen común de comparación. `mermaKg` descuenta kilos antes de la entrega a ese comprador. `diasDeEspera` y `costoDiarioDeEspera` representan un costo en CLP aportado por el agricultor. El resultado es provisional.
- `precio_minimo` busca el menor precio positivo, en centésimas de la unidad pactada, que alcance el neto CLP de la mejor alternativa, de `escenario.alternativaId` o de `escenario.objetivoNeto`. La comparación también devuelve el flete de empate y el margen que absorbería un cargo adicional cuando hay una sola ganadora.
- El contrato carece de una asignación de calidad por comprador. `distribuir` (P2) devuelve `faltan_datos` con un aviso de análisis no disponible.

## Liquidaciones y pagos

- `conciliar` acepta `liquidacionId`, obligatorio si hay más de una. Comprueba la versión del acuerdo, el comprador del documento, los kilos de las entregas vinculadas, la lectura confirmada y la suma del detalle. Ante una entrega parcial, un costo fijo de toda la operación requiere aclaración. Un acuerdo con IVA incluido o desconocido necesita verificar la base de la liquidación.
- `totalLiquidado` es el importe del documento. `netoEsperado` es el importe comercial esperado en esa liquidación. Un flete pagado aparte afecta el neto de la oferta. `perjuicioNeto` compensa diferencias favorables y desfavorables. `montoPorAclarar` recoge conceptos pendientes. Para decidir un reclamo, revisar `estado`, cada `sentido` y los faltantes. Un resultado completo puede contener diferencias.
- Cada hallazgo conserva líneas fuente e identificador reproducible. Para un cobro nuevo, registrar la aclaración por ID de línea. Para un cobro pactado con monto desconocido, pedir el monto. Un pago de recuperación exige vínculo a la diferencia y evidencia en el caso.
- `saldo` suma las obligaciones confirmadas por liquidación y entrega vinculada. Los pagos informados incluyen los documentados o confirmados. `saldoInformado` y `saldoDocumentado` pueden ser negativos si hay exceso. Los campos de deuda y exceso por separado evitan ocultar una liquidación impaga con el sobrante de otra. Si faltan obligaciones, vínculos o fechas, se muestra el subtotal conocido con `pendienteDeConfirmar`.
- V1 conserva las funciones y los signos de sus observaciones. La conciliación añade `auditoria` y `totalLiquidado`. El canal V1 debe consultar el estado de la auditoría para redactar un reclamo y puede usar una sola oferta sin duplicarla. La adaptación del canal corresponde a Aref.

Las fuentes en vivo, su vigencia y los límites de cobertura se describen en [Fuentes comerciales](../fuentes/FUENTES.md).
