import type { Actor, Caso, Consulta, ServicioTemporada, FilaTemporada } from "../../../../lib/comercial/contrato.ts";
import { filtrosTemporadaValidos } from "../../../../lib/db/comercial/temporada.ts";
import { alcance, celda, enPeso, formato, nuevoPdf } from "./formatos.ts";

export type FiltrosTemporada = Pick<Consulta, "desde" | "hasta" | "producto" | "comprador">;
export type VentaTemporada = {
  casoId: string; fecha: string; comprador: string; producto: string; kg?: number; precio?: number; unidad: string;
  costos: string; respaldo: string; evidencias: number; pagosInformados: number; pagosDocumentados: number;
  diferenciasPendientes: number; montoDiferencias: number; faltantes: string[];
};
export type Temporada = { filtros: FiltrosTemporada; ventas: VentaTemporada[]; sinAcuerdo: number; truncada: boolean };

const maxPaginas = 100;
export function filtrosDesdeQuery(query: URLSearchParams): FiltrosTemporada | null {
  const filtros = Object.fromEntries([...query].filter(([k]) => k !== "tipo"));
  return filtrosTemporadaValidos(filtros) ? filtros : null;
}

const suma = (valores: number[]) => valores.reduce((total, v) => total + v, 0);

export function ventaDeCaso({ caso, pagosInformados, pagosDocumentados }: FilaTemporada, filtros: FiltrosTemporada): VentaTemporada | null {
  const acuerdo = caso.acuerdos.reduce<Caso["acuerdos"][number] | undefined>((r, a) => !r || a.version > r.version ? a : r, undefined);
  if (!acuerdo) return null;
  const { oferta } = acuerdo;
  const pendientes = caso.diferencias.filter(d => d.estado !== "resuelta" && d.estado !== "aclarada");
  const costos = [
    ...(oferta.flete ? ["flete " + enPeso(oferta.flete.valor)] : []),
    ...(oferta.cargos ?? []).map(c => c.concepto + " " + (c.tipo === "porcentaje" ? formato.format(c.valor * 100) + "% del bruto" : enPeso(c.valor) + (c.tipo === "por_kg" ? "/kg " + (c.base ?? "base pendiente") : " fijo"))),
  ].join("; ");
  const faltantes = [
    ...(acuerdo.cantidadKg ? [] : ["cantidad"]), ...(oferta.precio ? [] : ["precio"]),
    ...(acuerdo.evidenciaIds.length ? [] : ["respaldo"]),
    ...(oferta.flete ? [] : ["flete"]), ...(oferta.cargosAclarados ? [] : ["aclarar cargos"]),
    ...(pendientes.some(d => d.monto == null) ? ["monto de una diferencia"] : []),
    ...(filtros.desde || filtros.hasta ? ["las diferencias reflejan su estado actual"] : []),
  ];
  return {
    casoId: caso.id, fecha: acuerdo.fecha, comprador: oferta.comprador, producto: oferta.producto ?? caso.producto ?? "",
    kg: acuerdo.cantidadKg?.valor, precio: oferta.precio?.valor, unidad: oferta.unidad ?? "",
    costos, respaldo: acuerdo.respaldo, evidencias: acuerdo.evidenciaIds.length,
    pagosInformados, pagosDocumentados,
    diferenciasPendientes: pendientes.length, montoDiferencias: suma(pendientes.map(d => d.monto ?? 0)), faltantes,
  };
}

// Recorre todas las páginas del titular autenticado; el actor siempre viene de la sesión.
export async function leerTemporada(servicio: Pick<ServicioTemporada, "consultarTemporada">, actor: Actor, filtros: FiltrosTemporada):
  Promise<Temporada | Extract<Awaited<ReturnType<ServicioTemporada["consultarTemporada"]>>, { ok: false }>> {
  const ventas: VentaTemporada[] = [];
  const vistos = new Set<string>();
  const cursores = new Set<string>();
  let sinAcuerdo = 0, cursor: string | undefined;
  for (let i = 0; i < maxPaginas; i++) {
    const r = await servicio.consultarTemporada(actor, { ...filtros, limite: 100, ...(cursor ? { cursor } : {}) });
    if (!r.ok) return r;
    for (const fila of r.valor.filas) {
      if (vistos.has(fila.caso.id)) return { ok:false, codigo:"conflict", mensaje:"La carpeta cambió. Solicita una nueva descarga." };
      vistos.add(fila.caso.id);
      const venta = ventaDeCaso(fila, filtros);
      if (venta) ventas.push(venta); else sinAcuerdo++;
    }
    if (!r.valor.cursor) return { filtros, ventas, sinAcuerdo, truncada: false };
    if (cursores.has(r.valor.cursor)) return { ok:false, codigo:"unavailable", mensaje:"No se pudo recorrer la carpeta completa." };
    cursor = r.valor.cursor;
    cursores.add(cursor);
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
