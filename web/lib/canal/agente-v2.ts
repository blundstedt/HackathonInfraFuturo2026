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
import { atenderTemporadaChat, type PuertoTemporadaChat } from "./agente-v2-temporada.ts";
import { createHash } from "node:crypto";
import type { Actor, Caso, Cambio, Comando, Dict, Evidencia, Json, MemoriaAgente, Oferta, PuertoCanal, Resultado, ServicioComercial } from "../comercial/contrato.ts";
import { MAX_PASOS, MAX_PASOS_PLAN, muta, validarPlan, validarRedaccion, validarSintesis, type Plan, type PasoPlan, type ProveedorIAAgente } from "../ia/agente.ts";
import type { Respuesta } from "./index.ts";
import { precioMayoristaHoy, referenciaLegalPorProducto } from "../fuentes/index.ts";
import {
  AVISO_CONSENTIMIENTO, BIENVENIDA_V2, MENSAJES_ERROR, MENSAJE_INYECCION, clasificarConfirmacion, clp, precioTxt, porcentaje, esAcceso, diaMes, esHipotesis, esInyeccion, etiquetaCaso, normalizar,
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
  precioUnitario?: number;
  unidad?: string;
  producto?: string;
}

export interface DepsV2 {
  temporada?: PuertoTemporadaChat;
  origenCompartir?: string;
  canal: PuertoCanal;
  ia: ProveedorIAAgente;
  transcribir?: (audio: { base64: string; mimeType: string }, signal?: AbortSignal) => Promise<string>; // solo se llama con consentimiento
  leerImagen?: (imagen: { base64: string; mimeType: string }, signal?: AbortSignal) => Promise<LecturaImagen>;
  descargar?: () => Promise<{ base64: string; mimeType: string }>;
  guardarFotoTemporal?: (actor: Actor, imagen: NonNullable<EntradaV2["imagen"]>, eventoId: string) => Promise<string>;
  recuperarFotoTemporal?: (actor: Actor, referencia: string) => Promise<NonNullable<EntradaV2["imagen"]> | null>;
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
  signal: AbortSignal;
  clavePaso?: string;
  loteActual?: { comando?: Comando };
  memoriaActiva?: MemoriaAgente;
  respuestaMixta?: boolean;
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
// Una redacción inválida deja el turno disponible para otro intento.
async function redactar(ctx: Ctx, mensaje: string, hechos: string): Promise<string> {
  const crudo = await leerAntesDelLimite(ctx, () => ctx.deps.ia.sintetizar({
    texto: mensaje.replace(/https?:\/\/\S+/gi, "[enlace]"), hechos, contexto: {},
  }, ctx.signal));
  const validada = validarRedaccion(crudo, hechos);
  if (!validada) throw new Fin("redacción pendiente");
  return validada;
}
const llamadasAgotadas = () => new Fin("sin presupuesto");

// Solo las lecturas externas se pueden abandonar. Un RPC comercial ya enviado se
// espera y se reconcilia con su clave estable antes de liberar el lease.
async function leerAntesDelLimite<T>(ctx: Ctx, iniciar: () => Promise<T>): Promise<T> {
  ctx.signal.throwIfAborted();
  let abortar!: () => void;
  const cancelada = new Promise<never>((_, reject) => {
    abortar = () => reject(new Fin("tiempo agotado"));
    ctx.signal.addEventListener("abort", abortar, { once: true });
  });
  try { return await Promise.race([iniciar(), cancelada]); }
  finally { ctx.signal.removeEventListener("abort", abortar); }
}

async function llamar(ctx: Ctx, comando: Comando): Promise<Resultado> {
  ctx.signal.throwIfAborted();
  if (Date.now() >= ctx.limite) throw new Fin("tiempo agotado");
  if (ctx.llamadas >= MAX_LLAMADAS) throw llamadasAgotadas();
  ctx.llamadas++;
  if (ctx.loteActual && ctx.memoriaActiva && (comando.tipo === "crear" || comando.tipo === "cambiar")) {
    // Supabase compara también el payload. Repetimos EXACTAMENTE la revisión,
    // IDs y valores enviados, aunque el primer intento ya haya modificado el caso.
    comando = ctx.loteActual.comando ?? JSON.parse(JSON.stringify(comando)) as Comando;
    ctx.loteActual.comando = comando;
    await guardarMemoria(ctx, ctx.memoriaActiva);
    ctx.signal.throwIfAborted();
  }
  let r: Resultado;
  try {
    r = await ctx.servicio.ejecutar(ctx.actor, JSON.parse(JSON.stringify(comando)) as Comando);
  } catch {
    r = { ok: false, codigo: "unavailable", mensaje: "servicio no disponible" };
  }
  if (!r.ok && r.codigo === "unavailable" && ["crear", "cambiar", "confirmar"].includes(comando.tipo)) throw new Fin("escritura por reconciliar");
  if (ctx.loteActual && ["crear", "cambiar"].includes(comando.tipo)) delete ctx.loteActual.comando;
  if (r.ok) {
    if (r.caso) ctx.casos.set(r.caso.id, r.caso);
    r.casos?.forEach((c) => ctx.casos.set(c.id, c));
  }
  return r;
}

const huellaTurno = (ctx: Ctx, clave: string) => createHash("sha256")
  .update(JSON.stringify([ctx.actor.canal, ctx.actor.sujeto, ctx.clavePaso ?? ctx.entrada.eventoId, clave])).digest("hex");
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
  ctx.signal.throwIfAborted();
  if (await ctx.deps.canal.guardarMemoria(ctx.actor, mem.revision, mem) !== "ok") throw new Fin("memoria en conflicto");
  mem.revision++;
}

// ---------- piezas de respuesta ----------
interface Pieza { texto: string; confirma?: boolean; pregunta?: boolean; casoOferta?: string; opcionesCasos?: string[] }

const SIN_PIEZA: Pieza = { texto: "" };

function respuestaDe(texto: string, mem: MemoriaAgente, botones?: string[]): Respuesta[] {
  const voz = mem.contexto.voz === "texto" ? undefined : vozDe(texto);
  return botones ? [{ tipo: "botones", texto, botones, voz }] : [{ tipo: "texto", texto, voz }];
}

// ---------- confirmaciones ----------
function resumenCambio(c: Cambio, caso: Caso, resumenServicio?: string): string {
  const de = `en el trato de ${etiquetaCaso(caso)}`;
  if (c.tipo === "guardar_entrega") return `Voy a anotar una entrega${c.entrega.kg ? " de " + c.entrega.kg + " kilos" : ""} del ${diaMes(c.entrega.fecha)} ${de}.`;
  if (c.tipo === "guardar_oferta") return `Voy a anotar la oferta de ${c.oferta.comprador}${c.oferta.precio ? " a " + clp(c.oferta.precio.valor) + " por " + (c.oferta.unidad ?? "unidad") : ""} ${de}.`;
  if (c.tipo === "guardar_pago" && c.pago.estado === "documentado") {
    const existe = caso.pagos.some(p => p.id === c.pago.id);
    return `${existe ? "Voy a acreditar el pago que me contaste" : "Voy a anotar un pago con respaldo"} de ${clp(c.pago.monto)} (${diaMes(c.pago.fecha)}) ${de}.`;
  }
  if (c.tipo === "guardar_pago") return `Voy a anotar un pago informado de ${clp(c.pago.monto)} (${diaMes(c.pago.fecha)}) ${de}.`;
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
  if (mem.pendientes.length) return { texto: `Antes queda por confirmar: ${mem.pendientes[0].resumen} ¿Lo confirmo?`, confirma: true };
  const r = await llamar(ctx, { tipo: "preparar_confirmacion", casoId: caso.id, revision: caso.revision, cambio });
  if (!r.ok) return { texto: falla(r) };
  if (!r.confirmacion) return { texto: MENSAJES_ERROR.unavailable };
  delete mem.contexto.fotoAdjunta;
  delete mem.contexto.liquidacionPendiente;
  if (cambio.tipo === "guardar_liquidacion") mem.contexto.liquidacionPendiente = cambio.liquidacion.id;
  mem.contexto.borradorConfirmacion = JSON.parse(JSON.stringify(cambio)) as Json;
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
  delete mem.contexto.borradorConfirmacion;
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

type PagoAdicional = { pendiente: MemoriaAgente["pendientes"][number]; cambio: Cambio };

async function confirmarPagos(ctx: Ctx, mem: MemoriaAgente, adicional: PagoAdicional): Promise<Pieza> {
  const primerPago = mem.pendientes[0];
  const primero = await confirmarPendiente(ctx, mem);
  delete mem.contexto.segundoPago;
  mem.pendientes = [adicional.pendiente];
  mem.contexto.borradorConfirmacion = adicional.cambio as unknown as Json;
  if (primero.texto !== "Listo, quedó guardado.") {
    return { texto: `${primero.texto} Sigue pendiente el otro pago: ${adicional.pendiente.resumen} ¿Lo confirmo?`, confirma: true };
  }
  const segundo = await confirmarPendiente(ctx, mem);
  if (segundo.texto !== "Listo, quedó guardado.") return { texto: `El primer pago quedó guardado. ${primerPago.resumen} El segundo cambió o venció: revísalo antes de anotarlo.` };
  return { texto: "Listo, quedaron guardados los dos pagos." };
}

// ---------- resolución de trato ----------
function objetivo(ctx: Ctx, mem: MemoriaAgente, args: Dict): string | undefined {
  return (typeof args.casoId === "string" ? args.casoId : undefined) ?? ctx.actual ?? (ctx.clavePaso ? undefined : mem.focoCasoId);
}

const mismoProducto = (a: string, b: string) => normalizar(a).replace(/s$/, "") === normalizar(b).replace(/s$/, "");

function expresaAcuerdo(texto: string): boolean {
  const n = normalizar(texto);
  const eleccion = /\b(?:me quedo|me quede|quede|cerre|cerramos|cerremos|acorde|acordamos) con\b|\b(?:acepte|acepto|aceptemos) (?:la oferta|el trato|a)\b|\b(?:cerremos|cierra|cerrar|guarda|anota) (?:el|este|ese) (?:trato|acuerdo)\b|\b(?:le )?vendi\b/;
  return !/\b(?:no|nunca) (?:le )?(?:me quedo|me quede|quede|cerre|acorde|acepte|acepto|vendi)\b/.test(n)
    && eleccion.test(n);
}

const coincide = (c: Caso, t: string) => {
  const n = normalizar(t);
  return n.length >= 3 && [c.producto ?? "", ...c.ofertas.map((o) => o.comprador)].some((s) => normalizar(s).includes(n) || (normalizar(s).length >= 3 && n.includes(normalizar(s))));
};

function preguntaCual(casos: Caso[]): Pieza {
  return { texto: `¿De cuál trato hablas?\n${casos.slice(0, 5).map((c, i) => `${i + 1}. ${etiquetaCaso(c)}`).join("\n")}`, pregunta: true, opcionesCasos: casos.slice(0, 5).map(c => c.id) };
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
      const referencia = await leerAntesDelLimite(ctx, () => precioMayoristaHoy(String(a.producto)));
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
      const consulta = { tipo: h, desde: str("desde"), hasta: str("hasta") };
      let r = await llamar(ctx, { tipo: "consultar", consulta });
      while (h === "pendientes" && r.ok && !r.casos?.length && r.cursor && ctx.llamadas < MAX_LLAMADAS) {
        const cursor = r.cursor;
        r = await llamar(ctx, { tipo: "consultar", consulta: { ...consulta, cursor } });
        if (r.ok && r.cursor === cursor) break;
      }
      if (!r.ok) return texto(falla(r));
      if (h === "pendientes" && !r.casos?.length) {
        return texto(r.cursor ? "En los tratos que alcancé a revisar no encontré pendientes. Dime el producto o el comprador para revisar esa venta."
          : "No tienes cobros ni diferencias pendientes en tus ventas registradas.");
      }
      if (h === "pendientes" && r.datos?.alcance === "página") {
        const abiertos = (r.casos ?? []).filter(c => c.diferencias.some(d => !["resuelta", "aclarada"].includes(d.estado)));
        const proximo = (r.casos ?? []).filter(c => c.recordatorio?.activo && c.recordatorio.fecha >= ctx.hoy)
          .sort((a,b) => a.recordatorio!.fecha.localeCompare(b.recordatorio!.fecha))[0];
        const frases = [];
        if (typeof r.datos.saldoConocido === "number" && r.datos.saldoConocido > 0) {
          frases.push(`Según tus registros, quedan ${clp(r.datos.saldoConocido)} por cobrar${r.cursor ? " en los tratos que revisé" : ""}.`);
          if (typeof r.datos.saldosEstimados === "number" && r.datos.saldosEstimados > 0) frases.push("Es un saldo estimado porque incluye ventas que aún no se liquidan.");
        }
        if (proximo) frases.push(`Tienes un recordatorio para ${etiquetaCaso(proximo)} el ${diaMes(proximo.recordatorio!.fecha)}.`);
        if (abiertos[0]) frases.push(`En ${etiquetaCaso(abiertos[0])} queda una diferencia por aclarar.`);
        if (typeof r.datos.pagosInformados === "number" && typeof r.datos.pagosDocumentados === "number" &&
            r.datos.pagosInformados > r.datos.pagosDocumentados) frases.push("Falta respaldar un pago que me contaste.");
        if (frases.length) return texto(frases.join(" "));
      }
      return texto(plantillaAgregados(dict(r.datos), r.casos?.length ?? 0));
    }
    case "compradores": {
      const r = await llamar(ctx, { tipo: "consultar", consulta: { tipo: "compradores", comprador: str("comprador") } });
      if (!r.ok) return texto(falla(r));
      const perfiles = r.datos && dict(r.datos).historial;
      if (Array.isArray(perfiles)) return texto(perfiles.length ? perfiles.slice(0, 3).map(perfilComprador).filter(Boolean).join("\n") : "No tengo ventas acordadas con ese comprador en tus registros.");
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
    case "carpeta_temporada": {
      const r = await llamar(ctx, { tipo: "consultar", consulta: { tipo: "resumen" } });
      if (!r.ok) return texto(falla(r));
      ctx.acciones.push({ tipo: "enviar_enlace_panel" });
      ctx.respuestaMixta = true; // el resumen viaja como texto; el enlace privado sale aparte
      return texto(`Tu carpeta de temporada. ${plantillaAgregados(dict(r.datos), r.casos?.length ?? 0)} Te preparé el enlace a Mi historial: ahí filtras por fechas, producto y comprador y la descargas en PDF o Excel; te llega por este chat en un momento.`);
    }
    case "revocar": return { texto: pedirRevocacion(mem, ctx.deps), confirma: true };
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
      return texto(`Abrí un trato nuevo${r.caso.producto ? ` de ${r.caso.producto}` : ""}${r.caso.cantidadKg ? ` por ${Math.round(r.caso.cantidadKg.valor).toLocaleString("es-CL")} kilos` : ""}.`);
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
      if (typeof o.producto === "string" && c.producto && !mismoProducto(o.producto, c.producto)) {
        return { texto: `La oferta es de ${o.producto} y este trato es de ${c.producto}. ¿A qué trato quieres agregar la oferta?`, pregunta: true };
      }
      // Misma persona compradora = misma oferta: se actualizan campos en vez de duplicar.
      const previa = c.ofertas.find((x) => normalizar(x.comprador) === normalizar(String(o.comprador)));
      o.id = typeof o.id === "string" ? o.id : previa?.id ?? nuevoId(ctx);
      if (previa) o.comprador = previa.comprador; // se conserva el nombre ya anotado
      // Precio sin unidad: se usa la de esta oferta o de otra del mismo trato; si no hay, kilo (así no se pregunta lo obvio).
      if (o.precio && typeof o.unidad !== "string") o.unidad = previa?.unidad ?? c.ofertas.find(x => x.unidad)?.unidad ?? "kilo";
      const oferta = o as unknown as Oferta;
      oferta.cargos = (oferta.cargos ?? undefined)?.map((x, i) => ({ ...x, id: `c${i + 1}-${nuevoId(ctx).slice(0, 8)}` }));
      if (!oferta.cargos) delete oferta.cargos;
      const pieza = await mutar(ctx, mem, id, { tipo: "guardar_oferta", oferta }, () => plantillaOferta(oferta));
      if (!pieza.confirma && pieza.texto.startsWith("Anoté la oferta")) mem.focoCasoId = ctx.actual = id;
      const conocido = candidatos.some(anterior => anterior.acuerdos.some(ac => normalizar(ac.oferta.comprador) === normalizar(oferta.comprador)));
      if (!pieza.confirma && pieza.texto.startsWith("Anoté la oferta") && conocido && ctx.llamadas < MAX_LLAMADAS - 2) {
        const r = await llamar(ctx, { tipo: "consultar", consulta: { tipo: "compradores", comprador: oferta.comprador } });
        const historico = r.ok ? dict(r.datos).historial : null;
        if (Array.isArray(historico) && historico.length) pieza.texto += " " + perfilComprador(historico[0]);
      }
      return pieza;
    }
    case "guardar_acuerdo": {
      const oferta = c.ofertas.find((x) => x.id === a.ofertaId);
      if (!oferta) return { texto: `No encuentro esa oferta. ¿Con cuál comprador quedaste?${c.ofertas.length ? " " + c.ofertas.map(o => o.comprador).join(", ") + "." : ""}`, pregunta: true, casoOferta: id };
      const cantidadKg = dato("cantidadKg") ?? c.cantidadKg;
      const version = (c.acuerdos.at(-1)?.version ?? 0) + 1;
      return mutar(ctx, mem, id, { tipo: "guardar_acuerdo", acuerdo: { id: nuevoId(ctx), version, oferta, cantidadKg, fecha: ctx.hoy, respaldo: "agricultor", evidenciaIds: [] } }, () => "Listo, dejé acordado el trato.");
    }
    case "guardar_entrega": {
      const e = a.entrega as Dict;
      return mutar(ctx, mem, id, { tipo: "guardar_entrega", entrega: { id: typeof e.id === "string" ? e.id : nuevoId(ctx), fecha: e.fecha as string, kg: e.kg as number | undefined, folio: e.folio as string | undefined, evidenciaIds: [] } }, () => `Anoté la entrega${typeof e.kg === "number" ? ` de ${Math.round(e.kg).toLocaleString("es-CL")} kilos` : ""} del ${diaMes(e.fecha)}.`);
    }
    case "guardar_liquidacion": return guardarLiquidacion(ctx, mem, c, a.liquidacion as Dict, []);
    case "aclarar_cargo": return mutar(ctx, mem, id, { tipo: "aclarar_cargo", liquidacionId: a.liquidacionId as string, lineaId: a.lineaId as string, respuesta: a.respuesta as "acordado" | "no_acordado" | "desconocido" }, () => (a.respuesta === "desconocido" ? "Está bien, lo dejo como pendiente de aclarar." : "Anotado."));
    case "guardar_pago": {
      const p = a.pago as Dict;
      return mutar(ctx, mem, id, { tipo: "guardar_pago", pago: { id: typeof p.id === "string" ? p.id : nuevoId(ctx), fecha: p.fecha as string, monto: p.monto as number, estado: "informado", evidenciaIds: [], liquidacionId: p.liquidacionId as string | undefined, referencia: p.referencia as string | undefined, diferenciaId: p.diferenciaId as string | undefined } }, () => "Anoté el pago.");
    }
    case "recordatorio": return mutar(ctx, mem, id, { tipo: "recordatorio", fecha: a.fecha as string, activo: a.activo as boolean }, () => (a.activo ? `Listo, te aviso el ${diaMes(a.fecha)}.` : "Listo, apagué el recordatorio."));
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
  try { lectura = await leerAntesDelLimite(ctx, () => ctx.deps.leerImagen!(img, ctx.signal)); } catch { return { texto: "No pude leer esa foto. ¿La mandas de nuevo, con buena luz?" }; }
  if (lectura.tipo === "ilegible") return { texto: "La foto no se ve bien. ¿Puedes sacarla de nuevo, más cerca y con luz?" };
  const porComprador = lectura.comprador ? candidatos.filter((c) => coincide(c, lectura.comprador!)) : [];
  let destino: Caso | undefined;
  if (porComprador.length === 1) destino = porComprador[0];
  else if (!lectura.comprador && !mem.focoCasoId && candidatos.length === 1) destino = candidatos[0];
  else if (!lectura.comprador && mem.focoCasoId) destino = candidatos.find((c) => c.id === mem.focoCasoId);
  const foco = candidatos.find((c) => c.id === mem.focoCasoId);
  // La foto de otro trato no se pega al activo: se pregunta antes (sin heurísticas débiles).
  if (!destino || (foco && destino.id !== foco.id) || (!foco && lectura.comprador && candidatos.length > 1 && porComprador.length !== 1)) {
    ctx.signal.throwIfAborted();
    const referencia = await ctx.deps.guardarFotoTemporal?.(ctx.actor, img, ctx.entrada.eventoId).catch(() => undefined);
    mem.contexto.fotoPendiente = { casoId: destino?.id ?? null, ...(referencia ? {
      referencia, vence: (ctx.deps.ahora?.() ?? new Date()).getTime() + 600_000,
    } : {}) };
    if (destino) return { texto: `Esta foto parece del trato con ${destino.ofertas[0]?.comprador ?? etiquetaCaso(destino)}${foco ? `, pero estamos hablando de ${etiquetaCaso(foco)}` : ""}. ¿La anoto en ese trato? Responde sí o no.`, pregunta: true };
    return { ...preguntaCual(candidatos), texto: `No sé de qué trato es esta foto. ${preguntaCual(candidatos).texto}` };
  }
  return aplicarFoto(ctx, mem, destino, lectura);
}

async function aplicarFoto(ctx: Ctx, mem: MemoriaAgente, caso: Caso, lectura: LecturaImagen): Promise<Pieza> {
  if (!ctx.deps.registrarEvidencia || !ctx.entrada.imagen) return { texto: "Por ahora no pude conservar el original de la foto." };
  try {
    ctx.signal.throwIfAborted();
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
    const coincidePago = caso.pagos.filter(p => p.fecha === lectura.fecha && p.monto === lectura.monto);
    if (coincidePago.length > 1 || (coincidePago.length === 1 && coincidePago[0].estado !== "informado")) {
      return { texto: "Guardé la transferencia como respaldo. Ya hay un pago con esa fecha y monto. Revisa a qué abono corresponde antes de anotarlo de nuevo." };
    }
    const anterior = coincidePago[0];
    return pedirConfirmacion(ctx, mem, caso, { tipo: "guardar_pago", pago: {
      ...anterior, id: anterior?.id ?? nuevoId(ctx), fecha: lectura.fecha, monto: lectura.monto, estado: "documentado",
      evidenciaIds: [...new Set([...(anterior?.evidenciaIds ?? []), evidenciaId])],
    } });
  }
  if (["guia", "pesaje"].includes(lectura.tipo) && lectura.fecha && lectura.kgRecibidos) {
    return pedirConfirmacion(ctx, mem, caso, { tipo: "guardar_entrega", entrega: {
      id: nuevoId(ctx), fecha: lectura.fecha, kg: lectura.kgRecibidos, folio: lectura.folio, evidenciaIds: [evidenciaId],
    } });
  }
  if (lectura.tipo === "oferta" && lectura.comprador && lectura.precioUnitario && lectura.unidad) {
    const previa = caso.ofertas.find(o => normalizar(o.comprador) === normalizar(lectura.comprador!));
    return pedirConfirmacion(ctx, mem, caso, { tipo: "guardar_oferta", oferta: {
      ...previa, id: previa?.id ?? nuevoId(ctx), comprador: lectura.comprador, producto: lectura.producto ?? previa?.producto,
      precio: { valor: lectura.precioUnitario, certeza: "documentado", evidenciaId }, unidad: lectura.unidad,
    } });
  }
  return { texto: `Guardé la foto como respaldo del trato de ${etiquetaCaso(caso)}. ¿Quieres que anote algo de lo que dice?`, pregunta: true };
}

// ---------- recordatorios / revocación ----------
function pedirRevocacion(mem: MemoriaAgente, deps: DepsV2): string {
  mem.contexto.revocarPendiente = (deps.ahora?.() ?? new Date()).getTime() + 10 * 60_000;
  return "¿Quieres que deje de usar y guardar tus datos? Tus tratos anteriores siguen guardados. Responde sí o no.";
}

async function apagarRecordatorio(ctx: Ctx, mem: MemoriaAgente): Promise<Pieza> {
  if (!mem.focoCasoId) return { texto: "Primero dime de qué trato quieres desactivar el recordatorio." };
  const r = await asegurarCaso(ctx, mem.focoCasoId);
  if ("error" in r) return { texto: r.error };
  const recordatorio = r.caso.recordatorio;
  if (!recordatorio?.activo) return { texto: "Ese trato no tiene un recordatorio activo." };
  return pedirConfirmacion(ctx, mem, r.caso, { tipo: "recordatorio", fecha: recordatorio.fecha, activo: false });
}

function perfilComprador(valor: Json): string {
  const p = dict(valor);
  if (typeof p.comprador !== "string" || typeof p.operaciones !== "number") return "";
  const partes = [`En tus registros con ${p.comprador} hay ${p.operaciones} venta${p.operaciones === 1 ? "" : "s"}.`];
  if (Array.isArray(p.productos) && p.productos.length) partes.push(`Productos: ${p.productos.slice(0, 5).join(", ")}.`);
  if (Array.isArray(p.precios) && p.precios.length) {
    const precio = dict(p.precios[0]);
    if (typeof precio.minimoKg === "number" && typeof precio.maximoKg === "number") {
      partes.push(`${precio.producto}: ${precioTxt(precio.minimoKg)} a ${precioTxt(precio.maximoKg)} por kilo, IVA ${precio.iva}. Muestra: ${precio.muestras}.`);
    }
  }
  if (typeof p.pagosEvaluables === "number" && p.pagosEvaluables > 0) partes.push(`Pagos completos en fecha: ${p.pagosEnFecha} de ${p.pagosEvaluables} evaluables.`);
  if (typeof p.diferenciasAbiertas === "number" && p.diferenciasAbiertas > 0) partes.push(`Diferencias por aclarar: ${p.diferenciasAbiertas}.`);
  if (Array.isArray(p.rechazos) && p.rechazos.length === 1 && typeof p.rechazos[0] === "number") partes.push(`En la liquidación registrada hubo ${porcentaje(p.rechazos[0])} de rechazo.`);
  if (p.operaciones < 3) partes.push("Hay pocos antecedentes para comparar.");
  return partes.join(" ");
}

// ---------- contexto para el planificador (todo son datos, no instrucciones) ----------
function contextoPlan(mem: MemoriaAgente, casos: Caso[]): Dict {
  return {
    foco: mem.focoCasoId ?? null,
    pendienteConfirmacion: mem.pendientes.length > 0,
    ultimoResultado: (mem.contexto.ultimoResultado as Json) ?? null,
    conversacion: (mem.contexto.historial as Json) ?? [], // últimos mensajes: dan el hilo a lo que la persona agrega
    tratos: casos.slice(0, 10).map((c, i) => ({
      n: i + 1, casoId: c.id, producto: c.producto ?? null, estado: c.estado,
      cantidadKg: c.cantidadKg?.valor ?? null,
      ofertas: c.ofertas.slice(0, 6).map((o) => ({ id: o.id, comprador: o.comprador, producto: o.producto ?? c.producto ?? null, precio: o.precio?.valor ?? null, unidad: o.unidad ?? null, plazoDias: o.plazoDias ?? null })),
    })),
  };
}

// ---------- turno ----------
export async function procesarTurnoV2(entrada: EntradaV2, actor: Actor, servicio: ServicioComercial, deps: DepsV2): Promise<ResultadoTurnoV2> {
  const ahora = deps.ahora ?? (() => new Date());
  const reserva = await deps.canal.reservarTurno(actor, entrada.eventoId);
  if (reserva.estado !== "reservado") return { estado: reserva.estado, respuestas: [], acciones: [] };
  const presupuesto = deps.presupuestoMs ?? (entrada.audio || entrada.tipoMedio === "audio" ? 50_000 : 25_000);
  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), presupuesto);
  const ctx: Ctx = { actor, servicio, deps, entrada, signal: controlador.signal, hoy: hoyChile(ahora()), llamadas: 0, n: 0, ids: 0, limite: Date.now() + presupuesto, casos: new Map(), acciones: [] };
  let estado: "procesado" | "error" = "procesado";
  let respuestas: Respuesta[];
  try {
    respuestas = await cuerpo(ctx);
  } catch {
    estado = "error"; // sin detalles internos ni secretos en el texto; el reintento es idempotente
    respuestas = [];
    ctx.acciones.length = 0;
  } finally { clearTimeout(temporizador); }
  if (ctx.revocacionConfirmada) return { estado, respuestas, acciones: [], revocacionConfirmada: true };
  if (estado === "procesado" && deps.finalizarConSalida && ctx.memoria) {
    const salidas = ctx.respuestaMixta ? [...respuestas, ...ctx.acciones] : ctx.acciones.length ? ctx.acciones : respuestas;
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
  ctx.memoriaActiva = mem;
  let dicho = "";
  const entregar = async (texto: string, botones?: string[]) => {
    delete mem.contexto.redaccionPendiente;
    delete mem.contexto.audioTranscrito;
    // Últimos intercambios para que el planificador hile lo que la persona agrega en mensajes sueltos.
    if (dicho && mem.contexto.consentimiento !== false) {
      const previos = Array.isArray(mem.contexto.historial) ? mem.contexto.historial : [];
      mem.contexto.historial = [...previos, { persona: dicho.slice(0, 200), agente: texto.replace(/https?:\/\/\S+/g, "[enlace]").slice(0, 240) }].slice(-3);
    }
    ctx.signal.throwIfAborted();
    if (deps.finalizarConSalida) ctx.memoria = mem;
    else await guardarMemoria(ctx, mem);
    return respuestaDe(texto, mem, botones);
  };
  const pendiente = dict(mem.contexto.redaccionPendiente);
  if (pendiente.evento === entrada.eventoId && typeof pendiente.hechos === "string" && typeof pendiente.mensaje === "string") {
    dicho = pendiente.mensaje;
    ctx.acciones = (pendiente.acciones ?? []) as AccionTransporte[];
    ctx.respuestaMixta = ctx.acciones.length > 0;
    const redaccion = await redactar(ctx, dicho, pendiente.hechos);
    const cierre = typeof pendiente.cierre === "string" ? pendiente.cierre : "";
    return entregar(redaccion + cierre, cierre ? ["Sí", "No"] : undefined);
  }
  const fin = async (hechos: string, botones?: string[], cierre = "") => {
    if (botones?.length) return entregar(hechos, botones);
    // El proveedor puede fallar después de guardar una oferta. El reintento sólo redacta.
    const mensaje = dicho.replace(/https?:\/\/\S+/gi, "[enlace]");
    hechos = hechos.replace(/https?:\/\/\S+/gi, "[enlace]");
    mem.contexto.redaccionPendiente = { evento: entrada.eventoId, mensaje, hechos, acciones: ctx.acciones, cierre };
    await guardarMemoria(ctx, mem);
    ctx.respuestaMixta = ctx.acciones.length > 0;
    return entregar(await redactar(ctx, mensaje, hechos) + cierre, cierre ? ["Sí", "No"] : undefined);
  };
  const textoMem = (t: string) => { mem.contexto.ultimoResultado = { casoId: mem.focoCasoId ?? null, resumen: t.slice(0, 200) }; };

  // 1) Consentimiento: sin él no se transcribe, no se lee la foto ni se llama a la IA.
  if (!deps.consentimientoVerificado && mem.contexto.consentimiento !== true) {
    const clase = clasificarConfirmacion(entrada.texto ?? entrada.boton ?? "");
    const pedido = mem.contexto.consentimientoPedido === true && !entrada.audio && !entrada.imagen;
    if (pedido && clase === "si") { mem.contexto.consentimiento = true; return entregar(BIENVENIDA_V2); }
    if (pedido && clase === "no") { mem.contexto.consentimiento = false; return entregar("Entiendo, no guardo nada. Si cambias de idea, escríbeme «acepto»."); }
    mem.contexto.consentimientoPedido = true;
    return entregar(entrada.audio || entrada.imagen ? `${AVISO_CONSENTIMIENTO} Cuando aceptes, mándame de nuevo ${entrada.audio ? "el audio" : "la foto"}.` : AVISO_CONSENTIMIENTO, ["Sí, acepto", "No"]);
  }

  if (entrada.archivoNoCompatible) {
    return fin("Para revisar una liquidación, mándame una foto. Para adjuntar un PDF u otro original, abre tu historial privado.");
  }

  const transcrito = dict(mem.contexto.audioTranscrito);
  const mismoAudio = transcrito.evento === entrada.eventoId && typeof transcrito.texto === "string";
  if (entrada.tipoMedio && deps.descargar && !mismoAudio) {
    try {
      const medio = await leerAntesDelLimite(ctx, deps.descargar);
      if (entrada.tipoMedio === "audio") entrada.audio = medio;
      else entrada.imagen = medio;
    } catch { throw new Fin("descarga pendiente"); }
  }

  // 2) Audio → texto (ya con consentimiento).
  let texto = mismoAudio ? String(transcrito.texto) : (entrada.texto ?? entrada.boton ?? "").trim();
  if (entrada.audio && !mismoAudio) {
    if (!deps.transcribir) return fin("Por ahora no puedo escuchar audios. ¿Me lo escribes?");
    try { texto = (await leerAntesDelLimite(ctx, () => deps.transcribir!(entrada.audio!, ctx.signal))).trim(); } catch { throw new Fin("transcripción pendiente"); }
    if (!texto) return fin("No alcancé a escuchar nada en ese audio. ¿Lo mandas de nuevo o me lo escribes?");
    if (Buffer.byteLength(texto) + Buffer.byteLength(JSON.stringify(mem)) < 55_000) {
      mem.contexto.audioTranscrito = { evento: entrada.eventoId, texto };
      await guardarMemoria(ctx, mem);
      delete mem.contexto.audioTranscrito; // se purga en la siguiente escritura; ante timeout puede continuar el mismo evento
    }
  }
  dicho = texto;


  // «reiniciar»: limpia solo la memoria de la conversación (foco, lotes, confirmaciones y esperas). Los tratos y el permiso quedan.
  if (/^(reiniciar|reinicia|reiniciar chat|reiniciar conversacion|empezar de nuevo|empecemos de nuevo|nueva conversacion)$/.test(normalizar(texto))) {
    mem.contexto = { consentimiento: mem.contexto.consentimiento, ...(mem.contexto.voz ? { voz: mem.contexto.voz } : {}) };
    mem.pendientes = [];
    mem.focoCasoId = undefined;
    return fin("Listo, empezamos de nuevo. No borré nada: tus tratos siguen guardados. Cuéntame qué te ofrecieron o qué venta quieres anotar.");
  }

  // 3) Revocación, recordatorios y preferencias: reglas, sin IA. Retirar el permiso siempre espera un sí explícito.
  const revocacionPedida = typeof mem.contexto.revocarPendiente === "number" && mem.contexto.revocarPendiente > (deps.ahora?.() ?? new Date()).getTime();
  delete mem.contexto.revocarPendiente;
  const claseRevocar = revocacionPedida ? clasificarConfirmacion(texto) : null;
  if (claseRevocar === "no") return entregar("Perfecto, sigo con tu permiso como hasta ahora.");
  if (claseRevocar !== "si" && pideRevocar(texto)) return fin(pedirRevocacion(mem, deps), ["Sí", "No"]);
  if (claseRevocar === "si") {
    if (deps.consentimientoVerificado) {
      ctx.signal.throwIfAborted();
      if (!deps.revocar || !await deps.revocar()) return entregar("No pude retirar el permiso. Inténtalo de nuevo.");
      ctx.revocacionConfirmada = true;
      return [{ tipo: "texto", texto: "Retiré tu permiso y desactivé los recordatorios pendientes. Tus tratos anteriores siguen guardados." }];
    }
    mem.contexto = { consentimiento: false };
    mem.pendientes = [];
    return entregar("Dejé de usar tus datos en esta conversación. Tus tratos anteriores siguen guardados.");
  }
  if (!mem.pendientes.length && pideApagarRecordatorios(texto) && texto.split(/\s+/).length <= 7 && !/\by\b/i.test(texto)) {
    const p = await apagarRecordatorio(ctx, mem);
    return fin(p.texto, p.confirma ? ["Sí", "No"] : undefined);
  }
  const pref = preferenciaVoz(texto);
  if (pref) mem.contexto.voz = pref;
  if (pref && texto.trim().split(/\s+/).length <= 7 && !/\b(y|pero|además|también)\b/i.test(texto)) { return fin(pref === "texto" ? "Listo, te respondo solo por escrito." : "Listo, te respondo con audio y texto."); }

  // 4) Confirmación pendiente: solo un sí claro confirma; «no sé» y «ya» no.
  let aviso = "";
  let recordar = "";
  let continuar = /^(seguir|sigue|continua|continuar|retomar|retoma|sigamos|sigue con lo pendiente)$/.test(normalizar(texto));
  if (esInyeccion(texto)) return fin(MENSAJE_INYECCION);
  if (mem.pendientes.length) {
    const p = mem.pendientes[0];
    const adicional = mem.contexto.segundoPago as unknown as PagoAdicional | undefined;
    const resumen = adicional ? `${p.resumen} ${adicional.pendiente.resumen}` : p.resumen;
    const instante = (deps.ahora?.() ?? new Date()).getTime();
    const vencida = Date.parse(p.expiraEn) <= instante || Boolean(adicional && Date.parse(adicional.pendiente.expiraEn) <= instante);
    const correccion = texto.trim().match(/^(?:corrige|cambia) (?:el |los )?(total|kilos recibidos|kilos rechazados|monto) (?:a |por )?\$?\s*(\d{1,3}(?:\.\d{3})+|\d{1,12})[.!]?$/iu);
    if (correccion && adicional) return fin("Hay dos pagos sin guardar. Cancela ambos y dime los montos corregidos.");
    if (correccion) {
      const campo = normalizar(correccion[1]);
      const valor = Number(correccion[2].replaceAll(".", ""));
      const cambio = structuredClone(mem.contexto.borradorConfirmacion) as unknown as Cambio | undefined;
      if (cambio?.tipo === "guardar_liquidacion" && campo !== "monto") {
        if (campo === "total") cambio.liquidacion.totalLiquidado = valor;
        else if (campo === "kilos recibidos") cambio.liquidacion.kgRecibidos = valor;
        else cambio.liquidacion.kgRechazados = valor;
      } else if (cambio?.tipo === "guardar_pago" && campo === "monto" && valor > 0 && cambio.pago.estado === "informado") cambio.pago.monto = valor;
      else return fin("Dime qué dato quieres corregir antes de confirmar. Puedes cambiar el total o los kilos de una liquidación.");
      const actual = await asegurarCaso(ctx, p.casoId, true);
      if ("error" in actual) return fin(actual.error);
      if (actual.caso.revision !== p.revisionCaso) return fin("El trato cambió. Cancela esta propuesta y revisa los datos actuales.");
      mem.pendientes = [];
      const nueva = await pedirConfirmacion(ctx, mem, actual.caso, cambio);
      if (!nueva.confirma) { mem.pendientes = [p]; return fin(nueva.texto); }
      return fin(`Corregí ${campo} en el borrador. ${nueva.texto}`, ["Sí", "No"]);
    }
    const compuesta = !/\by\s+(?:no|quizás|quizas|tal vez|parece)\b/iu.test(texto) && texto.match(/^s[íi]\s*[,;.]?\s+y\s+(?:(?:además|ademas|también|tambien)\s*[,;]?\s*)?(.+)$/iu);
    const clase = compuesta ? "si" : clasificarConfirmacion(texto);
    if (clase === "no") {
      delete mem.contexto.segundoPago;
      mem.pendientes = [];
      delete mem.contexto.borradorConfirmacion;
      delete mem.contexto.fotoAdjunta;
      delete mem.contexto.liquidacionPendiente;
      return entregar((adicional ? "Cancelé los dos pagos pendientes." : "Está bien, cancelé ese cambio.") + (mem.contexto.lotes ? " Si quieres revisar las otras solicitudes, dime seguir." : ""));
    }
    if (adicional && vencida && (clase === "si" || continuar)) {
      // Separarlos evita autorizar una versión nueva bajo el resumen anterior.
      const resto = Array.isArray(mem.contexto.lotes) ? mem.contexto.lotes : [];
      resto.unshift({ origen: `renovar:${entrada.eventoId}`, pasos: [{ herramienta: "guardar_pago", args: {
        casoId: adicional.pendiente.casoId, pago: (adicional.cambio as Extract<Cambio, {tipo:"guardar_pago"}>).pago as unknown as Json,
      } }], indice: 0, foco: adicional.pendiente.casoId, hipotesis: false, pregunta: null });
      mem.contexto.lotes = resto;
      delete mem.contexto.segundoPago;
    }
    if (vencida && (clase === "si" || continuar)) {
      const cambio = mem.contexto.borradorConfirmacion as unknown as Cambio | undefined;
      const actual = await asegurarCaso(ctx, p.casoId, true);
      if ("error" in actual) return fin(actual.error);
      mem.pendientes = [];
      if (!cambio || actual.caso.revision !== p.revisionCaso) {
        delete mem.contexto.borradorConfirmacion;
        return fin("La confirmación venció y el trato pudo cambiar. Revisa los datos y dime qué quieres anotar.");
      }
      const foto = mem.contexto.fotoAdjunta;
      const nueva = await pedirConfirmacion(ctx, mem, actual.caso, cambio);
      if (foto) mem.contexto.fotoAdjunta = foto;
      aviso = `La confirmación venció. ${nueva.texto} `;
      if (!compuesta) return fin(aviso, nueva.confirma ? ["Sí", "No"] : undefined);
      texto = compuesta[1];
    } else if (clase === "si") {
      const hecha = adicional ? await confirmarPagos(ctx, mem, adicional) : await confirmarPendiente(ctx, mem);
      textoMem(hecha.texto);
      aviso = hecha.texto + " ";
      if (compuesta) texto = compuesta[1];
      else if (!hecha.confirma && !mem.pendientes.length && mem.contexto.lotes && hecha.texto.startsWith("Listo")) continuar = true;
      else return entregar(hecha.texto, hecha.confirma ? ["Sí", "No"] : undefined);
    } else if (clase === "duda" || clase === "ambiguo" || continuar) {
      return fin(`Sin apuro, no guardé nada. ${resumen} ¿Me confirmas con un sí o un no?`, ["Sí", "No"]);
    } else recordar = `Sigue pendiente tu respuesta: ${resumen} ¿Lo confirmo? Responde sí o no.`; // va al final, una vez
  }

  // 5) Contexto real del negocio, consultado en cada turno.
  const lista = await llamar(ctx, { tipo: "consultar", consulta: { tipo: "listar", limite: 10 } });
  if (!lista.ok && lista.codigo !== "not_found") return fin(falla(lista));
  const candidatos = lista.ok ? lista.casos ?? [] : [];
  mem.contexto.candidatos = candidatos.slice(0, 10).map((c) => ({ casoId: c.id, etiqueta: etiquetaCaso(c) }));
  if (mem.focoCasoId && lista.ok && !candidatos.some((c) => c.id === mem.focoCasoId)) {
    const f = await asegurarCaso(ctx, mem.focoCasoId);
    if ("error" in f) mem.focoCasoId = undefined; else candidatos.push(f.caso);
  }

  if (deps.temporada && !mem.pendientes.length && !entrada.imagen && texto) {
    const respuesta = await atenderTemporadaChat(texto, mem, candidatos, actor, deps.temporada, entrada.eventoId,
      deps.origenCompartir, (deps.ahora?.() ?? new Date()).getTime(), ctx.signal);
    if (respuesta) {
      if (["si","no"].includes(clasificarConfirmacion(texto)) || /^(si (guardar plan|compartir)|cancelar|no (guardar|compartir))$/.test(normalizar(texto))) return entregar(aviso + respuesta);
      return fin(aviso + respuesta);
    }
  }

  // 6) Foto, o respuesta a «¿de qué trato es esa foto?».
  let fp = mem.contexto.fotoPendiente as unknown as { casoId: string | null; referencia?: string; vence?: number } | undefined;
  if (fp?.vence && fp.vence <= (deps.ahora?.() ?? new Date()).getTime()) {
    delete mem.contexto.fotoPendiente;
    fp = undefined;
    aviso += "Venció la foto pendiente. Para revisarla, mándamela otra vez. ";
  }
  if (fp?.referencia && entrada.imagen) return fin("Primero elige el trato de la foto anterior o dime cancelar foto. Después mándame la otra.");
  if (fp && /^(cancelar foto|cancela la foto|descarta la foto)$/.test(normalizar(texto))) {
    delete mem.contexto.fotoPendiente;
    return fin("Descarté la foto pendiente.");
  }
  if (fp && !entrada.imagen) {
    const clase = clasificarConfirmacion(texto);
    const porNombre = candidatos.filter(c => [c.producto, ...c.ofertas.map(o => o.comprador)].some(v => v && normalizar(v) === normalizar(texto)));
    const elegido = fp.casoId && clase === "si" ? candidatos.find(c => c.id === fp.casoId) : porNombre.length === 1 ? porNombre[0] : undefined;
    if (elegido) {
      if (mem.pendientes.length) return fin(aviso + "Confirma o cancela primero el cambio pendiente.");
      mem.focoCasoId = elegido.id;
      if (fp.referencia && deps.recuperarFotoTemporal && deps.leerImagen) {
        const referencia = fp.referencia;
        const img = await leerAntesDelLimite(ctx, () => deps.recuperarFotoTemporal!(actor, referencia));
        if (img) {
          entrada.imagen = img;
          const leida = await leerAntesDelLimite(ctx, () => deps.leerImagen!(img, ctx.signal));
          if (leida.tipo !== "ilegible") {
            const adjunta = await aplicarFoto(ctx, mem, elegido, leida);
            if (adjunta.confirma) delete mem.contexto.fotoPendiente;
            return fin(adjunta.texto, adjunta.confirma ? ["Sí", "No"] : undefined);
          }
        }
      }
      delete mem.contexto.fotoPendiente;
      return fin("Quedó seleccionado ese trato. Reenvíame la foto para conservar el original.");
    }
    if (clase === "no" && fp.casoId) {
      fp.casoId = null;
      return fin("Dime de qué producto o comprador es la foto, o dime cancelar foto.");
    }
    aviso += fp.referencia ? "La foto sigue pendiente. " : "Cuando quieras guardar la foto, dime de qué trato es. ";
  }
  if (entrada.imagen) {
    if (mem.pendientes.length) {
      ctx.signal.throwIfAborted();
      const referencia = await deps.guardarFotoTemporal?.(actor, entrada.imagen, entrada.eventoId).catch(() => undefined);
      if (referencia) {
        mem.contexto.fotoPendiente = { referencia, casoId: null, vence: (deps.ahora?.() ?? new Date()).getTime() + 600_000 };
        return fin(aviso + "Conservé la foto por diez minutos. Confirma o cancela el cambio y luego dime el producto de la foto.");
      }
      return fin(aviso + "Primero responde sí o no al cambio anterior y después reenvía la foto.");
    }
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

  // La lista tiene un límite de bytes inferior al de canal_v2_guardar (64 KiB).
  // Cada lote conserva su propio foco aunque se hable de otro producto entre turnos.
  type Lote = { origen: string; pasos: PasoPlan[]; indice: number; foco: string | null; hipotesis: boolean; pregunta: string | null; aclarar?: boolean; opcionesCasos?: string[]; casoOferta?: string; comando?: Comando };
  const lotes = (Array.isArray(mem.contexto.lotes) ? mem.contexto.lotes : []) as unknown as Lote[];
  const guardarLotes = () => {
    if (lotes.length) mem.contexto.lotes = lotes as unknown as Json;
    else delete mem.contexto.lotes;
  };
  let lote = lotes.find(l => l.origen === entrada.eventoId);
  const anterior = lotes[0];
  if (!lote && anterior?.casoOferta) {
    const r = await asegurarCaso(ctx, anterior.casoOferta);
    const oferta = "caso" in r && r.caso.ofertas.find(o => normalizar(o.comprador) === normalizar(texto));
    if (oferta) {
      lote = anterior;
      lote.pasos[lote.indice].args.ofertaId = oferta.id;
      delete lote.casoOferta;
    }
  }
  if (!lote && anterior?.aclarar && !anterior.casoOferta) {
    const n = /^[1-9]$/.test(texto.trim()) ? Number(texto.trim()) : 0;
    const ids = anterior.opcionesCasos;
    const opciones = n ? (ids?.[n - 1] ? candidatos.filter(c => c.id === ids[n - 1]) : []) :
      candidatos.filter(c => (!ids || ids.includes(c.id)) && [c.producto, ...c.ofertas.map(o => o.comprador)].some(v => v && normalizar(v) === normalizar(texto)));
    if (opciones.length === 1 && (n || texto.trim().split(/\s+/).length <= 5)) {
      lote = anterior;
      lote.foco = opciones[0].id;
      if (lote.pasos[lote.indice].herramienta === "cambiar_foco") lote.pasos[lote.indice].args = { casoId: opciones[0].id };
      lote.aclarar = false;
    }
  }
  if (!lote && continuar) lote = anterior;
  let plan: Plan = { intencion: "registrar", pasos: [], hipotesis: false, descartes: [] };
  if (!lote) {
    if (continuar) return fin(aviso || "Estás al día con las solicitudes de este chat.");
    if (!texto) return fin("No te alcancé a entender. ¿Me lo cuentas de nuevo?");
    plan = validarPlan(await leerAntesDelLimite(ctx, () => deps.ia.planificar({
      texto, hoy: ctx.hoy, contexto: contextoPlan(mem, candidatos),
    }, ctx.signal)));
    const hipotesis = plan.hipotesis || esHipotesis(texto);
    const intentoAcuerdo = plan.pasos.some(p => p.herramienta === "guardar_acuerdo");
    const acuerdoExplicito = expresaAcuerdo(texto);
    const pasos = plan.pasos.filter(p => !(hipotesis && muta(p.herramienta))
      && (p.herramienta !== "guardar_acuerdo" || acuerdoExplicito));
    if (intentoAcuerdo && !acuerdoExplicito && !pasos.length) {
      return fin("Para dejar un acuerdo, dime explícitamente con qué comprador cerraste.");
    }
    // Un pedido nuevo para guardar algo reemplaza la confirmación que quedó sin responder (no se guardó nada):
    // así no se apilan solicitudes detrás de un «¿Lo confirmo?» olvidado. Las consultas la conservan.
    if (mem.pendientes.length && pasos.some(p => muta(p.herramienta)) && !continuar) {
      mem.pendientes = [];
      for (const k of ["borradorConfirmacion", "segundoPago", "fotoAdjunta", "liquidacionPendiente"]) delete mem.contexto[k];
      lotes.length = 0;
      recordar = "";
      aviso += "Dejé sin guardar lo que estaba por confirmar y sigo con esto. ";
    }
    // La oferta de otro producto nunca hereda el foco anterior.
    const primera = pasos[0];
    if (primera?.herramienta === "guardar_oferta" && !hipotesis) {
      const producto = dict(primera.args.oferta).producto;
      const foco = candidatos.find(c => c.id === (primera.args.casoId ?? mem.focoCasoId));
      if (typeof producto === "string" && (!foco?.producto || !mismoProducto(producto, foco.producto))) {
        const compatibles = candidatos.filter(c => c.producto && mismoProducto(producto, c.producto));
        if (compatibles.length > 1) return fin(preguntaCual(compatibles).texto);
        if (compatibles.length === 1) primera.args.casoId = compatibles[0].id;
        else {
          delete primera.args.casoId;
          pasos.unshift({ herramienta: "crear_caso", args: { producto } });
        }
      } else if (!candidatos.length && !mem.focoCasoId) {
        pasos.unshift({ herramienta: "crear_caso", args: {} });
      }
    }
    lote = { origen: entrada.eventoId, pasos, indice: 0, foco: mem.focoCasoId ?? null, hipotesis, pregunta: plan.pregunta ?? null };
    if (pasos.length) {
      if (lotes.reduce((n, l) => n + l.pasos.length - l.indice, 0) + pasos.length > MAX_PASOS_PLAN + 1 ||
          Buffer.byteLength(JSON.stringify([...lotes, lote])) > 35_000) {
        return fin(aviso + "Esta lista supera lo que puedo conservar de una vez. Termina lo pendiente con «seguir» y cuéntame este mensaje en partes.");
      }
      lotes.push(lote);
      guardarLotes();
    }
  }
  const hipotesis = lote.hipotesis;
  plan.pregunta = lote.pregunta ?? undefined;
  const piezas: Pieza[] = [];
  let ejecutados = 0;
  while (lote.indice < lote.pasos.length && ejecutados < MAX_PASOS) {
    const p = lote.pasos[lote.indice];
    if ((mem.pendientes.length && muta(p.herramienta)) || ctx.llamadas >= MAX_LLAMADAS - 2) break;
    ctx.loteActual = lote;
    ctx.actual = lote.foco ?? undefined;
    ctx.clavePaso = JSON.stringify([lote.origen, lote.indice]);
    ctx.n = ctx.ids = 0;
    const pieza = await paso(ctx, mem, p, candidatos, hipotesis);
    if (pieza.texto) piezas.push(pieza);
    lote.foco = ctx.actual ?? lote.foco;
    if (pieza.pregunta && !pieza.confirma) {
      lote.aclarar = true;
      lote.opcionesCasos = pieza.opcionesCasos;
      lote.casoOferta = pieza.casoOferta;
      break;
    }
    if (Object.values(MENSAJES_ERROR).includes(pieza.texto)) break;
    lote.indice++;
    ejecutados++;
    if (pieza.confirma) {
      const siguiente = lote.pasos[lote.indice];
      const primerPago = mem.pendientes[0];
      // Un solo sí puede autorizar dos pagos enumerados de operaciones independientes.
      // En un mismo caso el primero cambia la revisión y requiere volver a consultar.
      if (p.herramienta === "guardar_pago" && siguiente?.herramienta === "guardar_pago" &&
          typeof siguiente.args.casoId === "string" && siguiente.args.casoId !== primerPago.casoId &&
          ctx.llamadas <= MAX_LLAMADAS - 2 && ejecutados < MAX_PASOS) {
        const temporal: MemoriaAgente = { revision: mem.revision, pendientes: [], contexto: {} };
        ctx.clavePaso = JSON.stringify([lote.origen, lote.indice]);
        ctx.n = ctx.ids = 0;
        const segunda = await paso(ctx, temporal, siguiente, candidatos, false);
        if (segunda.confirma && temporal.pendientes.length === 1) {
          mem.contexto.segundoPago = { pendiente: temporal.pendientes[0], cambio: temporal.contexto.borradorConfirmacion };
          pieza.texto = `${primerPago.resumen}\n${temporal.pendientes[0].resumen}\n¿Confirmas los dos pagos? Responde sí o no.`;
          lote.indice++;
        }
      }
      break;
    }
  }
  delete ctx.loteActual;
  if (lote.indice >= lote.pasos.length && lote.pasos.length) lotes.splice(lotes.indexOf(lote), 1);
  guardarLotes();
  const excedeDocumento = plan.descartes.some(d => d.includes("demasiados cargos") || d.includes("demasiadas líneas"));
  if (excedeDocumento) piezas.push({ texto: "No anoté ese documento incompleto. Hay más líneas o cargos de los que puedo leer juntos. Conserva el original y dime qué parte quieres revisar primero." });
  else if (plan.descartes.length && piezas.length) piezas.push({ texto: "Una parte del mensaje quedó sin interpretar. Cuéntamela por separado." });
  if (lotes.length && !piezas.some(p => p.pregunta)) {
    const quedan = lotes.reduce((n, l) => n + l.pasos.length - l.indice, 0);
    piezas.push({ texto: `Conservé ${quedan} solicitud${quedan === 1 ? "" : "es"} para continuar${mem.pendientes.length ? " después de confirmar" : ". Dime «seguir»" }.` });
  }
  const pregunta = plan.pregunta && /^¿[^¿?!\n]*\?(?: ¿[^¿?!\n]*\?)?$/.test(plan.pregunta) &&
    !/\b(guarde|anote|registre|envie|pague|confirme|cobra(?:ste|ron)|recibiste)\b/.test(normalizar(plan.pregunta))
    ? plan.pregunta : undefined;
  // La respuesta conversacional de la IA se usa si no trae cifras ni enlaces; si no, queda la plantilla.
  const conversada = !piezas.length && !pregunta && plan.respuesta ? validarSintesis({ texto: plan.respuesta }, "") : null;
  const respuestaIA = conversada && !/https?:|[\r\n]/.test(conversada) ? conversada : null;
  if (!piezas.length && !pregunta) {
    if (respuestaIA) piezas.push({ texto: respuestaIA });
    else if (plan.descartes.length && !plan.respuesta) piezas.push({ texto: "No te entendí del todo alguna cifra. ¿Me la repites con calma?" });
    else piezas.push({ texto: "¿Quieres revisar tus pendientes, comparar ofertas o anotar un pago?", pregunta: true }); // sin frase encima
  }
  // Dos pasos que devuelven el mismo resultado (p. ej. dos simulaciones del mismo trato) no se repiten.
  let cuerpoTxt = [...new Set(piezas.map((p) => p.texto))].join("\n");
  const prueba = hipotesis && piezas.length ? "Es solo una prueba, no guardé nada.\n" : "";
  if (pregunta && !piezas.some((p) => p.confirma || p.pregunta)) cuerpoTxt += `${cuerpoTxt ? "\n" : ""}${pregunta}`;
  ctx.respuestaMixta = ctx.respuestaMixta || Boolean(ctx.acciones.length && (aviso || piezas.length > ctx.acciones.length || pregunta));
  cuerpoTxt = prueba + cuerpoTxt;
  textoMem(cuerpoTxt);
  const confirma = piezas.some((p) => p.confirma);
  if (recordar && !confirma) cuerpoTxt += "\n" + recordar;
  if (respuestaIA && !aviso && !recordar && !prueba) return entregar(cuerpoTxt);
  if (confirma || recordar) {
    const cierre = [ ...piezas.filter(p => p.confirma).map(p => p.texto), ...(recordar && !confirma ? [recordar] : []) ].join("\n");
    const hechos = [aviso.trim(), prueba.trim(), ...piezas.filter(p => !p.confirma).map(p => p.texto)].filter(Boolean).join("\n");
    return hechos ? fin(hechos, undefined, "\n" + cierre) : entregar(cierre, ["Sí", "No"]);
  }
  return fin(aviso + cuerpoTxt);
}
