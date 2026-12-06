import { randomUUID } from "node:crypto";
import type { Acuerdo, Conciliacion, Liquidacion, Oferta } from "../tipos";
import { compararOfertas, conciliarLiquidacion } from "../motor/index.ts";
import { precioMayoristaHoy, referenciaLegal, verificarComprador } from "../fuentes/index.ts";
import { ejecutarTurno } from "../db/conversacion.ts";
import { extraerLiquidacion, extraerOferta, sintetizarVoz, transcribirAudio } from "../ia/index.ts";
import { vozLocalDisponible } from "../ia/voz-local.ts";
import { cantidad, numeroCL, simple } from "../ia/campos.ts";
import { normalizarNumeros } from "../ia/numeros.ts";
import type { Entrada } from "./protocolo";

type Etapa = "inicio" | "consentir" | "ofertas" | "elegir" | "confirmar" | "foto" | "lectura" | "aclarar" | "revisado";
const preguntas = {
  comprador: "¿Cómo se llama el comprador?",
  producto: "¿Qué producto vendes?",
  modalidad: "¿El precio es por kilo o por caja?",
  precioUnitario: "¿Cuántos pesos te ofrecen por esa unidad?",
  kgPorCaja: "¿Cuántos kilos lleva cada caja o malla?",
  retiraEnPredio: "¿El comprador retira en tu predio? Di sí o no.",
  fleteCargoAgricultor: "¿Cuántos pesos de flete pagas tú? Si lo paga el comprador, di cero.",
  pagaSoloAceptado: "¿Te pagan solo los kilos aceptados? Di sí o no.",
  volumenKg: "¿Cuántos kilos tiene la cosecha que vas a vender?",
  rechazoPct: "¿Con qué porcentaje de rechazo comparamos? Puedes decir cuatro por ciento o «no sé»."
};
type Campo = keyof typeof preguntas;
interface Estado {
  etapa: Etapa; consentimiento: boolean; ofertas: Oferta[]; borrador: Partial<Oferta>;
  volumenKg?: number; rechazoPct?: number; rechazoDesconocido?: boolean; campo?: Campo;
  listaBorradorCompleta?: boolean; cargosConocidos: boolean[]; seleccion?: number; acuerdo?: Acuerdo;
  borradorLiquidacion?: Liquidacion; liquidacion?: Liquidacion; conciliacion?: Conciliacion;
  ultima?: string; borradorReclamo?: string;
}
const inicial: Estado = {etapa:"inicio", consentimiento:false, ofertas:[], cargosConocidos:[], borrador:{}};
const dinero = (n:number) => "$" + n.toLocaleString("es-CL");
const kilos = (n:number) => n.toLocaleString("es-CL") + " kilos";
const pct = (n:number) => n.toLocaleString("es-CL",{maximumFractionDigits:2}) + "%";
const si = (t:string) => /^(si|confirmo|de acuerdo|acepto)$/.test(t);
const no = (t:string) => /^(no|cancelar)$/.test(t);
const aviso = "Soy Acordao. Para comparar tus ofertas y revisar tu pago, guardaré los datos del trato. Usaré tus audios y fotos para leer el trato y la liquidación. ¿Aceptas? Di sí o no.";

function falta(e: Estado): Campo | undefined {
  const campos: Campo[] = ["comprador","producto","modalidad","precioUnitario"];
  if (e.borrador.modalidad === "por_caja") campos.push("kgPorCaja");
  campos.push("retiraEnPredio","fleteCargoAgricultor","pagaSoloAceptado","volumenKg");
  if (e.ofertas.length === 1) campos.push("rechazoPct");
  return campos.find(k => k === "volumenKg" || k === "rechazoPct" ? e[k] === undefined : e.borrador[k] === undefined);
}

function numeroDictado(texto:string) {
  const limpio = normalizarNumeros(simple(texto)).replace(/^\$\s*/, "").replace(/\s*(?:kg|kilos?|pesos|%)$/, "").trim();
  const n = numeroCL(limpio);
  return cantidad(n) ? n : undefined;
}

function completar(e: Estado, t:string, original:string) {
  const valor = numeroDictado(t.replace(/^(?:son |pago |unos? )/, ""));
  if (e.campo === "rechazoPct" && /^(no se|desconocido)$/.test(t)) { e.rechazoDesconocido = true; e.rechazoPct = 0; }
  if (e.campo === "rechazoPct" && cantidad(valor) && valor <= 100) { e.rechazoPct = valor; e.rechazoDesconocido = false; }
  if (e.campo === "volumenKg" && cantidad(valor,true)) e.volumenKg = valor;
  if ((e.campo === "comprador" || e.campo === "producto") && original.length <= 80 && !/[;:$\d]/.test(original) && !si(t) && !no(t) && !/no (?:se|recuerdo)|desconocido/.test(t)) {
    if (e.campo === "comprador") e.borrador.comprador = {nombre:original};
    else e.borrador.producto = original;
  }
  if (e.campo === "modalidad" && /^(?:por )?(kilo|kg|malla|caja)$/.test(t)) e.borrador.modalidad = /kilo|kg/.test(t) ? "por_kilo" : "por_caja";
  if ((e.campo === "retiraEnPredio" || e.campo === "pagaSoloAceptado") && (si(t) || no(t))) e.borrador[e.campo] = si(t);
  if (e.campo === "kgPorCaja" && cantidad(valor,true)) e.borrador.kgPorCaja = valor;
  if (e.campo === "precioUnitario" && cantidad(valor,true) && Number.isInteger(valor)) e.borrador.precioUnitario = valor;
  if (e.campo === "fleteCargoAgricultor" && cantidad(valor) && Number.isInteger(valor)) e.borrador.fleteCargoAgricultor = valor;
}

function comparar(e:Estado, ofertas = e.ofertas) {
  const c = compararOfertas(ofertas, e.volumenKg!, e.rechazoPct! / 100);
  const empate = c.resultados[0].neto === c.resultados[1].neto;
  const umbral = c.umbralRechazo === null ? "" : " Se igualan al " + pct(c.umbralRechazo * 100) + " de rechazo.";
  return (e.rechazoDesconocido ? "Si aceptan todo" : "Con " + pct(e.rechazoPct!) + " de rechazo")
    + (empate ? ", ambas dejan lo mismo." : ", conviene la " + c.mejorOfertaId + ".") + umbral;
}

async function oferta(e:Estado, texto:string) {
  const { oferta: datos, volumenKg, rechazoPct, listaCompleta } = await extraerOferta(texto, e.campo ? preguntas[e.campo] : "");
  completar(e, simple(texto).replace(/[.!?]+$/g, "").trim(), texto);
  if (listaCompleta !== undefined) e.listaBorradorCompleta = listaCompleta;
  Object.assign(e.borrador, datos);
  if (volumenKg !== undefined) e.volumenKg = volumenKg;
  if (rechazoPct !== undefined) {e.rechazoPct = rechazoPct; e.rechazoDesconocido = false;}
  e.campo = falta(e);
  if (e.campo) return preguntas[e.campo];
  if (e.ofertas[0] && simple(e.ofertas[0].producto) !== simple(e.borrador.producto!)) {
    delete e.borrador.producto; e.campo = "producto";
    return "Las dos ofertas deben ser por la misma cosecha. ¿Qué producto incluye la segunda?";
  }
  e.cargosConocidos.push(e.listaBorradorCompleta === true);
  delete e.listaBorradorCompleta;
  e.ofertas.push({...e.borrador, id:e.ofertas.length === 0 ? "A" : "B", cargosDeclarados:e.borrador.cargosDeclarados ?? []} as Oferta);
  e.borrador = {};
  if (e.ofertas.length === 1) return "Anoté la primera oferta. Cuéntame la segunda, incluido quién paga el flete.";
  e.etapa = "elegir";
  return comparar(e) + (e.cargosConocidos.every(Boolean) ? "" : " La comparación usa los cargos conocidos.") + " ¿Qué oferta acordaste? Di primera o segunda.";
}

function resumenOferta(o:Oferta, volumen:number, listaCompleta:boolean) {
  const unidad = o.modalidad === "por_kilo" ? "kilo" : "caja de " + kilos(o.kgPorCaja!);
  const cargos = o.cargosDeclarados.map(c => c.concepto + " " + [c.montoFijo !== undefined ? dinero(c.montoFijo) + " fijos" : "",c.montoPorKg !== undefined ? dinero(c.montoPorKg) + " por kilo" : ""].filter(Boolean).join(" más ")).join(", ");
  return o.comprador.nombre + ", " + kilos(volumen) + " de " + o.producto + " a " + dinero(o.precioUnitario) + " por " + unidad
    + ". Tu flete " + dinero(o.fleteCargoAgricultor) + ". " + (o.pagaSoloAceptado ? "Paga lo aceptado." : "Paga todo.")
    + (cargos ? " Cargos declarados: " + cargos + "." : listaCompleta ? " Sin cargos adicionales." : " Falta confirmar si hay otros cargos.");
}

function revisar(e:Estado, cargosConfirmados:boolean) {
  const l = e.borradorLiquidacion!;
  const c = conciliarLiquidacion(e.acuerdo!, {...l,confirmadaPorAgricultor:true}, e.ofertas.filter(o => o.id !== e.acuerdo!.oferta.id), {cargosConfirmados});
  const dudas = c.observaciones.filter(o => o.tipo === "dato_faltante" && o.lineaFuente !== undefined && l.lineas[o.lineaFuente]?.monto < 0);
  if (!cargosConfirmados && dudas.length) {
    e.etapa = "aclarar";
    return "Falta aclarar " + dudas.map(o => o.concepto + " " + dinero(Math.abs(o.encontrado ?? l.lineas[o.lineaFuente!].monto))).join(", ")
      + ". ¿Confirmas que esos descuentos quedaron fuera del trato? Di sí, no o repetir.";
  }
  e.liquidacion = {...l,confirmadaPorAgricultor:true}; e.conciliacion = c; e.etapa = "revisado";
  const cargos = c.observaciones.filter(o => o.tipo === "cargo_no_acordado");
  const detalle = cargos.map(o => o.concepto + " por " + dinero(Math.abs(o.encontrado ?? o.diferencia ?? 0))).join(", ");
  const otros = c.observaciones.filter(o => o.tipo === "diferencia_monto" || o.tipo === "dato_faltante");
  if (!detalle) return otros.length ? otros.map(o=>o.mensaje).join(" ") : "El pago coincide con las condiciones que registraste.";
  e.borradorReclamo = "Hola, revisé la liquidación y aparece " + detalle + ". Según el trato registrado, ese descuento quedó fuera. ¿Podrían revisar el cobro y aclarar el pago?";
  return "Encontré " + detalle + " sin respaldo en el trato. " + (c.impactoEnDecision ?? "")
    + (otros.length ? " " + otros.map(o=>o.mensaje).join(" ") : "")
    + "\n\nPara reenviar: " + e.borradorReclamo + "\nDi «reclamo» para recibir el borrador por separado.";
}

async function conversar(e:Estado, m:Entrada) {
  if (e.etapa === "inicio") { e.etapa = "consentir"; return aviso; }
  let texto = m.texto ?? "";
  if (m.tipo === "audio") {
    try { texto = await transcribirAudio(Uint8Array.from(Buffer.from(m.base64!, "base64")).buffer, m.mime!); }
    catch { return "No pude transcribir el audio. Puedes reenviarlo cuando la voz esté disponible o usar texto para esta prueba."; }
  }
  const t = simple(texto).replace(/[¡!¿?.]+$/g,"").trim();
  if (t === "repetir") return e.ultima ?? aviso;
  if (e.etapa === "consentir") {
    if (si(t)) {e.etapa = "ofertas"; e.consentimiento = true; return "Cuéntame tu primera oferta. Incluye el comprador, producto, kilos, precio, flete y descuentos.";}
    return no(t) ? "Entendido. Si quieres comenzar en otro momento, di sí." : aviso;
  }
  if (/^(?:mi |el )?(?:reclamo|borrador)$/.test(t))
    return e.borradorReclamo ?? "Todavía no hay un reclamo confirmado en este caso.";
  if (/^(?:mi |el )?(?:acuerdo|trato)$/.test(t) && e.acuerdo)
    return resumenOferta(e.acuerdo.oferta,e.acuerdo.volumenKg,e.cargosConocidos[e.seleccion!]);
  if (/precio (?:de referencia|mayorista)/.test(t)) {
    const producto = e.acuerdo?.oferta.producto || e.ofertas[0]?.producto || e.borrador.producto || t.split(/(?:de referencia|mayorista) (?:de |para )?/)[1] || "";
    const p = await precioMayoristaHoy(producto);
    return p ? "Referencia ODEPA del " + p.fecha + " en " + p.mercado + ": " + dinero(p.precioPromedio) + " (" + p.unidad + "). " + p.fuenteUrl : "Todavía no tengo una referencia fechada para ese producto.";
  }
  if (/ley (?:aplicable|20[.]?656)|norma aplicable/.test(t)) return referenciaLegal.titulo + ". " + referenciaLegal.texto + " " + referenciaLegal.url;
  if (t === "verificar comprador") {
    const comprador = e.acuerdo?.oferta.comprador || e.ofertas[e.seleccion ?? -1]?.comprador;
    if (!comprador) return "Primero elige la oferta cuyo comprador quieres consultar.";
    const consulta = await verificarComprador(comprador.rut ?? "", comprador.nombre);
    return consulta?.fuente ?? "La verificación judicial de ese comprador está pendiente. No tengo un resultado confirmado.";
  }
  if (e.ofertas.length === 2 && /flete/.test(t) && m.tipo !== "imagen" && m.tipo !== "documento") {
    const f = t.match(/\bflete\b(?: de la [ab]| de (?:la )?oferta [ab])?\s*(?:(?:subio|bajo|cambio|seria|cuesta|queda|es)\s*)?(?:(?:a|de|en)\s+|:\s*)?(.+)$/);
    const monto = f ? numeroDictado(f[1]) : undefined;
    if (monto !== undefined && Number.isSafeInteger(monto)) {
      const i = /(?:oferta |de la )a\b/.test(t) ? 0 : /(?:oferta |de la )b\b/.test(t) ? 1 : e.ofertas.filter(o=>o.fleteCargoAgricultor > 0).length === 1 ? e.ofertas.findIndex(o=>o.fleteCargoAgricultor > 0) : -1;
      if (i < 0) return "¿Cambiaría el flete de la oferta A o B? Di, por ejemplo, «flete de la B a 250000».";
      const ofertas = e.ofertas.map((o,j)=> j === i ? {...o, fleteCargoAgricultor:monto} : o);
      return "Escenario con flete de " + dinero(monto) + " para " + ofertas[i].id + ". " + comparar(e,ofertas)
        + (e.acuerdo ? " El trato guardado conserva su flete original." : " Para guardar el trato original di primera o segunda.");
    }
  }
  if (m.tipo === "imagen" || m.tipo === "documento") {
    if (!e.acuerdo) return "Primero confirmemos el trato para poder revisar la liquidación.";
    if (e.etapa === "revisado") return "Este caso ya tiene una liquidación revisada. Di repetir para oír el resultado.";
    let d:Partial<Liquidacion> = {};
    try { d = await extraerLiquidacion(Uint8Array.from(Buffer.from(m.base64!,"base64")).buffer, m.mime!); } catch {}
    if (!d.lineas || d.kgRecibidos === undefined || d.kgRechazados === undefined || d.totalPagado === undefined) {
      delete e.borradorLiquidacion; e.etapa = "foto";
      return "No pude leer la liquidación completa. Revisa que se vean los kilos, el total y cada descuento. Envía otra foto.";
    }
    e.borradorLiquidacion = {...d,casoId:e.acuerdo.casoId,confirmadaPorAgricultor:false} as Liquidacion; e.etapa = "lectura";
    return "Leí " + kilos(d.kgRecibidos) + ", " + kilos(d.kgRechazados) + " rechazados. " + d.lineas.map(l=>l.concepto + " " + dinero(l.monto)).join(", ")
      + ". Total pagado " + dinero(d.totalPagado) + ". ¿Está correcto? Di sí, no o repetir.";
  }
  if (e.etapa === "ofertas") return oferta(e,texto);
  if (e.etapa === "elegir") {
    const i = /^(?:la |oferta |la oferta )?(?:a|primera|uno|1)$/.test(t) ? 0 : /^(?:la |oferta |la oferta )?(?:b|segunda|dos|2)$/.test(t) ? 1 : undefined;
    if (i === undefined) return "¿Cuál acordaste? Di primera o segunda.";
    e.seleccion = i; e.etapa = "confirmar";
    return resumenOferta(e.ofertas[i],e.volumenKg!,e.cargosConocidos[i]) + " ¿Guardo este trato? Di sí o no.";
  }
  if (e.etapa === "confirmar") {
    if (no(t)) {e.etapa = "elegir"; return "¿Cuál oferta acordaste? Di primera o segunda.";}
    if (!si(t)) return "¿Guardo el trato que te leí? Di sí, no o repetir.";
    e.acuerdo = {casoId:randomUUID(),fecha:new Date().toISOString(),oferta:structuredClone(e.ofertas[e.seleccion!]),version:1,volumenKg:e.volumenKg!};
    e.etapa = "foto"; return "Guardé el trato. Envíame una foto clara de tu liquidación de prueba.";
  }
  if (e.etapa === "lectura") {
    if (si(t)) return revisar(e,e.cargosConocidos[e.seleccion!]);
    if (no(t)) {delete e.borradorLiquidacion; e.etapa = "foto"; return "Descarté esa lectura. Envíame otra foto de la liquidación.";}
    return "¿Coinciden los datos leídos con tu liquidación? Di sí, no o repetir.";
  }
  if (e.etapa === "aclarar") {
    if (si(t)) return revisar(e,true);
    if (no(t)) {
      const l = {...e.borradorLiquidacion!,confirmadaPorAgricultor:true};
      e.liquidacion = l; e.conciliacion = conciliarLiquidacion(e.acuerdo!,l,e.ofertas.filter(o=>o.id !== e.acuerdo!.oferta.id)); e.etapa = "revisado";
      return "Dejé el cobro pendiente de aclaración. Puedes pedir al comprador el detalle del descuento.";
    }
    return "¿Puedes confirmar que los descuentos consultados quedaron fuera del trato? Di sí, no o repetir.";
  }
  if (e.etapa === "revisado") return "La revisión está guardada. " + (e.conciliacion?.impactoEnDecision ?? "Puedes consultar un escenario cambiando el flete.");
  return "Envíame una foto de la liquidación para revisar el pago.";
}

export async function procesarMensaje(m:Entrada) {
  return ejecutarTurno(m, inicial, async anterior => {
    const e = structuredClone(anterior);
    const texto = await conversar(e,m);
    if (simple(m.texto ?? "") !== "repetir") e.ultima = texto;
    const respuesta: {texto:string;audio?:{mime:"audio/mpeg";base64:string}} = {texto};
    if ((process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_VOICE_ID) || vozLocalDisponible()) {
      const resumen = texto.includes("\n\nPara reenviar:") ? texto.split("\n\nPara reenviar:")[0] + " Di reclamo para recibir el mensaje." : texto;
      const hablado = resumen.replace(/https?:\/\/\S+/g, "").replace(/\$([\d.]+)/g, (_, n:string) => n.replaceAll(".", "") + " pesos").replace(/%/g, " por ciento");
      try { respuesta.audio = {mime:"audio/mpeg",base64:Buffer.from(await sintetizarVoz(hablado)).toString("base64")}; } catch { /* El texto conserva el resultado. */ }
    }
    return {estado:e,respuesta};
  });
}
