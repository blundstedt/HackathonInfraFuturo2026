import { randomUUID, timingSafeEqual } from "node:crypto";
import { after } from "next/server";

import { emitirAccesoPanel } from "@/lib/canal/acceso-panel";
import { origenPublicoAcordao } from "@/lib/canal/expediente";
import type { Actor, Json } from "@/lib/comercial/contrato";
import {
  activarWhatsAppNuevo, consultarElegibilidadWhatsApp,
  retirarConsentimientoWhatsApp,
} from "@/lib/db/comercial/elegibilidad";
import { atenderTurnoVonageV2, canalVonageV2, corteWhatsAppActivo, despacharSalidasVonage, whatsappV2Operativo } from "@/lib/canal/vonage-v2";
import { marcarEnvioPorUuid } from "@/lib/db/mensajes";
import { demoraVonage, solicitarEnvioVonage } from "@/lib/canal/vonage-envio";
import type { EventoVonage } from "@/lib/db/comercial/canal";
import { descargarMedio, estadoDesdeVonage, verificarFirma } from "@/lib/canal/vonage";
import { sintetizarVoz } from "@/lib/ia";
import { subirNotaDeVoz, usarStorage } from "@/lib/media";
import { logCanal, seudonimo } from "@/lib/canal/log-seguro";
import { interpretarComandoCanal } from "@/lib/canal/consentimiento";
import { procesarEventoReservado, puertoEventos } from "@/lib/canal/eventos-webhook";

export const maxDuration = 60;

const API = process.env.VONAGE_MESSAGES_URL || "https://messages-sandbox.nexmo.com/v1/messages";
const auth = () => "Basic " + Buffer.from(`${process.env.VONAGE_API_KEY}:${process.env.VONAGE_API_SECRET}`).toString("base64");

// Nota de voz corta con ElevenLabs, después del texto. Se genera antes de avisar a Vonage para que la descarga sea rápida.
const audios: Map<string, ArrayBuffer> = ((globalThis as { __audios?: Map<string, ArrayBuffer> }).__audios ??= new Map());
async function enviarVoz(to: string, from: string, texto: string, origen: string): Promise<void> {
  const url = await prepararVoz(texto, origen);
  if (url) await enviarAudio(to, from, url);
}

async function prepararVoz(texto: string, origen: string): Promise<string | null> {
  if (usarStorage()) return subirNotaDeVoz(texto);
  const audio = await sintetizarVoz(texto);
  if (!audio) return null;
  const clave = randomUUID();
  audios.set(clave, audio);
  setTimeout(() => audios.delete(clave), 10 * 60 * 1000).unref();
  return `${origen}/api/voz/${clave}.mp3`;
}

async function enviarAudio(to: string, from: string, url: string): Promise<void> {
  const cuerpo = { to, from, channel: "whatsapp", message_type: "audio", audio: { url } };
  const res = await solicitarEnvioVonage(API, auth(), cuerpo);
  if (!res.ok) logCanal("audio_rechazado", { datos: { status: res.status } });
}

function contenidoSalida(valor: Json) {
  return valor && typeof valor === "object" && !Array.isArray(valor) ? valor : {};
}

async function despacharV2(actor: Actor, desde: string, origen: string, eventoId?: string) {
  await despacharSalidasVonage(actor, async (telefono, valor, referencia, iniciar, intentos) => {
    const r = contenidoSalida(valor);
    const base = { channel: "whatsapp", from: desde, to: telefono.replace(/^\+/, ""), client_ref: referencia };
    if (r.tipo === "voz" && typeof r.texto === "string") {
      if (!process.env.ELEVENLABS_API_KEY || !process.env.ELEVENLABS_VOICE_ID) return { estado: "revisar" };
      const url = await prepararVoz(r.texto, origen).catch(() => null);
      if (!url) return { estado: intentos < 3 ? "reintentar" : "revisar" };
      if (!await iniciar()) return { estado: "revisar" };
      return enviarSalidaProveedor({ ...base, message_type: "audio", audio: { url } });
    }
    let texto: string;
    let privado = false;
    if (r.tipo === "enviar_enlace_panel" || r.tipo === "enviar_comprobante") {
      const acceso = await emitirAccesoPanel(telefono);
      const portal = origenPublicoAcordao();
      if (!acceso || !portal) {
        return { estado: intentos < 3 ? "reintentar" : "revisar" };
      } else if (r.tipo === "enviar_comprobante" && typeof r.casoId === "string") {
        const documento = new URL("/api/comercial/documento", portal);
        documento.searchParams.set("tipo", "pdf");
        documento.searchParams.set("casoId", r.casoId);
        texto = acceso + "\n" + documento.href;
        privado = true;
      } else {
        texto = acceso;
        privado = true;
      }
    } else {
      if ((r.tipo !== "texto" && r.tipo !== "botones" && r.tipo !== "aviso") || typeof r.texto !== "string") return { estado: "revisar" };
      texto = r.texto;
      if (r.tipo === "botones" && Array.isArray(r.botones) && r.botones.every(b => typeof b === "string")) {
        texto += "\n\nResponde: " + r.botones.join(" / ");
      }
    }
    const cuerpo = privado ? { ...base, message_type: "custom", custom: { type: "text", text: { body: texto, preview_url: false } } }
      : { ...base, message_type: "text", text: texto };
    if (!await iniciar()) return { estado: "revisar" };
    return enviarSalidaProveedor(cuerpo);
  }, async (telefono, valor) => {
    const r = contenidoSalida(valor);
    if (typeof r.voz === "string" && r.voz && await consultarElegibilidadWhatsApp(telefono).then(c => c.estado === "v2")) {
      await enviarVoz(telefono.replace(/^\+/, ""), desde, r.voz, origen);
    }
  }, canalVonageV2, 5, eventoId);
}

async function enviarSalidaProveedor(cuerpo: object) {
  const respuesta = await solicitarEnvioVonage(API, auth(), cuerpo);
  if (respuesta.status === 429) return { estado: "reintentar", esperaMs: demoraVonage(respuesta) } as const;
  if (!respuesta.ok) return { estado: "revisar" } as const;
  const leida = await respuesta.json() as { message_uuid?: unknown };
  return typeof leida.message_uuid === "string" && leida.message_uuid
    ? { estado: "aceptado", proveedorId: leida.message_uuid } as const : { estado: "revisar" } as const;
}

async function enviarAviso(to: string, from: string, text: string) {
  const respuesta = await solicitarEnvioVonage(API, auth(), { to, from, channel: "whatsapp", message_type: "text", text });
  if (!respuesta.ok) throw new Error("Aviso de consentimiento no entregado");
}

const aceptarV2 = (texto: string) => /^acepto usar acordao$/i.test(texto.trim().replace(/[.!]$/, ""));
const avisoPermisoV2 = "Soy Acordao. Para revisar tus tratos necesito permiso para usar y guardar lo que me mandes. Si aceptas, escribe ACEPTO USAR ACORDAO. Después puedes volver a mandar el mensaje, audio o foto.";

async function atenderV2(m: EventoVonage, actor: Actor, turnoId: string) {
  const desde = /^\+?[1-9]\d{7,14}$/.test(m.to) ? m.to.replace(/^\+/, "") : null;
  if (!desde) return;
  const media = m.message_type === "audio" ? "audio" : m.message_type === "image" ? "imagen" : undefined;
  const url = m.message_type === "audio" ? m.audio?.url : m.image?.url;
  const input = {
    eventoId: turnoId, texto: m.message_type === "text" ? String(m.text ?? "").trim() : undefined, tipoMedio: media,
    archivoNoCompatible: m.message_type !== "text" && !media,
  } as const;
  const descargar = media ? async () => {
    if (typeof url !== "string") throw new Error("Falta el adjunto.");
    return descargarMedio(url, media === "imagen" ? "image" : "audio", auth);
  } : undefined;
  const ejecutar = () => atenderTurnoVonageV2({ ...actor }, { ...input }, descargar, () => retirarConsentimientoWhatsApp(m.from));
  const r = await ejecutar();
  if (r.revocacionConfirmada) {
    // El retiro purga también la cola. Conserva sólo la huella deduplicadora del canal.
    const aviso = await puertoEventos().reservar(turnoId);
    if (aviso.estado === "reservado") {
      try {
        for (const salida of r.respuestas) {
          if (salida.tipo === "texto") await enviarAviso(m.from, desde, salida.texto);
        }
      } finally {
        await puertoEventos().finalizar(turnoId, aviso.lease, "procesado");
      }
    }
  }
  return r;
}

// Cada invocación procesa como máximo un turno. El proveedor reentrega cada
// webhook pendiente y despierta otro trabajador si la instancia desaparece.
async function despertarCola(actor: Actor, desde: string, origen: string, eventoId?: string) {
  const entrada = await canalVonageV2.primeraEntrada(actor.sujeto);
  if (entrada) {
    eventoId = "vonage:" + entrada.message_uuid;
    await atenderV2(entrada, actor, eventoId);
  }
  if (whatsappV2Operativo()) await despacharV2(actor, desde, origen, eventoId);
}

export async function POST(request: Request) {
  const secreto = process.env.VONAGE_SIGNATURE_SECRET;
  if (!secreto) {
    logCanal("falta_secreto_de_firma");
    return new Response("servicio no disponible", { status: 503 });
  }
  const crudo = await request.text();
  const problema = verificarFirma(request.headers.get("authorization"), crudo, secreto);
  if (problema) {
    logCanal("evento_sin_firma_valida", { datos: { motivo: problema, conAuthorization: Boolean(request.headers.get("authorization")) } });
    return new Response("firma inválida", { status: 401 });
  }
  let m;
  try {
    m = JSON.parse(crudo);
  } catch {
    return new Response("ok");
  }

  // Webhook de estado: aceptado, entregado, leído o rechazado. Se anota en el mensaje que lo originó.
  if (m?.status && m.message_uuid) {
    const estado = estadoDesdeVonage(m.status);
    if (estado === "rechazada") logCanal("proveedor_rechazo_envio");
    if (estado && estado !== "aceptada") after(() => marcarEnvioPorUuid(m.message_uuid, estado).catch(() => logCanal("estado_no_registrado")));
    if (corteWhatsAppActivo() && (estado === "entregada" || estado === "leida")) {
      after(() => canalVonageV2.marcarSalidaEntregada(m.message_uuid).catch(() => logCanal("estado_no_registrado")));
    }
    return new Response("ok");
  }
  if (/^join\s/i.test(String(m?.text ?? ""))) return new Response("ok"); // el "join" del sandbox no es para el bot
  if (!m || m.channel !== "whatsapp" || typeof m.from !== "string" || !m.from || !m.message_type) return new Response("ok"); // otros eventos
  // Una notificación de salida o del propio remitente no inicia conversación.
  const remitente = m.from.replace(/^\+/, "");
  const bot = process.env.VONAGE_WHATSAPP_FROM?.trim().replace(/^\+/, "");
  if (m.direction === "outbound" || (typeof m.client_ref === "string" && m.client_ref) ||
      remitente === bot || (typeof m.to === "string" && remitente === m.to.replace(/^\+/, ""))) return new Response("ok");
  // Vonage reintenta si no recibe 200 a tiempo: el mismo message_uuid se procesa una sola vez.
  if (!m.message_uuid) return new Response("ok");
  const turnoId = `vonage:${m.message_uuid}`;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const origen = `${request.headers.get("x-forwarded-proto") ?? "https"}://${host}`;
  let entradaV2: { aviso: string } | { accion: "activar" | "retirar" };
  try {
    const corte = await consultarElegibilidadWhatsApp(m.from);
    if (corte.estado === "v2" && whatsappV2Operativo()) {
      if (typeof m.message_uuid !== "string" || m.message_uuid.length > 160 || !/^\+?[1-9]\d{7,14}$/.test(m.to)) {
        return new Response("evento inválido", { status: 400 });
      }
      const evento: EventoVonage = { message_uuid: m.message_uuid, from: m.from, to: m.to, message_type: m.message_type };
      if (m.message_type === "text" && typeof m.text === "string") evento.text = m.text;
      if (m.message_type === "image" && typeof m.image?.url === "string") {
        evento.image = { url: m.image.url, ...(typeof m.image.caption === "string" ? { caption: m.image.caption } : {}) };
      }
      if (m.message_type === "audio" && typeof m.audio?.url === "string") evento.audio = { url: m.audio.url };
      const atendido = await canalVonageV2.encolar(corte.actor, evento);
      if (atendido) return new Response("ok");
      if (atendido === undefined) {
        // 0021 aún desplegada: Vonage conserva el mensaje mientras otro turno
        // tiene el lease; sólo acusamos recibo tras la confirmación efectiva.
        const r = await atenderV2(evento, corte.actor, turnoId);
        if (r?.revocacionConfirmada) return new Response("ok");
        if (r?.estado === "procesado" || r?.estado === "duplicado") {
          await despacharV2(corte.actor, m.to.replace(/^\+/, ""), origen, turnoId);
          if (!await canalVonageV2.salidaAnteriorPendiente(corte.actor, turnoId)) return new Response("ok");
        }
        return new Response("pendiente", { status: 503, headers: { "Retry-After": "5" } });
      }
      after(() => despertarCola(corte.actor, m.to.replace(/^\+/, ""), origen, turnoId)
        .catch(() => logCanal("turno_pendiente", { datos: { correlacion: seudonimo(turnoId) } })));
      return new Response("pendiente", { status: 503, headers: { "Retry-After": "5" } });
    }
    const texto = m.message_type === "text" ? String(m.text ?? "").trim() : "";
    if ((corte.estado === "v1" || (corte.estado === "pausado" && corte.motivo !== "identidad_ambigua"))
        && interpretarComandoCanal(texto)?.tipo === "revocar") {
      entradaV2 = { accion: "retirar" };
    } else if (whatsappV2Operativo() && (corte.estado === "v1" || (corte.estado === "pausado" && corte.motivo === "sin_consentimiento"))) {
      entradaV2 = aceptarV2(texto) ? { accion: "activar" } : { aviso: avisoPermisoV2 };
    } else {
      return new Response("servicio no disponible", { status: 503, headers: { "Retry-After": "5" } });
    }
  } catch {
    logCanal("estado_no_disponible");
    return new Response("servicio no disponible", { status: 503 });
  }

  const reserva = await puertoEventos().reservar(turnoId);
  if (reserva.estado !== "reservado") return new Response("ok");

  after(async () => {
    await procesarEventoReservado(turnoId, reserva.lease, async () => {
      let texto: string;
      if ("aviso" in entradaV2) {
        texto = entradaV2.aviso;
      } else {
        if (entradaV2.accion === "retirar") {
          texto = await retirarConsentimientoWhatsApp(m.from)
            ? "Retiré tu permiso y desactivé los recordatorios pendientes."
            : "No pude confirmar un retiro de permiso para este número.";
        } else {
          const alta = await activarWhatsAppNuevo(m.from);
          texto = alta.estado === "v2" ? "Quedó anotado tu permiso. Ahora puedes mandarme tu mensaje, audio o foto."
            : "No pude anotar tu permiso. Intenta más tarde.";
        }
      }
      await enviarAviso(m.from, m.to, texto);
      return "procesado";
    })
      .catch((e) => logCanal("evento_fallido", { usuario: m.from, causa: e }));
  });
  return new Response("ok");
}

// Vonage solo usa POST; se deja el GET para comprobar que la ruta responde.
export async function GET(request: Request) {
  if (new URL(request.url).searchParams.get("tarea") === "salidas-v2") {
    const esperado = Buffer.from("Bearer " + (process.env.CRON_SECRET ?? ""));
    const recibido = Buffer.from(request.headers.get("authorization") ?? "");
    if (!process.env.CRON_SECRET || esperado.length !== recibido.length || !timingSafeEqual(recibido, esperado)) {
      return new Response("sin autorización", { status: 401, headers: { "Cache-Control": "no-store" } });
    }
    const desde = process.env.VONAGE_WHATSAPP_FROM?.trim().replace(/^\+/, "");
    const origen = origenPublicoAcordao()?.origin;
    if (!desde || !/^\d{8,15}$/.test(desde) || !origen ||
        !process.env.VONAGE_API_KEY || !process.env.VONAGE_API_SECRET || !whatsappV2Operativo()) {
      return new Response("servicio no disponible", { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    try {
      const [entradas, salidas] = await Promise.all([canalVonageV2.listarEntradasPendientes(), canalVonageV2.listarSalidasPendientes()]);
      const sujetos = [...new Set([...(entradas ?? []).slice(0, 5), ...salidas.slice(0, 5)].map(p => p.sujeto))];
      const resultados = await Promise.allSettled(sujetos.map(sujeto => entradas === undefined
        ? despacharV2({ sujeto, canal: "whatsapp" }, desde, origen)
        : despertarCola({ sujeto, canal: "whatsapp" }, desde, origen)));
      const completo = resultados.every(resultado => resultado.status === "fulfilled");
      return new Response(completo ? "ok" : "error de despacho", { status: completo ? 200 : 503, headers: { "Cache-Control": "no-store" } });
    } catch {
      return new Response("servicio no disponible", { status: 503, headers: { "Cache-Control": "no-store" } });
    }
  }
  return new Response("ok");
}
