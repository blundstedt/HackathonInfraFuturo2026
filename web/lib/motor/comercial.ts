import type { Analisis, Cargo, Caso, Dict, MotorComercial, Oferta, ResultadoMotor } from "../comercial/contrato";
import { auditar } from "./auditoria.ts";
import { calcularOferta, datoValido, numero } from "./calculo-oferta.ts";
import { crucesEnvolvente } from "./envolvente.ts";

const incompleto = (mensaje: string): ResultadoMotor => ({
  estado: "faltan_datos", datos: {}, faltantes: [mensaje], advertencias: [],
});

function prepararEscenario(original: Oferta, escenario: Dict) {
  const oferta = { ...original };
  for (const clave of ["precio", "flete", "rechazo"] as const) {
    const valor = escenario[clave];
    if (valor === undefined) continue;
    if (!numero(valor) || valor < 0 || (clave === "precio" && valor === 0)
      || (clave === "rechazo" && valor > 1) || (clave === "flete" && !Number.isSafeInteger(valor))) return;
    oferta[clave] = { valor, certeza: "estimado" };
  }
  if (escenario.cargos !== undefined) {
    if (!Array.isArray(escenario.cargos) || escenario.cargos.some(c => !c || typeof c !== "object" || Array.isArray(c))) return;
    const cargos = escenario.cargos as unknown as Cargo[];
    const claves = ["id", "concepto", "tipo", "valor", "base", "incluidoEnLiquidacion"];
    if (cargos.some(c => Object.keys(c).some(k => !claves.includes(k)) || typeof c.id !== "string"
      || typeof c.concepto !== "string" || !numero(c.valor) || !["fijo", "por_kg", "porcentaje"].includes(c.tipo)
      || (c.base !== undefined && !["aceptado", "entregado", "bruto"].includes(c.base))
      || (c.incluidoEnLiquidacion !== undefined && typeof c.incluidoEnLiquidacion !== "boolean"))) return;
    oferta.cargos = cargos;
    oferta.cargosAclarados = true;
  }
  if ("costoDiarioDeEspera" in escenario || "diasDeEspera" in escenario) {
    const costo = escenario.costoDiarioDeEspera;
    const dias = escenario.diasDeEspera;
    if (!numero(costo) || costo < 0 || !numero(dias) || !Number.isSafeInteger(dias) || dias < 0 || !Number.isSafeInteger(Math.round(costo * dias))) return;
    oferta.cargos = [...(oferta.cargos ?? []), { id: "escenario-espera", concepto: "Costo de espera indicado", tipo: "fijo", valor: Math.round(costo * dias) }];
  }
  return oferta;
}

// Se busca en centésimas. Para una tasa total de 0 a 100% sobre el bruto entero,
// cada peso adicional de bruto incrementa el costo redondeado en cero o un peso.
function buscarPrecio(oferta: Oferta, kilos: number | undefined, objetivo: number) {
  const netoPara = (centavos: number) => calcularOferta({
    ...oferta, precio: { valor: centavos / 100, certeza: "confirmado" },
  }, kilos, datoValido(oferta.rechazo));
  const base = netoPara(1);
  const tasa = (oferta.cargos ?? []).reduce((total, c) => total + (c.tipo === "porcentaje" ? c.valor : 0), 0);
  if (base.neto === undefined || tasa > 1) return;
  const alcanzaOLimite = (centavos: number) => {
    const neto = netoPara(centavos).fila.neto;
    return !numero(neto) || neto >= objetivo;
  };
  let inferior = 1;
  let superior = 1;
  while (!alcanzaOLimite(superior) && superior < Number.MAX_SAFE_INTEGER) {
    superior = Math.min(Number.MAX_SAFE_INTEGER, superior * 2);
  }
  while (inferior < superior) {
    const medio = inferior + Math.floor((superior - inferior) / 2);
    if (alcanzaOLimite(medio)) superior = medio;
    else inferior = medio + 1;
  }
  const fila = netoPara(inferior).fila;
  if (numero(fila.neto) && fila.neto >= objetivo) return { precio: inferior / 100, supuestos: base.supuestos };
}

function comparables(ofertas: Oferta[], caso: Caso) {
  const bases = new Set(ofertas.map(o => o.iva ?? "desconocido"));
  const productos = new Set(ofertas.map(o => (o.producto ?? caso.producto ?? "").trim().toLowerCase()));
  const motivos: string[] = [];
  if (ofertas.length > 1 && (bases.size > 1 || bases.has("desconocido"))) motivos.push("Confirma que los precios tengan la misma base de IVA.");
  if (ofertas.length > 1 && (productos.size > 1 || productos.has(""))) motivos.push("Confirma que las ofertas sean del mismo producto.");
  return motivos;
}

function evaluar(caso: Caso, analisis: Analisis): ResultadoMotor {
  const escenario = analisis.escenario ?? {};
  if (Object.values(escenario).some(v => v === null || v === undefined)) return incompleto("Completa u omite los campos desconocidos del escenario.");
  if (typeof escenario !== "object" || Array.isArray(escenario)) return incompleto("Revisa el escenario.");
  const simulacion = analisis.tipo === "simular";
  const minimo = analisis.tipo === "precio_minimo";
  const objetivoId = escenario.ofertaId ?? analisis.ofertaId;
  if (analisis.ofertaId && escenario.ofertaId && analisis.ofertaId !== escenario.ofertaId) return incompleto("La oferta del escenario es ambigua.");
  if ((simulacion || minimo || objetivoId !== undefined) && !caso.ofertas.some(o => o.id === objetivoId)) return incompleto("Indica una oferta existente.");
  const permitidas = ["cantidadKg", "precio", "flete", "rechazo", "cargos", "ofertaId", ...(simulacion ? ["mermaKg", "costoDiarioDeEspera", "diasDeEspera"] : []), ...(minimo ? ["objetivoNeto", "alternativaId"] : [])];
  if (Object.keys(escenario).some(k => !permitidas.includes(k)) || (!simulacion && !minimo && Object.keys(escenario).length)) return incompleto("Escenario no compatible.");
  const cantidad = escenario.cantidadKg ?? datoValido(caso.cantidadKg);
  if ("cantidadKg" in escenario && (!numero(escenario.cantidadKg) || escenario.cantidadKg <= 0)) return incompleto("Indica una cantidad de kilos válida.");
  const kg = numero(cantidad) ? cantidad : undefined;
  const merma = escenario.mermaKg;
  if (merma !== undefined && (!numero(merma) || merma < 0 || kg === undefined || merma >= kg)) return incompleto("Indica kilos de pérdida inferiores a la cantidad disponible.");
  const ofertas: Oferta[] = [];
  for (const original of caso.ofertas) {
    if (analisis.tipo === "evaluar" && objetivoId && original.id !== objetivoId) continue;
    if (minimo && original.id !== objetivoId && (escenario.objetivoNeto !== undefined || (escenario.alternativaId !== undefined && original.id !== escenario.alternativaId))) continue;
    const oferta = original.id === objetivoId ? prepararEscenario(original, escenario) : original;
    if (!oferta) return incompleto("Revisa los valores del escenario.");
    if (!oferta.id?.trim() || ofertas.some(o => o.id === oferta.id)) return incompleto("Cada oferta necesita un identificador único.");
    ofertas.push(oferta);
  }
  if (!ofertas.length) return incompleto("Agrega una oferta.");
  const advertencias: string[] = [];
  const faltantes: string[] = [];
  const resultados = ofertas.map(oferta => {
    const rechazo = datoValido(oferta.rechazo);
    const kgVenta = oferta.id === objetivoId && numero(merma) && kg !== undefined ? kg - merma : kg;
    const actual = calcularOferta(oferta, kgVenta, rechazo);
    if (oferta.id === objetivoId && numero(merma)) actual.supuestos.push("merma previa a la entrega de " + merma + " kg");
    if (oferta.id === objetivoId && escenario.diasDeEspera !== undefined) actual.supuestos.push("costo diario y días de espera indicados");
    if (escenario.cantidadKg !== undefined || caso.cantidadKg?.certeza === "estimado") actual.supuestos.push("cantidad de kilos estimada");
    if (simulacion && oferta.id === objetivoId) actual.supuestos.push("condiciones hipotéticas del escenario");
    const extremos = [0, 1].map(r => calcularOferta(oferta, kgVenta, r));
    if (rechazo === undefined && !oferta.rechazo && extremos.every(e => numero(e.fila.neto)) && actual.neto === undefined) {
      const netos = extremos.map(e => Number(e.fila.neto));
      actual.fila.netoMin = Math.min(...netos);
      actual.fila.netoMax = Math.max(...netos);
      actual.supuestos.push("extremos ilustrativos con 0% y 100% de rechazo");
    }
    faltantes.push(...actual.faltantes.map(f => oferta.id + ": " + f));
    return { oferta, actual, extremos };
  });
  const motivos = comparables(ofertas, caso);
  if (new Set(ofertas.filter(o => o.pagaSoloAceptado).map(o => datoValido(o.rechazo))).size > 1) {
    advertencias.push("Cada neto usa el rechazo indicado por ese comprador.");
  }
  const filas = resultados.map(r => r.actual.fila);
  const netos = filas.map(f => f.neto).filter(numero);
  const mejoresIds = !faltantes.length && !motivos.length ? filas.filter(f => f.neto === Math.max(...netos)).map(f => f.ofertaId) : [];
  const rectas = resultados.flatMap(({ oferta, extremos: [a, b] }) =>
    a.neto !== undefined && b.neto !== undefined ? [{ ofertaId: oferta.id, netoSinRechazo: a.neto, netoConTodoRechazado: b.neto }] : []);
  const umbrales: Dict[] = [];
  if (rectas.length === ofertas.length && !motivos.length) {
    for (const cruce of crucesEnvolvente(rectas)) {
      for (const [i, ofertaId] of cruce.ofertasIds.entries()) {
        for (const alternativaId of cruce.ofertasIds.slice(i + 1)) umbrales.push({ ofertaId, alternativaId, rechazo: cruce.rechazo });
      }
    }
  }
  if (umbrales.length) advertencias.push("Los umbrales suponen el mismo porcentaje de rechazo para todas las ofertas.");
  const datos: Dict = { ofertas: filas, mejoresIds, umbrales };
  const basesConocidas = new Set(ofertas.map(o => o.iva).filter(b => b === "incluido" || b === "excluido"));
  if (!faltantes.length && motivos.length === 1 && motivos[0].includes("IVA") && basesConocidas.size <= 1 && netos.length === filas.length) {
    datos.condicionComparacion = "Si todos los precios tienen la misma base de IVA";
    datos.mejoresCondicionalesIds = filas.filter(f => f.neto === Math.max(...netos)).map(f => f.ofertaId);
    advertencias.unshift("Confirma con los compradores si todos los precios incluyen IVA o todos lo excluyen.");
  }
  if (simulacion) datos.escenario = structuredClone({ ...escenario, ofertaId: String(objetivoId) });
  if (minimo) {
    const elegida = ofertas.find(o => o.id === objetivoId)!;
    const alternativas = filas.filter(f => f.ofertaId !== objetivoId && (escenario.alternativaId === undefined || f.ofertaId === escenario.alternativaId));
    const objetivo = escenario.objetivoNeto;
    if (objetivo !== undefined && (!numero(objetivo) || !Number.isSafeInteger(objetivo))) return incompleto("Indica un objetivo neto en pesos enteros.");
    if (objetivo !== undefined && escenario.alternativaId !== undefined) return incompleto("Elige una alternativa o un objetivo neto.");
    const mejor = alternativas.filter(f => numero(f.neto)).sort((a, b) => Number(b.neto) - Number(a.neto))[0];
    const meta = objetivo ?? mejor?.neto;
    if (objetivo === undefined && (!mejor || alternativas.some(f => !numero(f.neto)) || motivos.length)) return incompleto("Falta una alternativa comparable con neto conocido.");
    if (!numero(meta)) return incompleto("Indica el neto que quieres alcanzar.");
    const umbral = buscarPrecio(elegida, kg, meta);
    if (!umbral) return incompleto("El objetivo no se alcanza con los kilos, costos y unidad informados.");
    datos.ofertaId = elegida.id;
    datos.precioMinimo = umbral.precio;
    datos.unidad = elegida.unidad!;
    datos.objetivoNeto = meta;
    datos.supuestos = ["precio expresado a centésimas de la unidad pactada", ...umbral.supuestos];
    if (objetivo === undefined && mejor) datos.alternativaId = mejor.ofertaId;
    // El precio de partida puede ser precisamente el dato que se busca.
    const faltaPrecio = faltantes.indexOf(elegida.id + ": precio");
    if (faltaPrecio >= 0) faltantes.splice(faltaPrecio, 1);
  }
  if (mejoresIds.length === 1 && filas.length > 1) {
    const orden = [...netos].sort((a, b) => b - a);
    const margen = orden[0] - orden[1];
    if (!Number.isSafeInteger(margen)) return incompleto("La diferencia supera el rango de pesos admitidos.");
    datos.margenSobreAlternativa = margen;
    const ganadora = ofertas.find(o => o.id === mejoresIds[0])!;
    const fleteLimite = ganadora.flete!.valor + Number(datos.margenSobreAlternativa);
    if (Number.isSafeInteger(fleteLimite)) datos.fleteDeEmpate = fleteLimite;
    advertencias.push("Confirma el flete y los cargos antes de elegir.");
  }
  faltantes.push(...motivos);
  return { datos, faltantes, advertencias, estado: faltantes.length ? "faltan_datos" : simulacion || filas.some(f => Array.isArray(f.supuestos) && f.supuestos.length) ? "provisional" : "completo" };
}

// La oferta aceptada es la copia del acuerdo; las otras ofertas carecen de historial de revisiones.
// Estas cifras comparan escenarios con la cantidad pactada, nunca dinero recuperado.
export function diferenciaConAlternativa(caso: Caso) {
  if (!caso.acuerdos.length || caso.estado === "borrador") return;
  const acuerdo = caso.acuerdos.reduce((a, b) => a.version > b.version ? a : b);
  const cantidadKg = datoValido(acuerdo.cantidadKg);
  const alternativas = caso.ofertas.filter(o => o.id !== acuerdo.oferta.id);
  if (!cantidadKg || !alternativas.length) return;
  const resultado = evaluar({ ...caso, cantidadKg: acuerdo.cantidadKg, ofertas: [acuerdo.oferta, ...alternativas] }, { tipo: "comparar" });
  if (resultado.estado === "faltan_datos" || !Array.isArray(resultado.datos.ofertas)) return;
  const filas = resultado.datos.ofertas.filter((f): f is Dict => !!f && typeof f === "object" && !Array.isArray(f));
  const netoAceptado = filas.find(f => f.ofertaId === acuerdo.oferta.id)?.neto;
  const otra = filas.filter(f => f.ofertaId !== acuerdo.oferta.id && numero(f.neto))
    .sort((a, b) => Number(b.neto) - Number(a.neto) || String(a.ofertaId).localeCompare(String(b.ofertaId)))[0];
  const alternativa = otra && alternativas.find(o => o.id === otra.ofertaId);
  if (!numero(netoAceptado) || !alternativa || !numero(otra.neto)) return;
  const diferenciaEstimada = netoAceptado - otra.neto;
  if (!Number.isSafeInteger(diferenciaEstimada)) return;
  return { casoId: caso.id, version: acuerdo.version, cantidadKg, compradorAceptado: acuerdo.oferta.comprador,
    compradorAlternativo: alternativa.comprador, netoAceptado, netoAlternativo: otra.neto, diferenciaEstimada,
    base: "acuerdo_y_ofertas_registradas" };
}

export const motorComercial: MotorComercial = {
  ejecutar(caso, analisis) {
    try {
      if (!caso?.id?.trim() || !analisis) return incompleto("Falta el caso o el análisis.");
      switch (analisis.tipo) {
        case "conciliar": return auditar(caso, analisis);
        case "saldo": {
          const saldo = auditar(caso, analisis);
          if (!analisis.liquidacionId) {
            const comparacion = diferenciaConAlternativa(caso);
            if (comparacion) saldo.datos.comparacionAcuerdo = comparacion;
          }
          return saldo;
        }
        case "comparar": case "evaluar": case "simular": case "precio_minimo": return evaluar(caso, analisis);
        default: return incompleto("Este análisis no está disponible.");
      }
    } catch {
      return incompleto("Revisa la estructura y los valores del caso.");
    }
  },
};
