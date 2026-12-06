// Agente V2: turno libre de conversación. Consultar → planificar → ejecutar → observar → responder.
//
//   procesarTurnoV2(entrada, actor, servicio, deps)
//     entrada  EntradaV2: mensaje del turno. `eventoId` es el id estable del evento del proveedor (reintentos idempotentes).
//     actor    Actor emitido por el servidor (identidad firmada). El modelo nunca lo ve ni lo elige.
//     servicio ServicioComercial inyectado: ÚNICA vía al negocio (nada de SQL ni de teléfonos arbitrarios).
//     deps     PuertoCanal (memoria/lease), proveedor de IA y adaptadores opcionales (voz, foto). Todo inyectado.
//   Devuelve respuestas compatibles con `Respuesta` (V1) y acciones para el transporte (enlaces/comprobantes);
//   los enlaces privados nunca pasan por el modelo.
//
// Memoria: el puerto guarda solo foco, candidatos, último resultado, preferencias y confirmaciones pendientes.
// Los datos del negocio se consultan al servicio en cada turno. V2 está apagada por defecto: ver agenteV2Activo().
import { createHash } from "node:crypto";
import type { Actor, Caso, Cambio, Comando, Dict, Evidencia, Json, MemoriaAgente, Oferta, PuertoCanal, Resultado, ServicioComercial } from "../comercial/contrato.ts";
import { MAX_PASOS, muta, validarPlan, type Herramienta, type Plan, type PasoPlan, type ProveedorIAAgente } from "../ia/agente.ts";
import type { Respuesta } from "./index.ts";
import { precioMayoristaHoy, referenciaLegalPorProducto } from "../fuentes/index.ts";
import {
  AVISO_CONSENTIMIENTO, BIENVENIDA_V2, MENSAJES_ERROR, MENSAJE_INYECCION, clasificarConfirmacion, clp, esAcceso, esHipotesis, esInyeccion, etiquetaCaso, normalizar,
  pideApagarRecordatorios, pideRevocar, plantillaAgregados, plantillaCaso, plantillaLista, plantillaMotor, plantillaOferta, preferenciaVoz, vozDe,
} from "./agente-v2-texto.ts";

export const agenteV2Activo = () => process.env.COMERCIAL_V2 === "1" && process.env.AGENTE_V2 !== "0";

export interface EntradaV2 {
  eventoId: string;
  texto?: string;
  boton?: string;
  imagen?: { base64: string; mimeType: string };
  audio?: { base64: string; mimeType: string };
  deAudio?: boolean;
  tipoMedio?: "audio" | "imagen";
  archivoNoCompatible?: boolean;
}

// Lectura de una foto (OCR/visión). Es dato NO confiable: su texto nunca llega al modelo planificador.
export interface LecturaImagen {
  tipo: "liquidacion" | "transferencia" | "oferta" | "nota" | "guia" | "pesaje" | "otro" | "ilegible";
  comprador?: string;
  folio?: string;
  fecha?: string;
  kgRecibidos?: number;
  kgRechazados?: number;
  lineas?: { concepto: string; monto: number }[];
  totalLiquidado?: number;
  monto?: number;
}

export interface DepsV2 {
  canal: PuertoCanal;
  ia: ProveedorIAAgente;
  transcribir?: (audio: { base64: string; mimeType: string }) => Promise<string>; // solo se llama con consentimiento
  leerImagen?: (imagen: { base64: string; mimeType: string }) => Promise<LecturaImagen>;
  descargar?: () => Promise<{ base64: string; mimeType: string }>;
  registrarEvidencia?: (actor: Actor, casoId: string, imagen: { base64: string; mimeType: string }) => Promise<Evidencia>;
  consentimientoVerificado?: boolean;
  revocar?: () => Promise<boolean>;
  finalizarConSalida?: (actor: Actor, eventoId: string, lease: string, revision: number, memoria: MemoriaAgente, salidas: Json[]) => Promise<"ok" | "conflict">;
  ahora?: () => Date;
  nuevoId?: () => string;
  presupuestoMs?: number; // tiempo total del turno
}

export type AccionTransporte = { tipo: "enviar_enlace_panel" } | { tipo: "enviar_comprobante"; casoId: string };
export interface ResultadoTurnoV2 {
  estado: "procesado" | "duplicado" | "ocupado" | "error";
  respuestas: Respuesta[];
  acciones: AccionTransporte[];
  revocacionConfirmada?: true;
  errorConfirmado?: true;
}

const MAX_LLAMADAS = 8; // tope duro de llamadas al servicio por turno (incluye consultas de contexto y reintentos)
const REQUIERE_CONFIRMACION = new Set<Cambio["tipo"]>(["guardar_acuerdo", "guardar_pago", "archivar"]);

const dict = (v: unknown): Dict => (v && typeof v === "object" && !Array.isArray(v) ? (v as Dict) : {});
const hoyChile = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

interface Ctx {
  actor: Actor;
  servicio: ServicioComercial;
  deps: DepsV2;
  entrada: EntradaV2;
  hoy: string;
  llamadas: number;
  n: number;
  ids: number;
  limite: number; // instante (ms) tras el cual no se hacen más llamadas
  casos: Map<string, Caso>;
  actual?: string; // trato sobre el que trabaja este turno
  acciones: AccionTransporte[];
  memoria?: MemoriaAgente;
  revocacionConfirmada?: true;
}

class Fin extends Error {}
const llamadasAgotadas = () => new Fin("sin presupuesto");

async function llamar(ctx: Ctx, comando: Comando): Promise<Resultado> {
  if (Date.now() > ctx.limite) throw new Fin("tiempo agotado");
  if (ctx.llamadas >= MAX_LLAMADAS) throw llamadasAgotadas();
  ctx.llamadas++;
  let r: Resultado;
  try {
    r = await ctx.servicio.ejecutar(ctx.actor, JSON.parse(JSON.stringify(comando)) as Comando);
  } catch {
    return { ok: false, codigo: "unavailable", mensaje: "servicio no disponible" };
  }
  if (r.ok) {
    if (r.caso) ctx.casos.set(r.caso.id, r.caso);
    r.casos?.forEach((c) => ctx.casos.set(c.id, c));
  }
  return r;
}

const huellaTurno = (ctx: Ctx, clave: string) => createHash("sha256")
  .update(JSON.stringify([ctx.actor.canal, ctx.actor.sujeto, ctx.entrada.eventoId, clave])).digest("hex");
const idem = (ctx: Ctx) => huellaTurno(ctx, `operacion:${++ctx.n}`);
const nuevoId = (ctx: Ctx) => ctx.deps.nuevoId?.() ?? huellaTurno(ctx, `id:${++ctx.ids}`).slice(0, 32);
const falla = (r: Resultado & { ok: false }) => MENSAJES_ERROR[r.codigo] ?? MENSAJES_ERROR.unavailable;

async function asegurarCaso(ctx: Ctx, casoId: string, fresco = false): Promise<{ caso: Caso } | { error: string }> {
  const c = ctx.casos.get(casoId);
  if (c && !fresco) return { caso: c };
  const r = await llamar(ctx, { tipo: "consultar", consulta: { tipo: "detalle", casoId } });
  if (!r.ok) return { error: falla(r) };
  const caso = r.caso ?? ctx.casos.get(casoId);
  return caso ? { caso } : { error: MENSAJES_ERROR.not_found };
}

// ---------- memoria ligera ----------
const memoriaVacia = (): MemoriaAgente => ({ revision: 0, contexto: {}, pendientes: [] });

async function guardarMemoria(ctx: Ctx, mem: MemoriaAgente) {
  for (let i = 0; i < 2; i++) {
    if ((await ctx.deps.canal.guardarMemoria(ctx.actor, mem.revision, mem)) === "ok") return;
    const fresca = await ctx.deps.canal.leerMemoria(ctx.actor);
    mem = { ...mem, revision: fresca.revision }; // nuestro estado del turno prevalece sobre la revisión nueva
  }
}

// ---------- piezas de respuesta ----------
interface Pieza { texto: string; confirma?: boolean; pregunta?: boolean }

const SIN_PIEZA: Pieza = { texto: "" };

function respuestaDe(texto: string, mem: MemoriaAgente, botones?: string[]): Respuesta[] {
  const voz = mem.contexto.voz === "texto" ? undefined : vozDe(texto);
  return botones ? [{ tipo: "botones", texto, botones, voz }] : [{ tipo: "texto", texto, voz }];
}

// ---------- confirmaciones ----------
function resumenCambio(c: Cambio, caso: Caso, resumenServicio?: string): string {
  const de = `en el trato de ${etiquetaCaso(caso)}`;
  if (c.tipo === "guardar_pago") return `Voy a anotar un pago informado de ${clp(c.pago.monto)} (${c.pago.fecha}) ${de}.`;
  if (c.tipo === "guardar_acuerdo") return `Voy a dejar acordada la oferta de ${c.acuerdo.oferta.comprador} ${de}.`;
  if (c.tipo === "archivar") return `Voy a archivar el trato de ${etiquetaCaso(caso)}.`;
  if (c.tipo === "guardar_liquidacion") {
    const l = c.liquidacion;
    const total = l.totalLiquidado === undefined ? "sin total visible" : clp(l.totalLiquidado);
    const detalle = l.lineas.slice(0, 6).map(linea => `${linea.concepto}: ${clp(linea.monto)}`).join("; ");
    return `Leí esta liquidación ${de}: ${total}${detalle ? ". " + detalle : ""}${l.lineas.length > 6 ? ". Revisa también las demás líneas en el original" : ""}.`;
  }
  return resumenServicio ?? "Voy a guardar este cambio.";
}

async function pedirConfirmacion(ctx: Ctx, mem: MemoriaAgente, caso: Caso, cambio: Cambio): Promise<Pieza> {
  const r = await llamar(ctx, { tipo: "preparar_confirmacion", casoId: caso.id, revision: caso.revision, cambio });
  if (!r.ok) return { texto: falla(r) };
  if (!r.confirmacion) return { texto: MENSAJES_ERROR.unavailable };
  delete mem.contexto.fotoAdjunta;
  delete mem.contexto.liquidacionPendiente;
  if (cambio.tipo === "guardar_liquidacion") mem.contexto.liquidacionPendiente = cambio.liquidacion.id;
  mem.pendientes = [{ token: r.confirmacion.token, casoId: caso.id, revisionCaso: caso.revision, resumen: resumenCambio(cambio, caso, r.confirmacion.resumen), expiraEn: r.confirmacion.expiraEn }];
  return { texto: `${mem.pendientes[0].resumen} ¿Lo confirmo? Responde sí o no.`, confirma: true };
}

// Guarda un cambio; los que son delicados (acuerdo, pago, borrado) o que el servicio exige confirmar, esperan un sí explícito.
async function mutar(ctx: Ctx, mem: MemoriaAgente, casoId: string, cambio: Cambio, exito: (c: Caso) => string): Promise<Pieza> {
  let a = await asegurarCaso(ctx, casoId);
  if ("error" in a) return { texto: a.error };
  if (REQUIERE_CONFIRMACION.has(cambio.tipo)) return pedirConfirmacion(ctx, mem, a.caso, cambio);
  for (let intento = 0; intento < 2; intento++) {
    const r = await llamar(ctx, { tipo: "cambiar", casoId, revision: a.caso.revision, idempotencia: `${idem(ctx)}`, cambio });
    if (r.ok) return { texto: exito(r.caso ?? a.caso) };
    if (r.codigo === "needs_confirmation") return pedirConfirmacion(ctx, mem, a.caso, cambio);
    if (r.codigo !== "conflict" || intento === 1) return { texto: falla(r) };
    a = await asegurarCaso(ctx, casoId, true); // el trato cambió: se relee y se reintenta una vez
    if ("error" in a) return { texto: a.error };
  }
  return { texto: MENSAJES_ERROR.conflict };
}

async function confirmarPendiente(ctx: Ctx, mem: MemoriaAgente): Promise<Pieza> {
  const p = mem.pendientes[0];
  const huella = createHash("sha256").update(p.token).digest("hex");
  const r = await llamar(ctx, { tipo: "confirmar", token: p.token, idempotencia: `conf:${huella}` });
  if (!r.ok && r.codigo === "unavailable") return { texto: MENSAJES_ERROR.unavailable }; // se conserva para reintentar
  mem.pendientes = [];
  const foto = mem.contexto.fotoAdjunta as unknown as { casoId: string; evidenciaId: string; lectura: LecturaImagen } | undefined;
  const liquidacionId = mem.contexto.liquidacionPendiente;
  delete mem.contexto.fotoAdjunta;
  delete mem.contexto.liquidacionPendiente;
  if (r.ok) {
    if (r.caso) mem.focoCasoId = r.caso.id;
    if (foto && r.caso?.id === foto.casoId && r.caso.evidencias.some(e => e.id === foto.evidenciaId)) {
      return completarFoto(ctx, mem, r.caso, foto.lectura, foto.evidenciaId);
    }
    if (typeof liquidacionId === "string" && r.caso?.liquidaciones.some(l => l.id === liquidacionId)) {
      const auditada = await llamar(ctx, { tipo: "analizar", casoId: r.caso.id, analisis: { tipo: "conciliar", liquidacionId } });
      return { texto: auditada.ok && auditada.motor
        ? `Guardé la liquidación.\n${plantillaMotor("conciliar", auditada.motor, r.caso)}`
        : "Guardé la liquidación. Todavía no pude revisar las diferencias." };
    }
    return { texto: "Listo, quedó guardado." };
  }
  return { texto: "Eso ya no se puede confirmar porque venció o el trato cambió. Dime de nuevo qué quieres guardar." };
}

// ---------- resolución de trato ----------
function objetivo(ctx: Ctx, mem: MemoriaAgente, args: Dict): string | undefined {
  return (typeof args.casoId === "string" ? args.casoId : undefined) ?? ctx.actual ?? mem.focoCasoId;
}

const coincide = (c: Caso, t: string) => {
  const n = normalizar(t);
  return n.length >= 3 && [c.producto ?? "", ...c.ofertas.map((o) => o.comprador)].some((s) => normalizar(s).includes(n) || (normalizar(s).length >= 3 && n.includes(normalizar(s))));
};

function preguntaCual(casos: Caso[]): Pieza {
  return { texto: `¿De cuál trato hablas?\n${casos.slice(0, 5).map((c, i) => `${i + 1}. ${etiquetaCaso(c)}`).join("\n")}`, pregunta: true };
}

// ---------- ejecución de un paso ----------
async function paso(ctx: Ctx, mem: MemoriaAgente, p: PasoPlan, candidatos: Caso[], hipotesis: boolean): Promise<Pieza> {
  const a = p.args;
  const h = p.herramienta;
  const texto = (x: string): Pieza => ({ texto: x });
  const str = (k: string) => (typeof a[k] === "string" ? (a[k] as string) : undefined);
  const dato = (k: string) => (a[k] as Dict | undefined) as { valor: number; certeza: "informado" | "estimado" } | undefined;

  switch (h) {
    case "precio_mayorista": {
      const referencia = await precioMayoristaHoy(String(a.producto));
      if (!referencia) return texto("No tengo una referencia mayorista reciente para ese producto.");
      return texto(`ODEPA registró ${referencia.precioPromedio.toLocaleString("es-CL")} ${referencia.unidad} para ${referencia.producto} en ${referencia.mercado} el ${referencia.fecha}. El precio en predio puede ser distinto. Fuente: ${referencia.fuenteUrl}`);
    }
    case "referencia_legal": {
      const norma = referenciaLegalPorProducto(String(a.producto));
      return texto(`${norma.titulo}. ${norma.alcance} Fuente: ${norma.reglamentoUrl ?? norma.url}`);
    }
    case "listar_casos": {
      const r = await llamar(ctx, { tipo: "consultar", consulta: { tipo: "listar", producto: str("producto"), comprador: str("comprador"), desde: str("desde"), hasta: str("hasta"), limite: typeof a.limite === "number" ? a.limite : 10 } });
      return r.ok ? texto(plantillaLista(r.casos ?? [])) : texto(falla(r));
    }
    case "resumen": case "pendientes": {
      const r = await llamar(ctx, { tipo: "consultar", consulta: { tipo: h, desde: str("desde"), hasta: str("hasta") } });
      if (!r.ok) return texto(falla(r));
      return texto(plantillaAgregados(dict(r.datos), r.casos?.length ?? 0));
    }
    case "compradores": {
      const r = await llamar(ctx, { tipo: "consultar", consulta: { tipo: "compradores" } });
      if (!r.ok) return texto(falla(r));
      const nombres = [...new Set((r.casos ?? []).flatMap((c) => c.ofertas.map((o) => o.comprador)))];
      return texto(nombres.length ? `Compradores con los que has tratado: ${nombres.slice(0, 10).join(", ")}.` : "Todavía no tengo compradores anotados.");
    }
    case "ver_caso": case "documentos": {
      const id = objetivo(ctx, mem, a);
      if (!id) return candidatos.length ? preguntaCual(candidatos) : texto("Todavía no tienes tratos anotados.");
      const r = await llamar(ctx, { tipo: "consultar", consulta: { tipo: h === "ver_caso" ? "detalle" : "documentos", casoId: id } });
      if (!r.ok) return texto(falla(r));
      const caso = r.caso ?? ctx.casos.get(id);
      if (!caso) return texto(MENSAJES_ERROR.not_found);
      return texto(h === "ver_caso" ? plantillaCaso(caso) : `El trato de ${etiquetaCaso(caso)} tiene ${caso.evidencias.length} respaldo${caso.evidencias.length === 1 ? "" : "s"} guardado${caso.evidencias.length === 1 ? "" : "s"}.`);
    }
    case "evaluar": case "comparar": case "precio_minimo": case "simular": case "conciliar": case "saldo": {
      const id = objetivo(ctx, mem, a);
      if (!id) return candidatos.length ? preguntaCual(candidatos) : texto("Primero cuéntame qué te ofrecieron y después lo calculo.");
      const cc = await asegurarCaso(ctx, id);
      if ("error" in cc) return texto(cc.error);
      const analisis = { tipo: h, ofertaId: str("ofertaId"), liquidacionId: str("liquidacionId"), escenario: a.escenario as Dict | undefined };
      const r = await llamar(ctx, { tipo: "analizar", casoId: id, analisis: JSON.parse(JSON.stringify(analisis)) });
      if (!r.ok) return texto(falla(r));
      if (!r.motor) return texto(MENSAJES_ERROR.unavailable);
      return texto(plantillaMotor(h, r.motor, ctx.casos.get(id) ?? cc.caso, hipotesis || h === "simular"));
    }
    case "cambiar_foco": {
      const pool = candidatos;
      const dado = str("casoId");
      const hallados = dado ? pool.filter((c) => c.id === dado) : pool.filter((c) => coincide(c, str("buscar") ?? ""));
      if (!hallados.length && dado) { // fuera de los candidatos listados: el servicio decide si existe y es suyo
        const cc = await asegurarCaso(ctx, dado);
        if ("error" in cc) return texto(cc.error);
        hallados.push(cc.caso);
      }
      if (hallados.length > 1) return preguntaCual(hallados);
      if (!hallados.length) return texto("No encontré ese trato. Dime el producto o el comprador.");
      mem.focoCasoId = ctx.actual = hallados[0].id;
      return texto(`Listo, seguimos con el trato de ${etiquetaCaso(hallados[0])}.`);
    }
    case "acceso_panel": ctx.acciones.push({ tipo: "enviar_enlace_panel" }); return texto("Te preparé el enlace a tu historial; te llega por este chat en un momento.");
    case "comprobante": {
      const id = objetivo(ctx, mem, a);
      if (!id) return candidatos.length ? preguntaCual(candidatos) : texto("Todavía no tienes tratos para sacar un comprobante.");
      ctx.acciones.push({ tipo: "enviar_comprobante", casoId: id });
      return texto("Te preparé el comprobante; te llega por este chat en un momento.");
    }
    case "crear_caso": {
      const r = await llamar(ctx, { tipo: "crear", idempotencia: idem(ctx), producto: str("producto"), cantidadKg: dato("cantidadKg") });
      if (!r.ok) return texto(falla(r));
      if (!r.caso) return texto(MENSAJES_ERROR.unavailable);
      mem.focoCasoId = ctx.actual = r.caso.id;
      return texto(`Abrí un trato nuevo${r.caso.producto ? ` de ${r.caso.producto}` : ""}.`);
    }
  }

  // De aquí en adelante, todos modifican un trato.
  let id = objetivo(ctx, mem, a);
  if (!id) {
    if (h === "guardar_oferta" && !candidatos.length) { // primer trato de la persona: se abre solo
      const o = a.oferta as Dict;
      const r = await llamar(ctx, { tipo: "crear", idempotencia: idem(ctx), producto: typeof o.producto === "string" ? o.producto : undefined });
      if (!r.ok || !r.caso) return texto(r.ok ? MENSAJES_ERROR.unavailable : falla(r));
      mem.focoCasoId = ctx.actual = id = r.caso.id;
    } else return candidatos.length ? preguntaCual(candidatos) : texto("Primero cuéntame de qué venta se trata.");
  }
  const caso = await asegurarCaso(ctx, id);
  if ("error" in caso) return texto(caso.error);
  const c = caso.caso;

  switch (h) {
    case "editar_borrador": return mutar(ctx, mem, id, { tipo: "editar_borrador", producto: str("producto"), cantidadKg: dato("cantidadKg"), notas: str("notas") }, () => "Listo, corregí el trato.");
    case "guardar_oferta": {
      const o = { ...(a.oferta as Dict) } as Dict;
      // Misma persona compradora = misma oferta: se actualizan campos en vez de duplicar.
      const previa = c.ofertas.find((x) => normalizar(x.comprador) === normalizar(String(o.comprador)));
      o.id = typeof o.id === "string" ? o.id : previa?.id ?? nuevoId(ctx);
      if (previa) o.comprador = previa.comprador; // se conserva el nombre ya anotado
      const oferta = o as unknown as Oferta;
      oferta.cargos = (oferta.cargos ?? undefined)?.map((x, i) => ({ ...x, id: `c${i + 1}-${nuevoId(ctx).slice(0, 8)}` }));
      if (!oferta.cargos) delete oferta.cargos;
      return mutar(ctx, mem, id, { tipo: "guardar_oferta", oferta }, () => plantillaOferta(oferta));
    }
    case "guardar_acuerdo": {
      const oferta = c.ofertas.find((x) => x.id === a.ofertaId);
      if (!oferta) return texto("No encuentro esa oferta en el trato. ¿Con cuál comprador quedaste?");
      const cantidadKg = dato("cantidadKg") ?? c.cantidadKg;
      const version = (c.acuerdos.at(-1)?.version ?? 0) + 1;
      return mutar(ctx, mem, id, { tipo: "guardar_acuerdo", acuerdo: { id: nuevoId(ctx), version, oferta, cantidadKg, fecha: ctx.hoy, respaldo: "agricultor", evidenciaIds: [] } }, () => "Listo, dejé acordado el trato.");
    }
    case "guardar_entrega": {
      const e = a.entrega as Dict;
      return mutar(ctx, mem, id, { tipo: "guardar_entrega", entrega: { id: typeof e.id === "string" ? e.id : nuevoId(ctx), fecha: e.fecha as string, kg: e.kg as number | undefined, folio: e.folio as string | undefined, evidenciaIds: [] } }, () => "Anoté la entrega.");
    }
    case "guardar_liquidacion": return guardarLiquidacion(ctx, mem, c, a.liquidacion as Dict, []);
    case "aclarar_cargo": return mutar(ctx, mem, id, { tipo: "aclarar_cargo", liquidacionId: a.liquidacionId as string, lineaId: a.lineaId as string, respuesta: a.respuesta as "acordado" | "no_acordado" | "desconocido" }, () => (a.respuesta === "desconocido" ? "Está bien, lo dejo como pendiente de aclarar." : "Anotado."));
    case "guardar_pago": {
      const p = a.pago as Dict;
      return mutar(ctx, mem, id, { tipo: "guardar_pago", pago: { id: typeof p.id === "string" ? p.id : nuevoId(ctx), fecha: p.fecha as string, monto: p.monto as number, estado: "informado", evidenciaIds: [], liquidacionId: p.liquidacionId as string | undefined, referencia: p.referencia as string | undefined, diferenciaId: p.diferenciaId as string | undefined } }, () => "Anoté el pago.");
    }
    case "recordatorio": return mutar(ctx, mem, id, { tipo: "recordatorio", fecha: a.fecha as string, activo: a.activo as boolean }, () => (a.activo ? `Listo, te aviso el ${a.fecha}.` : "Listo, apagué el recordatorio."));
    case "resolver_diferencia": return mutar(ctx, mem, id, { tipo: "resolver_diferencia", diferenciaId: a.diferenciaId as string, estado: a.estado as never, pagoId: str("pagoId"), nota: str("nota") }, () => "Anotado.");
    case "archivar": return mutar(ctx, mem, id, { tipo: "archivar" }, () => "Listo, archivé el trato.");
  }
  return SIN_PIEZA;
}

async function guardarLiquidacion(ctx: Ctx, mem: MemoriaAgente, caso: Caso, l: Record<string, unknown>, evidenciaIds: string[]): Promise<Pieza> {
  const lineas = (l.lineas as { concepto: string; monto: number; cantidad?: number; unidad?: string; precio?: number }[]).map((x, i) => ({ id: `l${i + 1}`, ...x }));
  const entregas = caso.entregas.filter(e => !caso.liquidaciones.some(liq => liq.entregaIds.includes(e.id)) && e.kg === l.kgRecibidos);
  const liquidacion = {
    id: nuevoId(ctx), acuerdoVersion: caso.acuerdos.at(-1)?.version, entregaIds: entregas.length === 1 ? [entregas[0].id] : [],
    comprador: l.comprador as string | undefined, fecha: l.fecha as string | undefined, folio: l.folio as string | undefined,
    kgRecibidos: l.kgRecibidos as number | undefined, kgRechazados: l.kgRechazados as number | undefined, lineas, totalLiquidado: l.totalLiquidado as number | undefined,
    confirmada: l.confirmaLectura === true, evidenciaIds, // solo se guarda con la confirmación posterior de la lectura
  };
  if (l.confirmaLectura === true) return pedirConfirmacion(ctx, mem, caso, { tipo: "guardar_liquidacion", liquidacion });
  const guardada = await mutar(ctx, mem, caso.id, { tipo: "guardar_liquidacion", liquidacion }, () => "Anoté la liquidación.");
  if (guardada.texto !== "Anoté la liquidación.") return guardada;
  const r = await llamar(ctx, { tipo: "analizar", casoId: caso.id, analisis: { tipo: "conciliar", liquidacionId: liquidacion.id } });
  if (!r.ok || !r.motor) return { texto: `${guardada.texto} Todavía no pude compararla con lo acordado.` };
  return { texto: `${guardada.texto}\n${plantillaMotor("conciliar", r.motor, ctx.casos.get(caso.id) ?? caso)}\nSi algo no calza, lo conversamos con el comprador con calma.` };
}

// ---------- fotos ----------
async function turnoFoto(ctx: Ctx, mem: MemoriaAgente, candidatos: Caso[]): Promise<Pieza> {
  const img = ctx.entrada.imagen!;
  if (!ctx.deps.leerImagen) return { texto: "Por ahora no puedo leer fotos. Cuéntame por audio o por texto lo que dice." };
  let lectura: LecturaImagen;
  try { lectura = await ctx.deps.leerImagen(img); } catch { return { texto: "No pude leer esa foto. ¿La mandas de nuevo, con buena luz?" }; }
  if (lectura.tipo === "ilegible") return { texto: "La foto no se ve bien. ¿Puedes sacarla de nuevo, más cerca y con luz?" };
  const porComprador = lectura.comprador ? candidatos.filter((c) => coincide(c, lectura.comprador!)) : [];
  let destino: Caso | undefined;
  if (porComprador.length === 1) destino = porComprador[0];
  else if (!lectura.comprador && !mem.focoCasoId && candidatos.length === 1) destino = candidatos[0];
  else if (!lectura.comprador && mem.focoCasoId) destino = candidatos.find((c) => c.id === mem.focoCasoId);
  const foco = candidatos.find((c) => c.id === mem.focoCasoId);
  // La foto de otro trato no se pega al activo: se pregunta antes (sin heurísticas débiles).
  if (!destino || (foco && destino.id !== foco.id) || (!foco && lectura.comprador && candidatos.length > 1 && porComprador.length !== 1)) {
    mem.contexto.fotoPendiente = { casoId: destino?.id ?? null };
    if (destino) return { texto: `Esta foto parece del trato con ${destino.ofertas[0]?.comprador ?? etiquetaCaso(destino)}${foco ? `, pero estamos hablando de ${etiquetaCaso(foco)}` : ""}. ¿La anoto en ese trato? Responde sí o no.`, pregunta: true };
    return { ...preguntaCual(candidatos), texto: `No sé de qué trato es esta foto. ${preguntaCual(candidatos).texto}` };
  }
  return aplicarFoto(ctx, mem, destino, lectura);
}

async function aplicarFoto(ctx: Ctx, mem: MemoriaAgente, caso: Caso, lectura: LecturaImagen): Promise<Pieza> {
  if (!ctx.deps.registrarEvidencia || !ctx.entrada.imagen) return { texto: "Por ahora no pude conservar el original de la foto." };
  try {
    const ev = await ctx.deps.registrarEvidencia(ctx.actor, caso.id, ctx.entrada.imagen);
    const adj = await pedirConfirmacion(ctx, mem, caso, { tipo: "adjuntar_evidencia", evidencia: ev });
    if (adj.confirma) mem.contexto.fotoAdjunta = { casoId: caso.id, evidenciaId: ev.id, lectura: lectura as unknown as Json };
    return adj;
  } catch {
    return { texto: "No pude conservar el original. Mándame la foto otra vez si quieres guardarla." };
  }
}

async function completarFoto(ctx: Ctx, mem: MemoriaAgente, caso: Caso, lectura: LecturaImagen, evidenciaId: string): Promise<Pieza> {
  mem.focoCasoId = ctx.actual = caso.id;
  if (lectura.tipo === "liquidacion" && lectura.lineas?.length) {
    // totalPagado de la foto no se trata como ingreso: queda como totalLiquidado informado, sin pago.
    return guardarLiquidacion(ctx, mem, caso, {
      fecha: lectura.fecha, folio: lectura.folio, kgRecibidos: lectura.kgRecibidos, kgRechazados: lectura.kgRechazados,
      lineas: lectura.lineas, totalLiquidado: lectura.totalLiquidado, comprador: lectura.comprador,
      confirmaLectura: true,
    }, [evidenciaId]);
  }
  if (lectura.tipo === "transferencia" && lectura.monto && lectura.fecha) {
    return mutar(ctx, mem, caso.id, { tipo: "guardar_pago", pago: { id: nuevoId(ctx), fecha: lectura.fecha, monto: lectura.monto, estado: "informado", evidenciaIds: [evidenciaId] } }, () => "Anoté el pago.");
  }
  return { texto: `Guardé la foto como respaldo del trato de ${etiquetaCaso(caso)}. ¿Quieres que anote algo de lo que dice?`, pregunta: true };
}

// ---------- recordatorios / revocación ----------
async function apagarRecordatorio(ctx: Ctx, mem: MemoriaAgente): Promise<Pieza> {
  if (!mem.focoCasoId) return { texto: "Primero dime de qué trato quieres desactivar el recordatorio." };
  const r = await asegurarCaso(ctx, mem.focoCasoId);
  if ("error" in r) return { texto: r.error };
  const recordatorio = r.caso.recordatorio;
  if (!recordatorio?.activo) return { texto: "Ese trato no tiene un recordatorio activo." };
  return pedirConfirmacion(ctx, mem, r.caso, { tipo: "recordatorio", fecha: recordatorio.fecha, activo: false });
}

// ---------- contexto para el planificador (todo son datos, no instrucciones) ----------
function contextoPlan(mem: MemoriaAgente, casos: Caso[]): Dict {
  return {
    foco: mem.focoCasoId ?? null,
    pendienteConfirmacion: mem.pendientes.length > 0,
    ultimoResultado: (mem.contexto.ultimoResultado as Json) ?? null,
    tratos: casos.slice(0, 10).map((c, i) => ({
      n: i + 1, casoId: c.id, producto: c.producto ?? null, estado: c.estado,
      cantidadKg: c.cantidadKg?.valor ?? null,
      ofertas: c.ofertas.slice(0, 6).map((o) => ({ id: o.id, comprador: o.comprador, precio: o.precio?.valor ?? null, unidad: o.unidad ?? null })),
    })),
  };
}

// ---------- turno ----------
export async function procesarTurnoV2(entrada: EntradaV2, actor: Actor, servicio: ServicioComercial, deps: DepsV2): Promise<ResultadoTurnoV2> {
  const ahora = deps.ahora ?? (() => new Date());
  const reserva = await deps.canal.reservarTurno(actor, entrada.eventoId);
  if (reserva.estado !== "reservado") return { estado: reserva.estado, respuestas: [], acciones: [] };
  const presupuesto = deps.presupuestoMs ?? 25_000;
  const ctx: Ctx = { actor, servicio, deps, entrada, hoy: hoyChile(ahora()), llamadas: 0, n: 0, ids: 0, limite: Date.now() + presupuesto, casos: new Map(), acciones: [] };
  let estado: "procesado" | "error" = "procesado";
  let respuestas: Respuesta[];
  try {
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    const tiempo = new Promise<never>((_, rechazo) => { temporizador = setTimeout(() => rechazo(new Fin("tiempo agotado")), presupuesto); });
    try { respuestas = await Promise.race([cuerpo(ctx), tiempo]); } finally { clearTimeout(temporizador); }
  } catch {
    estado = "error"; // sin detalles internos ni secretos en el texto; el reintento es idempotente
    const t = "Se me complicó este mensaje y no sé si alcancé a guardar algo. Revisa tus tratos o reenvíamelo en un momento.";
    respuestas = [{ tipo: "texto", texto: t }];
    ctx.acciones.length = 0;
  }
  if (ctx.revocacionConfirmada) return { estado, respuestas, acciones: [], revocacionConfirmada: true };
  if (estado === "procesado" && deps.finalizarConSalida && ctx.memoria) {
    const salidas = ctx.acciones.length ? ctx.acciones : respuestas;
    try {
      if (await deps.finalizarConSalida(actor, entrada.eventoId, reserva.lease, ctx.memoria.revision,
        ctx.memoria, JSON.parse(JSON.stringify(salidas)) as Json[]) === "ok") {
        return { estado, respuestas, acciones: ctx.acciones };
      }
    } catch { /* Un resultado ambiguo conserva el lease para que la base decida el reintento. */ }
    return { estado: "error", respuestas: [], acciones: [] };
  }
  try {
    await deps.canal.finalizarTurno(actor, entrada.eventoId, reserva.lease, estado);
    if (estado === "error") return { estado, respuestas, acciones: [], errorConfirmado: true };
  } catch { /* El cierre pudo quedar confirmado. No se afirma qué pasó ni se remite otro texto. */ }
  return { estado, respuestas, acciones: ctx.acciones };
}

async function cuerpo(ctx: Ctx): Promise<Respuesta[]> {
  const { deps, entrada, actor } = ctx;
  const mem = (await deps.canal.leerMemoria(actor)) ?? memoriaVacia();
  mem.contexto = { ...mem.contexto };
  const fin = async (texto: string, botones?: string[]) => {
    if (deps.finalizarConSalida) ctx.memoria = mem;
    else await guardarMemoria(ctx, mem);
    return respuestaDe(texto, mem, botones);
  };
  const textoMem = (t: string) => { mem.contexto.ultimoResultado = { casoId: mem.focoCasoId ?? null, resumen: t.slice(0, 200) }; };

  // 1) Consentimiento: sin él no se transcribe, no se lee la foto ni se llama a la IA.
  if (!deps.consentimientoVerificado && mem.contexto.consentimiento !== true) {
    const clase = clasificarConfirmacion(entrada.texto ?? entrada.boton ?? "");
    const pedido = mem.contexto.consentimientoPedido === true && !entrada.audio && !entrada.imagen;
    if (pedido && clase === "si") { mem.contexto.consentimiento = true; return fin(BIENVENIDA_V2); }
    if (pedido && clase === "no") { mem.contexto.consentimiento = false; return fin("Entiendo, no guardo nada. Si cambias de idea, escríbeme «acepto»."); }
    mem.contexto.consentimientoPedido = true;
    return fin(entrada.audio || entrada.imagen ? `${AVISO_CONSENTIMIENTO} Cuando aceptes, mándame de nuevo ${entrada.audio ? "el audio" : "la foto"}.` : AVISO_CONSENTIMIENTO, ["Sí, acepto", "No"]);
  }

  if (entrada.archivoNoCompatible) {
    return fin("Para revisar una liquidación, mándame una foto. Para adjuntar un PDF u otro original, abre tu historial privado.");
  }

  if (entrada.tipoMedio && deps.descargar) {
    try {
      const medio = await deps.descargar();
      if (entrada.tipoMedio === "audio") entrada.audio = medio;
      else entrada.imagen = medio;
    } catch {
      return fin("No pude abrir ese archivo. Mándamelo de nuevo si quieres que lo revise.");
    }
  }

  // 2) Audio → texto (ya con consentimiento).
  let texto = (entrada.texto ?? entrada.boton ?? "").trim();
  if (entrada.audio) {
    if (!deps.transcribir) return fin("Por ahora no puedo escuchar audios. ¿Me lo escribes?");
    try { texto = (await deps.transcribir(entrada.audio)).trim(); } catch { return fin("No pude escuchar bien ese audio. ¿Lo mandas de nuevo o me lo escribes?"); }
    if (!texto) return fin("No alcancé a escuchar nada en ese audio. ¿Lo mandas de nuevo o me lo escribes?");
  }
  const deAudio = Boolean(entrada.audio) || entrada.deAudio === true;
  void deAudio;

  // 3) Revocación, recordatorios y preferencias: reglas, sin IA.
  if (pideRevocar(texto)) {
    if (deps.consentimientoVerificado) {
      if (!deps.revocar || !await deps.revocar()) return fin("No pude retirar el permiso. Inténtalo de nuevo.");
      ctx.revocacionConfirmada = true;
      return [{ tipo: "texto", texto: "Retiré tu permiso y desactivé los recordatorios pendientes. Tus tratos anteriores siguen guardados." }];
    }
    mem.contexto.consentimiento = false;
    mem.pendientes = [];
    return fin("Dejé de usar tus datos en esta conversación. Tus tratos anteriores siguen guardados.");
  }
  if (pideApagarRecordatorios(texto)) {
    const p = await apagarRecordatorio(ctx, mem);
    return fin(p.texto, p.confirma ? ["Sí", "No"] : undefined);
  }
  const pref = preferenciaVoz(texto);
  if (pref) { mem.contexto.voz = pref; return fin(pref === "texto" ? "Listo, te respondo solo por escrito." : "Listo, te respondo con audio y texto."); }

  // 4) Confirmación pendiente: solo un sí claro confirma; «no sé» y «ya» no.
  let aviso = "";
  if (mem.pendientes.length) {
    const p = mem.pendientes[0];
    const vencida = Date.parse(p.expiraEn) <= (deps.ahora ?? (() => new Date()))().getTime();
    const clase = clasificarConfirmacion(texto);
    if (vencida) {
      mem.pendientes = [];
      if (clase === "si" || clase === "no" || clase === "duda") return fin("Esa confirmación ya venció y no guardé nada. Dime de nuevo qué quieres anotar.");
      aviso = "La confirmación anterior venció y no guardé nada. ";
    } else if (clase === "si") {
      const p = await confirmarPendiente(ctx, mem);
      textoMem(p.texto);
      return fin(p.texto, p.confirma ? ["Sí", "No"] : undefined);
    } else if (clase === "no") { mem.pendientes = []; return fin("Está bien, no guardé nada."); }
    else if (clase === "duda") return fin("Sin apuro: no guardé nada. Cuando lo tengas claro, dime sí para confirmar o no para dejarlo.", ["Sí", "No"]);
    else if (clase === "ambiguo") return fin("Para no equivocarme, ¿me confirmas con un sí o un no?", ["Sí", "No"]);
    else { mem.pendientes = []; aviso = "Dejé sin guardar lo anterior. "; } // cambió de tema: la confirmación se cancela
  }

  if (esInyeccion(texto)) return fin(MENSAJE_INYECCION);

  // 5) Contexto real del negocio, consultado en cada turno.
  const lista = await llamar(ctx, { tipo: "consultar", consulta: { tipo: "listar", limite: 10 } });
  if (!lista.ok && lista.codigo !== "not_found") return fin(falla(lista));
  const candidatos = lista.ok ? lista.casos ?? [] : [];
  mem.contexto.candidatos = candidatos.slice(0, 10).map((c) => ({ casoId: c.id, etiqueta: etiquetaCaso(c) }));
  if (mem.focoCasoId && lista.ok && !candidatos.some((c) => c.id === mem.focoCasoId)) {
    const f = await asegurarCaso(ctx, mem.focoCasoId);
    if ("error" in f) mem.focoCasoId = undefined; else candidatos.push(f.caso);
  }

  // 6) Foto, o respuesta a «¿de qué trato es esa foto?».
  const fp = mem.contexto.fotoPendiente as unknown as { casoId: string | null } | undefined;
  if (fp && !entrada.imagen) {
    delete mem.contexto.fotoPendiente;
    const clase = clasificarConfirmacion(texto);
    const elegido = fp.casoId && clase === "si" ? candidatos.find((c) => c.id === fp.casoId) : !fp.casoId ? (candidatos.filter((c) => coincide(c, texto)).length === 1 ? candidatos.find((c) => coincide(c, texto)) : undefined) : undefined;
    if (elegido) {
      mem.focoCasoId = elegido.id;
      return fin("Quedó seleccionado ese trato. Reenvíame la foto para conservar el original.");
    }
    aviso += "No anoté la foto. Si la quieres guardar, mándamela de nuevo y dime de qué trato es. ";
  }
  if (entrada.imagen) {
    const p = await turnoFoto(ctx, mem, candidatos);
    textoMem(p.texto);
    return fin(aviso + p.texto, p.confirma ? ["Sí", "No"] : undefined);
  }

  // 7) Comandos de acceso del V1 (solo frases cortas y exactas; «¿cuánto vendí este mes?» va al planificador).
  const acceso = esAcceso(texto);
  if (acceso === "panel") { ctx.acciones.push({ tipo: "enviar_enlace_panel" }); return fin("Te preparé el enlace a tu historial; te llega por este chat en un momento."); }
  if (acceso === "comprobante") {
    const id = mem.focoCasoId ?? (candidatos.length === 1 ? candidatos[0].id : undefined);
    if (!id) return fin(candidatos.length ? preguntaCual(candidatos).texto : "Todavía no tienes tratos para sacar un comprobante.");
    ctx.acciones.push({ tipo: "enviar_comprobante", casoId: id });
    return fin("Te preparé el comprobante; te llega por este chat en un momento.");
  }

  // 8) Planificar (una llamada al modelo), validar y ejecutar con presupuesto.
  if (!texto) return fin("No te alcancé a entender. ¿Me lo cuentas de nuevo?");
  let plan: Plan;
  try {
    plan = validarPlan(await deps.ia.planificar({ texto, hoy: ctx.hoy, contexto: contextoPlan(mem, candidatos) }));
  } catch { throw new Fin("ia no disponible"); }
  const hipotesis = plan.hipotesis || esHipotesis(texto);
  const pasos = plan.pasos.slice(0, MAX_PASOS).filter((p) => !(hipotesis && muta(p.herramienta as Herramienta)));

  const piezas: Pieza[] = [];
  for (const p of pasos) {
    const pieza = await paso(ctx, mem, p, candidatos, hipotesis);
    if (pieza.texto) piezas.push(pieza);
    if (pieza.confirma || pieza.pregunta) break; // espera la respuesta de la persona antes de seguir
  }
  const pregunta = plan.pregunta && /^¿[^¿?!\n]*\?$/.test(plan.pregunta) &&
    !/\b(guarde|anote|registre|envie|pague|confirme|cobra(?:ste|ron)|recibiste)\b/.test(normalizar(plan.pregunta))
    ? plan.pregunta : undefined;
  if (!piezas.length && !pregunta) {
    if (plan.descartes.length && !plan.respuesta) piezas.push({ texto: "No te entendí del todo alguna cifra. ¿Me la repites con calma?" });
    else piezas.push({ texto: "Cuéntame qué te ofrecieron o qué venta quieres anotar." });
  }
  let cuerpoTxt = piezas.map((p) => p.texto).join("\n");
  if (hipotesis && piezas.length) cuerpoTxt = `Es solo una prueba, no guardé nada.\n${cuerpoTxt}`;
  if (pregunta && !piezas.some((p) => p.confirma || p.pregunta)) cuerpoTxt += `${cuerpoTxt ? "\n" : ""}${pregunta}`;
  textoMem(cuerpoTxt);
  return fin(aviso + cuerpoTxt, piezas.some((p) => p.confirma) ? ["Sí", "No"] : undefined);
}
