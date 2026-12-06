// Conversación del agricultor. La usa el simulador web (/api/chat) y más adelante el webhook de Kapso.
// Regla de diseño: audio corto + una línea con la cifra clave, botones en vez de escribir.
import { obtenerConversacion, guardarConversacion, type Conversacion } from "@/lib/db";
import { extraerLiquidacion, extraerOfertas, transcribirAudio } from "@/lib/ia";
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
  audio?: { base64: string; mimeType: string };
}

const PERSONA_CONFIANZA = "Carla (hija)"; // MOCK: en el producto la agrega el agricultor reenviando un contacto

const kg = (n: number) => `${Math.round(n).toLocaleString("es-CL")} kilos`;
// Redondea los kilos del umbral hacia abajo, a la decena, para no prometer de más.
const kgUmbral = (r: number, vol: number) => Math.floor((r * vol) / 10) * 10;

// MOCK Croma: revisión del comprador en fallos judiciales. Pendiente conectar la API real.
function revisarComprador(nombre: string): string {
  return `✅ Revisé a ${nombre}: no aparece en juicios por no pagar (revisión simulada).`;
}

// Una sola respuesta: primero la recomendación, cantidades en kilos y pesos, al final la pregunta.
function respuestaComparacion(c: Conversacion): Respuesta[] {
  const comp = compararOfertas(c.ofertas, c.volumenKg!, c.rechazoSupuesto);
  c.comparacion = comp;
  c.estado = "esperando_trato";
  const ordenados = [...comp.resultados].sort((a, b) => b.neto - a.neto);
  const nombre = (id: string) => c.ofertas.find((o) => o.id === id)!.comprador.nombre;
  const mejor = c.ofertas.find((o) => o.id === comp.mejorOfertaId)!;
  const [m, s] = ordenados;
  const partes = [`Te conviene ${mejor.comprador.nombre}: te deja ${clp(m.neto)}${s ? `, ${clp(m.neto - s.neto)} más que ${nombre(s.ofertaId)} (${clp(s.neto)})` : ""}.`];

  const sensible = c.ofertas.find((o) => o.pagaSoloAceptado);
  if (comp.umbralRechazo !== null && sensible) {
    const otro = c.ofertas.find((o) => o !== sensible && c.ofertas.indexOf(o) < 2)!;
    const limite = kgUmbral(comp.umbralRechazo, c.volumenKg!);
    partes.push(
      sensible.id === mejor.id
        ? `Calculé con ${kg(c.rechazoSupuesto * c.volumenKg!)} rechazados. Ojo: si te rechazan más de ${kg(limite)}, te conviene más ${otro.comprador.nombre}.`
        : `${sensible.comprador.nombre} te convendría solo si te rechazan menos de ${kg(limite)}.`,
    );
  }
  else if (s && (m.neto - s.neto) / m.neto < 0.03) partes.push("La diferencia es chica: si tienes dudas del comprador, cualquiera de las dos sirve.");
  partes.push(revisarComprador(mejor.comprador.nombre));
  partes.push(`¿Cierras el trato con ${mejor.comprador.nombre}?`);
  return [{ tipo: "botones", texto: partes.join("\n\n"), botones: ["Sí", "No"], voz: `${partes[0]} ¿Cierras el trato con ${mejor.comprador.nombre}?` }];
}

// Pregunta el rechazo solo si alguna oferta paga solo lo aceptado (ahí el rechazo cambia la cuenta).
function preguntarRechazo(c: Conversacion): Respuesta[] {
  c.estado = "esperando_rechazo";
  const sensible = c.ofertas.find((o) => o.pagaSoloAceptado)!;
  const texto = `${sensible.comprador.nombre} paga solo los kilos que acepta. De cada 100 kilos que entregas, ¿cuántos te rechazan normalmente? Si no sabes, responde "no sé".`;
  return [{ tipo: "texto", texto, voz: texto }];
}

function cerrarTrato(c: Conversacion, ofertaId: string): Respuesta[] {
  const oferta = c.ofertas.find((o) => o.id === ofertaId)!;
  c.acuerdo = { casoId: `${c.telefono}-${Date.now()}`, oferta, volumenKg: c.volumenKg!, fecha: new Date().toISOString(), version: 1 };
  c.estado = "acordado";
  const texto = `Anotado el trato con ${oferta.comprador.nombre}: ${detalleTrato(oferta, c.volumenKg!)}. Sin otros descuentos.`;
  return [
    {
      tipo: "imagen",
      url: `/api/tarjeta?tipo=trato&comprador=${encodeURIComponent(oferta.comprador.nombre)}&detalle=${encodeURIComponent(texto)}`,
      pie: `${texto}\n\nGuarda esta tarjeta o reenvíasela al comprador. Cuando te paguen, mándame una foto de la liquidación y la reviso.`,
    },
  ];
}

function detalleTrato(oferta: Conversacion["ofertas"][number], volumenKg: number, primeraPersona = false): string {
  const precio = oferta.modalidad === "por_caja" ? `${clp(oferta.precioUnitario)} la caja de ${oferta.kgPorCaja} kg` : `${clp(oferta.precioUnitario)} el kilo`;
  return `${volumenKg.toLocaleString("es-CL")} kg a ${precio}${oferta.fleteCargoAgricultor ? `, ${primeraPersona ? "flete de mi cargo" : "flete tuyo"} de ${clp(oferta.fleteCargoAgricultor)}` : ""}${oferta.pagaSoloAceptado ? `, ${primeraPersona ? "pagando" : "pagan"} solo lo aceptado` : ""}`;
}

// Mensaje listo para que el agricultor se lo reenvíe al comprador.
function mensajeReclamo(c: Conversacion): string {
  const r = c.reclamoPendiente!;
  const a = c.acuerdo!;
  const fecha = new Date(a.fecha).toLocaleDateString("es-CL");
  return [
    `Hola, ${r.comprador}. El ${fecha} acordamos ${detalleTrato(a.oferta, a.volumenKg, true)}, sin otros descuentos.`,
    `En la liquidación aparece un descuento de ${clp(r.monto)} por "${r.concepto}" que no estaba en el trato. Le pido devolver esa diferencia.`,
    "La Ley 20.656, que regula las compras de productos agrícolas, pide que las condiciones de compra se informen antes de comprar.",
    "Quedo atento. Saludos.",
  ].join("\n\n");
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
  const comprador = acuerdo.oferta.comprador.nombre;
  c.reclamoPendiente = { comprador, concepto: principal.concepto, monto: totalCobros };
  c.estado = "ofreciendo_reclamo";
  const aviso = `⚠️ ${cobros.map((o) => o.mensaje).join("\n")}${conc.impactoEnDecision ? `\n\n${conc.impactoEnDecision}` : ""}`;
  return [
    { tipo: "imagen", url: `/api/tarjeta?tipo=reclamo&comprador=${encodeURIComponent(comprador)}&concepto=${encodeURIComponent(principal.concepto)}&monto=${Math.round(totalCobros)}&esperado=${Math.round(conc.netoEsperado)}&pagado=${Math.round(conc.netoPagado)}`, pie: "Tarjeta del reclamo." },
    { tipo: "botones", texto: `${aviso}\n\n¿Te preparo un mensaje de reclamo para mandarle a ${comprador}?`, botones: ["Sí", "No"], voz: `Ojo. ${principal.mensaje} ¿Te preparo un mensaje de reclamo?` },
    { tipo: "aviso", texto: `[SIMULADO] Copia enviada por WhatsApp a tu persona de confianza: ${PERSONA_CONFIANZA}.` },
  ];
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
  let texto = (e.texto ?? "").trim();
  let out: Respuesta[];

  // Audio: punto de enganche para ElevenLabs (transcribirAudio). Mientras sea un mock, se avisa.
  if (e.audio) {
    try {
      texto = await transcribirAudio();
    } catch {
      return [{ tipo: "texto", texto: "Pronto podré escuchar tus audios. Por ahora escríbeme o mándame una foto.", voz: "Pronto podré escuchar tus audios." }];
    }
  }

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
  } else if (e.boton && c.estado === "ofreciendo_reclamo") {
    c.estado = "inicio";
    out = e.boton === "Sí"
      ? [{ tipo: "texto", texto: "Aquí va el mensaje. Reenvíaselo tal cual al comprador:" }, { tipo: "texto", texto: mensajeReclamo(c), voz: "Te dejé el mensaje de reclamo listo para reenviar." }]
      : [{ tipo: "texto", texto: "Bueno. Si cambias de idea, la tarjeta del reclamo te sirve igual.", voz: "Bueno." }];
    c.reclamoPendiente = undefined;
  } else if (c.estado === "esperando_rechazo" && texto) {
    const n = texto.match(/(\d+[.,]?\d*)/);
    c.rechazoSupuesto = n ? Number(n[1].replace(",", ".")) / 100 : 0.04;
    c.rechazoConfirmado = true;
    out = respuestaComparacion(c);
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
    c.rechazoConfirmado = true;
    out = respuestaComparacion(c);
  } else if (texto) {
    const ex = await extraerOfertas(c.estado === "esperando_datos" ? `${c.ofertas.length ? JSON.stringify({ ofertasPrevias: c.ofertas, volumenKg: c.volumenKg }) + "\n" : ""}${texto}` : texto);
    if (ex.ofertas.length) c.ofertas = ex.ofertas;
    c.volumenKg = ex.volumenKg ?? c.volumenKg;
    c.producto = ex.producto ?? c.producto;
    if (ex.rechazoMencionado != null) {
      c.rechazoSupuesto = ex.rechazoMencionado;
      c.rechazoConfirmado = true;
    }
    if (c.ofertas.length < 2) {
      c.estado = "esperando_datos";
      out = [{ tipo: "texto", texto: "Cuéntame las dos ofertas que tienes: quién compra, a qué precio, si retira o le llevas, y quién paga el flete.", voz: "Cuéntame las dos ofertas que tienes." }];
    } else if (ex.faltantes.length) {
      c.estado = "esperando_datos";
      out = [{ tipo: "texto", texto: ex.faltantes[0], voz: ex.faltantes[0] }];
    } else if (!c.rechazoConfirmado && c.ofertas.some((o) => o.pagaSoloAceptado)) {
      out = preguntarRechazo(c);
    } else {
      out = respuestaComparacion(c);
    }
  } else {
    out = [{ tipo: "texto", texto: "Hola, soy Trato Justo. Mándame las ofertas que tienes por tu cosecha y te digo cuál conviene." }];
  }

  await guardarConversacion(c);
  return out;
}
