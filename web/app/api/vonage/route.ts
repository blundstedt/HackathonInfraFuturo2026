// Webhook de WhatsApp vía el Messages Sandbox de Vonage. Usa la misma lógica del bot que el simulador.
// Vonage exige un 200 rápido: se responde al tiro y el bot contesta después con la API de mensajes.
//
// Orden de cada evento (nada se hace antes de la firma ni del consentimiento):
//   firma → reservar el evento → consentimiento → (comandos) → descargar/transcribir → bot → guardar turno → enviar.
// Un evento solo queda "procesado" al terminar; si falla antes de dejar efectos se reintenta una vez y, si sigue
// fallando, se avisa a la persona y el evento queda en "error" para que otra entrega pueda repetirlo.
import { randomUUID, timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { procesarMensaje, type Respuesta } from "@/lib/canal";
import { emitirAccesoPanel, pideAccesoHistorial, solicitudHistorial } from "@/lib/canal/acceso-panel";
import { enlaceComprobante, origenPublicoAcordao } from "@/lib/canal/expediente";
import type { Actor, Json } from "@/lib/comercial/contrato";
import {
  activarWhatsAppNuevo, consultarElegibilidadWhatsApp, reactivarConsentimientoWhatsAppLegado,
  retirarConsentimientoWhatsApp, retiroWhatsAppLegadoDisponible,
} from "@/lib/db/comercial/elegibilidad";
import { atenderTurnoVonageV2, canalVonageV2, corteWhatsAppActivo, despacharSalidasVonage, whatsappV2Operativo } from "@/lib/canal/vonage-v2";
import type { Mensaje } from "@/lib/db/tipos";
import { marcarEnvio, marcarEnvioPorUuid, registrarTurno } from "@/lib/db/mensajes";
import { demoraVonage, solicitarEnvioVonage } from "@/lib/canal/vonage-envio";
import type { EventoVonage } from "@/lib/db/comercial/canal";
import { descargarMedio, estadoDesdeVonage, verificarFirma } from "@/lib/canal/vonage";
import { sintetizarVoz } from "@/lib/ia";
import type { AdjuntoEntrante } from "@/lib/media/privados";
import { subirNotaDeVoz, subirTarjeta, usarStorage } from "@/lib/media";
import { GET as tarjeta } from "../tarjeta/route";
import { logCanal, seudonimo } from "@/lib/canal/log-seguro";
import { ejecutarComandoCanal, interpretarComandoCanal, puertoConsentimiento, textoMediaSinConsentimiento, textoReenvio, type EstadoCanal } from "@/lib/canal/consentimiento";
import { procesarEventoReservado, puertoEventos, type Intento } from "@/lib/canal/eventos-webhook";
import { textoAudioFalla, textoAudioIlegible, textoMedioFalla, transcribirConConsentimiento } from "@/lib/canal/audio-entrante";
import { conVozCompleta } from "@/lib/canal/voz-respuesta";
import { avisoCopia, avisoCopiaOmitida, copiaAutorizada, sinPromesasDeEnvio } from "@/lib/canal/confianza-canal";

export const maxDuration = 60;

const API = process.env.VONAGE_MESSAGES_URL || "https://messages-sandbox.nexmo.com/v1/messages";
const auth = () => "Basic " + Buffer.from(`${process.env.VONAGE_API_KEY}:${process.env.VONAGE_API_SECRET}`).toString("base64");

// WhatsApp del sandbox no tiene botones: se muestran como opciones y la respuesta escrita se toma como botón.
const BOTON = /^(s[ií]|no|repetir|cerrar con [a-z])$/i;
const normalizarBoton = (t: string) => (/^s[ií]$/i.test(t) ? "Sí" : /^no$/i.test(t) ? "No" : /^repetir$/i.test(t) ? "Repetir" : `Cerrar con ${t.slice(-1).toUpperCase()}`);

// Tarjetas con link corto que termina en .png (lo sirve /api/tarjeta/[archivo]).
const tarjetas: Map<string, string> = ((globalThis as { __tarjetas?: Map<string, string> }).__tarjetas ??= new Map());

// Imágenes enviadas cuyo pie hay que mandar como texto si WhatsApp las rechaza.
const respaldos: Map<string, { to: string; from: string; texto: string; origen: string }> = ((globalThis as { __respaldos?: Map<string, { to: string; from: string; texto: string; origen: string }> }).__respaldos ??= new Map());

// Devuelve el message_uuid si Vonage aceptó el mensaje.
async function enviar(to: string, from: string, r: Respuesta, origen: string, sinVistaPrevia = false): Promise<string | undefined> {
  const base = { to, from, channel: "whatsapp" };
  let respaldo: string | undefined;
  if (r.tipo === "imagen") {
    // El pie va como leyenda de la imagen. Si WhatsApp rechaza la imagen, se reenvía como texto (salvo que sea solo una etiqueta).
    if (!r.pieOpcional) respaldo = r.pie.split("\n\n", 1)[0];
    if (usarStorage()) {
      const firmada = await tarjetaEnStorage(r.url);
      if (!firmada) return respaldo ? enviar(to, from, { tipo: "texto", texto: respaldo }, origen) : undefined;
      r = { ...r, url: firmada };
    } else {
      const query = r.url.split("?")[1] ?? "";
      const id = randomUUID();
      tarjetas.set(id, query);
      setTimeout(() => tarjetas.delete(id), 10 * 60 * 1000).unref();
      r = { ...r, url: origen + "/api/tarjeta/" + id + ".png" };
    }
  }
  const cuerpo =
    r.tipo === "imagen"
      ? { ...base, message_type: "image", image: { url: r.url, caption: r.pie } }
      : sinVistaPrevia
        ? { ...base, message_type: "custom", custom: { type: "text", text: { body: r.texto, preview_url: false } } }
        : { ...base, message_type: "text", text: r.tipo === "botones" ? `${r.texto}\n\nResponde: ${r.botones.join(" / ")}` : r.texto };
  const res = await solicitarEnvioVonage(API, auth(), cuerpo);
  if (!res.ok) {
    if (res.status >= 500 || res.status === 408) throw new Error("Envío de resultado incierto");
    logCanal("envio_no_entregado", { datos: { status: res?.status } });
    return respaldo && res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429
      ? enviar(to, from, { tipo: "texto", texto: respaldo }, origen) : undefined;
  }
  if ("voz" in r && r.voz) {
    // Si la nota de voz falla, el texto ya salió con lo mismo: no hace falta avisar nada más.
    await enviarVoz(to, from, r.voz, origen).catch(() => logCanal("voz_no_enviada"));
  }
  const { message_uuid } = (await res.json().catch(() => ({}))) as { message_uuid?: string };
  if (!message_uuid) throw new Error("Aceptación sin identificador");
  if (respaldo) respaldos.set(message_uuid, { to, from, texto: respaldo, origen });
  return message_uuid;
}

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

// Renderiza la tarjeta en el servidor y devuelve un enlace temporal al objeto privado.
async function tarjetaEnStorage(url: string): Promise<string | null> {
  try {
    const res = await tarjeta(new Request(`http://local${url}`));
    if (!res.ok) throw new Error(`tarjeta ${res.status}`);
    return await subirTarjeta(await res.arrayBuffer());
  } catch {
    logCanal("adjunto_saliente_no_preparado");
    return null;
  }
}

// Mismo enlace de un solo uso para texto y audio: lo emite panel_wa_emitir solo al número que firmó Vonage y con consentimiento.
async function enviarEnlaceHistorial(to: string, from: string, origen: string) {
  const enlace = await emitirAccesoPanel(to).catch(() => {
    logCanal("acceso_historial_no_emitido", { usuario: to });
    return null;
  });
  const texto = enlace
    ? `Abre tu historial con este enlace personal.
${enlace}
No lo compartas.`
    : `No pude generar el enlace ahora. Vuelve a escribirme «${solicitudHistorial}».`;
  await enviar(to, from, { tipo: "texto", texto }, origen, Boolean(enlace));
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
        texto = "No pude generar un enlace privado. Vuelve a pedírmelo en un momento.";
      } else if (r.tipo === "enviar_comprobante" && typeof r.casoId === "string") {
        const documento = new URL("/api/comercial/documento", portal);
        documento.searchParams.set("tipo", "pdf");
        documento.searchParams.set("casoId", r.casoId);
        texto = `Primero abre tu historial con este enlace personal:\n${acceso}\nLuego descarga tu comprobante:\n${documento.href}\nNo compartas el enlace de acceso.`;
        privado = true;
      } else {
        texto = `Abre tu historial con este enlace personal:\n${acceso}\nNo lo compartas.`;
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

const aceptarV2 = (texto: string) => /^acepto usar acordao$/i.test(texto.trim().replace(/[.!]$/, ""));
const avisoPermisoV2 = "Soy Acordao. Para revisar tus tratos necesito permiso para usar y guardar lo que me mandes. Si aceptas, escribe ACEPTO USAR ACORDAO. Después puedes volver a mandar el mensaje, audio o foto.";

async function atenderV2(m: EventoVonage, actor: Actor, turnoId: string, origen: string) {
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
        for (const salida of r.respuestas) await enviar(m.from, desde, salida, origen);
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
    await atenderV2(entrada, actor, eventoId, origen);
  }
  if (whatsappV2Operativo()) await despacharV2(actor, desde, origen, eventoId);
}

// Guarda el turno solo si la persona tiene consentimiento activo. `salidas` ya incluye lo que se le va a decir.
async function guardarTurno(m: EventoVonage, turnoId: string, contenido: string | null, extra: Record<string, unknown>, salidas: Mensaje[], archivo?: AdjuntoEntrante, clave?: string) {
  const entrada = { direccion: "entrante" as const, tipo: String(m.message_type), contenido, detalle: { message_uuid: m.message_uuid, ...extra } };
  await registrarTurno(m.from, entrada, salidas, turnoId, archivo, clave).catch(() => logCanal("turno_no_registrado", { usuario: m.from }));
}

const comoSalidas = (mensajes: Respuesta[]): Mensaje[] =>
  mensajes.map((r) => ({
    direccion: "saliente" as const,
    tipo: r.tipo,
    contenido: r.tipo === "imagen" ? r.pie : r.texto,
    detalle: { estado: "preparada", ...(r.tipo === "botones" ? { botones: r.botones } : {}) },
  }));

// Envía una lista de respuestas, anota el estado de cada una y respeta el ritmo del sandbox. Devuelve cuántas salieron.
async function enviarRespuestas(m: EventoVonage, turnoId: string, mensajes: Respuesta[], origen: string, reemplazo?: (r: Respuesta) => Respuesta) {
  for (const [i, r] of mensajes.entries()) {
    let incierto = false;
    const uuid = await enviar(m.from, m.to, reemplazo ? reemplazo(r) : r, origen).catch(() => {
      incierto = true;
      logCanal("envio_fallido", { usuario: m.from });
      return undefined;
    });
    await marcarEnvio(`${turnoId}:${i + 1}`, uuid ? { estado: "aceptada", message_uuid: uuid, aceptada_at: new Date().toISOString() } : { estado: incierto ? "revisar" : "rechazada" })
      .catch(() => logCanal("estado_envio_no_registrado", { usuario: m.from }));
  }
}

// Responde y cierra sin pasar por el bot (pedir consentimiento, errores recuperables). Con `consentimiento` también guarda el turno.
async function responderYCerrar(m: EventoVonage, turnoId: string, origen: string, texto: string, opciones: { guardar?: { contenido: string | null; extra?: Record<string, unknown>; archivo?: AdjuntoEntrante }; voz?: boolean } = {}) {
  const r: Respuesta = { tipo: "texto", texto, ...(opciones.voz ? { voz: texto } : {}) };
  if (opciones.guardar) await guardarTurno(m, turnoId, opciones.guardar.contenido, opciones.guardar.extra ?? {}, comoSalidas([r]), opciones.guardar.archivo);
  await enviarRespuestas(m, turnoId, [r], origen);
}

async function atenderEvento(m: EventoVonage, origen: string, turnoId: string, ultimoIntento: boolean): Promise<Intento> {
  const tipo = m.message_type;
  const cuerpo = String(m.text ?? "").trim();
  const canal = puertoConsentimiento();
  let antes: EstadoCanal;
  let archivo: AdjuntoEntrante | undefined;
  let texto = cuerpo;
  let lectura: string | undefined;
  let respuestas: Respuesta[];

  const falloRecuperable = async (aviso: string): Promise<Intento> => {
    if (!ultimoIntento) return "reintentable";
    await responderYCerrar(m, turnoId, origen, aviso).catch(() => logCanal("aviso_de_error_no_enviado", { usuario: m.from }));
    return "fallido";
  };

  try {
    antes = await canal.leerEstado(m.from);
  } catch (e) {
    logCanal("estado_no_disponible", { usuario: m.from, causa: e });
    return falloRecuperable("Tuve un problema para leer tu mensaje. Intenta enviarlo de nuevo.");
  }

  const solicitaHistorial = tipo === "text" && pideAccesoHistorial(cuerpo);
  if (solicitaHistorial && antes.consentimiento) {
    await enviarEnlaceHistorial(m.from, m.to, origen);
    return "procesado";
  }

  // Sin consentimiento no se descarga, no se transcribe, no se lee ni se guarda ningún audio o foto.
  if ((tipo === "audio" || tipo === "image") && !antes.consentimiento) {
    const medio = tipo === "audio" ? "audio" : "imagen";
    try {
      await canal.pedirConsentimiento(m.from, medio);
    } catch (e) {
      logCanal("consentimiento_no_preparado", { usuario: m.from, causa: e });
      return falloRecuperable("Tuve un problema para leer tu mensaje. Intenta enviarlo de nuevo.");
    }
    await responderYCerrar(m, turnoId, origen, textoMediaSinConsentimiento(medio), { voz: medio === "audio" && antes.preferencia !== "texto" });
    return "procesado";
  }

  // Comandos del canal escritos: revocar el consentimiento o elegir voz o texto.
  const ejecutarComando = async (t: string): Promise<boolean> => {
    const cmd = interpretarComandoCanal(t);
    const r = cmd && (await ejecutarComandoCanal(m.from, cmd, antes, canal));
    if (!r) return false;
    const salida: Respuesta = { tipo: "texto", texto: r.texto };
    if (antes.consentimiento) await guardarTurno(m, turnoId, tipo === "audio" ? t : cuerpo || null, {},
      cmd?.tipo === "revocar" ? [] : comoSalidas([salida]));
    try {
      await r.despues?.();
    } catch (e) {
      logCanal("comando_fallido", { usuario: m.from, causa: e });
      await enviarRespuestas(m, turnoId, [{ tipo: "texto", texto: "No pude confirmar el retiro del permiso. Inténtalo de nuevo." }], origen);
      return true;
    }
    await enviarRespuestas(m, turnoId, [salida], origen);
    return true;
  };
  if (tipo === "text" && (await ejecutarComando(cuerpo).catch((e) => (logCanal("comando_fallido", { usuario: m.from, causa: e }), false)))) return "procesado";

  // Audio y foto: se descargan y, si es audio, se transcriben. Solo llegamos acá con consentimiento.
  if (tipo === "image" || tipo === "audio") {
    const url = tipo === "audio" ? m.audio?.url : m.image?.url;
    try {
      if (typeof url !== "string") throw new Error("Falta el adjunto.");
      archivo = await descargarMedio(url, tipo, auth);
    } catch (e) {
      logCanal("adjunto_no_descargado", { usuario: m.from, causa: e });
      return falloRecuperable(textoMedioFalla);
    }
    if (tipo === "audio") {
      const t = await transcribirConConsentimiento(archivo, antes.consentimiento);
      if (!t.ok && t.motivo === "falla") {
        logCanal("transcripcion_no_disponible", { usuario: m.from });
        return falloRecuperable(textoAudioFalla);
      }
      if (!t.ok) {
        // Sin voz clara: se guarda el audio como respaldo y se pide repetirlo, sin tocar la conversación.
        await responderYCerrar(m, turnoId, origen, textoAudioIlegible, { guardar: { contenido: null, archivo } });
        return "procesado";
      }
      lectura = texto = t.texto;
      if (await ejecutarComando(texto).catch(() => false)) return "procesado";
    }
  }

  const copias: { telefono: string; nombre: string; texto: string }[] = []; // copias para la persona de confianza que autorizó el agricultor
  let claveTrato: string | undefined = tipo === "audio" ? antes.casoActivo : undefined;
  let nuevoAcuerdo: string | undefined;
  let pidioHistorial = false;
  let comprobantePedido: string | undefined;
  try {
    respuestas = await procesarMensaje(
      tipo === "audio" ? { telefono: m.from, texto, deAudio: true }
      : tipo === "image" && archivo ? { telefono: m.from, imagen: archivo }
      : BOTON.test(cuerpo) ? { telefono: m.from, boton: normalizarBoton(cuerpo) } : { telefono: m.from, texto: cuerpo, solicitaHistorial },
      (t, clave) => { lectura = t; claveTrato = clave; },
      (clave) => { nuevoAcuerdo = clave; },
      { historial: () => { pidioHistorial = true; }, comprobante: (clave) => { comprobantePedido = clave; }, copia: (c) => { copias.push(c); } },
    );
  } catch (e) {
    logCanal("mensaje_no_procesado", { usuario: m.from, causa: e });
    return falloRecuperable("Tuve un problema para leer tu mensaje. Intenta enviarlo de nuevo.");
  }

  // A partir de acá la conversación ya avanzó: ningún fallo repite el evento.
  let despues: EstadoCanal = antes;
  try {
    despues = await canal.leerEstado(m.from);
  } catch {
    logCanal("estado_posterior_no_disponible", { usuario: m.from });
  }
  // Aceptó el aviso en este mensaje y antes había mandado un audio o una foto que no se leyó: se le pide reenviarlo.
  if (!antes.consentimiento && despues.consentimiento && antes.mediaPendiente) {
    respuestas = [...respuestas, { tipo: "texto", texto: textoReenvio(antes.mediaPendiente) }];
    await canal.limpiarMediaPendiente(m.from).catch(() => logCanal("pendiente_no_limpiado", { usuario: m.from }));
  }

  const preferencia = despues.preferencia ?? antes.preferencia;
  const enlace = (nuevoAcuerdo ?? comprobantePedido) ? await enlaceComprobante(m.from, (nuevoAcuerdo ?? comprobantePedido)!) : null;
  const comprobante = enlace ? { tipo: "texto" as const, texto: "Enlace a tu comprobante." } : null;
  const sinComprobante = comprobantePedido && !enlace ? { tipo: "texto" as const, texto: "No pude generar el comprobante ahora. Vuelve a pedirlo en un rato." } : null;
  const mensajes = conVozCompleta(sinPromesasDeEnvio(comprobante ? [...respuestas, comprobante] : sinComprobante ? [...respuestas, sinComprobante] : respuestas), preferencia);
  const salidas = comoSalidas(mensajes);
  // La copia a la persona de confianza queda en el historial de quien la autorizó, sin guardar el número de la otra persona.
  for (const copia of copias) salidas.push({ direccion: "saliente", tipo: "texto", contenido: `Copia a ${copia.nombre}: ${copia.texto}`, detalle: { estado: "preparada", copia_confianza: true } });

  // Sin consentimiento no se registra el turno (por ejemplo, el aviso inicial o un «no»).
  if (despues.consentimiento) {
    const leyenda = typeof m.image?.caption === "string" ? m.image.caption.trim() : "";
    await guardarTurno(m, turnoId, (tipo === "audio" ? lectura : cuerpo || leyenda) || null, tipo === "image" && lectura ? { interpretacion: lectura } : {}, salidas, archivo, nuevoAcuerdo ?? claveTrato);
  }

  const pos = (r: Respuesta) => (comprobante && r.tipo === "texto" && r.texto === comprobante.texto && enlace ? { ...r, texto: `Tu comprobante: ${enlace}` } : r);
  await enviarRespuestas(m, turnoId, mensajes, origen, pos);

  // Copia real a la persona de confianza (en el sandbox solo reciben los números que se unieron). Solo sale si el
  // agricultor tiene consentimiento y confirmó a esa persona; y se le cuenta lo que el proveedor confirmó, no lo que se encoló.
  for (const [j, copia] of copias.entries()) {
    const posicion = mensajes.length + j + 1;
    if (!(await copiaAutorizada(m.from, copia.telefono))) {
      logCanal("copia_sin_autorizacion", { usuario: m.from });
      await marcarEnvio(`${turnoId}:${posicion}`, { estado: "omitida", motivo: "sin_autorizacion" }).catch(() => {});
      await enviar(m.from, m.to, avisoCopiaOmitida(copia.nombre), origen).catch(() => undefined);
      continue;
    }
    let incierto = false;
    const uuid = await enviar(copia.telefono, m.to, { tipo: "texto", texto: copia.texto }, origen).catch(() => {
      incierto = true;
      logCanal("copia_no_enviada", { usuario: m.from });
      return undefined;
    });
    await marcarEnvio(`${turnoId}:${posicion}`, uuid ? { estado: "aceptada", message_uuid: uuid, aceptada_at: new Date().toISOString() } : { estado: incierto ? "revisar" : "rechazada" })
      .catch(() => logCanal("estado_envio_no_registrado", { usuario: m.from }));
    await enviar(m.from, m.to, incierto ? { tipo: "texto", texto: "WhatsApp no confirmó si recibió la copia. Consulta con tu persona de confianza." } : avisoCopia(copia.nombre, Boolean(uuid)), origen).catch(() => undefined);
  }
  // El enlace al historial lleva un secreto: se manda aparte y no queda guardado en el chat.
  if (pidioHistorial) await enviarEnlaceHistorial(m.from, m.to, origen).catch(() => logCanal("acceso_historial_no_enviado", { usuario: m.from }));
  return "procesado";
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
    const r = respaldos.get(m.message_uuid);
    if (r && estado === "rechazada") {
      respaldos.delete(m.message_uuid);
      after(() => enviar(r.to, r.from, { tipo: "texto", texto: r.texto }, r.origen));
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
  let entradaV2: { aviso: string } | { accion: "activar" | "retirar" | "reactivar_legado" } | undefined;
  try {
    if (corteWhatsAppActivo() || await retiroWhatsAppLegadoDisponible()) {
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
          const r = await atenderV2(evento, corte.actor, turnoId, origen);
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
      if (corte.estado === "pausado" && corte.motivo !== "identidad_ambigua" && interpretarComandoCanal(texto)?.tipo === "revocar") {
        entradaV2 = { accion: "retirar" };
      } else if ((corte.estado === "pausado" && corte.motivo === "sin_consentimiento") || (corte.estado === "v1" && (corte.nuevo || whatsappV2Operativo()))) {
        // El bot antiguo está apagado: un número con historia en V1 también pide el permiso y pasa al agente con IA.
        if (corte.estado === "pausado" && corte.legacy && aceptarV2(texto)) entradaV2 = { accion: "reactivar_legado" };
        else entradaV2 = aceptarV2(texto) && whatsappV2Operativo() ? { accion: "activar" } : { aviso: avisoPermisoV2 };
      } else if (corte.estado !== "v1") {
        entradaV2 = { aviso: "Ahora no puedo acceder a tus tratos. Intenta más tarde." };
      }
    }
  } catch {
    logCanal("estado_no_disponible");
    return new Response("servicio no disponible", { status: 503 });
  }

  const reserva = await puertoEventos().reservar(turnoId);
  if (reserva.estado !== "reservado") return new Response("ok");

  after(async () => {
    await procesarEventoReservado(turnoId, reserva.lease, async (ultimo) => {
      if (!entradaV2) return atenderEvento(m as EventoVonage, origen, turnoId, ultimo);
      let texto: string;
      if ("aviso" in entradaV2) {
        texto = entradaV2.aviso;
      } else {
        if (entradaV2.accion === "retirar") {
          texto = await retirarConsentimientoWhatsApp(m.from)
            ? "Retiré tu permiso y desactivé los recordatorios pendientes."
            : "No pude confirmar un retiro de permiso para este número.";
        } else if (entradaV2.accion === "reactivar_legado") {
          texto = await reactivarConsentimientoWhatsAppLegado(m.from)
            ? "Quedó anotado tu permiso. Ahora puedes mandarme tu mensaje, audio o foto."
            : "No pude anotar tu permiso. Intenta más tarde.";
        } else {
          const alta = await activarWhatsAppNuevo(m.from);
          texto = alta.estado === "v2" ? "Quedó anotado tu permiso. Ahora puedes mandarme tu mensaje, audio o foto."
            : "No pude anotar tu permiso. Intenta más tarde.";
        }
      }
      await enviar(m.from, m.to, { tipo: "texto", texto }, origen);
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
