import type { Caso, Comando, Resultado } from "../../../lib/comercial/contrato";

import type { HistorialComprador } from "../../../lib/motor/historial";

type Regla = (valor: unknown) => boolean;
type Campos = Record<string, Regla>;
const objeto = (valor: unknown): valor is Record<string, unknown> =>
  typeof valor === "object" && valor !== null && !Array.isArray(valor);
const texto: Regla = v => typeof v === "string";
const id: Regla = v => typeof v === "string" && v.trim().length > 0;
const numero: Regla = v => typeof v === "number" && Number.isFinite(v);
const positivo: Regla = v => typeof v === "number" && Number.isFinite(v) && v >= 0;
const entero: Regla = v => Number.isSafeInteger(v);
const natural: Regla = v => entero(v) && positivo(v);
const fraccion: Regla = v => typeof v === "number" && v >= 0 && v <= 1;
const booleano: Regla = v => typeof v === "boolean";
const fecha: Regla = v => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
};
const instante: Regla = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) && Number.isFinite(Date.parse(v));
const enumera = (...valores: string[]): Regla => v => typeof v === "string" && valores.includes(v);
const lista = (regla: Regla): Regla => v => Array.isArray(v) && v.every(regla);
function forma(necesarios: Campos, opcionales: Campos = {}, estricta = false): Regla {
  return v => objeto(v) &&
    Object.entries(necesarios).every(([k, regla]) => regla(v[k])) &&
    Object.entries(opcionales).every(([k, regla]) => v[k] === undefined || regla(v[k])) &&
    (!estricta || Object.keys(v).every(k => Object.hasOwn(necesarios, k) || Object.hasOwn(opcionales, k)));
}
const certeza = enumera("informado", "estimado", "confirmado", "documentado");
const dato = (valor: Regla) => forma({ valor, certeza }, { evidenciaId: id });
const ids = lista(id);
const respaldo = enumera("agricultor", "compartido", "confirmacion_comprador");
const estadoDiferencia = enumera("pendiente", "aclarada", "solicitud_preparada", "enviada_informada", "resuelta");
const aclaracion = enumera("acordado", "no_acordado", "desconocido");
const cargo = forma({ id, concepto: texto, tipo: enumera("fijo", "por_kg", "porcentaje"), valor: numero },
  { base: enumera("aceptado", "entregado", "bruto"), incluidoEnLiquidacion: booleano });
const oferta = forma({ id, comprador: id }, {
  producto: texto, precio: dato(positivo), unidad: texto, kgPorUnidad: positivo, cantidadMaxKg: positivo,
  retiro: enumera("predio", "bodega"), flete: dato(natural), pagaSoloAceptado: booleano, rechazo: dato(fraccion),
  cargos: lista(cargo), cargosAclarados: booleano, plazoDias: natural, fechaPago: fecha, fechaRetiro: fecha,
  iva: enumera("incluido", "excluido", "desconocido"), notas: texto,
});
const acuerdo = forma({ id, version: natural, oferta, fecha, respaldo, evidenciaIds: ids }, { cantidadKg: dato(positivo) });
const entrega = forma({ id, fecha, evidenciaIds: ids }, { kg: positivo, folio: texto });
const linea = forma({ id, concepto: texto, monto: entero }, { cantidad: numero, unidad: texto, precio: numero });
const liquidacion = forma({ id, entregaIds: ids, lineas: lista(linea), confirmada: booleano, evidenciaIds: ids }, {
  acuerdoVersion: natural, fecha, folio: texto, comprador: texto, kgRecibidos: positivo, kgRechazados: positivo,
  totalLiquidado: entero, aclaraciones: v => objeto(v) && Object.values(v).every(aclaracion),
});
const pago = forma({ id, fecha, monto: natural, estado: enumera("informado", "documentado", "confirmado"), evidenciaIds: ids },
  { liquidacionId: id, referencia: texto, diferenciaId: id });
const diferencia = forma({ id, concepto: texto, sentido: enumera("desfavorable", "favorable", "incierto", "neutro"),
  lineaIds: ids, explicacion: texto, estado: estadoDiferencia, evidenciaIds: ids }, { monto: natural, recuperado: natural, seguimiento: lista(forma({ fecha: instante, estado: estadoDiferencia }, { nota: texto, pagoId: id })) });
const evidencia = forma({ id, tipo: enumera("audio", "texto", "foto", "pdf", "otro"), creadoEn: instante },
  { mensajeId: id, hash: texto, descripcion: texto });
const caso = forma({
  id, revision: natural, creadoEn: instante, actualizadoEn: instante, estado: enumera("borrador", "acordado", "entregado", "cerrado", "archivado"),
  ofertas: lista(oferta), acuerdos: lista(acuerdo), entregas: lista(entrega), liquidaciones: lista(liquidacion),
  pagos: lista(pago), diferencias: lista(diferencia), evidencias: lista(evidencia),
}, { producto: texto, cantidadKg: dato(positivo), recordatorio: forma({ fecha, activo: booleano }), notas: texto, legacyId: id });

function json(v: unknown): boolean {
  if (v === null || typeof v === "boolean" || typeof v === "string" || numero(v)) return true;
  if (Array.isArray(v)) return v.every(json);
  return objeto(v) && Object.getPrototypeOf(v) === Object.prototype && Object.values(v).every(json);
}
const dict: Regla = v => objeto(v) && json(v);
const fichaComprador = forma({
  comprador: id, operaciones: natural, productos: lista(texto), kilosPactados: positivo, muestrasKilos: natural, plazosDias: lista(natural),
  pagosEvaluables: natural, pagosEnFecha: natural, rechazos: lista(fraccion), diferenciasAbiertas: natural, diferenciasResueltas: natural,
  precios: lista(forma({ producto: texto, iva: enumera("incluido", "excluido"), minimoKg: positivo, maximoKg: positivo, muestras: natural })),
});
export const esHistorialComprador = (v: unknown): v is HistorialComprador => fichaComprador(v);
const resumen: Regla = v => dict(v) && forma({}, {
  vendidoConocido: entero, pagosInformados: entero, pagosDocumentados: entero, saldoConocido: entero, casosConSaldoIncierto: natural,
})(v);
const motor = forma({ estado: enumera("completo", "provisional", "faltan_datos"), datos: dict,
  faltantes: lista(texto), advertencias: lista(texto) }, { diferencias: lista(diferencia) });
const confirmacion = forma({ token: id, resumen: id, expiraEn: instante });
const exito = forma({ ok: v => v === true }, { caso, casos: lista(caso), datos: dict, motor, confirmacion, cursor: id });
export const esError = (v: unknown): v is Extract<Resultado, { ok: false }> =>
  forma({ ok: x => x === false, codigo: enumera("invalid", "no_auth", "not_found", "conflict", "needs_confirmation", "unavailable", "rate_limited"), mensaje: id }, { reintentarEn: natural })(v);

export function esConfirmacion(v: unknown): v is Extract<Resultado, { ok: true }> {
  return objeto(v) && v.ok === true && confirmacion(v.confirmacion);
}

export function esExito(v: unknown, comando: Comando): v is Extract<Resultado, { ok: true }> {
  if (!objeto(v) || !exito(v)) return false;
  const recibido = v.caso as Caso | undefined;
  switch (comando.tipo) {
    case "consultar":
      switch (comando.consulta.tipo) {
        case "detalle":
        case "documentos": return !!recibido && recibido.id === comando.consulta.casoId;
        case "resumen":
        case "pendientes": return Array.isArray(v.casos) && resumen(v.datos);
        default: return Array.isArray(v.casos);
      }
    case "analizar": return !!v.motor;
    case "preparar_confirmacion": return !!v.confirmacion;
    case "crear": return !!recibido;
    case "cambiar": return recibido?.id === comando.casoId;
    case "confirmar": return !!recibido;
  }
}

const consulta = forma({ tipo: enumera("listar", "detalle", "resumen", "pendientes", "compradores", "documentos") },
  { casoId: id, producto: texto, comprador: texto, desde: fecha, hasta: fecha, cursor: id, limite: natural }, true);
const analisis = forma({ tipo: enumera("evaluar", "comparar", "simular", "precio_minimo", "conciliar", "saldo", "distribuir") },
  { ofertaId: id, liquidacionId: id, escenario: dict }, true);
const cambios: Record<string, Regla> = {
  editar_borrador: forma({ tipo: texto }, { producto: id, cantidadKg: dato(positivo), notas: texto }, true),
  guardar_oferta: forma({ tipo: texto, oferta }, {}, true),
  guardar_acuerdo: forma({ tipo: texto, acuerdo }, {}, true),
  guardar_entrega: forma({ tipo: texto, entrega }, {}, true),
  guardar_liquidacion: forma({ tipo: texto, liquidacion }, {}, true),
  aclarar_cargo: forma({ tipo: texto, liquidacionId: id, lineaId: id, respuesta: aclaracion }, {}, true),
  guardar_pago: forma({ tipo: texto, pago }, {}, true),
  resolver_diferencia: forma({ tipo: texto, diferenciaId: id, estado: estadoDiferencia }, { pagoId: id, nota: texto }, true),
  adjuntar_evidencia: forma({ tipo: texto, evidencia }, {}, true),
  recordatorio: forma({ tipo: texto, fecha, activo: booleano }, {}, true),
  archivar: forma({ tipo: texto }, {}, true),
};
const cambio: Regla = v => objeto(v) && typeof v.tipo === "string" && Object.hasOwn(cambios, v.tipo) && cambios[v.tipo](v);
const comandos: Record<Comando["tipo"], Regla> = {
  consultar: forma({ tipo: texto, consulta }, {}, true),
  analizar: forma({ tipo: texto, casoId: id, analisis }, {}, true),
  crear: forma({ tipo: texto, idempotencia: id }, { producto: texto, cantidadKg: dato(positivo) }, true),
  cambiar: forma({ tipo: texto, casoId: id, revision: natural, idempotencia: id, cambio }, { confirmacion: forma({ token: id }) }, true),
  preparar_confirmacion: forma({ tipo: texto, casoId: id, revision: natural, cambio }, {}, true),
  confirmar: forma({ tipo: texto, idempotencia: id, token: id }, {}, true),
};
export const comandoValido = (v: Comando): boolean =>
  objeto(v) && Object.hasOwn(comandos, v.tipo) && comandos[v.tipo](v);
