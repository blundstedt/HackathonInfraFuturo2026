// Conversación del agricultor. La usa el simulador web (/api/chat) y más adelante el webhook de Kapso.
// Regla de diseño: audio corto + una línea con la cifra clave, botones en vez de escribir.
import { obtenerConversacion, guardarConversacion, type Conversacion } from "@/lib/db";
import { extraerLiquidacion, extraerOfertas } from "@/lib/ia";
import { clp, compararOfertas, conciliarLiquidacion, pct } from "@/lib/motor";

export type Respuesta =
  | { tipo: "texto"; texto: string; voz?: string }
  | { tipo: "botones"; texto: string; botones: string[]; voz?: string }
  | { tipo: "imagen"; url: string; pie: string }
  | { tipo: "aviso"; texto: string }; // mensajes de sistema / mocks marcados

export interface Entrada {
  telefono: string;
  texto?: string;
  boton?: string;
  imagen?: { base64: string; mimeType: string };
}

const PERSONA_CONFIANZA = "Carla (hija)"; // MOCK: en el producto la agrega el agricultor reenviando un contacto

function respuestaComparacion(c: Conversacion): Respuesta[] {
  const comp = compararOfertas(c.ofertas, c.volumenKg!, c.rechazoSupuesto);
  c.comparacion = comp;
  c.estado = "esperando_trato";
  const lineas = comp.resultados.map((r) => {
    const o = c.ofertas.find((x) => x.id === r.ofertaId)!;
    return `${r.ofertaId}) ${o.comprador.nombre}: ${clp(r.neto)}`;
  });
  const mejor = c.ofertas.find((o) => o.id === comp.mejorOfertaId)!;
  return [
    { tipo: "texto", texto: `${comp.explicacion}\n\n${lineas.join("\n")}\n(supuse ${pct(c.rechazoSupuesto)} de rechazo; dime si es otro)`, voz: comp.explicacion },
    { tipo: "botones", texto: `¿Cierras el trato con ${mejor.comprador.nombre}?`, botones: ["Sí", "No"], voz: `¿Cierras el trato con ${mejor.comprador.nombre}?` },
  ];
}

function cerrarTrato(c: Conversacion, ofertaId: string): Respuesta[] {
  const oferta = c.ofertas.find((o) => o.id === ofertaId)!;
  c.acuerdo = { casoId: `${c.telefono}-${Date.now()}`, oferta, volumenKg: c.volumenKg!, fecha: new Date().toISOString(), version: 1 };
  c.estado = "acordado";
  const precio = oferta.modalidad === "por_caja" ? `${clp(oferta.precioUnitario)} la caja de ${oferta.kgPorCaja} kg` : `${clp(oferta.precioUnitario)} el kilo`;
  const texto = `Anotado el trato con ${oferta.comprador.nombre}: ${c.volumenKg!.toLocaleString("es-CL")} kg a ${precio}${oferta.fleteCargoAgricultor ? `, flete tuyo de ${clp(oferta.fleteCargoAgricultor)}` : ""}${oferta.pagaSoloAceptado ? ", pagan solo lo aceptado" : ""}. Sin otros descuentos.`;
  return [
    { tipo: "texto", texto, voz: `Listo, anoté el trato con ${oferta.comprador.nombre}.` },
    { tipo: "imagen", url: `/api/tarjeta?tipo=trato&comprador=${encodeURIComponent(oferta.comprador.nombre)}&detalle=${encodeURIComponent(texto)}`, pie: "Tarjeta del trato: guárdala o reenvíasela al comprador." },
    { tipo: "texto", texto: "Cuando te paguen, mándame una foto de la liquidación y la reviso.", voz: "Cuando te paguen, mándame una foto de la liquidación." },
  ];
}

function textoLectura(c: Conversacion): string {
  const l = c.lecturaPendiente!;
  const detalle = l.lineas.map((x) => `• ${x.concepto}: ${clp(x.monto)}`).join("\n");
  return `Leí esto:\nRecibidos ${l.kgRecibidos.toLocaleString("es-CL")} kg, rechazados ${l.kgRechazados.toLocaleString("es-CL")} kg\n${detalle}\nTotal pagado: ${clp(l.totalPagado)}\n¿Está bien?`;
}

function auditar(c: Conversacion): Respuesta[] {
  const l = c.lecturaPendiente!;
  const acuerdo = c.acuerdo!;
  const conc = conciliarLiquidacion(acuerdo, { casoId: acuerdo.casoId, ...l, confirmadaPorAgricultor: true }, c.ofertas);
  c.ultimaConciliacion = conc;
  const cobros = conc.observaciones.filter((o) => o.tipo === "cargo_no_acordado" || o.tipo === "diferencia_monto");
  const totalCobros = cobros.reduce((s, o) => s + Math.abs(o.diferencia ?? 0), 0);
  c.historial.push({ fecha: new Date().toISOString(), producto: acuerdo.oferta.producto, comprador: acuerdo.oferta.comprador.nombre, volumenKg: acuerdo.volumenKg, netoPagado: l.totalPagado, cobrosNoAcordados: totalCobros });
  c.estado = "inicio";
  c.lecturaPendiente = undefined;

  if (cobros.length === 0) {
    return [{ tipo: "texto", texto: `Todo cuadra con el trato. Te pagaron ${clp(l.totalPagado)}.`, voz: "Todo cuadra con el trato." }];
  }
  const principal = cobros[0];
  const resp: Respuesta[] = [
    { tipo: "texto", texto: `⚠️ ${cobros.map((o) => o.mensaje).join("\n")}${conc.impactoEnDecision ? `\n${conc.impactoEnDecision}` : ""}`, voz: `Ojo. ${principal.mensaje} ${conc.impactoEnDecision ?? ""}` },
    { tipo: "imagen", url: `/api/tarjeta?tipo=reclamo&comprador=${encodeURIComponent(acuerdo.oferta.comprador.nombre)}&concepto=${encodeURIComponent(principal.concepto)}&monto=${Math.round(totalCobros)}&esperado=${Math.round(conc.netoEsperado)}&pagado=${Math.round(conc.netoPagado)}`, pie: "Tarjeta del reclamo: reenvíasela al comprador." },
    { tipo: "aviso", texto: `[SIMULADO] Copia enviada por WhatsApp a tu persona de confianza: ${PERSONA_CONFIANZA}.` },
  ];
  return resp;
}

function responderHistorial(c: Conversacion): Respuesta[] {
  if (c.historial.length === 0) return [{ tipo: "texto", texto: "Todavía no tengo ventas tuyas revisadas.", voz: "Todavía no tengo ventas tuyas revisadas." }];
  const total = c.historial.reduce((s, h) => s + h.netoPagado, 0);
  const cobros = c.historial.reduce((s, h) => s + h.cobrosNoAcordados, 0);
  const ultima = c.historial[c.historial.length - 1];
  const texto = `Este mes te pagaron ${clp(total)} en ${c.historial.length} venta(s). La última: ${ultima.comprador}, ${ultima.volumenKg.toLocaleString("es-CL")} kg.${cobros ? ` Hay ${clp(cobros)} en cobros que no estaban en el trato.` : ""}`;
  return [{ tipo: "texto", texto, voz: texto }];
}

// Cambio rápido de flete ("el flete subió a 250 mil"): solo en mensajes cortos, para no confundirlo con un mensaje de ofertas.
const nuevoFlete = (s: string) => {
  if (s.length > 80) return null;
  const m = s.match(/flete[^\d]*(\d[\d.\s]*\d|\d)\s*(mil|lucas)?/i);
  if (!m) return null;
  const n = Number(m[1].replace(/[.\s]/g, ""));
  return m[2] ? n * 1000 : n;
};

export async function procesarMensaje(e: Entrada): Promise<Respuesta[]> {
  const c = await obtenerConversacion(e.telefono);
  const texto = (e.texto ?? "").trim();
  let out: Respuesta[];

  if (/^reiniciar$/i.test(texto)) {
    await guardarConversacion({ telefono: e.telefono, estado: "inicio", rechazoSupuesto: 0.04, ofertas: [], historial: [] });
    return [{ tipo: "aviso", texto: "Conversación reiniciada." }];
  }

  if (/(cu[aá]nto me (pagaron|han pagado)|historial|c[oó]mo me fue)/i.test(texto)) {
    out = responderHistorial(c);
  } else if (e.boton && c.estado === "esperando_trato") {
    if (e.boton === "Sí") out = cerrarTrato(c, c.comparacion!.mejorOfertaId);
    else if (e.boton === "No") out = [{ tipo: "botones", texto: "¿Con quién cierras entonces?", botones: c.ofertas.map((o) => `Cerrar con ${o.id}`) }];
    else out = cerrarTrato(c, e.boton.replace("Cerrar con ", ""));
  } else if (e.boton && c.estado === "confirmando_liquidacion") {
    if (e.boton === "Sí") out = auditar(c);
    else if (e.boton === "Repetir") out = [{ tipo: "botones", texto: textoLectura(c), botones: ["Sí", "No", "Repetir"] }];
    else {
      c.estado = "acordado";
      out = [{ tipo: "texto", texto: "Ok. Mándame otra foto, más cerca y con buena luz.", voz: "Mándame otra foto, más cerca y con buena luz." }];
    }
  } else if (e.imagen) {
    if (!c.acuerdo) out = [{ tipo: "texto", texto: "Primero cuéntame el trato (las ofertas) y después reviso la liquidación.", voz: "Primero cuéntame el trato." }];
    else {
      c.lecturaPendiente = await extraerLiquidacion(e.imagen.base64, e.imagen.mimeType);
      c.estado = "confirmando_liquidacion";
      out = [{ tipo: "botones", texto: textoLectura(c), botones: ["Sí", "No", "Repetir"], voz: `Leí que te pagaron ${clp(c.lecturaPendiente.totalPagado)}. ¿Está bien?` }];
    }
  } else if (c.ofertas.length >= 2 && nuevoFlete(texto) !== null) {
    const nuevo = nuevoFlete(texto)!;
    c.ofertas = c.ofertas.map((o) => (o.fleteCargoAgricultor > 0 ? { ...o, fleteCargoAgricultor: nuevo } : o));
    out = [{ tipo: "aviso", texto: `Flete actualizado a ${clp(nuevo)}.` }, ...respuestaComparacion(c)];
  } else if (texto.length <= 80 && /rechaz/i.test(texto) && c.ofertas.length >= 2 && /(\d+[.,]?\d*)\s*%/.test(texto)) {
    c.rechazoSupuesto = Number(texto.match(/(\d+[.,]?\d*)\s*%/)![1].replace(",", ".")) / 100;
    out = respuestaComparacion(c);
  } else if (texto) {
    const ex = await extraerOfertas(c.estado === "esperando_datos" ? `${c.ofertas.length ? JSON.stringify({ ofertasPrevias: c.ofertas, volumenKg: c.volumenKg }) + "\n" : ""}${texto}` : texto);
    if (ex.ofertas.length) c.ofertas = ex.ofertas;
    c.volumenKg = ex.volumenKg ?? c.volumenKg;
    c.producto = ex.producto ?? c.producto;
    if (ex.rechazoMencionado != null) c.rechazoSupuesto = ex.rechazoMencionado;
    if (c.ofertas.length < 2) {
      c.estado = "esperando_datos";
      out = [{ tipo: "texto", texto: "Cuéntame las dos ofertas que tienes: quién compra, a qué precio, si retira o le llevas, y quién paga el flete.", voz: "Cuéntame las dos ofertas que tienes." }];
    } else if (ex.faltantes.length) {
      c.estado = "esperando_datos";
      out = [{ tipo: "texto", texto: ex.faltantes[0], voz: ex.faltantes[0] }];
    } else {
      out = respuestaComparacion(c);
    }
  } else {
    out = [{ tipo: "texto", texto: "Hola, soy Trato Justo. Mándame las ofertas que tienes por tu cosecha y te digo cuál conviene." }];
  }

  await guardarConversacion(c);
  return out;
}
