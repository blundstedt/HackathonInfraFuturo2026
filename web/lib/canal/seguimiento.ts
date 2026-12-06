// Lo que el bot ofrece después de cerrar un trato: avisar a una persona de confianza, recordar el plazo de pago
// Todo con sí o no; solo el nombre y el número se escriben. La persona de confianza solo queda anotada cuando el agricultor
// confirma su nombre, su número y qué se le va a avisar.
// Las preguntas esperan una respuesta, pero ninguna frena la conversación: cualquier otro mensaje las descarta.
import type { Conversacion } from "@/lib/db";
import { fijarRecordatorios, guardarConfianza, quitarConfianza } from "../db/confianza.ts";
import type { Respuesta } from "./index.ts";
import { comandoTrato, decidirHistorial, esNo, esSi, normalizar, pideComprobante } from "./intencion.ts";

export interface Confianza {
  nombre: string;
  telefono: string; // solo dígitos, con código de país (56912345678)
  autorizadaAt: string;
}

export type Paso =
  | { tipo: "ofrecer_confianza" }
  | { tipo: "nombre_confianza" }
  | { tipo: "numero_confianza"; nombre: string }
  | { tipo: "confirmar_confianza"; nombre: string; telefono: string }
  | { tipo: "ofrecer_recordatorio" };

// Viaja dentro de la conversación guardada (JSON), sin tocar el tipo compartido.
export interface Seguimiento {
  confianza?: Confianza;
  confianzaRechazada?: boolean; // dijo que no: no se le vuelve a ofrecer en cada trato
  recordatorios?: boolean; // true = autorizó el aviso de pago, false = dijo que no
  pasos?: Paso[];
}
type ConSeguimiento = Conversacion & { seguimiento?: Seguimiento };
export const seguimientoDe = (c: Conversacion): Seguimiento => ((c as ConSeguimiento).seguimiento ??= {});

export interface CopiaConfianza {
  telefono: string;
  nombre: string;
  texto: string;
}
export interface Opciones {
  copia?: (c: CopiaConfianza) => void; // el canal envía el mensaje de verdad
  textoTrato: () => string | null; // la copia del trato que se acaba de anotar
}

const dec = (texto: string): Respuesta => ({ tipo: "texto", texto, voz: texto });
const si_no = (texto: string): Respuesta => ({ tipo: "botones", texto, botones: ["Sí", "No"], voz: texto });

export function telefonoDe(texto: string): string | null {
  const d = texto.replace(/[\s().-]/g, "").replace(/^\+/, "");
  if (!/^\d+$/.test(d)) return null;
  if (/^9\d{8}$/.test(d)) return `56${d}`; // celular chileno escrito sin el código de país
  return /^[1-9]\d{9,14}$/.test(d) ? d : null;
}
const verTelefono = (t: string) => (t.startsWith("56") && t.length === 11 ? `+56 ${t[2]} ${t.slice(3, 7)} ${t.slice(7)}` : `+${t}`);

export function fechaDePago(c: Conversacion): { dias: number; fecha: string } | null {
  const a = c.acuerdo;
  const dias = a?.oferta.plazoPagoDias;
  if (!a || !dias || dias < 1) return null;
  const limite = new Date(new Date(a.fecha).getTime() + dias * 86_400_000);
  return { dias, fecha: limite.toLocaleDateString("es-CL", { day: "numeric", month: "long", timeZone: "America/Santiago" }) };
}

// Envía la copia solo si la persona la autorizó y el canal puede mandarla. Devuelve si salió.
export function copiarAConfianza(c: Conversacion, texto: string, copia?: Opciones["copia"]): boolean {
  const k = seguimientoDe(c).confianza;
  if (!k || !copia) return false;
  copia({ telefono: k.telefono, nombre: k.nombre, texto: `Hola ${k.nombre}, soy Acordao. ${texto}\n\nSi ya no quieres recibir estos avisos, quien te anotó puede escribirme «quitar persona de confianza».` });
  return true;
}

// Pregunta que toca ahora, según el primer paso de la fila.
export function preguntar(c: Conversacion): Respuesta[] {
  const p = seguimientoDe(c).pasos?.[0];
  if (!p) return [];
  if (p.tipo === "ofrecer_confianza")
    return [si_no("¿Quieres que le avise a alguien de confianza, por ejemplo un hijo, una nieta o tu asesor? Le mandaría una copia corta de este trato y de lo que encuentre cuando revisemos tu liquidación.")];
  if (p.tipo === "nombre_confianza") return [dec("¿Cómo se llama esa persona?")];
  if (p.tipo === "numero_confianza") return [dec(`¿Cuál es el WhatsApp de ${p.nombre}? Escríbelo con el 9 al comienzo, por ejemplo 9 1234 5678.`)];
  if (p.tipo === "confirmar_confianza")
    return [si_no(`Confírmame: le aviso a ${p.nombre} al ${verTelefono(p.telefono)}. Le mandaría una copia corta de cada trato nuevo y de las diferencias que encuentre en tus liquidaciones (comprador, producto y montos). No tendría acceso a tu cuenta ni a tu historial, y puedes quitarlo cuando quieras. ¿Está bien?`)];
  if (p.tipo === "ofrecer_recordatorio") {
    const f = fechaDePago(c);
    return f ? [si_no(`Este trato se paga a ${f.dias} días, o sea hasta el ${f.fecha}. ¿Quieres que te avise ese día para que me mandes la foto de la liquidación y la reviso?`)] : [];
  }
  return [];
}

// Después de anotar el trato: copia a la persona de confianza ya autorizada, o las preguntas que faltan.
export function seguimientoDelTrato(c: Conversacion, o: Opciones): Respuesta[] {
  const s = seguimientoDe(c);
  const out: Respuesta[] = [];
  const pasos: Paso[] = [];
  const texto = o.textoTrato();
  if (s.confianza) {
    if (texto && copiarAConfianza(c, texto, o.copia)) out.push(dec(`Voy a mandarle una copia corta de este trato a ${s.confianza.nombre}. Te confirmo cuando WhatsApp la reciba.`));
  } else if (!s.confianzaRechazada) pasos.push({ tipo: "ofrecer_confianza" });
  const f = fechaDePago(c);
  if (f) {
    if (s.recordatorios) out.push(dec(`Te aviso el ${f.fecha} para que revisemos el pago.`));
    else if (s.recordatorios === undefined) pasos.push({ tipo: "ofrecer_recordatorio" });
  }
  s.pasos = pasos;
  return [...out, ...preguntar(c)];
}

// Antes se preguntaba qué iba a sembrar la persona; ya no se piden datos que no sirven para el trato.
// Se conserva la función porque el flujo de revisión la llama.
export function preguntaDeCierre(_c: Conversacion): Respuesta[] {
  return [];
}

const NO_NOMBRE = /^(cuanto|cuantos|cuanta|cuantas|como|que|cual|cuales|donde|cuando|quien|por que|quiero|necesito|dame|dime|muestrame|mostrar|mi|mis|hola|gracias|ayuda|ok|vale|listo|ya|nada|no se|reiniciar|repetir|menu|historial|comprobante)\b/;
// Un nombre es una o pocas palabras de letras. Una pregunta o una orden no es un nombre: sigue su camino normal.
export function pareceNombre(texto: string): boolean {
  const t = texto.trim().replace(/\s+/g, " ");
  if (t.length < 2 || t.length > 40 || /[?¿!¡:;\d@/]/.test(t)) return false;
  if (!/^\p{L}[\p{L}'’.-]*( \p{L}[\p{L}'’.-]*){0,3}$/u.test(t)) return false;
  return !NO_NOMBRE.test(normalizar(t));
}

const frase = (t: string) => normalizar(t).replace(/\b(a|al|la|el|una|un|mi|mis)\b/g, " ").replace(/\s+/g, " ").trim();
const QUITAR_CONFIANZA = /^(quitar|sacar|borrar|eliminar|cancelar) (persona|contacto) de confianza$/;
const AGREGAR_CONFIANZA = /^(agregar|anadir|poner|cambiar|nueva) (persona|contacto) de confianza$/;
const QUITAR_RECORDATORIO = /^(quitar|sacar|cancelar|desactivar) recordatorios?( de pago)?$/;
const ACTIVAR_RECORDATORIO = /^(activar|poner|agregar) recordatorios?( de pago)?$/;
const PARECE_OFERTA = /\d.*\b(kilos?|kg|mil|lucas?|malla|caja|saco|quintal|tonelada)\b|\b(kilos?|kg)\b.*\d/i;
const PARECE_ORDEN = /^(repetir|reiniciar|mi (acuerdo|trato)|hola+)$/;

// Un pedido que no es un nombre ni un número: la pregunta se descarta y el mensaje sigue su camino.
const otraConsulta = (boton: string | undefined, texto: string) =>
  !boton && (texto.length > 80 || Boolean(comandoTrato(texto) || pideComprobante(texto) || decidirHistorial(texto) || PARECE_OFERTA.test(texto) || PARECE_ORDEN.test(normalizar(texto))));

// Devuelve las respuestas si el mensaje era para este seguimiento; null si el bot debe seguir con el flujo normal.
export async function atenderSeguimiento(c: Conversacion, boton: string | undefined, texto: string, o: Opciones): Promise<Respuesta[] | null> {
  const s = seguimientoDe(c);
  const f = frase(texto);

  if (!boton && QUITAR_CONFIANZA.test(f)) {
    s.pasos = [];
    if (!s.confianza) return [dec("No tienes a nadie de confianza anotado.")];
    const { nombre } = s.confianza;
    s.confianza = undefined;
    s.confianzaRechazada = true;
    await quitarConfianza(c.telefono);
    return [dec(`Listo, ya no le aviso a ${nombre}. Si quieres a otra persona, escríbeme «agregar persona de confianza».`)];
  }
  if (!boton && AGREGAR_CONFIANZA.test(f)) {
    s.pasos = [{ tipo: "nombre_confianza" }];
    return preguntar(c);
  }
  if (!boton && QUITAR_RECORDATORIO.test(f)) {
    s.pasos = [];
    s.recordatorios = false;
    await fijarRecordatorios(c.telefono, false);
    return [dec("Listo, no te voy a recordar el pago. Si cambias de idea, escríbeme «activar recordatorio de pago».")];
  }
  if (!boton && ACTIVAR_RECORDATORIO.test(f)) {
    s.pasos = [];
    s.recordatorios = true;
    await fijarRecordatorios(c.telefono, true);
    const p = fechaDePago(c);
    return [dec(p ? `Listo, te aviso el ${p.fecha} para revisar el pago.` : "Listo, te aviso cuando se cumpla el plazo de pago de tus próximos tratos.")];
  }

  const paso = s.pasos?.[0];
  if (!paso) return null;
  const si = boton === "Sí" || (!boton && esSi(texto));
  const no = boton === "No" || (!boton && esNo(texto));
  const sigue = (antes: Respuesta[] = []) => {
    s.pasos = s.pasos!.slice(1);
    return [...antes, ...preguntar(c)];
  };

  if (paso.tipo === "ofrecer_confianza") {
    if (si) {
      s.pasos = [{ tipo: "nombre_confianza" }, ...s.pasos!.slice(1)];
      return preguntar(c);
    }
    if (no) {
      s.confianzaRechazada = true;
      return sigue([dec("Bueno, no le aviso a nadie. Si cambias de idea, escríbeme «agregar persona de confianza».")]);
    }
  } else if (paso.tipo === "ofrecer_recordatorio") {
    const p = fechaDePago(c);
    if (si) {
      s.recordatorios = true;
      await fijarRecordatorios(c.telefono, true);
      return sigue([dec(`Listo, te aviso el ${p?.fecha ?? "día del pago"} para revisar el pago.`)]);
    }
    if (no) {
      s.recordatorios = false;
      return sigue([dec("Bueno, no te recuerdo el pago. Si cambias de idea, escríbeme «activar recordatorio de pago».")]);
    }
  } else if (paso.tipo === "nombre_confianza") {
    if (otraConsulta(boton, texto)) {
      s.pasos = [];
      return null;
    }
    if (no || normalizar(texto) === "cancelar") return sigue([dec("Bueno, no anoto a nadie.")]);
    const nombre = texto.trim().replace(/\s+/g, " ");
    if (!boton && pareceNombre(nombre)) {
      s.pasos = [{ tipo: "numero_confianza", nombre }, ...s.pasos!.slice(1)];
      return preguntar(c);
    }
    // Lo que no es un nombre (una pregunta, una orden, una frase) no se atrapa aquí: la pregunta se descarta y el mensaje sigue.
    s.pasos = [];
    return null;
  } else if (paso.tipo === "numero_confianza") {
    if (otraConsulta(boton, texto)) {
      s.pasos = [];
      return null;
    }
    if (no || normalizar(texto) === "cancelar") return sigue([dec("Bueno, no anoto a nadie.")]);
    const telefono = !boton ? telefonoDe(texto) : null;
    if (telefono && telefono === c.telefono.replace(/^\+/, "")) return [dec("Ese es tu propio número. ¿Cuál es el de la otra persona?")];
    if (telefono) {
      // Todavía no queda anotada: antes se confirma el nombre, el número y qué se le va a avisar.
      s.pasos = [{ tipo: "confirmar_confianza", nombre: paso.nombre, telefono }, ...s.pasos!.slice(1)];
      return preguntar(c);
    }
    if (!boton && texto) return [dec(`Ese número no me sirve. Escribe el WhatsApp de ${paso.nombre} con el 9 al comienzo, por ejemplo 9 1234 5678, o dime «cancelar».`)];
  } else if (paso.tipo === "confirmar_confianza") {
    if (otraConsulta(boton, texto)) {
      s.pasos = [];
      return null;
    }
    if (no || normalizar(texto) === "cancelar") return sigue([dec("Bueno, no anoto a nadie.")]);
    if (si) {
      const k: Confianza = { nombre: paso.nombre, telefono: paso.telefono, autorizadaAt: new Date().toISOString() };
      s.confianza = k;
      s.confianzaRechazada = false;
      await guardarConfianza(c.telefono, k.nombre, k.telefono, k.autorizadaAt);
      const aviso = [dec(`Anotado: le aviso a ${k.nombre} (${verTelefono(k.telefono)}) de tus tratos y de lo que encuentre en tus liquidaciones. Si cambias de idea, escríbeme «quitar persona de confianza».`)];
      const trato = o.textoTrato();
      if (trato && copiarAConfianza(c, trato, o.copia)) aviso.push(dec(`Voy a mandarle una copia corta de tu trato a ${k.nombre}. Te confirmo cuando WhatsApp la reciba.`));
      return sigue(aviso);
    }
    return [dec("¿Me confirmas con un sí o un no? Si no quieres anotarla, dime «cancelar».")];
  }

  // Cualquier otra cosa: la pregunta se descarta y el mensaje sigue su camino normal.
  s.pasos = [];
  return null;
}
