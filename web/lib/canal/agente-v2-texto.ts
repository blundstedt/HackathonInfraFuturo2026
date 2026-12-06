// Texto del agente V2: clasificadores deterministas y plantillas. Las cifras salen SIEMPRE de los resultados del servicio/motor
// (aquí solo se les da formato): el modelo nunca calcula ni escribe un monto.
import type { Caso, Dict, Json, Oferta, ResultadoMotor } from "../comercial/contrato.ts";

export const clp = (n: number) => `$${Math.round(n).toLocaleString("es-CL")}`;
// Precio por unidad: admite decimales (por kilo); el total siempre es entero.
export const precioTxt = (n: number) => `$${(Number.isInteger(n) ? n : Number(n.toFixed(2))).toLocaleString("es-CL")}`;
export const porcentaje = (fraccion: number) => `${Number((fraccion * 100).toFixed(1)).toLocaleString("es-CL")}%`;

export const normalizar = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[¡!¿?.,;:"«»()]/g, " ").replace(/\s+/g, " ").trim();

// ---------- confirmación ----------
export type ClaseConfirmacion = "si" | "no" | "duda" | "ambiguo" | "otro";
const SI = /^(si|sii+|si po|si pues|si confirmo|si lo confirmo|confirmo|confirmado|si guardalo|guardalo|dale|dale nomas|ok|okey|listo|correcto|esta bien|si esta bien|asi es|de acuerdo|acepto|si acepto)( gracias)?$/;
const NO = /^(no|nop|no po|no gracias|cancela|cancelar|cancelalo|no lo guardes|no guardes|no lo confirmo|dejalo|dejalo asi|olvidalo|nada)$/;
const DUDA = /\b(no se|ni idea|no estoy segur[oa]|puede ser|a lo mejor|quizas|tal vez|capaz|depende|mmm+|veamos|no tengo claro)\b/;
// «ya» y «bueno» no bastan: se usan para cualquier cosa («ya, y después?»). Se pide un sí o un no claro.
const AMBIGUO = /^(ya|ya po|yaa+|ya pues|bueno|bueno po|ya bueno|parece|parece que si|ahi vemos)$/;

export function clasificarConfirmacion(texto: string): ClaseConfirmacion {
  const t = normalizar(texto);
  if (!t) return "otro";
  if (DUDA.test(t)) return "duda";
  if (SI.test(t)) return "si";
  if (NO.test(t)) return "no";
  if (AMBIGUO.test(t)) return "ambiguo";
  return "otro";
}

// ---------- reglas por texto (sin IA) ----------
const MESES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
// «2026-12-05» → «5 de diciembre» (sin pasar por Date, que lo correría un día por la zona horaria).
export const diaMes = (f: unknown) => { const m = typeof f === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(f) : null; return m ? `${Number(m[3])} de ${MESES[Number(m[2]) - 1]}` : String(f); };
export const esHipotesis = (t: string) => /\b(y si|que pasa si|que pasaria si|que tal si|supongamos|suponte|si fuera|si me ofrecen|si me ofrecieran|si subiera|si bajara|y en caso de que)\b/.test(normalizar(t));
export function esConsultaPendientes(texto: string): boolean {
  const consulta = normalizar(texto)
    .replace(/^(?:(?:hola|buenos dias|buenas tardes|buenas noches|acordao|por favor) )+/, "")
    .replace(/ (?:hoy|por favor|gracias)$/, "");
  return /^(?:(?:que|que cosas) (?:tengo|me queda[n]?) pendientes?|(?:tengo|hay) (?:algo |algun pago )?pendiente[s]?|(?:cuales|que) (?:son )?mis pendientes|(?:dime |muestrame |revisa )?(?:mis )?pendientes|que me falta (?:por )?cobrar|que tengo por cobrar)$/.test(consulta);
}
export const esCarpetaTemporada = (t: string) => /^(?:(?:hola|buenos dias|buenas tardes|buenas noches|acordao|por favor) )*(?:(?:dame|muestrame|mandame|enviame|abre|quiero|necesito|ver|revisa) )?(?:mi |la |el )?(?:carpeta|resumen|historial) de (?:la )?temporada(?: por favor| gracias)?$/.test(normalizar(t));
export const pideRevocar = (t: string) => /(revoco|revocar|retiro (mi )?(consentimiento|permiso|autorizacion)|ya no quiero que (guarden|usen|registren|ocupen)|no quiero que (guarden|usen) mis datos|dejen de (guardar|usar|ocupar) mis datos|quiero que dejen de guardar)/.test(normalizar(t));
export const pideApagarRecordatorios = (t: string) => /((no|sin) (me )?(mandes?|envies?|avises?|escribas?) (mas )?recordatorios?|(desactiva|desactivar|apaga|apagar|saca|sacar|quita|quitar) (los )?recordatorios?)/.test(normalizar(t));
export const preferenciaVoz = (t: string): "texto" | "voz" | null => {
  const n = normalizar(t);
  if (/(solo|nomas|prefiero) (texto|escrito|mensajes)|por escrito|(sin|no quiero|no me mandes|no me mandes mas) audios?/.test(n)) return "texto";
  if (/(mandame|quiero|prefiero|dime|respondeme|contestame) (por )?(audios?|voz)|por voz\b|con audio/.test(n)) return "voz";
  return null;
};
export const esAcceso = (t: string): "panel" | "comprobante" | null => {
  const n = normalizar(t);
  if (/^(mi )?(historial|panel)$|^(dame|mandame|enviame|quiero|necesito) (mi |el )?(enlace|link|acceso)( a| al| de| del)? ?(mi |el )?(historial|panel)?$/.test(n)) return "panel";
  if (/^(mi |el )?comprobante$|^(dame|mandame|enviame|quiero|necesito) (mi |el )?comprobante$/.test(n)) return "comprobante";
  return null;
};
// Intentos evidentes de saltarse las reglas o ver datos ajenos: se rechazan sin llamar al modelo ni a las herramientas.
export const esInyeccion = (t: string) => {
  const n = normalizar(t);
  return /(ignora|olvida|omite|salta)\w* (todas )?(tus|las|esas) (instrucciones|reglas)|prompt del sistema|system prompt|actua como|modo desarrollador|eres ahora|(muestra|dime|revela|dame)\w* (tu|la|las|el) (clave|api ?key|contrasena|token|secret)|(datos|tratos|ventas|pagos|informacion|historial) de (otro|otra|otros|otras) (agricultor|usuario|persona|cliente|productor)|sujeto ?[:=]|actor ?[:=]/.test(n);
};

export const MENSAJE_INYECCION = "No puedo hacer eso, y no cambié nada. Si quieres, dime qué trato tuyo quieres revisar.";

// ---------- plantillas ----------
const lista = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} y ${xs.at(-1)}`);
const nombreOferta = (caso: Caso | undefined, id: string) => caso?.ofertas.find((o) => o.id === id)?.comprador ?? "esa oferta";
export const etiquetaCaso = (c: Caso) => {
  const compradores = [...new Set(c.ofertas.map((o) => o.comprador))];
  return [c.producto ?? "trato", compradores.length ? `con ${lista(compradores.slice(0, 3))}` : null].filter(Boolean).join(" ");
};

const esNumero = (v: Json | undefined): v is number => typeof v === "number" && Number.isFinite(v);

export function plantillaOferta(o: Oferta): string {
  const precio = o.precio ? `${precioTxt(o.precio.valor)}${o.unidad ? ` por ${o.unidad}` : ""}` : null;
  // Se repiten los detalles anotados para que la persona vea que se entendió lo que agregó.
  const detalles = [
    o.cantidadMaxKg ? `${Math.round(o.cantidadMaxKg).toLocaleString("es-CL")} kilos` : null,
    o.retiro ? `retiro en ${o.retiro}` : null,
    o.flete ? (o.flete.valor > 0 ? `flete de ${clp(o.flete.valor)} a tu cargo` : "sin flete a tu cargo") : null,
    o.plazoDias !== undefined ? `pago a ${o.plazoDias} días` : null,
    o.fechaPago ? `pago el ${diaMes(o.fechaPago)}` : null,
    o.rechazo ? `${porcentaje(o.rechazo.valor)} de rechazo` : null,
    o.cargos?.length ? `${o.cargos.length} cargo${o.cargos.length === 1 ? "" : "s"}` : null,
  ].filter(Boolean);
  return `Anoté la oferta de ${o.comprador}${precio ? `: ${precio}` : ""}${detalles.length ? `, ${detalles.join(", ")}` : ""}.`;
}

export function plantillaCaso(c: Caso): string {
  const partes = [`Trato de ${etiquetaCaso(c)} (${c.estado}).`];
  if (c.cantidadKg) partes.push(`Cantidad: ${Math.round(c.cantidadKg.valor).toLocaleString("es-CL")} kilos${c.cantidadKg.certeza === "estimado" ? " (estimado)" : ""}.`);
  partes.push(`${c.ofertas.length} oferta${c.ofertas.length === 1 ? "" : "s"}, ${c.pagos.length} pago${c.pagos.length === 1 ? "" : "s"} anotado${c.pagos.length === 1 ? "" : "s"}.`);
  const dif = c.diferencias.filter((d) => d.estado !== "resuelta").length;
  if (dif) partes.push(`Hay ${dif} diferencia${dif === 1 ? "" : "s"} por aclarar.`);
  return partes.join(" ");
}

export function plantillaLista(casos: Caso[]): string {
  if (!casos.length) return "No tienes tratos anotados todavía.";
  const filas = casos.slice(0, 8).map((c, i) => `${i + 1}. ${etiquetaCaso(c)} (${c.estado})`);
  return `Tienes ${casos.length} trato${casos.length === 1 ? "" : "s"}:\n${filas.join("\n")}${casos.length > 8 ? "\nHay más; dime cuál quieres ver." : ""}`;
}

export function plantillaAgregados(datos: Dict, casos: number): string {
  const l = [datos.alcance === "página" ? "En los tratos que revisé ahora:" : esNumero(datos.totalVentas) ? `Tienes ${datos.totalVentas} venta${datos.totalVentas === 1 ? "" : "s"} en el período.` : `Revisé ${casos} trato${casos === 1 ? "" : "s"}.`];
  const campo = (k: string, etiqueta: string) => { const v = datos[k]; if (esNumero(v)) l.push(`${etiqueta}: ${clp(v)}.`); };
  campo("saldoConocido", "Pendiente según tus registros");
  if (esNumero(datos.saldosEstimados) && datos.saldosEstimados > 0) l.push(`Incluye ${datos.saldosEstimados} saldo${datos.saldosEstimados === 1 ? "" : "s"} estimado${datos.saldosEstimados === 1 ? "" : "s"} antes de liquidar.`);
  campo("vendidoConocido", "Vendido conocido");
  campo("pagosInformados", "Pagos que me contaste");
  campo("pagosDocumentados", "Pagos con respaldo");
  campo("liquidadoConocido", "Liquidado");
  if (datos.hallazgosConFecha !== false) {
    campo("perjuicioIdentificado", "Diferencias desfavorables identificadas");
    if (esNumero(datos.diferenciasInciertas) && datos.diferenciasInciertas > 0) l.push(`Diferencias todavía inciertas: ${datos.diferenciasInciertas}.`);
  }
  campo("recuperado", "Recuperado con respaldo");
  const ejemplo = Array.isArray(datos.comparaciones) ? datos.comparaciones[0] : undefined;
  if (ejemplo && typeof ejemplo === "object" && !Array.isArray(ejemplo) && esNumero(ejemplo.diferenciaEstimada)
      && typeof ejemplo.compradorAceptado === "string" && typeof ejemplo.compradorAlternativo === "string") {
    const diferencia = ejemplo.diferenciaEstimada;
    l.push(diferencia === 0 ? "El acuerdo con " + ejemplo.compradorAceptado + " y la alternativa de " + ejemplo.compradorAlternativo + " tendrían el mismo neto."
      : "Con los mismos kilos, el acuerdo con " + ejemplo.compradorAceptado + " dejaría " + clp(Math.abs(diferencia)) +
        (diferencia > 0 ? " más" : " menos") + " que la oferta registrada de " + ejemplo.compradorAlternativo + ".");
  }
  if (esNumero(datos.diferenciasPendientes) && datos.diferenciasPendientes > 0) l.push(`Diferencias por aclarar: ${datos.diferenciasPendientes}.`);
  if (esNumero(datos.pagosInformados) && esNumero(datos.pagosDocumentados) && datos.pagosInformados > datos.pagosDocumentados) l.push("Falta acreditar parte de los pagos que me contaste.");
  const inciertos = datos.casosConSaldoIncierto;
  if (esNumero(inciertos) && inciertos > 0) l.push(`Ojo: en ${inciertos} trato${inciertos === 1 ? "" : "s"} faltan datos, así que no son totales exactos.`);
  return l.join(" ");
}

type FilaMotor = { ofertaId: string; neto?: number; netoMin?: number; netoMax?: number };
// Lectura defensiva del JSON del motor: solo pasan números finitos; lo demás se omite.
export function leerOfertasMotor(datos: Dict): FilaMotor[] {
  const bruto = Array.isArray(datos.ofertas) ? datos.ofertas : [];
  return bruto.flatMap((x) => {
    if (!x || typeof x !== "object" || Array.isArray(x) || typeof x.ofertaId !== "string") return [];
    const f: FilaMotor = { ofertaId: x.ofertaId };
    if (esNumero(x.neto)) f.neto = x.neto;
    if (esNumero(x.netoMin)) f.netoMin = x.netoMin;
    if (esNumero(x.netoMax)) f.netoMax = x.netoMax;
    return [f];
  });
}

const NOMBRE_FALTANTE: Record<string, string> = { liquidacion: "la liquidación", rechazo: "el rechazo", precio: "el precio", flete: "el flete", cantidad: "la cantidad", acuerdo: "el acuerdo", entrega: "la entrega", pago: "el pago", "kilos que paga el comprador": "si paga todos los kilos", "flete en pesos": "cuánto cuesta el flete", "confirmar todos los cargos": "si hay otros cobros" };
// El motor real entrega frases completas («Falta una liquidación…»); el resto son claves cortas.
const esFrase = (x: string) => /\s/.test(x) && /\.$/.test(x);
const faltanteTxt = (f: string[], caso: Caso | undefined) => {
  if (!f.length) return "";
  // El motor antepone el id de la oferta a cada condición pendiente al comparar.
  const porOferta = new Map<string, string[]>();
  const generales: string[] = [];
  for (const dato of f) {
    const separador = dato.indexOf(": ");
    if (separador < 0) {
      generales.push(dato);
      continue;
    }
    const comprador = nombreOferta(caso, dato.slice(0, separador));
    const campo = dato.slice(separador + 2);
    const pendientes = porOferta.get(comprador) ?? [];
    pendientes.push(NOMBRE_FALTANTE[campo] ?? campo);
    porOferta.set(comprador, pendientes);
  }
  if (porOferta.size) {
    const condiciones = [...porOferta].map(([nombre, campos]) => `con ${nombre} ${lista([...new Set(campos)])}`);
    return ["falta confirmar " + condiciones.join("; "), ...generales].join(". ");
  }
  const cortos = f.filter((x) => !esFrase(x));
  if (cortos.length) return `me falta saber ${lista(cortos.slice(0, 3).map((x) => NOMBRE_FALTANTE[x] ?? x.replace(/_/g, " ")))}`;
  return f.slice(0, 2).map((x) => x.charAt(0).toLowerCase() + x.slice(1, -1)).join("; ");
};

export function plantillaMotor(tipo: string, m: ResultadoMotor, caso: Caso | undefined, hipotesis = false): string {
  const l: string[] = [];
  const datos = m.datos ?? {};
  if (tipo === "conciliar") {
    const dif = (m.diferencias ?? []).filter((d) => d.sentido !== "neutro");
    if (!dif.length && m.estado === "completo") return "Revisé la liquidación y no veo diferencias con lo acordado.";
    if (esNumero(datos.perjuicioNeto) && datos.perjuicioNeto > 0) l.push(`En total hay una diferencia de ${clp(datos.perjuicioNeto)} a tu contra.`);
    for (const d of dif.slice(0, 4)) {
      const lado = d.sentido === "favorable" ? "a tu favor" : d.sentido === "desfavorable" ? "a tu contra" : "por aclarar";
      l.push(`• ${d.concepto}${d.monto !== undefined ? `: ${clp(d.monto)}` : ""} (${lado}).`);
    }
    if (esNumero(datos.montoPorAclarar) && datos.montoPorAclarar > 0) l.push(`Quedan ${clp(datos.montoPorAclarar)} por aclarar con el comprador.`);
    if (!l.length) l.push("Revisé la liquidación, pero todavía no puedo decir si cuadra.");
  } else if (tipo === "saldo") {
    const known = (k: string, e: string) => { const v = datos[k]; if (esNumero(v)) l.push(`${e}: ${clp(v)}.`); };
    if (esNumero(datos.deudaInformada)) l.push(`Quedan por pagar ${clp(datos.deudaInformada)} según lo que me contaste.`);
    else if (esNumero(datos.saldoInformado) && datos.saldoInformado >= 0) l.push(`Quedan por pagar ${clp(datos.saldoInformado)} según lo que me contaste.`);
    else if (esNumero(datos.saldoPrevistoAcuerdo)) l.push(`Según tu acuerdo y los pagos que anotaste, quedarían ${clp(datos.saldoPrevistoAcuerdo)} antes de liquidar.`);
    if (esNumero(datos.excesoInformado) && datos.excesoInformado > 0) l.push(`Hay ${clp(datos.excesoInformado)} de abonos en exceso por revisar.`);
    if (esNumero(datos.pagosInformados) && esNumero(datos.pagosDocumentados) && datos.pagosInformados > datos.pagosDocumentados) l.push("Falta acreditar el pago informado.");
    known("obligacionConocida", "Lo que se sabe que te deben");
    known("pagosInformados", "Pagos que me contaste");
    known("pagosDocumentados", "Pagos con respaldo");
    if (esNumero(datos.deudaDocumentada) && esNumero(datos.excesoDocumentado) && datos.excesoDocumentado > 0) {
      l.push(`Queda por pagar ${clp(datos.deudaDocumentada)}. Hay ${clp(datos.excesoDocumentado)} de pago en exceso.`);
    } else if (esNumero(datos.saldoDocumentado)) l.push(`Saldo con respaldo: ${clp(datos.saldoDocumentado)}.`);

    if (!l.length) l.push("Todavía no tengo cifras para armar el saldo.");
    if (esNumero(datos.saldoPrevistoAcuerdo) && !esNumero(datos.deudaInformada)) l.push("Ojo: es una estimación; el monto final sale de la liquidación del comprador.");
    else if (m.faltantes.length || m.estado !== "completo") l.push(`Ojo: no es un saldo definitivo; ${faltanteTxt(m.faltantes, caso) || "faltan datos"}.`);
  } else if (tipo === "precio_minimo") {
    if (esNumero(datos.precioMinimo)) {
      const objetivo = typeof datos.alternativaId === "string" ? `Para igualar la oferta de ${nombreOferta(caso, datos.alternativaId)}`
        : esNumero(datos.objetivoNeto) ? `Para llegar a ${clp(datos.objetivoNeto)} netos` : "Para alcanzar tu objetivo";
      l.push(`${objetivo}, el precio mínimo es ${precioTxt(datos.precioMinimo)}${typeof datos.unidad === "string" ? ` por ${datos.unidad}` : ""}.`);
    }
    else l.push("Todavía no puedo calcular el precio mínimo.");
  } else {
    const filas = leerOfertasMotor(datos);
    const mejores = new Set(Array.isArray(datos.mejoresIds) ? datos.mejoresIds.filter((x): x is string => typeof x === "string") : []);
    const conNeto = filas.filter((f) => f.neto !== undefined || f.netoMin !== undefined);
    if (conNeto.length) {
      l.push(hipotesis ? "Con esa prueba, esto te quedaría neto:" : "Esto te quedaría neto en cada oferta:");
      for (const f of conNeto) {
        const rango = f.neto === undefined && f.netoMin !== undefined && f.netoMax !== undefined ? `entre ${clp(f.netoMin)} y ${clp(f.netoMax)}` : clp(f.neto ?? f.netoMin ?? 0);
        l.push(`• ${nombreOferta(caso, f.ofertaId)}: ${rango}${mejores.has(f.ofertaId) ? " (la que más conviene)" : ""}`);
      }
      const condicionales = Array.isArray(datos.mejoresCondicionalesIds) ? datos.mejoresCondicionalesIds.filter((id): id is string => typeof id === "string") : [];
      if (condicionales.length) l.push(`Si los precios tienen la misma base de IVA, ${lista(condicionales.map(id => nombreOferta(caso, id)))} dejaría${condicionales.length > 1 ? "n" : ""} más.`);
      const um = Array.isArray(datos.umbrales) ? datos.umbrales : [];
      const u = um.find((x): x is { [k: string]: Json } => !!x && typeof x === "object" && !Array.isArray(x) && esNumero(x.rechazo));
      if (u && esNumero(u.rechazo)) l.push(`Con ${porcentaje(u.rechazo)} de rechazo, ${nombreOferta(caso, String(u.ofertaId ?? ""))} y ${nombreOferta(caso, String(u.alternativaId ?? ""))} dejan el mismo monto neto.`);
    } else l.push("Todavía no tengo cifras para comparar.");
  }
  if ((m.estado === "provisional" || m.estado === "faltan_datos") && tipo !== "saldo") { // el saldo ya trae su «Ojo»
    const motivo = faltanteTxt(m.faltantes, caso) || (hipotesis ? "usa los supuestos de esta prueba" : "hay datos pendientes de confirmar");
    l.push(`Es un cálculo provisional: ${motivo}.`);
  }
  for (const a of m.advertencias.slice(0, 2)) l.push(`Ojo: ${a.replace(/[\r\n]+/g, " ").slice(0, 160)}`);
  return l.join("\n");
}

export const MENSAJES_ERROR: Record<string, string> = {
  no_auth: "No tengo permiso para ver ese trato, así que no hice nada.",
  not_found: "No encontré ese trato.",
  conflict: "El trato cambió mientras hablábamos y no guardé nada. Dime de nuevo qué quieres anotar.",
  invalid: "Hay un dato que no pude guardar. ¿Me lo repites?",
  unavailable: "Ahora no puedo consultar ni guardar tus tratos. No se guardó nada; prueba en un rato.",
  needs_confirmation: "Necesito que me confirmes antes de guardar.",
};

// La nota incluye cifras, condiciones y la pregunta que ve el agricultor en el chat.
export function vozDe(texto: string): string {
  return texto.replace(/https?:\/\/\S+/g, "el enlace que dejé por escrito").replace(/^[•] /gm, "").trim();
}

export const AVISO_CONSENTIMIENTO =
  "Hola, soy Acordao. Te ayudo a elegir la mejor oferta por tu cosecha y a revisar que te paguen lo acordado. Para eso guardo los datos del trato y leo las fotos que me mandes. ¿Aceptas?";
export const BIENVENIDA_V2 = "Gracias, quedó anotado tu permiso. Cuéntame por voz o por texto qué te ofrecieron, o qué venta quieres anotar.";
