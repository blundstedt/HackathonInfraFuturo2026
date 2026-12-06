import type { Cambio, Caso, Comando, Diferencia, Liquidacion, MotorComercial, Oferta, Pago, Resultado } from "../../comercial/contrato.ts";

type Validador = (valor: unknown) => boolean;
type Campos = Record<string, Validador>;
const propio = (objeto: object, clave: string) => Object.prototype.hasOwnProperty.call(objeto, clave);
const objeto = (valor: unknown): valor is Record<string, unknown> =>
  valor !== null && typeof valor === "object" && [Object.prototype, null].includes(Object.getPrototypeOf(valor));
const entero = (valor: unknown): valor is number => typeof valor === "number" && Number.isSafeInteger(valor);
const numero = (valor: unknown): valor is number =>
  typeof valor === "number" && Number.isFinite(valor) && Math.abs(valor) <= Number.MAX_SAFE_INTEGER;
const positivo = (valor: unknown) => numero(valor) && valor > 0;
const noNegativo = (valor: unknown) => numero(valor) && valor >= 0;
const enteroNoNegativo = (valor: unknown) => entero(valor) && valor >= 0;
const enteroPositivo = (valor: unknown) => entero(valor) && valor > 0;
const fraccion = (valor: unknown) => numero(valor) && valor >= 0 && valor <= 1;
const texto = (valor: unknown): valor is string => typeof valor === "string" && !!valor.trim();
const seguro = (clave: string) => clave !== "__proto__" && clave !== "constructor" && clave !== "prototype";
const id = (valor: unknown): valor is string =>
  texto(valor) && valor === valor.trim() && !/[\x00-\x1f\x7f]/.test(valor) && seguro(valor);
const booleano = (valor: unknown) => typeof valor === "boolean";
const opcion = (...valores: string[]): Validador => valor => typeof valor === "string" && valores.includes(valor);

function campos(valor: unknown, obligatorios: Campos, opcionales: Campos = {}): valor is Record<string, unknown> {
  return objeto(valor) &&
    Object.entries(obligatorios).every(([clave, validar]) => propio(valor, clave) && validar(valor[clave])) &&
    Object.keys(valor).every(clave => propio(obligatorios, clave) || (propio(opcionales, clave) && opcionales[clave](valor[clave])));
}

const esquema = (obligatorios: Campos, opcionales?: Campos): Validador => valor => campos(valor, obligatorios, opcionales);

function fecha(valor: unknown): valor is string {
  if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const civil = new Date(valor + "T00:00:00Z");
  return Number.isFinite(civil.getTime()) && civil.toISOString().slice(0, 10) === valor;
}

const instante = (valor: unknown) => typeof valor === "string" &&
  /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(valor) &&
  fecha(valor.slice(0, 10)) && Number.isFinite(Date.parse(valor));

const dato = (validar: Validador) => esquema({
  valor: validar, certeza: opcion("informado", "estimado", "confirmado", "documentado"),
}, { evidenciaId: id });
const ids = (valor: unknown) => Array.isArray(valor) && Array.from(valor).every(id) && new Set(valor).size === valor.length;
const estadoDiferencia = opcion("pendiente", "aclarada", "solicitud_preparada", "enviada_informada", "resuelta");
const aclaracion = opcion("acordado", "no_acordado", "desconocido");

function todosConId(valor: unknown, validar: Validador) {
  return Array.isArray(valor) && Array.from(valor).every(validar) && new Set(valor.map(item => item.id)).size === valor.length;
}

function cargo(valor: unknown) {
  return campos(valor, { id, concepto: texto, tipo: opcion("fijo", "por_kg", "porcentaje"), valor: noNegativo }, {
    base: opcion("aceptado", "entregado", "bruto"), incluidoEnLiquidacion: booleano,
  }) && (
    valor.tipo === "fijo" ? enteroNoNegativo(valor.valor) && valor.base === undefined
      : valor.tipo === "porcentaje" ? fraccion(valor.valor) && valor.base === "bruto"
        : valor.base === "aceptado" || valor.base === "entregado"
  );
}

const oferta = esquema({ id, comprador: texto }, {
  producto: texto, precio: dato(positivo), unidad: texto, kgPorUnidad: positivo, cantidadMaxKg: positivo,
  retiro: opcion("predio", "bodega"), flete: dato(enteroNoNegativo), pagaSoloAceptado: booleano,
  rechazo: dato(fraccion), cargos: valor => todosConId(valor, cargo), cargosAclarados: booleano, plazoDias: enteroNoNegativo,
  fechaPago: fecha, fechaRetiro: fecha, iva: opcion("incluido", "excluido", "desconocido"), notas: texto,
});
const acuerdo = esquema({
  id, version: enteroPositivo, oferta, fecha, respaldo: opcion("agricultor", "compartido", "confirmacion_comprador"), evidenciaIds: ids,
}, { cantidadKg: dato(positivo) });
const entrega = esquema({ id, fecha, evidenciaIds: ids }, { kg: positivo, folio: texto });
const linea = esquema({ id, concepto: texto, monto: entero }, { cantidad: noNegativo, unidad: texto, precio: numero });
const aclaraciones: Validador = valor => objeto(valor) && Object.entries(valor).every(([clave, info]) => id(clave) && aclaracion(info));
function liquidacion(valor: unknown) {
  return campos(valor, {
    id, entregaIds: ids, lineas: v => todosConId(v, linea), confirmada: booleano, evidenciaIds: ids,
  }, {
    acuerdoVersion: enteroPositivo, fecha, folio: texto, comprador: texto, kgRecibidos: positivo, kgRechazados: noNegativo,
    totalLiquidado: enteroNoNegativo, aclaraciones,
  }) && (!numero(valor.kgRecibidos) || !numero(valor.kgRechazados) || valor.kgRechazados <= valor.kgRecibidos);
}
const pago = esquema({
  id, fecha, monto: enteroPositivo, estado: opcion("informado", "documentado", "confirmado"), evidenciaIds: ids,
}, { liquidacionId: id, referencia: texto, diferenciaId: id });
const evidencia = esquema({ id, tipo: opcion("audio", "texto", "foto", "pdf", "otro"), creadoEn: instante },
  { mensajeId: id, hash: id, descripcion: texto });

const porTipoCambio: Record<Cambio["tipo"], Validador> = {
  editar_borrador: esquema({ tipo: texto }, { producto: texto, cantidadKg: dato(positivo), notas: texto }),
  guardar_oferta: esquema({ tipo: texto, oferta }),
  guardar_acuerdo: esquema({ tipo: texto, acuerdo }),
  guardar_entrega: esquema({ tipo: texto, entrega }),
  guardar_liquidacion: esquema({ tipo: texto, liquidacion }),
  aclarar_cargo: esquema({ tipo: texto, liquidacionId: id, lineaId: id, respuesta: aclaracion }),
  guardar_pago: esquema({ tipo: texto, pago }),
  resolver_diferencia: esquema({ tipo: texto, diferenciaId: id, estado: estadoDiferencia }, { pagoId: id, nota: texto }),
  adjuntar_evidencia: esquema({ tipo: texto, evidencia }),
  recordatorio: esquema({ tipo: texto, fecha, activo: booleano }),
  archivar: esquema({ tipo: texto }),
};

function porTipo(valor: unknown, validadores: Record<string, Validador>) {
  return objeto(valor) && typeof valor.tipo === "string" && propio(validadores, valor.tipo) && validadores[valor.tipo](valor);
}

const validarCambio = (valor: unknown): valor is Cambio => porTipo(valor, porTipoCambio);
const tipoConsulta = opcion("listar", "detalle", "resumen", "pendientes", "compradores", "documentos");
function cursorComercial(valor: unknown) {
  if (typeof valor !== "string" || valor.length > 512) return false;
  try {
    const partes: unknown = JSON.parse(valor);
    return Array.isArray(partes) && partes.length === 2 && instante(partes[0]) && id(partes[1]);
  } catch { return false; }
}
function consulta(valor: unknown) {
  return campos(valor, { tipo: tipoConsulta }, {
    casoId: id, producto: texto, comprador: texto, desde: fecha, hasta: fecha, cursor: cursorComercial, limite: n => enteroPositivo(n) && Number(n) <= 100,
  }) && (!(valor.tipo === "detalle" || valor.tipo === "documentos") || id(valor.casoId)) &&
    (!fecha(valor.desde) || !fecha(valor.hasta) || valor.desde <= valor.hasta);
}

function json(valor: unknown, profundidad = 0): boolean {
  if (profundidad > 20) return false;
  if (valor === null || typeof valor === "string" || typeof valor === "boolean") return true;
  if (typeof valor === "number") return Number.isFinite(valor);
  if (Array.isArray(valor)) return Array.from(valor).every(item => json(item, profundidad + 1));
  return objeto(valor) && Object.entries(valor).every(([clave, item]) => seguro(clave) && json(item, profundidad + 1));
}

const camposEscenario: Campos = {
  ofertaId: id, alternativaId: id, precio: positivo, flete: enteroNoNegativo, rechazo: fraccion, cantidadKg: positivo,
  cargos: valor => todosConId(valor, cargo), objetivoNeto: entero, mermaKg: noNegativo,
  costoDiarioDeEspera: noNegativo, diasDeEspera: enteroNoNegativo,
};
const escenario: Validador = valor => objeto(valor) && json(valor) && Object.entries(valor).every(([clave, item]) =>
  !propio(camposEscenario, clave) || camposEscenario[clave](item));
const analisis = esquema({
  tipo: opcion("evaluar", "comparar", "simular", "precio_minimo", "conciliar", "saldo", "distribuir"),
}, { ofertaId: id, liquidacionId: id, escenario });

const porTipoComando: Record<Comando["tipo"], Validador> = {
  consultar: esquema({ tipo: texto, consulta }),
  analizar: esquema({ tipo: texto, casoId: id, analisis }),
  crear: esquema({ tipo: texto, idempotencia: id }, { producto: texto, cantidadKg: dato(positivo) }),
  cambiar: esquema({ tipo: texto, casoId: id, revision: enteroNoNegativo, idempotencia: id, cambio: validarCambio },
    { confirmacion: esquema({ token: id }) }),
  preparar_confirmacion: esquema({ tipo: texto, casoId: id, revision: enteroNoNegativo, cambio: validarCambio }),
  confirmar: esquema({ tipo: texto, token: id, idempotencia: id }),
};

export function validarComando(valor: unknown): valor is Comando {
  return porTipo(valor, porTipoComando);
}

type ErrorCambio = Extract<Resultado, { ok: false }>;
const error = (mensaje: string, codigo: ErrorCambio["codigo"] = "invalid"): ErrorCambio => ({ ok: false, codigo, mensaje });
const actualizado = (caso: Caso): Resultado => ({ ok: true, caso });
const contiene = (elementos: { id: string }[], buscado: string) => elementos.some(elemento => elemento.id === buscado);
const reemplazar = <T extends { id: string }>(elementos: T[], nuevo: T): T[] =>
  contiene(elementos, nuevo.id) ? elementos.map(elemento => elemento.id === nuevo.id ? nuevo : elemento) : [...elementos, nuevo];
const evidenciasPropias = (caso: Caso, referencias: readonly (string | undefined)[]) =>
  referencias.every(ref => ref === undefined || contiene(caso.evidencias, ref));
const evidenciasOferta = (oferta: Oferta) => [oferta.precio?.evidenciaId, oferta.flete?.evidenciaId, oferta.rechazo?.evidenciaId];

function calcularDiferencias(caso: Caso, liquidacionId: string, motor: MotorComercial) {
  return motor.ejecutar(caso, { tipo: "conciliar", liquidacionId }).diferencias ?? [];
}

function conciliarCambio(
  anterior: Caso, caso: Caso, liquidacion: Liquidacion, motor?: MotorComercial,
): Resultado {
  if (!liquidacion.confirmada) return actualizado(caso);
  if (!motor) return error("El motor comercial no está disponible para revisar esta liquidación.", "unavailable");
  try {
    const previa = anterior.liquidaciones.find(actual => actual.id === liquidacion.id);
    const idsPrevios = new Set(previa?.confirmada ? calcularDiferencias(anterior, previa.id, motor).map(d => d.id) : []);
    const calculadas = calcularDiferencias(caso, liquidacion.id, motor);
    if (new Set(calculadas.map(d => d.id)).size !== calculadas.length) {
      return error("El motor devolvió diferencias duplicadas.", "unavailable");
    }
    const existentes = new Map(caso.diferencias.map(d => [d.id, d]));
    for (const diferencia of calculadas) {
      const registrada = existentes.get(diferencia.id);
      existentes.set(diferencia.id, {
        ...diferencia,
        ...(registrada ? {
          estado: registrada.estado,
          ...(registrada.seguimiento ? { seguimiento: registrada.seguimiento } : {}),
          evidenciaIds: [...new Set([...registrada.evidenciaIds, ...diferencia.evidenciaIds])],
          ...(registrada.recuperado !== undefined ? { recuperado: registrada.recuperado } : {}),
        } : {}),
      });
      idsPrevios.delete(diferencia.id);
    }
    for (const id of idsPrevios) {
      const previa = existentes.get(id);
      const tieneAbono = caso.pagos.some(abono => abono.diferenciaId === id);
      // Los hallazgos reclamados y los que tienen abono conservan su historial.
      if (previa?.estado === "pendiente" && !tieneAbono && previa.recuperado === undefined) existentes.delete(id);
    }
    return actualizado({ ...caso, diferencias: [...existentes.values()] });
  } catch {
    return error("No se pudo revisar esta liquidación con el motor comercial.", "unavailable");
  }
}

function guardarLiquidacion(caso: Caso, liquidacion: Liquidacion, motor?: MotorComercial): Resultado {
  const anterior = caso.liquidaciones.find(actual => actual.id === liquidacion.id);
  if (anterior?.confirmada) return error("La liquidación confirmada se conserva como registro original.", "conflict");
  if (liquidacion.acuerdoVersion !== undefined && !caso.acuerdos.some(acuerdo => acuerdo.version === liquidacion.acuerdoVersion)) {
    return error("La versión del acuerdo no pertenece a este caso.");
  }
  if (!evidenciasPropias(caso, liquidacion.evidenciaIds) || !liquidacion.entregaIds.every(ref => contiene(caso.entregas, ref))) {
    return error("Las entregas y evidencias deben pertenecer a este caso.");
  }
  if (Object.keys(liquidacion.aclaraciones ?? {}).some(ref => !contiene(liquidacion.lineas, ref))) {
    return error("Las aclaraciones deben corresponder a líneas de esta liquidación.");
  }
  if (liquidacion.confirmada && caso.liquidaciones.some(actual =>
    actual.id !== liquidacion.id && actual.confirmada && actual.entregaIds.some(ref => liquidacion.entregaIds.includes(ref)))) {
    return error("Una entrega ya está vinculada a otra liquidación confirmada.", "conflict");
  }
  const siguiente = { ...caso, liquidaciones: reemplazar(caso.liquidaciones, liquidacion) };
  return conciliarCambio(caso, siguiente, liquidacion, motor);
}

function guardarPago(caso: Caso, pago: Pago, motor?: MotorComercial): Resultado {
  if (pago.liquidacionId !== undefined && !contiene(caso.liquidaciones, pago.liquidacionId)) {
    return error("La liquidación vinculada al pago no pertenece a este caso.");
  }
  if (pago.diferenciaId !== undefined && !contiene(caso.diferencias, pago.diferenciaId)) {
    return error("La diferencia vinculada al pago no pertenece a este caso.");
  }
  if (pago.liquidacionId && pago.diferenciaId) {
    if (!motor) return error("El motor comercial no está disponible para verificar a qué liquidación corresponde la diferencia.", "unavailable");
    try {
      if (!contiene(calcularDiferencias(caso, pago.liquidacionId, motor), pago.diferenciaId)) {
        return error("La diferencia vinculada al pago no corresponde a esta liquidación.");
      }
    } catch {
      return error("No se pudo verificar la diferencia vinculada al pago.", "unavailable");
    }
  }
  if (!evidenciasPropias(caso, pago.evidenciaIds) || (pago.estado !== "informado" && !pago.evidenciaIds.length)) {
    return error("El pago documentado o confirmado requiere evidencia de este mismo caso.");
  }
  const existente = caso.pagos.find(actual => actual.id === pago.id);
  if (existente) {
    const orden: Pago["estado"][] = ["informado", "documentado", "confirmado"];
    const mismosDatos = existente.monto === pago.monto && existente.fecha === pago.fecha &&
      existente.liquidacionId === pago.liquidacionId && existente.diferenciaId === pago.diferenciaId &&
      existente.referencia === pago.referencia && existente.evidenciaIds.every(ref => pago.evidenciaIds.includes(ref));
    if (!mismosDatos || orden.indexOf(pago.estado) <= orden.indexOf(existente.estado)) {
      return error("El ID del pago ya está registrado. Solo se permite mejorar su grado de respaldo.", "conflict");
    }
  }
  return actualizado({ ...caso, pagos: reemplazar(caso.pagos, pago) });
}

function resolverDiferencia(caso: Caso, cambio: Extract<Cambio, { tipo: "resolver_diferencia" }>): Resultado {
  const diferencia = caso.diferencias.find(actual => actual.id === cambio.diferenciaId);
  if (!diferencia) return error("La diferencia no pertenece a este caso.");
  if (diferencia.estado === "resuelta" && cambio.estado !== "resuelta") {
    return error("La diferencia ya está resuelta.", "conflict");
  }
  const resuelta: Diferencia = { ...diferencia, estado: cambio.estado };
  if (cambio.pagoId !== undefined) {
    const pago = caso.pagos.find(actual => actual.id === cambio.pagoId);
    if (cambio.estado !== "resuelta" || diferencia.sentido !== "desfavorable" || !diferencia.monto ||
        !pago || pago.estado === "informado" || pago.diferenciaId !== diferencia.id || !pago.evidenciaIds.length ||
        !evidenciasPropias(caso, pago.evidenciaIds)) {
      return error("Para registrar un recupero, indica un pago acreditado y vinculado a esta diferencia desfavorable.");
    }
    const acreditados = [...new Map(caso.pagos.filter(actual => actual.diferenciaId === diferencia.id &&
      actual.estado !== "informado" && actual.evidenciaIds.length && evidenciasPropias(caso, actual.evidenciaIds))
      .map(actual => [actual.id, actual])).values()];
    const monto = diferencia.monto;
    const total = acreditados.reduce((suma, abono) => suma + Math.min(monto - suma, abono.monto), 0);
    resuelta.recuperado = total;
    if (total < monto) resuelta.estado = diferencia.estado === "resuelta" || diferencia.estado === "aclarada"
      ? "pendiente" : diferencia.estado;
    resuelta.evidenciaIds = [...new Set([...resuelta.evidenciaIds, ...acreditados.flatMap(abono => abono.evidenciaIds)])];
  }
  if (cambio.estado === "resuelta" && !cambio.pagoId && (diferencia.recuperado ?? 0) > 0 &&
      (diferencia.recuperado ?? 0) < (diferencia.monto ?? 0) && !cambio.nota?.trim()) {
    return error("Explica cómo se aclaró el importe restante antes de cerrar la diferencia.");
  }
  resuelta.seguimiento = [...(diferencia.seguimiento ?? []), {
    fecha: new Date().toISOString(), estado: resuelta.estado,
    ...(cambio.nota ? { nota: cambio.nota.trim() } : {}), ...(cambio.pagoId ? { pagoId: cambio.pagoId } : {}),
  }];
  return actualizado({ ...caso, diferencias: reemplazar(caso.diferencias, resuelta) });
}

export function aplicarCambio(caso: Caso, cambio: Cambio, motor?: MotorComercial): Resultado {
  if (!validarCambio(cambio)) return error("Revisa los campos de esta operación.");
  if (caso.estado === "archivado") return error("El caso está archivado.", "conflict");
  switch (cambio.tipo) {
    case "editar_borrador": {
      if (caso.estado !== "borrador") return error("Solo se puede editar un caso en borrador.", "conflict");
      if (!evidenciasPropias(caso, [cambio.cantidadKg?.evidenciaId])) return error("La evidencia no pertenece a este caso.");
      const { producto, cantidadKg, notas } = cambio;
      return actualizado({
        ...caso,
        ...(producto !== undefined ? { producto } : {}),
        ...(cantidadKg !== undefined ? { cantidadKg } : {}),
        ...(notas !== undefined ? { notas } : {}),
      });
    }
    case "guardar_oferta": {
      if (!evidenciasPropias(caso, evidenciasOferta(cambio.oferta))) return error("La evidencia de la oferta no pertenece a este caso.");
      const anterior = caso.ofertas.find(actual => actual.id === cambio.oferta.id);
      return actualizado({ ...caso, ofertas: reemplazar(caso.ofertas, { ...anterior, ...cambio.oferta }) });
    }
    case "guardar_acuerdo": {
      const { acuerdo } = cambio;
      if (!contiene(caso.ofertas, acuerdo.oferta.id)) return error("La oferta del acuerdo no pertenece a este caso.");
      if (!evidenciasPropias(caso, [...acuerdo.evidenciaIds, acuerdo.cantidadKg?.evidenciaId, ...evidenciasOferta(acuerdo.oferta)])) {
        return error("La evidencia del acuerdo no pertenece a este caso.");
      }
      const siguienteVersion = caso.acuerdos.reduce((maxima, actual) => Math.max(maxima, actual.version), 0) + 1;
      if (contiene(caso.acuerdos, acuerdo.id) || acuerdo.version !== siguienteVersion) {
        return error("El acuerdo debe tener un ID nuevo y la siguiente versión del caso.", "conflict");
      }
      const estado = caso.estado === "borrador" ? "acordado" : caso.estado;
      return actualizado({ ...caso, estado, acuerdos: [...caso.acuerdos, acuerdo] });
    }
    case "guardar_entrega": {
      if (!evidenciasPropias(caso, cambio.entrega.evidenciaIds)) return error("La evidencia de la entrega no pertenece a este caso.");
      if (contiene(caso.entregas, cambio.entrega.id)) return error("El ID de la entrega ya está registrado.", "conflict");
      const estado = caso.estado === "cerrado" ? "cerrado" : "entregado";
      return actualizado({ ...caso, estado, entregas: [...caso.entregas, cambio.entrega] });
    }
    case "guardar_liquidacion":
      return guardarLiquidacion(caso, cambio.liquidacion, motor);
    case "aclarar_cargo": {
      const liquidacion = caso.liquidaciones.find(actual => actual.id === cambio.liquidacionId);
      if (!liquidacion || !contiene(liquidacion.lineas, cambio.lineaId)) return error("La línea no pertenece a esta liquidación.");
      const aclarada = { ...liquidacion, aclaraciones: { ...liquidacion.aclaraciones, [cambio.lineaId]: cambio.respuesta } };
      return conciliarCambio(caso, { ...caso, liquidaciones: reemplazar(caso.liquidaciones, aclarada) }, aclarada, motor);
    }
    case "guardar_pago":
      return guardarPago(caso, cambio.pago, motor);
    case "resolver_diferencia":
      return resolverDiferencia(caso, cambio);
    case "adjuntar_evidencia":
      if (contiene(caso.evidencias, cambio.evidencia.id)) return error("El ID de la evidencia ya está registrado.", "conflict");
      return actualizado({ ...caso, evidencias: [...caso.evidencias, cambio.evidencia] });
    case "recordatorio":
      if (cambio.activo && !caso.acuerdos.length) return error("Confirma el trato antes de activar un recordatorio.");
      return actualizado({ ...caso, recordatorio: { fecha: cambio.fecha, activo: cambio.activo } });
    case "archivar": {
      const siguiente: Caso = { ...caso, estado: "archivado" };
      if (caso.recordatorio) siguiente.recordatorio = { ...caso.recordatorio, activo: false };
      return actualizado(siguiente);
    }
  }
}
