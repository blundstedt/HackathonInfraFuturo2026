import test from "node:test";
import assert from "node:assert/strict";
import { aplicarCambio, validarComando } from "./cambios.ts";

const fecha = "2026-12-06";
const instante = "2026-12-06T08:00:00-03:00";
const evidencia = { id: "recibo", tipo: "foto", creadoEn: instante };
const oferta = { id: "oferta", comprador: "Compradora", precio: { certeza: "confirmado", valor: 300.5 }, unidad: "kg" };
const entrega = { id: "entrega", fecha, kg: 4500, evidenciaIds: [] };
const acuerdo = { id: "acuerdo", version: 1, oferta, fecha, respaldo: "agricultor", evidenciaIds: [] };
const liquidacion = { id: "liquidacion", acuerdoVersion: 1, entregaIds: ["entrega"], fecha, kgRecibidos: 4500,
  kgRechazados: 0, lineas: [{ id: "cargo", concepto: "Flete", monto: -60000 }], confirmada: true, evidenciaIds: [] };
const pago = { id: "pago", fecha, monto: 65000, liquidacionId: "liquidacion", estado: "informado", evidenciaIds: [] };
const diferencia = { id: "diferencia", concepto: "Flete", sentido: "desfavorable", monto: 60000, lineaIds: ["cargo"],
  explicacion: "El cargo por flete difiere.", estado: "pendiente", evidenciaIds: [] };
const caso = { id: "caso", revision: 9, creadoEn: instante, actualizadoEn: instante, estado: "borrador",
  ofertas: [], acuerdos: [], entregas: [], liquidaciones: [], pagos: [], diferencias: [], evidencias: [] };
const casoEntregado = { ...caso, estado: "entregado", acuerdos: [acuerdo], entregas: [entrega], evidencias: [evidencia] };
const motor = {
  ejecutar(caso, { liquidacionId }) {
    const documento = caso.liquidaciones.find(actual => actual.id === liquidacionId);
    return { estado: "completo", datos: {}, faltantes: [], advertencias: [],
      diferencias: documento?.aclaraciones?.cargo === "acordado" ? [] : [diferencia] };
  },
};
const comando = cambio => ({ tipo: "cambiar", cambio, idempotencia: "turno:4", casoId: "caso", revision: 9 });

test("valida las seis variantes de comando y todos los cambios", () => {
  const cambios = [
    { tipo: "editar_borrador", cantidadKg: { valor: 9000, certeza: "informado" } },
    { tipo: "guardar_oferta", oferta },
    { tipo: "guardar_acuerdo", acuerdo },
    { tipo: "guardar_entrega", entrega },
    { tipo: "guardar_liquidacion", liquidacion },
    { tipo: "aclarar_cargo", liquidacionId: liquidacion.id, lineaId: "cargo", respuesta: "acordado" },
    { tipo: "guardar_pago", pago },
    { tipo: "resolver_diferencia", diferenciaId: diferencia.id, estado: "resuelta" },
    { tipo: "adjuntar_evidencia", evidencia },
    { tipo: "recordatorio", fecha, activo: true },
    { tipo: "archivar" },
  ];
  for (const cambio of cambios) assert.equal(validarComando(comando(cambio)), true, cambio.tipo);
  for (const candidato of [
    { tipo: "crear", idempotencia: "crear:1" },
    { tipo: "consultar", consulta: { tipo: "documentos", casoId: "caso", desde: "2026-12-01", hasta: fecha } },
    { tipo: "analizar", casoId: "caso", analisis: { tipo: "simular", escenario: { rechazo: 0, flete: 0, precio: 300.5 } } },
    { tipo: "preparar_confirmacion", casoId: "caso", revision: 9, cambio: cambios[2] },
    { tipo: "confirmar", token: "opaco", idempotencia: "confirmar:1" },
  ]) assert.equal(validarComando(candidato), true, candidato.tipo);
});

test("rechaza campos extra, cantidades inseguras, montos fraccionarios y fechas civiles imposibles", () => {
  const invalidos = [
    { ...comando({ tipo: "archivar" }), actor: { sujeto: "otro" } },
    comando({ tipo: "guardar_oferta", oferta: { ...oferta, flete: { valor: 0.5, certeza: "confirmado" } } }),
    comando({ tipo: "guardar_oferta", oferta: { ...oferta, precio: null } }),
    comando({ tipo: "guardar_oferta", oferta: { ...oferta, rechazo: { valor: 4, certeza: "confirmado" } } }),
    comando({ tipo: "guardar_oferta", oferta: { ...oferta, cargos: [{ id: "cargo", concepto: "Comisión", tipo: "porcentaje", valor: 0.1 }] } }),
    comando({ tipo: "guardar_liquidacion", liquidacion: { ...liquidacion, kgRechazados: 4501 } }),
    comando({ tipo: "guardar_liquidacion", liquidacion: { ...liquidacion, lineas: [...liquidacion.lineas, ...liquidacion.lineas] } }),
    comando({ tipo: "guardar_pago", pago: { ...pago, monto: Number.MAX_SAFE_INTEGER + 1 } }),
    comando({ tipo: "recordatorio", fecha: "2025-02-29", activo: true }),
    comando({ tipo: "aclarar_cargo", liquidacionId: "liquidacion", lineaId: "__proto__", respuesta: "acordado" }),
    comando({ tipo: "adjuntar_evidencia", evidencia: { ...evidencia, url: "https://ejemplo.cl/privado" } }),
    { tipo: "consultar", consulta: { tipo: "detalle" } },
    { tipo: "analizar", casoId: "caso", analisis: { tipo: "simular", escenario: { flete: Infinity } } },
  ];
  for (const invalido of invalidos) assert.equal(validarComando(invalido), false);
});

test("preserva campos omitidos en oferta y versiones inmutables de acuerdos", () => {
  const sinOferta = aplicarCambio(caso, { tipo: "guardar_acuerdo", acuerdo });
  assert.equal(sinOferta.ok, false);
  const conOferta = aplicarCambio(caso, { tipo: "guardar_oferta", oferta: { ...oferta, flete: { valor: 0, certeza: "confirmado" } } }).caso;
  const conAcuerdo = aplicarCambio(conOferta, { tipo: "guardar_acuerdo", acuerdo }).caso;
  const editado = aplicarCambio(conAcuerdo, { tipo: "guardar_oferta", oferta: { id: oferta.id, comprador: "Otra compradora" } }).caso;
  assert.equal(editado.ofertas[0].precio.valor, 300.5);
  assert.equal(editado.ofertas[0].flete.valor, 0);
  assert.equal(editado.acuerdos[0].oferta.comprador, "Compradora");
  assert.equal(editado.estado, "acordado");
  assert.equal(editado.revision, caso.revision);
  assert.equal(editado.actualizadoEn, caso.actualizadoEn);
  assert.equal(aplicarCambio(editado, { tipo: "guardar_acuerdo", acuerdo: { ...acuerdo, id: "salto", version: 3 } }).codigo, "conflict");
  assert.equal(aplicarCambio(editado, { tipo: "guardar_acuerdo", acuerdo: { ...acuerdo, id: "segunda", version: 2 } }).caso.acuerdos.length, 2);
  assert.deepEqual(caso.ofertas, []);
});

test("confirma liquidación y diferencias en un snapshot y conserva las líneas al aclarar", () => {
  const conBorrador = aplicarCambio(casoEntregado, { tipo: "guardar_liquidacion", liquidacion: { ...liquidacion, confirmada: false } }).caso;
  assert.equal(aplicarCambio(conBorrador, { tipo: "guardar_liquidacion", liquidacion }).codigo, "unavailable");
  const confirmada = aplicarCambio(conBorrador, { tipo: "guardar_liquidacion", liquidacion }, motor).caso;
  assert.equal(confirmada.diferencias[0].id, diferencia.id);
  assert.deepEqual(confirmada.pagos, []);
  assert.equal(conBorrador.liquidaciones[0].confirmada, false);
  assert.equal(aplicarCambio(confirmada, { tipo: "guardar_liquidacion", liquidacion }, motor).codigo, "conflict");
  const aclarada = aplicarCambio(confirmada, { tipo: "aclarar_cargo", liquidacionId: liquidacion.id, lineaId: "cargo", respuesta: "acordado" }, motor).caso;
  assert.deepEqual(aclarada.liquidaciones[0].lineas, liquidacion.lineas);
  assert.equal(aclarada.liquidaciones[0].aclaraciones.cargo, "acordado");
  assert.deepEqual(aclarada.diferencias, []);
  assert.equal(confirmada.diferencias.length, 1);
});

test("rechaza referencias que no pertenecen al caso o a la liquidación", () => {
  assert.equal(aplicarCambio(caso, { tipo: "guardar_entrega", entrega: { ...entrega, evidenciaIds: ["fuera"] } }).ok, false);
  assert.equal(aplicarCambio(casoEntregado, { tipo: "guardar_liquidacion", liquidacion: { ...liquidacion, acuerdoVersion: 2 } }, motor).ok, false);
  assert.equal(aplicarCambio(casoEntregado, { tipo: "guardar_liquidacion", liquidacion: { ...liquidacion, entregaIds: ["fuera"] } }, motor).ok, false);
  assert.equal(aplicarCambio(casoEntregado, { tipo: "guardar_pago", pago }).ok, false);
  const activa = aplicarCambio(casoEntregado, { tipo: "guardar_liquidacion", liquidacion }, motor).caso;
  assert.equal(aplicarCambio(activa, { tipo: "aclarar_cargo", liquidacionId: liquidacion.id, lineaId: "fuera", respuesta: "acordado" }, motor).ok, false);
  assert.equal(aplicarCambio(activa, { tipo: "guardar_liquidacion", liquidacion: { ...liquidacion, id: "segunda" } }, motor).codigo, "conflict");
});

test("pago repetido no duplica, y solo un pago acreditado y vinculado aporta recupero", () => {
  const liquidado = aplicarCambio(casoEntregado, { tipo: "guardar_liquidacion", liquidacion }, motor).caso;
  const informado = { ...pago, diferenciaId: diferencia.id };
  const conPago = aplicarCambio(liquidado, { tipo: "guardar_pago", pago: informado }, motor).caso;
  assert.equal(aplicarCambio(conPago, { tipo: "guardar_pago", pago: informado }, motor).codigo, "conflict");
  const resolver = { tipo: "resolver_diferencia", diferenciaId: diferencia.id, estado: "resuelta", pagoId: pago.id };
  assert.equal(aplicarCambio(conPago, resolver).ok, false);
  const acreditado = { ...informado, estado: "documentado", evidenciaIds: [evidencia.id] };
  const conRespaldo = aplicarCambio(conPago, { tipo: "guardar_pago", pago: acreditado }, motor).caso;
  assert.equal(conRespaldo.pagos.length, 1);
  const resuelto = aplicarCambio(conRespaldo, resolver).caso;
  assert.equal(resuelto.diferencias[0].recuperado, 60000);
  assert.deepEqual(resuelto.diferencias[0].evidenciaIds, [evidencia.id]);
  assert.equal(conRespaldo.diferencias[0].recuperado, undefined);
});

test("archivar desactiva el recordatorio y conserva el historial", () => {
  const activo = aplicarCambio(casoEntregado, { tipo: "recordatorio", fecha, activo: true }).caso;
  assert.equal(activo.recordatorio.activo, true);
  const archivado = aplicarCambio(activo, { tipo: "archivar" }).caso;
  assert.equal(archivado.estado, "archivado");
  assert.equal(archivado.recordatorio.activo, false);
  assert.deepEqual(archivado.entregas, casoEntregado.entregas);
  assert.equal(aplicarCambio(archivado, { tipo: "recordatorio", fecha, activo: true }).codigo, "conflict");
});

test("conserva la nota y la recuperación parcial sin cerrar la diferencia", () => {
  const liquidado = aplicarCambio(casoEntregado, { tipo: "guardar_liquidacion", liquidacion }, motor).caso;
  const parcial = { ...pago, monto: 20000, diferenciaId: diferencia.id, estado: "documentado", evidenciaIds: [evidencia.id] };
  const conPago = aplicarCambio(liquidado, { tipo: "guardar_pago", pago: parcial }, motor).caso;
  const actualizado = aplicarCambio(conPago, { tipo: "resolver_diferencia", diferenciaId: diferencia.id,
    estado: "resuelta", pagoId: parcial.id, nota: "El comprador abonó una parte." }).caso;
  const [d] = actualizado.diferencias;
  assert.equal(d.recuperado, 20000);
  assert.equal(d.estado, "pendiente");
  assert.equal(d.seguimiento[0].nota, "El comprador abonó una parte.");
  assert.equal(aplicarCambio(actualizado, { tipo: "resolver_diferencia", diferenciaId: d.id, estado: "resuelta" }).ok, false);
});
