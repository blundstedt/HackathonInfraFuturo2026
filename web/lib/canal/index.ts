// Conversación del agricultor. La usan el simulador web (/api/chat) y los webhooks de WhatsApp (/api/vonage, /api/twilio).
// Regla de diseño: audio corto + una línea con la cifra clave, botones en vez de escribir.
import { obtenerConversacion, guardarConversacion, conversacionNueva, type Conversacion } from "@/lib/db";
import { verificarComprador } from "@/lib/fuentes";
import { extraerLiquidacion, extraerOfertas, interpretarMensaje, transcribirAudio, type Interpretacion } from "@/lib/ia";
import { clp, compararOfertas, conciliarLiquidacion } from "@/lib/motor";
import { randomUUID } from "node:crypto";
import { solicitudHistorial } from "./acceso-panel.ts";

export type Respuesta =
  | { tipo: "texto"; texto: string; voz?: string }
  | { tipo: "botones"; texto: string; botones: string[]; voz?: string }
  | { tipo: "imagen"; url: string; pie: string; pieOpcional?: boolean } // pieOpcional: el pie no se manda solo si la imagen no llega
  | { tipo: "aviso"; texto: string }; // mensajes de sistema

export interface Entrada {
  telefono: string;
  texto?: string;
  boton?: string;
  imagen?: { base64: string; mimeType: string };
  audio?: { base64: string; mimeType: string };
  solicitaHistorial?: boolean;
}

const kg = (n: number) => `${Math.round(n).toLocaleString("es-CL")} kilos`;
// Kilos del umbral redondeados a la decena (se dice "unos"): con 9.000 kg y 5,88% son 529 kg, "unos 530 kilos".
const kgUmbral = (r: number, vol: number) => Math.round((r * vol) / 10) * 10;

// Croma: busca al comprador en fallos civiles. Sin CROMA_API_KEY (o si falla) no se dice nada.
async function revisarComprador(nombre: string): Promise<string | null> {
  const v = await verificarComprador("", nombre);
  if (!v) return null;
  const coincidencias = v.fuente.match(/(\d+) coincidencias de texto por nombre/);
  if (!coincidencias) return null;
  const total = Number(coincidencias[1]);
  if (total === 0) return `No encontré coincidencias para el nombre ${nombre} en los fallos civiles que consulté.`;
  return `Encontré ${total === 1 ? "una coincidencia" : `${total} coincidencias`} por nombre en fallos civiles. El nombre puede corresponder a otra persona o empresa.`;
}

const AVISO_CONSENTIMIENTO =
  "Hola, soy Acordao. Te ayudo a elegir la mejor oferta por tu cosecha y a revisar que te paguen lo acordado. Para eso guardo los datos del trato y leo las fotos que me mandes. ¿Aceptas?";

// Una sola respuesta: primero la recomendación, cantidades en kilos y pesos, al final la pregunta.
async function respuestaComparacion(c: Conversacion): Promise<Respuesta[]> {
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
        ? `Calculé con ${kg(c.rechazoSupuesto * c.volumenKg!)} rechazados. Ojo: si te rechazan más de unos ${kg(limite)}, te conviene más ${otro.comprador.nombre}.`
        : `${sensible.comprador.nombre} te convendría solo si te rechazan menos de unos ${kg(limite)}.`,
    );
  }
  else if (s && (m.neto - s.neto) / m.neto < 0.03) partes.push("La diferencia es chica: si tienes dudas del comprador, cualquiera de las dos sirve.");
  const revision = await revisarComprador(mejor.comprador.nombre);
  if (revision) partes.push(revision);
  partes.push(`¿Cierras el trato con ${mejor.comprador.nombre}?`);
  return [{ tipo: "botones", texto: partes.join("\n\n"), botones: ["Sí", "No"], voz: `Te conviene ${mejor.comprador.nombre}: te deja ${clp(m.neto)}. ¿Cierras el trato?` }];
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
  c.acuerdo = { casoId: randomUUID(), oferta, volumenKg: c.volumenKg!, fecha: new Date().toISOString(), version: 1 };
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
    "Me baso en el trato que acordamos. La Ley 20.656 regula las transacciones comerciales de productos agropecuarios.",
    "Quedo atento. Saludos.",
  ].join("\n\n");
}

function textoLectura(c: Conversacion): string {
  const l = c.lecturaPendiente!;
  const detalle = l.lineas.map((x) => `• ${x.concepto}: ${clp(x.monto)}`).join("\n");
  return `Leí esto:\nRecibidos ${l.kgRecibidos.toLocaleString("es-CL")} kg, rechazados ${l.kgRechazados.toLocaleString("es-CL")} kg\n${detalle}\nTotal pagado: ${clp(l.totalPagado)}\n¿Está bien?`;
}

// Revisa la liquidación contra el trato. Si aparece un cobro que no está en el trato, primero pregunta
// si se había acordado (idea de la rama del equipo); solo con un "no" lo trata como cobro no acordado.
function auditar(c: Conversacion, cargosConfirmados = false): Respuesta[] {
  const l = c.lecturaPendiente!;
  const acuerdo = c.acuerdo!;
  const conc = conciliarLiquidacion(acuerdo, { casoId: acuerdo.casoId, ...l, confirmadaPorAgricultor: true }, c.ofertas, { cargosConfirmados });
  const comprador = acuerdo.oferta.comprador.nombre;

  const enDuda = conc.observaciones.filter((o) => o.tipo === "dato_faltante" && o.encontrado !== undefined);
  if (!cargosConfirmados && enDuda.length) {
    c.cargosEnDuda = enDuda.map((o) => ({ concepto: o.concepto, monto: o.encontrado! }));
    c.estado = "confirmando_cargo";
    const lista = c.cargosEnDuda.map((x) => `"${x.concepto}" por ${clp(x.monto)}`).join(" y ");
    const texto = `En la liquidación aparece un descuento de ${lista}. ¿Habías acordado ese cobro con ${comprador}?`;
    return [{ tipo: "botones", texto, botones: ["Sí", "No"], voz: texto }];
  }

  c.ultimaConciliacion = conc;
  const cobros = conc.observaciones.filter((o) => o.tipo === "cargo_no_acordado" || o.tipo === "diferencia_monto");
  const notas = conc.observaciones.filter((o) => o.tipo === "dato_faltante").map((o) => o.mensaje);
  const totalCobros = cobros.reduce((s, o) => s + Math.abs(o.diferencia ?? 0), 0);
  c.historial.push({ fecha: new Date().toISOString(), producto: acuerdo.oferta.producto, comprador, volumenKg: acuerdo.volumenKg, netoPagado: l.totalPagado, cobrosNoAcordados: totalCobros });
  c.estado = "inicio";
  c.lecturaPendiente = undefined;
  c.cargosEnDuda = undefined;

  if (cobros.length === 0) {
    const texto = [`Todo cuadra con el trato. Te pagaron ${clp(l.totalPagado)}.`, ...notas].join("\n\n");
    return [{ tipo: "texto", texto, voz: "Todo cuadra con el trato." }];
  }
  const principal = cobros[0];
  c.reclamoPendiente = { comprador, concepto: principal.concepto, monto: totalCobros };
  c.estado = "ofreciendo_reclamo";
  // El motor nombra la oferta por su letra; para el agricultor se usa el nombre del comprador.
  const otra = conc.impactoEnDecision?.match(/la oferta (\S+) habría/)?.[1];
  const netoOtra = c.comparacion?.resultados.find((r) => r.ofertaId === otra)?.neto;
  const netoElegida = c.comparacion?.resultados.find((r) => r.ofertaId === acuerdo.oferta.id)?.neto;
  const montos = netoOtra && netoElegida ? `: te habría dejado ${clp(netoOtra)}, y con ${comprador} te quedan ${clp(netoElegida - totalCobros)}` : "";
  const impacto = otra ? `Con ese cobro, te habría convenido más ${c.ofertas.find((o) => o.id === otra)?.comprador.nombre ?? `la oferta ${otra}`}${montos}.` : "";
  const aviso = [`⚠️ ${cobros.map((o) => o.mensaje).join("\n")}`, impacto, ...notas].filter(Boolean).join("\n\n");
  return [
    { tipo: "imagen", url: `/api/tarjeta?tipo=reclamo&comprador=${encodeURIComponent(comprador)}&concepto=${encodeURIComponent(principal.concepto)}&monto=${Math.round(totalCobros)}&esperado=${Math.round(conc.netoEsperado)}&pagado=${Math.round(conc.netoPagado)}`, pie: "Tarjeta del reclamo.", pieOpcional: true },
    { tipo: "botones", texto: `${aviso}\n\n¿Te preparo un mensaje de reclamo para mandarle a ${comprador}?`, botones: ["Sí", "No"], voz: `Ojo. ${principal.mensaje} ¿Te preparo un mensaje de reclamo?` },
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

const SI = /^(s[ií]+|ya( po)?|dale( nom[aá]s)?|ok(ey)?|bueno( ya)?|claro|de acuerdo|acepto|obvio|s[ií],? po)[.!]*$/i;
const NO = /^(no+( po)?|nada|para nada|todav[ií]a no)[.!]*$/i;
const ESPERA_BOTON = ["consentir", "esperando_trato", "confirmando_cargo", "ofreciendo_reclamo", "confirmando_liquidacion", "confirmando_borrado"];
const EMPEZAR_DE_NUEVO = { estado: "inicio", ofertas: [], comparacion: undefined, volumenKg: undefined, rechazoSupuesto: 0.04, rechazoConfirmado: undefined, lecturaPendiente: undefined, cargosEnDuda: undefined, reclamoPendiente: undefined } as const;

// Busca la oferta por el nombre que dijo la persona ("Don Pato", "don pato", "Pato").
function buscarOferta(c: Conversacion, nombre?: string) {
  if (!nombre) return undefined;
  const n = nombre.toLowerCase();
  return c.ofertas.find((o) => o.comprador.nombre.toLowerCase() === n) ?? c.ofertas.find((o) => n.includes(o.comprador.nombre.toLowerCase()) || o.comprador.nombre.toLowerCase().includes(n));
}

// Lo que la IA necesita saber para interpretar: el paso actual, la última pregunta y las cifras del motor.
function contextoParaIa(c: Conversacion) {
  const ultima = (c.ultimaRespuesta as Respuesta[] | undefined)?.map((r) => ("texto" in r ? r.texto : r.tipo === "imagen" ? r.pie : "")).join("\n");
  return {
    estado: c.estado,
    ultimaPreguntaDelBot: ultima?.slice(-600),
    volumenKg: c.volumenKg,
    ofertas: c.ofertas.map((o) => ({ comprador: o.comprador.nombre, modalidad: o.modalidad, precio: o.precioUnitario, kgPorCaja: o.kgPorCaja, flete: o.fleteCargoAgricultor, pagaSoloAceptado: o.pagaSoloAceptado })),
    resultados: c.comparacion?.resultados.map((r) => ({ comprador: c.ofertas.find((o) => o.id === r.ofertaId)?.comprador.nombre, teDeja: r.neto })),
    rechazoSupuestoPorcentaje: c.comparacion ? Math.round(c.rechazoSupuesto * 1000) / 10 : undefined,
    trato: c.acuerdo ? { comprador: c.acuerdo.oferta.comprador.nombre, volumenKg: c.acuerdo.volumenKg } : undefined,
    totalPagadoLeido: c.lecturaPendiente?.totalPagado ?? c.ultimaConciliacion?.netoPagado,
  };
}

// Cifras que la IA puede usar en una respuesta libre: solo las del contexto. Si inventa otra, no se manda.
function cifrasPermitidas(c: Conversacion): Set<number> {
  const s = new Set<number>();
  const agregar = (n?: number) => n != null && s.add(Math.round(n));
  agregar(c.volumenKg);
  c.ofertas.forEach((o) => [o.precioUnitario, o.kgPorCaja, o.fleteCargoAgricultor].forEach(agregar));
  c.comparacion?.resultados.forEach((r) => agregar(r.neto));
  const [a, b] = [...(c.comparacion?.resultados ?? [])].sort((x, y) => y.neto - x.neto);
  if (a && b) agregar(a.neto - b.neto);
  if (c.comparacion) [c.rechazoSupuesto * 100, c.rechazoSupuesto * (c.volumenKg ?? 0)].forEach(agregar);
  if (c.comparacion?.umbralRechazo != null && c.volumenKg) [c.comparacion.umbralRechazo * c.volumenKg, Math.round((c.comparacion.umbralRechazo * c.volumenKg) / 10) * 10].forEach(agregar);
  agregar(c.lecturaPendiente?.totalPagado);
  agregar(c.ultimaConciliacion?.netoPagado);
  c.historial.forEach((h) => [h.netoPagado, h.cobrosNoAcordados, h.volumenKg].forEach(agregar));
  [100, 18].forEach(agregar);
  return s;
}

const cifrasDe = (t: string) => [...t.matchAll(/\d[\d.]*(?:,\d+)?/g)].map((m) => Math.round(Number(m[0].replace(/\./g, "").replace(",", "."))));

// Intenciones que no dependen del paso: pregunta libre, empezar de nuevo, pedir a una persona.
async function responderIntencion(c: Conversacion, i: Interpretacion): Promise<Respuesta[] | null> {
  if (i.intencion === "pregunta_libre" && i.respuesta) {
    const permitidas = cifrasPermitidas(c);
    const segura = cifrasDe(i.respuesta).every((n) => n < 10 || permitidas.has(n));
    const texto = segura ? i.respuesta : "Esa cifra no la tengo calculada. Mándame los datos y te la saco.";
    const out: Respuesta[] = [{ tipo: "texto", texto, voz: texto }];
    // Si estaba esperando un sí o no, se vuelve a dejar la pregunta.
    const pendiente = ESPERA_BOTON.includes(c.estado) ? (c.ultimaRespuesta as Respuesta[] | undefined)?.findLast((r) => r.tipo === "botones") : undefined;
    if (pendiente?.tipo === "botones") {
      const pregunta = pendiente.texto.split("\n\n").at(-1)!;
      out.push({ tipo: "botones", texto: pregunta, botones: pendiente.botones, voz: pregunta });
    }
    return out;
  }
  if (i.intencion === "empezar_de_nuevo" && i.confianza >= 0.6) {
    if (c.acuerdo) {
      // Un trato anotado no se borra sin preguntar.
      c.estado = "confirmando_borrado";
      const texto = `¿Borro también el trato con ${c.acuerdo.oferta.comprador.nombre}?`;
      return [{ tipo: "botones", texto, botones: ["Sí", "No"], voz: texto }];
    }
    Object.assign(c, EMPEZAR_DE_NUEVO);
    return [{ tipo: "texto", texto: "Bueno, empecemos de nuevo. Cuéntame las ofertas que tienes.", voz: "Bueno, empecemos de nuevo. Cuéntame las ofertas que tienes." }];
  }
  if (i.intencion === "hablar_con_persona" && i.confianza >= 0.6) {
    const texto = "Si quieres pedir ayuda a alguien de confianza, puedes reenviarle el mensaje del trato.";
    return [{ tipo: "texto", texto, voz: texto }];
  }
  return null;
}

function eraAvisoFicticio(respuesta: Respuesta) {
  return "texto" in respuesta && (respuesta.texto.startsWith("[SIMULADO]") ||
    /^Le aviso a .+ para que te ayude\. Mientras, puedes decir "repetir"\.$/.test(respuesta.texto));
}

export async function procesarMensaje(
  e: Entrada,
  guardarLectura?: (texto: string, claveTrato?: string) => void,
  acuerdoGuardado?: (claveTrato: string) => void,
): Promise<Respuesta[]> {
  const c = await obtenerConversacion(e.telefono);
  const guardadas = c.ultimaRespuesta as Respuesta[] | undefined;
  const ultimas = guardadas?.filter((r) => !eraAvisoFicticio(r));
  const depuradas = ultimas?.length !== guardadas?.length;
  if (depuradas) c.ultimaRespuesta = ultimas;
  const tratoPrevio = c.acuerdo?.casoId;
  let texto = (e.texto ?? "").trim();
  let out: Respuesta[];

  // Audio: ElevenLabs lo transcribe si hay ELEVENLABS_API_KEY; si no, se pide escribir.
  if (e.audio) {
    try {
      const bytes = Buffer.from(e.audio.base64, "base64");
      texto = await transcribirAudio(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer, e.audio.mimeType);
      guardarLectura?.(texto, c.acuerdo?.casoId);
    } catch {
      const aviso = "No pude leer ese audio. Puedes volver a enviarlo o mandarme un mensaje escrito.";
      return [{ tipo: "texto", texto: aviso, voz: aviso }];
    }
  }
  if (/^reiniciar$/i.test(texto)) {
    await guardarConversacion(conversacionNueva(e.telefono));
    return [{ tipo: "aviso", texto: "Conversación reiniciada." }];
  }

  // Lo escrito o hablado se interpreta: un "ya po" vale como el botón "Sí", "con Don Pato" elige comprador, etc.
  let boton = e.boton;
  let interp: Interpretacion | undefined;
  const esperaBoton = ESPERA_BOTON.includes(c.estado);
  if (!boton && texto && !e.solicitaHistorial) {
    if (SI.test(texto)) boton = "Sí";
    else if (NO.test(texto)) boton = "No";
    else if (/^repet\w*$/i.test(texto)) boton = "Repetir";
    else if (esperaBoton || c.estado === "esperando_rechazo" || texto.length <= 200) {
      try {
        interp = await interpretarMensaje(texto, contextoParaIa(c));
      } catch {
        console.error("[canal] No se pudo interpretar el mensaje."); // sin IA se sigue con las reglas de siempre
      }
    }
  }
  if (interp && esperaBoton && interp.confianza >= 0.6) {
    if (interp.intencion === "aceptar") boton = "Sí";
    else if (interp.intencion === "rechazar") boton = "No";
    else if (interp.intencion === "elegir_comprador" && c.estado === "esperando_trato") {
      const o = buscarOferta(c, interp.comprador);
      if (o) boton = `Cerrar con ${o.id}`;
    }
  }
  const respuesta = (boton ?? texto).trim();

  // "repetir": vuelve a mandar la última respuesta (salvo al confirmar la foto, donde relee lo leído).
  if ((/^repetir$/i.test(respuesta) || interp?.intencion === "repetir") && c.estado !== "confirmando_liquidacion" && guardadas?.length) {
    return ultimas?.length ? ultimas : [{ tipo: "texto", texto: "Dime qué parte quieres que repita." }];
  }

  const especial = c.consentimiento && interp && !boton ? await responderIntencion(c, interp) : null;
  if (especial) {
    await guardarConversacion(c);
    return especial;
  }
  // Duda en un paso que espera sí o no: se pregunta de nuevo, sin avanzar.
  if (interp && esperaBoton && c.estado !== "consentir" && !boton && nuevoFlete(texto) === null && ["aceptar", "rechazar", "elegir_comprador", "no_entendi"].includes(interp.intencion)) {
    const ultima = (c.ultimaRespuesta as Respuesta[] | undefined)?.findLast((r) => r.tipo === "botones");
    return [{ tipo: "botones", texto: "Para estar seguro, ¿me dices sí o no?", botones: ultima?.tipo === "botones" ? ultima.botones : ["Sí", "No"], voz: "Para estar seguro, ¿me dices sí o no?" }];
  }

  if (!c.consentimiento) {
    if (c.estado === "consentir" && SI.test(respuesta)) {
      c.consentimiento = true;
      c.estado = "inicio";
      const pendiente = c.mensajePendiente;
      c.mensajePendiente = undefined;
      if (pendiente === solicitudHistorial) {
        const aviso = `Gracias. Para recibir tu enlace, escríbeme «${solicitudHistorial}».`;
        out = [{ tipo: "texto", texto: aviso, voz: aviso }];
      } else if (pendiente) {
        // Lo que mandó antes de aceptar (por ejemplo un audio con las ofertas) se atiende ahora.
        await guardarConversacion(c);
        return [{ tipo: "texto", texto: "Gracias. Ahora reviso lo que me mandaste." }, ...(await procesarMensaje({ telefono: e.telefono, texto: pendiente }))];
      } else {
        out = [{ tipo: "texto", texto: "Gracias. Mándame las ofertas que tienes por tu cosecha: quién compra, cuántos kilos, a qué precio y quién paga el flete.", voz: "Gracias. Mándame las ofertas que tienes por tu cosecha." }];
      }
    } else if (c.estado === "consentir" && NO.test(respuesta)) {
      c.mensajePendiente = undefined;
      const aviso = "De acuerdo. Si cambias de idea, escríbeme.";
      out = [{ tipo: "texto", texto: aviso, voz: aviso }];
    } else {
      c.estado = "consentir";
      // Un mensaje largo antes de aceptar se guarda para atenderlo apenas diga que sí.
      if (e.solicitaHistorial) c.mensajePendiente = solicitudHistorial;
      else if (texto.length > 40) c.mensajePendiente = texto;
      out = [{ tipo: "botones", texto: AVISO_CONSENTIMIENTO, botones: ["Sí", "No"], voz: AVISO_CONSENTIMIENTO }];
    }
  } else if (e.solicitaHistorial) {
    out = [{ tipo: "texto", texto: `Para recibir tu enlace, escríbeme «${solicitudHistorial}» de nuevo.` }];
  } else if (/(cu[aá]nto me (pagaron|han pagado)|historial|c[oó]mo me fue)/i.test(texto)) {
    out = responderHistorial(c);
  } else if (/^mi (acuerdo|trato)$/i.test(texto)) {
    out = c.acuerdo
      ? [{ tipo: "texto", texto: `Tu trato con ${c.acuerdo.oferta.comprador.nombre} (${new Date(c.acuerdo.fecha).toLocaleDateString("es-CL")}): ${detalleTrato(c.acuerdo.oferta, c.acuerdo.volumenKg)}. Sin otros descuentos.`, voz: `Tu trato es con ${c.acuerdo.oferta.comprador.nombre}.` }]
      : [{ tipo: "texto", texto: "Todavía no tienes un trato anotado. Mándame las ofertas y te ayudo a elegir.", voz: "Todavía no tienes un trato anotado." }];
  } else if (boton && c.estado === "esperando_trato") {
    if (boton === "Sí") out = cerrarTrato(c, c.comparacion!.mejorOfertaId);
    else if (boton === "No") out = [{ tipo: "botones", texto: "¿Con quién cierras entonces?", botones: c.ofertas.map((o) => o.comprador.nombre) }];
    else {
      const elegido = boton.replace("Cerrar con ", "");
      const id = c.ofertas.find((o) => o.id === elegido)?.id ?? buscarOferta(c, elegido)?.id;
      out = id ? cerrarTrato(c, id) : [{ tipo: "botones", texto: "¿Con quién cierras?", botones: c.ofertas.map((o) => o.comprador.nombre) }];
    }
  } else if (boton && c.estado === "confirmando_borrado") {
    if (boton === "Sí") Object.assign(c, EMPEZAR_DE_NUEVO, { acuerdo: undefined });
    else c.estado = "acordado";
    out = boton === "Sí"
      ? [{ tipo: "texto", texto: "Listo, borré el trato. Cuéntame las ofertas que tienes.", voz: "Listo, borré el trato. Cuéntame las ofertas que tienes." }]
      : [{ tipo: "texto", texto: "Bueno, dejo el trato como estaba.", voz: "Bueno, dejo el trato como estaba." }];
  } else if (boton && c.estado === "confirmando_cargo") {
    if (boton === "Sí") {
      // Estaba acordado: se suma al trato y se vuelve a revisar.
      const a = c.acuerdo!;
      a.oferta = { ...a.oferta, cargosDeclarados: [...a.oferta.cargosDeclarados, ...c.cargosEnDuda!.map((x) => ({ concepto: x.concepto, montoFijo: x.monto }))] };
      out = auditar(c, true);
    } else out = auditar(c, true);
  } else if (boton && c.estado === "ofreciendo_reclamo") {
    c.estado = "inicio";
    out = boton === "Sí"
      ? [
          { tipo: "texto", texto: "Aquí va el mensaje. Reenvíaselo tal cual al comprador:" },
          { tipo: "texto", texto: mensajeReclamo(c), voz: "Te dejé el mensaje de reclamo listo para reenviar." },
        ]
      : [{ tipo: "texto", texto: "Bueno. Si cambias de idea, la tarjeta del reclamo te sirve igual.", voz: "Bueno." }];
    c.reclamoPendiente = undefined;
  } else if (c.estado === "esperando_rechazo" && texto) {
    const n = interp?.rechazoPorcentaje != null ? [, String(interp.rechazoPorcentaje)] : texto.match(/(\d+[.,]?\d*)/);
    // En un audio el número puede venir escrito ("cuatro de cada cien").
    const palabra = ["cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve", "veinte"].findIndex((p) => new RegExp(`\\b${p}\\b`, "i").test(texto));
    c.rechazoSupuesto = n ? Number(n[1]!.replace(",", ".")) / 100 : palabra >= 0 ? palabra / 100 : 0.04;
    c.rechazoConfirmado = true;
    out = await respuestaComparacion(c);
    if (!n && palabra < 0) out = [{ tipo: "texto", texto: "Para comparar, supuse un rechazo de 4 de cada 100 kilos." }, ...out];
  } else if (boton && c.estado === "confirmando_liquidacion") {
    if (boton === "Sí") out = auditar(c);
    else if (boton === "Repetir") out = [{ tipo: "botones", texto: textoLectura(c), botones: ["Sí", "No", "Repetir"] }];
    else {
      c.estado = "acordado";
      out = [{ tipo: "texto", texto: "Ok. Mándame otra foto, más cerca y con buena luz.", voz: "Mándame otra foto, más cerca y con buena luz." }];
    }
  } else if (e.imagen) {
    if (!c.acuerdo) out = [{ tipo: "texto", texto: "Primero cuéntame el trato (las ofertas) y después reviso la liquidación.", voz: "Primero cuéntame el trato." }];
    else {
      c.lecturaPendiente = await extraerLiquidacion(e.imagen.base64, e.imagen.mimeType);
      c.estado = "confirmando_liquidacion";
      const lectura = textoLectura(c);
      guardarLectura?.(lectura, c.acuerdo.casoId);
      out = [{ tipo: "botones", texto: lectura, botones: ["Sí", "No", "Repetir"], voz: `Leí que te pagaron ${clp(c.lecturaPendiente.totalPagado)}. ¿Está bien?` }];
    }
  } else if (c.ofertas.length >= 2 && interp?.intencion === "corregir_dato" && interp.volumenKg && !interp.fleteNuevo) {
    c.volumenKg = interp.volumenKg;
    out = [{ tipo: "aviso", texto: `Kilos actualizados a ${c.volumenKg.toLocaleString("es-CL")}.` }, ...(await respuestaComparacion(c))];
  } else if (c.ofertas.length >= 2 && (nuevoFlete(texto) !== null || (interp?.intencion === "corregir_dato" && interp.fleteNuevo))) {
    const nuevo = interp?.fleteNuevo || nuevoFlete(texto)!;
    c.ofertas = c.ofertas.map((o) => (o.fleteCargoAgricultor > 0 ? { ...o, fleteCargoAgricultor: nuevo } : o));
    out = [{ tipo: "aviso", texto: `Flete actualizado a ${clp(nuevo)}.` }, ...(await respuestaComparacion(c))];
  } else if (texto.length <= 80 && /rechaz/i.test(texto) && c.ofertas.length >= 2 && /(\d+[.,]?\d*)\s*%/.test(texto)) {
    c.rechazoSupuesto = Number(texto.match(/(\d+[.,]?\d*)\s*%/)![1].replace(",", ".")) / 100;
    c.rechazoConfirmado = true;
    out = await respuestaComparacion(c);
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
      out = await respuestaComparacion(c);
    }
  } else {
    out = [{ tipo: "texto", texto: "Mándame las ofertas que tienes por tu cosecha y te digo cuál conviene. También puedes decir \"mi acuerdo\" o \"repetir\"." }];
  }

  c.ultimaRespuesta = out;
  await guardarConversacion(c);
  if (c.acuerdo && c.acuerdo.casoId !== tratoPrevio) acuerdoGuardado?.(c.acuerdo.casoId);
  return out;
}
