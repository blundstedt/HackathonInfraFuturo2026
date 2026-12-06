// Conversación del agricultor. La usan el simulador web (/api/chat) y los webhooks de WhatsApp (/api/vonage, /api/twilio).
// Regla de diseño: audio corto + una línea con la cifra clave, botones en vez de escribir.
import { obtenerConversacion, guardarConversacion, conversacionNueva, type CobroReclamado, type Conversacion } from "@/lib/db";
import { precioMayoristaHoy, verificarComprador } from "@/lib/fuentes";
import { extraerLiquidacion, extraerOfertas, interpretarMensaje, transcribirAudio, type Interpretacion } from "@/lib/ia";
import { clp, compararOfertas, conciliarLiquidacion } from "@/lib/motor";
import { randomUUID } from "node:crypto";
import { conArticulo, MAX_OFERTAS, type OfertaConUnidad } from "../ia/ofertas.ts";
import { solicitudHistorial } from "./acceso-panel.ts";
import { coincideTermino, comandoTrato, decidirHistorial, elegirPorFecha, esNo, esSi, etiquetasDeFechas, pideAccesoHistorial, pideComprobante, type ComandoTrato } from "./intencion.ts";
import { atenderSeguimiento, copiarAConfianza, preguntaDeCierre, seguimientoDe, seguimientoDelTrato, type CopiaConfianza, type Opciones } from "./seguimiento.ts";
import { cargarDetalle, listarTratos, type Trato } from "./tratos.ts";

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
  deAudio?: boolean; // el texto viene de un audio ya transcrito (por ejemplo, lo que se guardó antes de aceptar el aviso)
}

// Datos que viajan dentro de la conversación guardada (JSON) sin tocar el tipo compartido.
type ConvX = Conversacion & {
  ofertasPorAudio?: boolean; // los nombres de las ofertas salieron de un audio transcrito
  compradorPorConfirmar?: { ofertaId: string; corrigiendo?: boolean };
  pendienteDeAudio?: boolean;
  corrigiendoCaso?: string; // casoId del trato reabierto con "Corregir trato": al cerrarlo se guarda como nueva versión de ese mismo trato
  indiceVentaAnterior?: number;
  aclaraciones?: Record<string, Aclaracion>; // respuesta del agricultor por cada cargo de la liquidación (clave: concepto normalizado)
  compradorLecturaPorConfirmar?: string; // la liquidación nombra a otro comprador que el del trato abierto
  auditoriaIncompleta?: boolean; // la última revisión quedó con datos por aclarar: no se cerró ni se guardó en el historial
  favorReclamo?: { favorable: number; neto: number }; // lo que quedó a favor del agricultor y el perjuicio neto, para el mensaje al comprador
};
type Aclaracion = "acordado" | "no_acordado" | "desconocido";
type CobroX = CobroReclamado & { abono?: { esperado: number; encontrado: number; etiqueta?: string } };
const claveConcepto = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
const x = (c: Conversacion) => c as ConvX;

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

const BIENVENIDA = "Hola, soy Acordao. Puedes contarme por voz lo que te ofrecieron o mandarme una foto del pago. Te ayudo a comparar y a revisar si te pagaron lo acordado. ¿Qué quieres revisar hoy?";
const PIDE_OFERTAS = "Mándame las ofertas que tienes por tu cosecha: quién compra, cuántos kilos, a qué precio y quién paga el flete.";
const SALUDO = /^[¡¿\s]*(hola+|holi+|ola|buen[oa]s( d[ií]as| tardes| noches)?|buen d[ií]a|hey|qu[eé] tal|wena[s]?)[\s,.!¡¿?]*(acordao)?[\s,.!]*$/i;
const bienvenida = (): Respuesta => ({ tipo: "texto", texto: BIENVENIDA, voz: BIENVENIDA });

// Precio mayorista de referencia con su fecha. Solo informa: no entra en la cuenta. Sin dato (otro producto, otra fecha), no se dice nada.
async function lineaReferencia(producto?: string): Promise<string | null> {
  const nombre = producto?.trim();
  if (!nombre) return null;
  try {
    const ref = (await precioMayoristaHoy(nombre)) ?? (await precioMayoristaHoy(nombre.replace(/e?s$/i, "")));
    if (!ref) return null;
    const fecha = new Date(ref.fecha).toLocaleDateString("es-CL", { day: "numeric", month: "long", timeZone: "UTC" });
    return `Precio de referencia del ${fecha} (${ref.mercado}): ${clp(ref.precioPromedio)} ${ref.unidad.replace(/^CLP\s*/, "")}. Es solo una guía; no cambia tu cuenta.`;
  } catch {
    return null;
  }
}

// Una sola respuesta: primero la recomendación, cantidades en kilos y pesos, al final la pregunta.
// Compara de una a tres ofertas. El motor compara de dos en dos: con una sola oferta se calcula con una copia (se queda el primer
// resultado) y con tres se compara el trío y el umbral de rechazo se saca entre las dos mejores.
async function respuestaComparacion(c: Conversacion): Promise<Respuesta[]> {
  const volumen = c.volumenKg!;
  const solo = c.ofertas.length === 1;
  const comp = compararOfertas(solo ? [c.ofertas[0], { ...c.ofertas[0], id: "copia" }] : c.ofertas, volumen, c.rechazoSupuesto);
  const ordenados = [...comp.resultados].sort((a, b) => b.neto - a.neto);
  if (solo) {
    comp.resultados = comp.resultados.slice(0, 1);
    comp.mejorOfertaId = comp.resultados[0].ofertaId;
    comp.umbralRechazo = null;
    ordenados.length = 1;
  } else if (c.ofertas.length > 2) {
    const mejores = ordenados.slice(0, 2).map((r) => c.ofertas.find((o) => o.id === r.ofertaId)!);
    comp.umbralRechazo = compararOfertas(mejores, volumen, c.rechazoSupuesto).umbralRechazo;
  }
  c.comparacion = comp;
  c.estado = "esperando_trato";
  const nombre = (id: string) => c.ofertas.find((o) => o.id === id)!.comprador.nombre;
  const mejor = c.ofertas.find((o) => o.id === comp.mejorOfertaId)!;
  const [m, s, t] = ordenados;
  const partes = [
    solo
      ? `Con ${mejor.comprador.nombre} te quedan ${clp(m.neto)}.`
      : `Te conviene ${mejor.comprador.nombre}: te deja ${clp(m.neto)}, ${clp(m.neto - s.neto)} más que ${nombre(s.ofertaId)} (${clp(s.neto)})${t ? `. La tercera, ${nombre(t.ofertaId)}, deja ${clp(t.neto)}` : ""}.`,
  ];

  // Las dos mejores, en el orden en que las contó la persona.
  const par = c.ofertas.filter((o) => [m, s].some((r) => r?.ofertaId === o.id));
  const sensible = par.find((o) => o.pagaSoloAceptado);
  const calculo = `Calculé con ${kg(c.rechazoSupuesto * volumen)} rechazados.`;
  let advertenciaVoz = ""; // la condición que puede invertir el resultado también se dice en el audio
  if (comp.umbralRechazo !== null && sensible) {
    const otro = par.find((o) => o !== sensible)!;
    const limite = kgUmbral(comp.umbralRechazo, volumen);
    const condicion = sensible.id === mejor.id ? `Ojo: si te rechazan más de unos ${kg(limite)}, te conviene más ${otro.comprador.nombre}.` : `${sensible.comprador.nombre} te convendría solo si te rechazan menos de unos ${kg(limite)}.`;
    advertenciaVoz = condicion;
    partes.push(`${calculo} ${condicion}`);
  } else {
    if (c.ofertas.some((o) => o.pagaSoloAceptado)) partes.push(calculo);
    if (solo) partes.push("Es la única oferta que me contaste. Si tienes otra, mándamela y las comparo.");
    else if ((m.neto - s.neto) / m.neto < 0.03) partes.push(`La diferencia es chica: si tienes dudas del comprador, cualquiera de las ${t ? "primeras dos" : "dos"} sirve.`);
  }
  const referencia = await lineaReferencia(c.producto ?? mejor.producto);
  if (referencia) partes.push(referencia);
  const revision = await revisarComprador(mejor.comprador.nombre);
  if (revision) partes.push(revision);
  partes.push(`¿Cierras el trato con ${mejor.comprador.nombre}?`);
  const cifra = solo ? `Con ${mejor.comprador.nombre} te quedan ${clp(m.neto)}.` : `Te conviene ${mejor.comprador.nombre}: te deja ${clp(m.neto)}.`;
  const voz = [cifra, advertenciaVoz, solo ? "¿Cierras el trato?" : `¿Cierras el trato con ${mejor.comprador.nombre}?`].filter(Boolean).join(" ");
  return [{ tipo: "botones", texto: partes.join("\n\n"), botones: ["Sí", "No"], voz }];
}

// Pregunta el rechazo solo si alguna oferta paga solo lo aceptado (ahí el rechazo cambia la cuenta).
function preguntarRechazo(c: Conversacion): Respuesta[] {
  c.estado = "esperando_rechazo";
  const sensibles = c.ofertas.filter((o) => o.pagaSoloAceptado).map((o) => o.comprador.nombre);
  const texto = `${sensibles.length > 1 ? `${sensibles.slice(0, -1).join(", ")} y ${sensibles.at(-1)} pagan` : `${sensibles[0]} paga`} solo los kilos que acepta${sensibles.length > 1 ? "n" : ""}. De cada 100 kilos que entregas, ¿cuántos te rechazan normalmente? Si no sabes, responde "no sé".`;
  return [{ tipo: "texto", texto, voz: texto }];
}

function vincularVentaAnterior(c: Conversacion) {
  const { corrigiendoCaso, indiceVentaAnterior } = x(c);
  if (!corrigiendoCaso || corrigiendoCaso !== c.acuerdo?.casoId || indiceVentaAnterior === undefined) return;
  const venta = c.historial[indiceVentaAnterior];
  if (venta && !venta.casoId) venta.casoId = corrigiendoCaso;
}

function cerrarTrato(c: Conversacion, ofertaId: string, enlaces?: Enlaces): Respuesta[] {
  const oferta = c.ofertas.find((o) => o.id === ofertaId)!;
  // Un trato reabierto con "Corregir trato" conserva su identificador y su fecha: lo corregido se guarda como una versión nueva.
  const previo = c.acuerdo && c.acuerdo.casoId === x(c).corrigiendoCaso ? c.acuerdo : undefined;
  const primero = !c.acuerdo && c.historial.length === 0;
  c.acuerdo = previo
    ? { ...previo, oferta, volumenKg: c.volumenKg!, version: (previo.version ?? 1) + 1 }
    : { casoId: randomUUID(), oferta, volumenKg: c.volumenKg!, fecha: new Date().toISOString(), version: 1 };
  vincularVentaAnterior(c);
  x(c).corrigiendoCaso = undefined;
  x(c).indiceVentaAnterior = undefined;
  c.estado = "acordado";
  x(c).compradorPorConfirmar = undefined;
  const texto = `${previo ? "Corregí" : "Anotado"} el trato con ${oferta.comprador.nombre}: ${detalleTrato(oferta, c.volumenKg!)}. Sin otros descuentos.`;
  const venta = oferta.producto && oferta.producto !== "producto" ? `tu venta de ${oferta.producto}` : "tu venta";
  const primerTrato = `Guardé ${venta}. Aquí puedes ver el acuerdo y descargar el comprobante. Cuando quieras volver, pídemelo por audio o por escrito.`;
  return [
    // Sin tarjeta: el detalle del trato no viaja en una URL. Va como texto, que el agricultor puede reenviar.
    { tipo: "texto", texto: `${texto}\n\nPuedes reenviarle este mensaje al comprador. Cuando te paguen, mándame una foto de la liquidación y la reviso.`, voz: texto },
    ...(primero ? [{ tipo: "texto" as const, texto: primerTrato, voz: primerTrato }] : []),
    ...seguimientoDelTrato(c, opcionesSeguimiento(c, enlaces)),
  ];
}

// Copia corta del trato para la persona de confianza (tercera persona: quien la lee no es el agricultor).
function textoCopiaTrato(c: Conversacion): string | null {
  const a = c.acuerdo;
  if (!a) return null;
  const producto = a.oferta.producto && a.oferta.producto !== "producto" ? ` de ${a.oferta.producto}` : "";
  return `Quien te tiene de confianza anotó un trato${producto} con ${a.oferta.comprador.nombre}: ${detalleTrato(a.oferta, a.volumenKg, false, true)}.`;
}

const opcionesSeguimiento = (c: Conversacion, enlaces?: Enlaces): Opciones => ({ copia: enlaces?.copia, textoTrato: () => textoCopiaTrato(c) });

function detalleTrato(oferta: Conversacion["ofertas"][number], volumenKg: number, primeraPersona = false, terceraPersona = false): string {
  const precio = oferta.modalidad === "por_caja" ? `${clp(oferta.precioUnitario)} ${conArticulo((oferta as OfertaConUnidad).unidad)}${/^(tonelada|quintal)$/.test((oferta as OfertaConUnidad).unidad ?? "") ? "" : ` de ${oferta.kgPorCaja} kg`}` : `${clp(oferta.precioUnitario)} el kilo`;
  return `${volumenKg.toLocaleString("es-CL")} kg a ${precio}${oferta.fleteCargoAgricultor ? `, ${primeraPersona ? "flete de mi cargo" : terceraPersona ? "flete a cargo del agricultor" : "flete tuyo"} de ${clp(oferta.fleteCargoAgricultor)}` : ""}${oferta.pagaSoloAceptado ? `, ${primeraPersona ? "pagando" : "pagan"} solo lo aceptado` : ""}`;
}

// Cada cobro con el concepto tal como lo escribió el comprador en la liquidación del agricultor.
function lineasReclamo(r: NonNullable<Conversacion["reclamoPendiente"]>): string {
  // El mensaje pide aclarar y no acusa: el agricultor puede haber olvidado un acuerdo.
  const cobros = (r.cobros?.length ? r.cobros : [{ concepto: r.concepto, monto: r.monto }]) as CobroX[];
  if (cobros.length === 1 && cobros[0].acordado === undefined && !cobros[0].abono) {
    return `En la liquidación aparece un descuento de ${clp(cobros[0].monto)} por "${cobros[0].concepto}" que no tengo registrado en el trato. ¿Me puede aclarar de qué es?`;
  }
  const lista = cobros.map((k) => {
    if (k.abono) return `• ${k.abono.etiqueta ?? "Abonos por la venta"}: según el trato correspondían ${clp(k.abono.esperado)} y la liquidación indica ${clp(k.abono.encontrado)}, ${clp(k.monto)} menos`;
    if (k.acordado === undefined) return `• "${k.concepto}": ${clp(k.monto)}, que no tengo registrado en el trato`;
    return `• "${k.concepto}": acordamos ${clp(k.acordado)} y descontaron ${clp(k.acordado + k.monto)}, ${clp(k.monto)} de diferencia`;
  });
  return `En la liquidación aparecen diferencias con el trato:\n${lista.join("\n")}\n¿Me puede revisar y aclarar estas diferencias? Suman ${clp(cobros.reduce((t, k) => t + k.monto, 0))}.`;
}

// Mensaje listo para que el agricultor se lo reenvíe al comprador.
function mensajeReclamo(c: Conversacion): string {
  const r = c.reclamoPendiente!;
  const a = c.acuerdo!;
  const fecha = new Date(a.fecha).toLocaleDateString("es-CL");
  const favor = x(c).favorReclamo;
  return [
    `Hola, ${r.comprador}. El ${fecha} acordamos ${detalleTrato(a.oferta, a.volumenKg, true)}, sin otros descuentos.`,
    lineasReclamo(r),
    ...(favor && favor.favorable > 0 ? [`En la misma liquidación también vi ${clp(favor.favorable)} a mi favor; considerando eso, la diferencia neta sería ${clp(Math.max(0, favor.neto))}.`] : []),
    "Me baso en el trato que acordamos. La Ley 20.656 regula las transacciones comerciales de productos agropecuarios.",
    "Quedo atento. Saludos.",
  ].join("\n\n");
}

function textoLectura(c: Conversacion): string {
  const l = c.lecturaPendiente!;
  const detalle = l.lineas.map((x) => `• ${x.concepto}: ${clp(x.monto)}`).join("\n");
  return `Leí esto:\nRecibidos ${l.kgRecibidos.toLocaleString("es-CL")} kg, rechazados ${l.kgRechazados.toLocaleString("es-CL")} kg\n${detalle}\nTotal pagado: ${clp(l.totalPagado)}\n¿Está bien?`;
}

type Observacion = ReturnType<typeof conciliarLiquidacion>["observaciones"][number];
type Hallazgo = { concepto: string; monto: number; mensaje: string; cobro: CobroX };

const preguntaCargo = (k: { concepto: string; monto: number }, comprador: string): Respuesta => {
  const texto = `En la liquidación aparece un descuento de "${k.concepto}" por ${clp(k.monto)}. ¿Habías acordado ese cobro con ${comprador}?`;
  return { tipo: "botones", texto, botones: ["Sí", "No", "No sé"], voz: texto };
};

// Nombre de comprador que la liquidación trae y que no corresponde al trato abierto (null si coincide o no se leyó).
function compradorLeidoDistinto(c: Conversacion): string | null {
  const leido = c.lecturaPendiente?.comprador?.trim();
  if (!leido || !c.acuerdo) return null;
  const a = claveConcepto(c.acuerdo.oferta.comprador.nombre);
  const b = claveConcepto(leido);
  if (a.includes(b) || b.includes(a)) return null;
  const palabras = new Set(a.split(" ").filter((t) => t.length > 2));
  return b.split(" ").some((t) => t.length > 2 && palabras.has(t)) ? null : leido;
}

// Revisa la liquidación contra el trato, con signo: lo cobrado de más va en contra del agricultor, lo cobrado de menos queda
// a su favor y nunca se suman como si fueran lo mismo. Hay tres cifras distintas: los hallazgos (cada línea), el perjuicio neto
// (en contra menos a favor) y el reclamo (solo lo que está en contra y no quedó por aclarar). Un cargo que el agricultor no
// sabe si acordó ("no sé") no se reclama ni se da por acordado: queda como dato faltante. El acuerdo guardado no se modifica.
function auditar(c: Conversacion, cargosConfirmados = false, enlaces?: Enlaces): Respuesta[] {
  const l = c.lecturaPendiente!;
  const acuerdo = c.acuerdo!;
  const comprador = acuerdo.oferta.comprador.nombre;
  const aclar = x(c).aclaraciones ?? {};
  const liquidacion = { casoId: acuerdo.casoId, ...l, confirmadaPorAgricultor: true };

  const enDuda = conciliarLiquidacion(acuerdo, liquidacion, c.ofertas, { cargosConfirmados: false }).observaciones.filter((o) => o.tipo === "dato_faltante" && o.encontrado !== undefined);
  const sinRespuesta = enDuda.filter((o) => !aclar[claveConcepto(o.concepto)]);
  if (!cargosConfirmados && sinRespuesta.length) {
    c.cargosEnDuda = sinRespuesta.map((o) => ({ concepto: o.concepto, monto: o.encontrado! }));
    c.estado = "confirmando_cargo";
    return [preguntaCargo(c.cargosEnDuda[0], comprador)];
  }

  const acordados = enDuda.filter((o) => aclar[claveConcepto(o.concepto)] === "acordado").map((o) => ({ concepto: o.concepto, montoFijo: o.encontrado! }));
  const efectivo = { ...acuerdo, oferta: { ...acuerdo.oferta, cargosDeclarados: [...acuerdo.oferta.cargosDeclarados, ...acordados] } };
  const conc = conciliarLiquidacion(efectivo, liquidacion, c.ofertas, { cargosConfirmados: true });

  const contra: Hallazgo[] = [];
  const favor: Hallazgo[] = [];
  const faltantes: string[] = [];
  for (const o of conc.observaciones as Observacion[]) {
    const d = o.diferencia ?? 0;
    if (o.tipo === "cargo_no_acordado") {
      if (aclar[claveConcepto(o.concepto)] === "desconocido") faltantes.push(`No sé si acordaron "${o.concepto}" por ${clp(o.encontrado ?? d)}: pregúntale a ${comprador} o revisa tus mensajes.`);
      else contra.push({ concepto: o.concepto, monto: d, mensaje: o.mensaje, cobro: { concepto: o.concepto, monto: d } });
    } else if (o.tipo === "diferencia_monto" && d > 0) {
      const sinLinea = o.lineaFuente === undefined;
      const cobro: CobroX = sinLinea
        ? { concepto: o.concepto, monto: d, abono: { esperado: o.esperado ?? 0, encontrado: o.encontrado ?? 0, etiqueta: o.concepto === "total pagado" ? "Total pagado" : "Abonos por la venta" } }
        : { concepto: o.concepto, monto: d, acordado: o.esperado };
      contra.push({ concepto: o.concepto, monto: d, mensaje: o.mensaje, cobro });
    } else if (o.tipo === "diferencia_monto" && d < 0) {
      favor.push({ concepto: o.concepto, monto: -d, mensaje: `${o.concepto}: ${clp(o.encontrado ?? 0)} contra ${clp(o.esperado ?? 0)} del trato, ${clp(-d)} a tu favor.`, cobro: { concepto: o.concepto, monto: -d } });
    } else if (o.tipo === "dato_faltante") faltantes.push(o.mensaje);
  }
  const totalContra = contra.reduce((t, h) => t + h.monto, 0);
  const totalFavor = favor.reduce((t, h) => t + h.monto, 0);
  const neto = totalContra - totalFavor;
  const completo = faltantes.length === 0;

  c.ultimaConciliacion = conc;
  if (completo) {
    vincularVentaAnterior(c);
    c.historial.push({ casoId: acuerdo.casoId, fecha: new Date().toISOString(), producto: acuerdo.oferta.producto, comprador, volumenKg: acuerdo.volumenKg, netoPagado: l.totalPagado, cobrosNoAcordados: totalContra });
    x(c).indiceVentaAnterior = undefined;
  }
  x(c).auditoriaIncompleta = completo ? undefined : true;
  c.estado = completo ? "inicio" : "acordado";
  c.lecturaPendiente = undefined;
  c.cargosEnDuda = undefined;
  x(c).aclaraciones = undefined;
  x(c).compradorLecturaPorConfirmar = undefined;
  if (completo) x(c).corrigiendoCaso = undefined;

  const confianza = seguimientoDe(c).confianza;
  const copia = (texto: string): Respuesta[] => (copiarAConfianza(c, texto, enlaces?.copia) ? [decir(`Le mandé una copia corta a ${confianza!.nombre}.`)] : []);
  const cierre = completo ? preguntaDeCierre(c) : [];
  const pendientes = completo ? "" : `\n\nTodavía no puedo decirte que está todo revisado. Falta:\n${faltantes.map((f) => `• ${f}`).join("\n")}`;
  const aFavor = favor.length ? `\n\nA tu favor:\n${favor.map((h) => `• ${h.mensaje}`).join("\n")}${contra.length ? `\nPerjuicio neto: ${clp(Math.max(0, neto))}${neto < 0 ? " (en total la liquidación te favorece)" : ""}.` : ""}` : "";

  if (contra.length === 0) {
    x(c).favorReclamo = undefined;
    if (!favor.length && completo) {
      const texto = `Todo cuadra con el trato. La liquidación indica ${clp(l.totalPagado)}; eso es lo que dice el papel, no sé si ya te llegó la plata.`;
      return [{ tipo: "texto", texto, voz: "Todo cuadra con el trato. Ojo que es lo que dice el papel: confirma que te llegó la plata." }, ...copia(`La liquidación de ${comprador} cuadra con el trato: indica ${clp(l.totalPagado)}.`), ...cierre];
    }
    const cabecera = favor.length ? "No encontré cobros en tu contra." : "No encontré cobros de más.";
    return [{ tipo: "texto", texto: `${cabecera}${aFavor}${pendientes}`, voz: `${cabecera} ${completo ? "" : "Pero faltan datos para cerrarlo."}`.trim() }, ...cierre];
  }

  c.reclamoPendiente = { comprador, concepto: contra.map((h) => h.concepto).join(" y "), monto: totalContra, cobros: contra.map((h) => h.cobro) };
  x(c).favorReclamo = { favorable: totalFavor, neto };
  c.estado = "ofreciendo_reclamo";
  // El motor nombra la oferta por su letra; para el agricultor se usa el nombre del comprador.
  const otra = conc.impactoEnDecision?.match(/la oferta (\S+) habría/)?.[1];
  const netoOtra = c.comparacion?.resultados.find((r) => r.ofertaId === otra)?.neto;
  const netoElegida = c.comparacion?.resultados.find((r) => r.ofertaId === acuerdo.oferta.id)?.neto;
  const montos = netoOtra && netoElegida ? `: te habría dejado ${clp(netoOtra)}, y con ${comprador} te quedan ${clp(netoElegida - neto)}` : "";
  const impacto = otra ? `Con ese cobro, te habría convenido más ${c.ofertas.find((o) => o.id === otra)?.comprador.nombre ?? `la oferta ${otra}`}${montos}.` : "";
  const aviso = [`⚠️ ${contra.map((h) => h.mensaje).join("\n")}`, impacto].filter(Boolean).join("\n\n") + aFavor + pendientes;
  return [
    { tipo: "botones", texto: `${aviso}\n\n¿Te preparo un mensaje de reclamo para mandarle a ${comprador}?`, botones: ["Sí", "No"], voz: `Ojo. ${contra[0].mensaje} ¿Te preparo un mensaje de reclamo?` },
    ...copia(`Al revisar la liquidación de ${comprador} encontré cobros que no coinciden con el trato: ${contra.map((h) => `"${h.cobro.concepto}" por ${clp(h.monto)}${h.cobro.acordado === undefined ? "" : " de diferencia"}`).join("; ")}.`),
  ];
}
// Una corrección agrega una revisión nueva del mismo trato (casoId): cuenta solo la última de cada trato.
const ventasVigentes = (c: Conversacion) => c.historial.filter((h, i) => !h.casoId || c.historial.findLastIndex((o) => o.casoId === h.casoId) === i);

function responderHistorial(c: Conversacion): Respuesta[] {
  const ventas = ventasVigentes(c);
  if (ventas.length === 0) return [{ tipo: "texto", texto: "Todavía no tengo ventas tuyas revisadas.", voz: "Todavía no tengo ventas tuyas revisadas." }];
  const total = ventas.reduce((s, h) => s + h.netoPagado, 0);
  const cobros = ventas.reduce((s, h) => s + h.cobrosNoAcordados, 0);
  const ultima = ventas[ventas.length - 1];
  const texto = `Las liquidaciones que revisé suman ${clp(total)} en ${ventas.length} venta(s); no sé si ya te llegó cada pago. La última: ${ultima.comprador}, ${ultima.volumenKg.toLocaleString("es-CL")} kg.${cobros ? ` Hay ${clp(cobros)} en cobros que no estaban en el trato.` : ""}`;
  return [{ tipo: "texto", texto, voz: texto }];
}

// Cambio rápido de flete ("el flete subió a 250 mil"): solo en mensajes cortos, para no confundirlo con un mensaje de ofertas.
// Montos dichos en palabras en un audio ("trescientos mil", "doscientas cincuenta lucas").
const PALABRAS: Record<string, number> = { un: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300, trescientas: 300, cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500, seiscientos: 600, seiscientas: 600, setecientos: 700, setecientas: 700, ochocientos: 800, ochocientas: 800, novecientos: 900, novecientas: 900 };
function fleteHablado(s: string): number | null {
  const m = s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().match(/flete\b[^\d]*?((?:[a-z]+\s+)+?)(mil|lucas)\b/);
  if (!m) return null;
  const palabras = m[1].trim().split(/\s+/).filter((w) => w in PALABRAS);
  return palabras.length ? palabras.reduce((t, w) => t + PALABRAS[w], 0) * 1000 : null;
}
const nuevoFlete = (s: string) => {
  if (s.length > 80) return null;
  const m = s.match(/flete[^\d]*(\d[\d.\s]*\d|\d)\s*(mil|lucas)?/i);
  if (!m) return fleteHablado(s);
  const n = Number(m[1].replace(/[.\s]/g, ""));
  return m[2] ? n * 1000 : n;
};

const SI = /^(s[ií]+|ya( po)?|dale( nom[aá]s)?|ok(ey)?|bueno( ya)?|claro|de acuerdo|acepto|obvio|s[ií],? po)[.!]*$/i;
const NO_SE = /^(no s[eé]|ni idea|no recuerdo|no me acuerdo|quiz[aá]s?|no estoy segur[oa])[.!]*$/i;
const NO = /^(no+( po)?|nada|para nada|todav[ií]a no)[.!]*$/i;
const ESPERA_BOTON = ["consentir", "esperando_trato", "confirmando_cargo", "ofreciendo_reclamo", "confirmando_liquidacion", "confirmando_borrado"];
const EMPEZAR_DE_NUEVO = { estado: "inicio", ofertas: [], comparacion: undefined, volumenKg: undefined, rechazoSupuesto: 0.04, rechazoConfirmado: undefined, lecturaPendiente: undefined, cargosEnDuda: undefined, reclamoPendiente: undefined, ofertasPorAudio: undefined, compradorPorConfirmar: undefined, corrigiendoCaso: undefined, indiceVentaAnterior: undefined } as const;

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
    ofertas: c.ofertas.map((o) => ({ comprador: o.comprador.nombre, modalidad: o.modalidad, unidad: (o as OfertaConUnidad).unidad, precio: o.precioUnitario, kgPorCaja: o.kgPorCaja, flete: o.fleteCargoAgricultor, pagaSoloAceptado: o.pagaSoloAceptado })),
    resultados: c.comparacion?.resultados.map((r) => ({ comprador: c.ofertas.find((o) => o.id === r.ofertaId)?.comprador.nombre, teDeja: r.neto })),
    rechazoSupuestoPorcentaje: c.comparacion ? Math.round(c.rechazoSupuesto * 1000) / 10 : undefined,
    trato: c.acuerdo ? { comprador: c.acuerdo.oferta.comprador.nombre, volumenKg: c.acuerdo.volumenKg } : undefined,
    totalPagadoLeido: c.lecturaPendiente?.totalPagado ?? c.ultimaConciliacion?.netoPagado,
  };
}

// Una oferta ya guardada, con las palabras que usa la extracción (la unidad que dijo la persona y el precio por esa unidad).
const ofertaParaIa = (o: Conversacion["ofertas"][number]) => ({
  comprador: o.comprador.nombre,
  unidad: (o as OfertaConUnidad).unidad ?? "kilo",
  modalidad: o.modalidad,
  precioUnitario: o.precioUnitario,
  kgPorCaja: o.kgPorCaja,
  retiraEnPredio: o.retiraEnPredio,
  fleteCargoAgricultor: o.fleteCargoAgricultor,
  pagaSoloAceptado: o.pagaSoloAceptado,
});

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

// Lo que el canal debe entregar aparte (los enlaces llevan un secreto y no se guardan en el chat).
export interface Enlaces {
  historial?: () => void;
  comprobante?: (claveTrato: string) => void;
  copia?: (copia: CopiaConfianza) => void; // mensaje real para la persona de confianza autorizada
}

const decir = (texto: string): Respuesta => ({ tipo: "texto", texto, voz: texto });

// Vuelve a dejar la pregunta que quedó a medias (comparación de ofertas, sí o no pendiente) después de atender otra cosa.
function retomar(c: Conversacion): Respuesta[] {
  if (["inicio", "acordado", "consentir"].includes(c.estado)) return [];
  const previas = (c.ultimaRespuesta as Respuesta[] | undefined)?.filter((r) => !eraAvisoFicticio(r));
  const sinPrefijo = (t: string) => t.replace(/^Seguimos donde quedamos\. /, "");
  const boton = previas?.findLast((r) => r.tipo === "botones");
  if (boton?.tipo === "botones") {
    const pregunta = sinPrefijo(boton.texto.split("\n\n").at(-1)!);
    return [{ tipo: "botones", texto: `Seguimos donde quedamos. ${pregunta}`, botones: boton.botones, voz: pregunta }];
  }
  const texto = previas?.findLast((r) => r.tipo === "texto");
  if (texto?.tipo !== "texto") return [];
  return [{ tipo: "texto", texto: `Seguimos donde quedamos. ${sinPrefijo(texto.texto)}`, voz: sinPrefijo(texto.voz ?? texto.texto) }];
}

function entregarHistorial(enlaces?: Enlaces): Respuesta[] {
  if (!enlaces?.historial) return [decir("Tu historial lo abres con un enlace personal que te mando por WhatsApp. Escríbeme «Mi historial» allá.")];
  enlaces.historial();
  return [decir("Te mando el enlace a tu historial.")];
}

function entregarComprobante(t: Trato, enlaces?: Enlaces): Respuesta[] {
  if (!enlaces?.comprobante) return [decir("Tu comprobante te llega por WhatsApp, en el chat donde hablamos.")];
  enlaces.comprobante(t.clave);
  return [decir(`Te mando el comprobante del trato${t.producto ? ` de ${t.producto}` : ""}.`)];
}

const preguntarEnlace = (c: Conversacion): Respuesta[] => {
  c.mensajePendiente = solicitudHistorial;
  const texto = "¿Quieres que te mande el enlace a tu historial?";
  return [{ tipo: "botones", texto, botones: ["Sí", "No"], voz: texto }];
};

const SIN_TRATO = "No encontré ese trato entre los tuyos.";

// "Corregir trato <ref>": se carga ese trato y, si la liquidación trae un descuento, primero se pregunta si lo acordaron después.
function corregirTrato(c: Conversacion, d: NonNullable<Awaited<ReturnType<typeof cargarDetalle>>>): Respuesta[] {
  const { acuerdo, liquidacion, reclamo } = d;
  const comprador = acuerdo.oferta.comprador.nombre;
  Object.assign(c, EMPEZAR_DE_NUEVO, { acuerdo, ofertas: [acuerdo.oferta], volumenKg: acuerdo.volumenKg, producto: acuerdo.oferta.producto, ultimaConciliacion: undefined });
  x(c).corrigiendoCaso = acuerdo.casoId;
  if (liquidacion && !c.historial.some((venta) => venta.casoId === acuerdo.casoId)) {
    // Las ventas anteriores se guardaban sin casoId. Vincula una sola coincidencia al confirmar, aunque haya ventas iguales.
    const indice = c.historial.findIndex((venta) => !venta.casoId
      && venta.producto === acuerdo.oferta.producto && venta.comprador === comprador
      && venta.volumenKg === acuerdo.volumenKg && venta.netoPagado === liquidacion.totalPagado
      && venta.cobrosNoAcordados === (reclamo?.monto ?? 0));
    if (indice >= 0) x(c).indiceVentaAnterior = indice;
  }
  if (liquidacion && reclamo) {
    const { casoId: _caso, confirmadaPorAgricultor: _ok, ...lectura } = liquidacion as typeof liquidacion & { casoId?: string; confirmadaPorAgricultor?: boolean };
    c.lecturaPendiente = lectura;
    c.cargosEnDuda = [{ concepto: reclamo.concepto, monto: reclamo.monto }];
    c.estado = "confirmando_cargo";
    const texto = `Abrí tu trato con ${comprador}: ${detalleTrato(acuerdo.oferta, acuerdo.volumenKg)}. En la liquidación aparece un descuento de "${reclamo.concepto}" por ${clp(reclamo.monto)}. ¿Lo acordaron después con ${comprador}?`;
    return [{ tipo: "botones", texto, botones: ["Sí", "No", "No sé"], voz: texto }];
  }
  c.estado = "acordado";
  return [decir(`Abrí tu trato con ${comprador}: ${detalleTrato(acuerdo.oferta, acuerdo.volumenKg)}. ${liquidacion ? "Dime qué quieres corregir." : "Si ya te pagaron, mándame la foto de la liquidación y la reviso."}`)];
}

function explicarTrato(d: NonNullable<Awaited<ReturnType<typeof cargarDetalle>>>): Respuesta {
  const { acuerdo, liquidacion, reclamo } = d;
  const partes = [`Tu trato con ${acuerdo.oferta.comprador.nombre}: ${detalleTrato(acuerdo.oferta, acuerdo.volumenKg)}.`];
  if (liquidacion) partes.push(`La liquidación indica ${clp(liquidacion.totalPagado)}.`);
  else partes.push("Todavía no reviso ninguna liquidación de este trato.");
  if (reclamo) partes.push(`Apareció un descuento de ${clp(reclamo.monto)} por "${reclamo.concepto}" que no estaba en el trato.`);
  return decir(partes.join(" "));
}

async function comandoSobreTrato(c: Conversacion, cmd: ComandoTrato, enlaces?: Enlaces): Promise<Respuesta[]> {
  // Solo entre los tratos del teléfono que escribe: si el ref no es suyo, se dice que no se encontró.
  const trato = (await listarTratos(c)).find((t) => t.ref === cmd.ref);
  if (!trato) return [decir(SIN_TRATO)];
  if (cmd.tipo === "comprobante") return [...entregarComprobante(trato, enlaces), ...retomar(c)];
  const detalle = await cargarDetalle(c, trato);
  if (!detalle) return [decir("No pude abrir ese trato ahora. Intenta de nuevo en un rato.")];
  if (cmd.tipo === "explicar") return [explicarTrato(detalle), ...retomar(c)];
  return corregirTrato(c, detalle);
}

// Pedidos que se resuelven con reglas, sin IA: enlace al historial, comprobante en lenguaje natural y los mensajes del frontend.
async function atenderTratos(c: Conversacion, e: Entrada, texto: string, enlaces?: Enlaces): Promise<Respuesta[] | null> {
  const pendiente = c.mensajePendiente;
  const libre = c.estado === "inicio" || c.estado === "acordado";
  const con = (r: Respuesta[]) => [...r, ...retomar(c)];

  if (pendiente === solicitudHistorial || pendiente?.startsWith("comprobante:")) {
    c.mensajePendiente = undefined;
    const si = e.boton === "Sí" || esSi(texto);
    const no = e.boton === "No" || esNo(texto);
    if (pendiente === solicitudHistorial) {
      if (si) return con(entregarHistorial(enlaces));
      if (no) return con([decir("Bueno, no te mando el enlace.")]);
    } else {
      if (no) return con([decir("Bueno.")]);
      const refs = pendiente.slice("comprobante:".length).split(",");
      const tratos = (await listarTratos(c)).filter((t) => refs.includes(t.ref));
      const i = elegirPorFecha(texto, tratos.map((t) => t.fecha));
      if (i >= 0) return con(entregarComprobante(tratos[i], enlaces));
    }
  }
  if (e.boton || !texto) return null;

  const cmd = comandoTrato(texto);
  if (cmd) return comandoSobreTrato(c, cmd, enlaces);

  const historial = decidirHistorial(texto);
  if (historial === "alta") return con(entregarHistorial(enlaces));
  if (historial === "baja" && libre) return preguntarEnlace(c);

  const pc = pideComprobante(texto);
  if (!pc) return null;
  const tratos = await listarTratos(c);
  if (!tratos.length) return con([decir("Todavía no tienes un trato anotado. Mándame las ofertas y te ayudo a elegir.")]);
  const candidatos = pc.termino ? tratos.filter((t) => coincideTermino(pc.termino, t.producto, t.comprador)) : tratos;
  if (!candidatos.length) return con([decir(`No encontré un trato de ${pc.termino} entre los tuyos.`)]);
  if (candidatos.length === 1) return con(entregarComprobante(candidatos[0], enlaces));
  const opciones = candidatos.slice(0, 3);
  c.mensajePendiente = `comprobante:${opciones.map((t) => t.ref).join(",")}`;
  const etiquetas = etiquetasDeFechas(opciones.map((t) => t.fecha)).reverse().map((x) => `la del ${x}`); // del más antiguo al más nuevo
  return con([decir(`¿${(etiquetas.slice(0, -1).join(", ") + " o " + etiquetas.at(-1)).replace(/^./, (x) => x.toUpperCase())}?`)]);
}

// Intenciones que no dependen del paso: pregunta libre, empezar de nuevo, pedir a una persona.
async function responderIntencion(c: Conversacion, i: Interpretacion, enlaces?: Enlaces): Promise<Respuesta[] | null> {
  // La regla no decidió y la IA sí vio que pide su historial: con confianza alta se manda; con poca, se confirma.
  if (i.intencion === "pedir_historial") {
    if (i.confianza >= 0.8) return [...entregarHistorial(enlaces), ...retomar(c)];
    if (i.confianza >= 0.5 && (c.estado === "inicio" || c.estado === "acordado")) return preguntarEnlace(c);
  }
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

// Si las ofertas salieron de un audio, el nombre del comprador puede venir mal transcrito: se confirma antes de guardar el trato.
function cerrarOPreguntar(c: Conversacion, ofertaId: string, enlaces?: Enlaces): Respuesta[] {
  if (!x(c).ofertasPorAudio) return cerrarTrato(c, ofertaId, enlaces);
  const oferta = c.ofertas.find((o) => o.id === ofertaId)!;
  x(c).compradorPorConfirmar = { ofertaId };
  const texto = `Por el audio entendí que el comprador se llama «${oferta.comprador.nombre}». ¿Está bien escrito así?`;
  return [{ tipo: "botones", texto, botones: ["Sí", "No"], voz: texto }];
}

function confirmarComprador(c: Conversacion, e: Entrada, texto: string, enlaces?: Enlaces): Respuesta[] | null {
  const p = x(c).compradorPorConfirmar!;
  const oferta = c.ofertas.find((o) => o.id === p.ofertaId);
  if (!oferta) {
    x(c).compradorPorConfirmar = undefined;
    return null;
  }
  const si = e.boton === "Sí" || SI.test(texto);
  const no = e.boton === "No" || NO.test(texto);
  if (!p.corrigiendo) {
    if (si) return cerrarTrato(c, p.ofertaId, enlaces);
    if (no) {
      p.corrigiendo = true;
      return [decir("¿Cómo se llama el comprador? Escríbelo para que quede bien.")];
    }
    x(c).compradorPorConfirmar = undefined; // otra cosa: se sigue con el mensaje normal
    return null;
  }
  const nombre = texto.replace(/^(el comprador )?(se llama|es)\s+/i, "").replace(/[.!]+$/, "").trim().slice(0, 80);
  if (!nombre || e.boton) return [decir("¿Cómo se llama el comprador? Escríbelo para que quede bien.")];
  oferta.comprador = { ...oferta.comprador, nombre };
  if (!e.audio) return cerrarTrato(c, p.ofertaId, enlaces);
  p.corrigiendo = false; // otro audio: se vuelve a confirmar cómo quedó
  const pregunta = `Entendí «${nombre}». ¿Está bien escrito así?`;
  return [{ tipo: "botones", texto: pregunta, botones: ["Sí", "No"], voz: pregunta }];
}

function eraAvisoFicticio(respuesta: Respuesta) {
  return "texto" in respuesta && (respuesta.texto.startsWith("[SIMULADO]") ||
    /^Le aviso a .+ para que te ayude\. Mientras, puedes decir "repetir"\.$/.test(respuesta.texto));
}

export async function procesarMensaje(
  e: Entrada,
  guardarLectura?: (texto: string, claveTrato?: string) => void,
  acuerdoGuardado?: (claveTrato: string) => void,
  enlaces?: Enlaces,
): Promise<Respuesta[]> {
  const c = await obtenerConversacion(e.telefono);
  const guardadas = c.ultimaRespuesta as Respuesta[] | undefined;
  const ultimas = guardadas?.filter((r) => !eraAvisoFicticio(r));
  const depuradas = ultimas?.length !== guardadas?.length;
  if (depuradas) c.ultimaRespuesta = ultimas;
  const tratoPrevio = c.acuerdo?.casoId;
  const versionPrevia = c.acuerdo?.version;
  let texto = (e.texto ?? "").trim();
  let out: Respuesta[];
  const deAudio = Boolean(e.audio) || Boolean(e.deAudio);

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

  // Persona de confianza, recordatorio de pago y pregunta de cierre: también con reglas, sin IA.
  // Una foto no responde ninguna pregunta, y un paso que espera su propio sí o no (otro trato por cerrar, una liquidación por revisar) tiene prioridad.
  if (e.imagen || ESPERA_BOTON.includes(c.estado)) seguimientoDe(c).pasos = [];
  if (!e.imagen && c.consentimiento && !e.solicitaHistorial && (texto || e.boton)) {
    const r = await atenderSeguimiento(c, e.boton, texto, opcionesSeguimiento(c, enlaces));
    if (r) {
      c.ultimaRespuesta = r;
      await guardarConversacion(c);
      return r;
    }
  }

  // Enlace al historial, comprobante por lenguaje natural y comandos del frontend: se resuelven con reglas, sin IA.
  if (c.consentimiento && !e.solicitaHistorial && (texto || e.boton)) {
    const r = await atenderTratos(c, e, texto, enlaces);
    if (r) {
      c.ultimaRespuesta = r;
      await guardarConversacion(c);
      return r;
    }
  }

  // Un saludo con la conversación ya iniciada: se presenta Acordao y se retoma lo que quedó a medias.
  if (c.consentimiento && c.estado !== "consentir" && !e.boton && !e.imagen && !e.solicitaHistorial && texto.length <= 40 && SALUDO.test(texto)) {
    const r = [bienvenida(), ...retomar(c)];
    c.ultimaRespuesta = r;
    await guardarConversacion(c);
    return r;
  }

  // El nombre del comprador que salió de un audio se confirma antes de guardar el trato.
  if (c.consentimiento && c.estado === "esperando_trato" && x(c).compradorPorConfirmar && !e.imagen && (texto || e.boton)) {
    const r = confirmarComprador(c, e, texto, enlaces);
    if (r) {
      c.ultimaRespuesta = r;
      await guardarConversacion(c);
      if (c.acuerdo && (c.acuerdo.casoId !== tratoPrevio || c.acuerdo.version !== versionPrevia)) acuerdoGuardado?.(c.acuerdo.casoId);
      return r;
    }
  }

  // Lo escrito o hablado se interpreta: un "ya po" vale como el botón "Sí", "con Don Pato" elige comprador, etc.
  let boton = e.boton;
  let interp: Interpretacion | undefined;
  const esperaBoton = ESPERA_BOTON.includes(c.estado);
  if (!boton && texto && !e.solicitaHistorial) {
    if (SI.test(texto)) boton = "Sí";
    else if (NO.test(texto)) boton = "No";
    else if (/^repet\w*$/i.test(texto)) boton = "Repetir";
    else if (c.estado === "confirmando_cargo" && NO_SE.test(texto)) boton = "No sé";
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

  const especial = c.consentimiento && interp && !boton ? await responderIntencion(c, interp, enlaces) : null;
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
      const pendienteDeAudio = x(c).pendienteDeAudio;
      c.mensajePendiente = undefined;
      x(c).pendienteDeAudio = undefined;
      if (pendiente === solicitudHistorial) {
        const aviso = `Gracias. Para recibir tu enlace, escríbeme «${solicitudHistorial}».`;
        out = [{ tipo: "texto", texto: aviso, voz: aviso }];
      } else if (pendiente) {
        // Lo que mandó antes de aceptar (por ejemplo un audio con las ofertas) se atiende ahora.
        await guardarConversacion(c);
        return [{ tipo: "texto", texto: "Gracias. Ahora reviso lo que me mandaste." }, ...(await procesarMensaje({ telefono: e.telefono, texto: pendiente, deAudio: pendienteDeAudio }, undefined, undefined, enlaces))];
      } else {
        out = [{ tipo: "texto", texto: `${BIENVENIDA}\n\n${PIDE_OFERTAS}`, voz: BIENVENIDA }];
      }
    } else if (c.estado === "consentir" && NO.test(respuesta)) {
      c.mensajePendiente = undefined;
      const aviso = "De acuerdo. Si cambias de idea, escríbeme.";
      out = [{ tipo: "texto", texto: aviso, voz: aviso }];
    } else {
      c.estado = "consentir";
      // Un mensaje largo antes de aceptar se guarda para atenderlo apenas diga que sí.
      if (e.solicitaHistorial || pideAccesoHistorial(texto)) c.mensajePendiente = solicitudHistorial;
      else if (texto.length > 40 || comandoTrato(texto) || pideComprobante(texto)) {
        c.mensajePendiente = texto;
        x(c).pendienteDeAudio = deAudio;
      }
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
    if (boton === "Sí") out = cerrarOPreguntar(c, c.comparacion!.mejorOfertaId, enlaces);
    else if (boton === "No") out = [{ tipo: "botones", texto: "¿Con quién cierras entonces?", botones: c.ofertas.map((o) => o.comprador.nombre) }];
    else {
      const elegido = boton.replace("Cerrar con ", "");
      const id = c.ofertas.find((o) => o.id === elegido)?.id ?? buscarOferta(c, elegido)?.id;
      out = id ? cerrarOPreguntar(c, id, enlaces) : [{ tipo: "botones", texto: "¿Con quién cierras?", botones: c.ofertas.map((o) => o.comprador.nombre) }];
    }
  } else if (boton && c.estado === "confirmando_borrado") {
    if (boton === "Sí") Object.assign(c, EMPEZAR_DE_NUEVO, { acuerdo: undefined });
    else c.estado = "acordado";
    out = boton === "Sí"
      ? [{ tipo: "texto", texto: "Listo, borré el trato. Cuéntame las ofertas que tienes.", voz: "Listo, borré el trato. Cuéntame las ofertas que tienes." }]
      : [{ tipo: "texto", texto: "Bueno, dejo el trato como estaba.", voz: "Bueno, dejo el trato como estaba." }];
  } else if (boton && c.estado === "confirmando_cargo") {
    // Cada cargo se aclara por separado: "no sé" no es "no acordado". El acuerdo guardado no cambia; la respuesta queda aparte.
    const respuesta: Aclaracion | undefined = boton === "Sí" ? "acordado" : boton === "No" ? "no_acordado" : boton === "No sé" ? "desconocido" : undefined;
    const pendientes = c.cargosEnDuda ?? [];
    if (!respuesta || !pendientes.length) {
      out = pendientes.length ? [preguntaCargo(pendientes[0], c.acuerdo!.oferta.comprador.nombre)] : auditar(c, true, enlaces);
    } else {
      x(c).aclaraciones = { ...x(c).aclaraciones, [claveConcepto(pendientes[0].concepto)]: respuesta };
      c.cargosEnDuda = pendientes.slice(1);
      out = c.cargosEnDuda.length ? [preguntaCargo(c.cargosEnDuda[0], c.acuerdo!.oferta.comprador.nombre)] : auditar(c, true, enlaces);
    }
  } else if (boton && c.estado === "ofreciendo_reclamo") {
    c.estado = "inicio";
    out = boton === "Sí"
      ? [
          { tipo: "texto", texto: "Aquí va el mensaje. Reenvíaselo tal cual al comprador:" },
          { tipo: "texto", texto: mensajeReclamo(c), voz: "Te dejé el mensaje de reclamo listo para reenviar." },
        ]
      : [{ tipo: "texto", texto: "Bueno. Si cambias de idea, escríbeme y te lo preparo.", voz: "Bueno." }];
    if (!x(c).auditoriaIncompleta) out.push(...preguntaDeCierre(c));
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
    const otro = compradorLeidoDistinto(c);
    if (boton === "Sí" && otro && !x(c).compradorLecturaPorConfirmar) {
      // La liquidación nombra a otro comprador: no se audita contra el trato abierto sin que el agricultor lo confirme.
      x(c).compradorLecturaPorConfirmar = otro;
      const texto = `La liquidación parece ser de "${otro}", pero el trato que tengo abierto es con ${c.acuerdo!.oferta.comprador.nombre}. ¿La reviso contra ese trato?`;
      out = [{ tipo: "botones", texto, botones: ["Sí", "No"], voz: texto }];
    } else if (boton === "No" && x(c).compradorLecturaPorConfirmar) {
      const otroNombre = x(c).compradorLecturaPorConfirmar;
      x(c).compradorLecturaPorConfirmar = undefined;
      c.lecturaPendiente = undefined;
      c.estado = "acordado";
      out = [{ tipo: "texto", texto: `Entonces no la reviso con ese trato. Cuéntame el trato con ${otroNombre} (las ofertas) y después la reviso.`, voz: "Entonces no la reviso con ese trato." }];
    } else if (boton === "Sí") out = auditar(c, false, enlaces);
    else if (boton === "Repetir") out = [{ tipo: "botones", texto: textoLectura(c), botones: ["Sí", "No", "Repetir"] }];
    else {
      c.estado = "acordado";
      out = [{ tipo: "texto", texto: "Ok. Mándame otra foto, más cerca y con buena luz.", voz: "Mándame otra foto, más cerca y con buena luz." }];
    }
  } else if (e.imagen) {
    if (!c.acuerdo) out = [{ tipo: "texto", texto: "Primero cuéntame el trato (las ofertas) y después reviso la liquidación.", voz: "Primero cuéntame el trato." }];
    else {
      c.lecturaPendiente = await extraerLiquidacion(e.imagen.base64, e.imagen.mimeType);
      x(c).aclaraciones = undefined;
      x(c).compradorLecturaPorConfirmar = undefined;
      c.estado = "confirmando_liquidacion";
      const lectura = textoLectura(c);
      guardarLectura?.(lectura, c.acuerdo.casoId);
      out = [{ tipo: "botones", texto: lectura, botones: ["Sí", "No", "Repetir"], voz: `Leí que la liquidación indica ${clp(c.lecturaPendiente.totalPagado)}. ¿Está bien?` }];
    }
  } else if (c.ofertas.length >= 1 && interp?.intencion === "corregir_dato" && interp.volumenKg && !interp.fleteNuevo) {
    c.volumenKg = interp.volumenKg;
    out = [{ tipo: "aviso", texto: `Kilos actualizados a ${c.volumenKg.toLocaleString("es-CL")}.` }, ...(await respuestaComparacion(c))];
  } else if (c.ofertas.length >= 1 && (nuevoFlete(texto) !== null || (interp?.intencion === "corregir_dato" && interp.fleteNuevo))) {
    const nuevo = interp?.fleteNuevo || nuevoFlete(texto)!;
    c.ofertas = c.ofertas.map((o) => (o.fleteCargoAgricultor > 0 ? { ...o, fleteCargoAgricultor: nuevo } : o));
    out = [{ tipo: "aviso", texto: `Flete actualizado a ${clp(nuevo)}.` }, ...(await respuestaComparacion(c))];
  } else if (texto.length <= 80 && /rechaz/i.test(texto) && c.ofertas.length >= 1 && /(\d+[.,]?\d*)\s*%/.test(texto)) {
    c.rechazoSupuesto = Number(texto.match(/(\d+[.,]?\d*)\s*%/)![1].replace(",", ".")) / 100;
    c.rechazoConfirmado = true;
    out = await respuestaComparacion(c);
  } else if (texto) {
    // Con ofertas ya contadas (o una sola esperando que cierre), lo nuevo se suma a lo anterior.
    const sumar = c.ofertas.length > 0 && (c.estado === "esperando_datos" || c.estado === "esperando_trato");
    const ex = await extraerOfertas(sumar ? `${JSON.stringify({ ofertasPrevias: c.ofertas.map(ofertaParaIa), volumenKg: c.volumenKg, producto: c.producto })}\n${texto}` : texto);
    if (ex.masDeTres) {
      const texto = `Puedo comparar hasta ${MAX_OFERTAS} ofertas. Elige cuáles quieres revisar y mándamelas juntas.`;
      return [decir(texto), ...retomar(c)];
    }
    if (ex.ofertas.length) {
      x(c).ofertasPorAudio = deAudio || (sumar && Boolean(x(c).ofertasPorAudio));
      c.ofertas = ex.ofertas;
      x(c).corrigiendoCaso = undefined; // ofertas nuevas: es otro trato, no la corrección del que se abrió
      x(c).indiceVentaAnterior = undefined;
      if (ex.rechazoMencionado == null) c.rechazoConfirmado = undefined; // otras ofertas: el rechazo se vuelve a preguntar
    }
    c.volumenKg = ex.volumenKg ?? c.volumenKg;
    c.producto = ex.producto ?? c.producto;
    if (ex.rechazoMencionado != null) {
      c.rechazoSupuesto = ex.rechazoMencionado;
      c.rechazoConfirmado = true;
    }
    if (c.ofertas.length < 1) {
      c.estado = "esperando_datos";
      out = [{ tipo: "texto", texto: "Cuéntame las ofertas que tienes (una, dos o tres): quién compra, a qué precio por kilo, saco o caja, si retira o le llevas, y quién paga el flete.", voz: "Cuéntame las ofertas que tienes: quién compra y a qué precio." }];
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
  if (c.acuerdo && (c.acuerdo.casoId !== tratoPrevio || c.acuerdo.version !== versionPrevia)) acuerdoGuardado?.(c.acuerdo.casoId);
  return out;
}
