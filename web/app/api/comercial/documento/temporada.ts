import type { Actor, Caso, Consulta, ServicioComercial } from "../../../../lib/comercial/contrato.ts";
import { alcance, celda, enPeso, formato, nuevoPdf } from "./formatos.ts";

export type FiltrosTemporada = Pick<Consulta, "desde" | "hasta" | "producto" | "comprador">;
export type VentaTemporada = {
  casoId: string; fecha: string; comprador: string; producto: string; kg?: number; precio?: number; unidad: string;
  costos: string; respaldo: string; evidencias: number; pagosInformados: number; pagosDocumentados: number;
  diferenciasPendientes: number; montoDiferencias: number; faltantes: string[];
};
export type Temporada = { filtros: FiltrosTemporada; ventas: VentaTemporada[]; sinAcuerdo: number; truncada: boolean };

const maxPaginas = 100;
const fechaIso = /^\d{4}-\d{2}-\d{2}$/;
const sinTexto = (v: string | undefined) => (v ?? "").trim().slice(0, 120);

export function filtrosDesdeQuery(query: URLSearchParams): FiltrosTemporada | null {
  const desde = query.get("desde") ?? undefined, hasta = query.get("hasta") ?? undefined;
  if ((desde && !fechaIso.test(desde)) || (hasta && !fechaIso.test(hasta)) || (desde && hasta && desde > hasta)) return null;
  const producto = sinTexto(query.get("producto") ?? undefined), comprador = sinTexto(query.get("comprador") ?? undefined);
  return { ...(desde ? { desde } : {}), ...(hasta ? { hasta } : {}), ...(producto ? { producto } : {}), ...(comprador ? { comprador } : {}) };
}

const suma = (valores: number[]) => valores.reduce((total, v) => total + v, 0);

export function ventaDeCaso(caso: Caso): VentaTemporada | null {
  const acuerdo = caso.acuerdos.reduce<Caso["acuerdos"][number] | undefined>((r, a) => !r || a.version > r.version ? a : r, undefined);
  if (!acuerdo) return null;
  const { oferta } = acuerdo;
  const pendientes = caso.diferencias.filter(d => d.estado !== "resuelta");
  const costos = [
    ...(oferta.flete ? ["flete " + enPeso(oferta.flete.valor)] : []),
    ...(oferta.cargos ?? []).map(c => c.concepto + " " + (c.tipo === "porcentaje" ? formato.format(c.valor * 100) + "%" : enPeso(c.valor))),
  ].join("; ");
  const faltantes = [
    ...(acuerdo.cantidadKg ? [] : ["cantidad"]), ...(oferta.precio ? [] : ["precio"]),
    ...(acuerdo.evidenciaIds.length ? [] : ["respaldo"]),
  ];
  return {
    casoId: caso.id, fecha: acuerdo.fecha, comprador: oferta.comprador, producto: oferta.producto ?? caso.producto ?? "",
    kg: acuerdo.cantidadKg?.valor, precio: oferta.precio?.valor, unidad: oferta.unidad ?? "",
    costos, respaldo: acuerdo.respaldo, evidencias: acuerdo.evidenciaIds.length,
    pagosInformados: suma(caso.pagos.filter(p => p.estado !== "documentado").map(p => p.monto)),
    pagosDocumentados: suma(caso.pagos.filter(p => p.estado === "documentado").map(p => p.monto)),
    diferenciasPendientes: pendientes.length, montoDiferencias: suma(pendientes.map(d => d.monto ?? 0)), faltantes,
  };
}

// Recorre todas las páginas del titular autenticado; el actor siempre viene de la sesión.
export async function leerTemporada(servicio: ServicioComercial, actor: Actor, filtros: FiltrosTemporada):
  Promise<Temporada | { error: string }> {
  const ventas: VentaTemporada[] = [];
  const vistos = new Set<string>();
  let sinAcuerdo = 0, cursor: string | undefined;
  for (let i = 0; i < maxPaginas; i++) {
    const r = await servicio.ejecutar(actor, { tipo: "consultar", consulta: { tipo: "listar", ...filtros, limite: 100, ...(cursor ? { cursor } : {}) } });
    if (!r.ok) return { error: r.mensaje };
    for (const caso of r.casos ?? []) {
      if (vistos.has(caso.id)) continue;
      vistos.add(caso.id);
      const venta = ventaDeCaso(caso);
      if (venta) ventas.push(venta); else sinAcuerdo++;
    }
    if (!r.cursor) return { filtros, ventas, sinAcuerdo, truncada: false };
    if (r.cursor === cursor) return { error: "No se pudo recorrer la carpeta completa." };
    cursor = r.cursor;
  }
  return { filtros, ventas, sinAcuerdo, truncada: true };
}

const periodo = (f: FiltrosTemporada) => [
  f.desde || f.hasta ? "Período: " + (f.desde ?? "inicio") + " a " + (f.hasta ?? "hoy") : "Período: toda la temporada",
  ...(f.producto ? ["Producto: " + f.producto] : []), ...(f.comprador ? ["Comprador: " + f.comprador] : []),
].join(" · ");
const limite = "La carpeta supera el máximo de páginas y quedó incompleta: elige un período más corto.";

export function csvTemporada(t: Temporada) {
  const cab = ["caso", "fecha", "comprador", "producto", "kg", "precio_clp", "unidad", "costos_conocidos", "respaldo", "evidencias",
    "pagos_informados_clp", "pagos_documentados_clp", "diferencias_pendientes", "monto_diferencias_clp", "faltantes"];
  const filas = t.ventas.map(v => [v.casoId, v.fecha, v.comprador, v.producto, v.kg, v.precio, v.unidad, v.costos, v.respaldo, v.evidencias,
    v.pagosInformados, v.pagosDocumentados, v.diferenciasPendientes, v.montoDiferencias, v.faltantes.join("; ")]);
  const nota = (campo: string, texto: string) => [campo, texto];
  const extra = [nota("Alcance", alcance), nota("Filtros", periodo(t.filtros)),
    ...(t.sinAcuerdo ? [nota("Sin acuerdo", t.sinAcuerdo + " casos sin acuerdo registrado no aparecen")] : []),
    ...(t.truncada ? [nota("Límite", limite)] : [])];
  const linea = (fila: (string | number | undefined)[]) => Array.from({ length: cab.length }, (_, i) => celda(fila[i])).join(",");
  return "\uFEFF" + [cab.map(c => celda(c)).join(","), ...filas.map(linea), ...extra.map(linea)].join("\r\n") + "\r\n";
}

export async function pdfTemporada(t: Temporada) {
  const { parrafo, seccion, guardar, negrita } = await nuevoPdf("Carpeta de temporada");
  parrafo("Acordao", 13, negrita);
  parrafo("Carpeta de temporada", 24, negrita);
  parrafo(periodo(t.filtros), 11);
  parrafo(alcance, 11);
  const kg = suma(t.ventas.map(v => v.kg ?? 0));
  seccion("Resumen");
  parrafo(t.ventas.length + " ventas · " + formato.format(kg) + " kg con cantidad registrada");
  parrafo("Pagos informados " + enPeso(suma(t.ventas.map(v => v.pagosInformados))) + " · documentados " + enPeso(suma(t.ventas.map(v => v.pagosDocumentados))));
  parrafo("Diferencias pendientes: " + suma(t.ventas.map(v => v.diferenciasPendientes)) + " por " + enPeso(suma(t.ventas.map(v => v.montoDiferencias))));
  if (t.sinAcuerdo) parrafo(t.sinAcuerdo + " casos sin acuerdo registrado no se incluyen.");
  if (t.truncada) parrafo(limite);
  const compradores = new Map<string, number>();
  for (const v of t.ventas) compradores.set(v.comprador, (compradores.get(v.comprador) ?? 0) + (v.kg ?? 0));
  if (compradores.size) {
    seccion("Compradores");
    for (const [nombre, k] of compradores) parrafo(nombre + " · " + formato.format(k) + " kg");
  }
  seccion("Ventas");
  if (!t.ventas.length) parrafo("No hay ventas registradas para estos filtros.");
  for (const v of t.ventas) {
    parrafo(v.fecha + " · " + v.comprador + " · " + (v.producto || "producto sin indicar"), 12, negrita);
    parrafo((v.kg === undefined ? "Cantidad pendiente" : formato.format(v.kg) + " kg") + " · " + (v.precio === undefined ? "precio pendiente" : enPeso(v.precio) + (v.unidad ? " por " + v.unidad : "")));
    parrafo("Pagos informados " + enPeso(v.pagosInformados) + " · documentados " + enPeso(v.pagosDocumentados) + " · respaldos " + v.evidencias);
    if (v.costos) parrafo("Costos conocidos: " + v.costos);
    if (v.diferenciasPendientes) parrafo("Diferencias pendientes: " + v.diferenciasPendientes + " (" + enPeso(v.montoDiferencias) + ")");
    if (v.faltantes.length) parrafo("Falta: " + v.faltantes.join(", "));
  }
  return guardar();
}
