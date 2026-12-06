import type { Caso } from "../comercial/contrato";
import { auditar } from "./auditoria.ts";
import { datoValido, kgPorUnidad } from "./calculo-oferta.ts";

const nombreNormalizado = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("es-CL");
type Precio = { producto: string; iva: string; minimoKg: number; maximoKg: number; muestras: number };
export type HistorialComprador = {
  comprador: string; operaciones: number; productos: string[]; precios: Precio[];
  kilosPactados: number; muestrasKilos: number; plazosDias: number[];
  pagosEvaluables: number; pagosEnFecha: number; rechazos: number[];
  diferenciasAbiertas: number; diferenciasResueltas: number;
};

export function historialCompradores(casos: readonly Caso[], comprador?: string): HistorialComprador[] {
  const grupos = new Map<string, HistorialComprador>();
  const vistos = new Set<string>();
  for (const caso of casos) {
    if (vistos.has(caso.id) || caso.estado === "borrador" || !caso.acuerdos.length) continue;
    vistos.add(caso.id);
    const acuerdo = caso.acuerdos.reduce((a, b) => a.version > b.version ? a : b);
    const o = acuerdo.oferta;
    const clave = nombreNormalizado(o.comprador);
    if (!clave || (comprador && clave !== nombreNormalizado(comprador))) continue;
    const ficha: HistorialComprador = grupos.get(clave) ?? {
      comprador: o.comprador.trim(), operaciones: 0, productos: [], precios: [], kilosPactados: 0, muestrasKilos: 0,
      plazosDias: [], pagosEvaluables: 0, pagosEnFecha: 0, rechazos: [], diferenciasAbiertas: 0, diferenciasResueltas: 0,
    } satisfies HistorialComprador;
    grupos.set(clave, ficha);
    ficha.operaciones++;
    const producto = (o.producto || caso.producto)?.trim();
    if (producto && !ficha.productos.some(p => nombreNormalizado(p) === nombreNormalizado(producto))) ficha.productos.push(producto);
    const precio = datoValido(o.precio);
    const unidad = kgPorUnidad(o);
    if (producto && precio && unidad && (o.iva === "incluido" || o.iva === "excluido") && Number.isFinite(precio / unidad)) {
      const valor = precio / unidad;
      const previo = ficha.precios.find(p => nombreNormalizado(p.producto) === nombreNormalizado(producto) && p.iva === o.iva);
      if (previo) {
        previo.muestras++;
        previo.minimoKg = Math.min(previo.minimoKg, valor);
        previo.maximoKg = Math.max(previo.maximoKg, valor);
      } else ficha.precios.push({ producto, iva: o.iva, minimoKg: valor, maximoKg: valor, muestras: 1 });
    }
    const kg = datoValido(acuerdo.cantidadKg);
    if (kg && kg > 0 && Number.isSafeInteger(Math.round(ficha.kilosPactados + kg))) {
      ficha.kilosPactados += kg;
      ficha.muestrasKilos++;
    }
    if (typeof o.plazoDias === "number" && Number.isSafeInteger(o.plazoDias) && o.plazoDias >= 0 && !ficha.plazosDias.includes(o.plazoDias)) ficha.plazosDias.push(o.plazoDias);
    // Si cambió de comprador entre versiones, los hallazgos sin referencia al comprador son ambiguos.
    const unicoComprador = caso.acuerdos.every(a => nombreNormalizado(a.oferta.comprador) === clave);
    if (unicoComprador) for (const d of caso.diferencias) {
      if (d.estado === "resuelta" || d.estado === "aclarada") ficha.diferenciasResueltas++;
      else ficha.diferenciasAbiertas++;
    }
    for (const liq of caso.liquidaciones.filter(l => l.confirmada)) {
      const pactado = caso.acuerdos.find(a => a.version === liq.acuerdoVersion);
      if (!pactado || nombreNormalizado(pactado.oferta.comprador) !== clave ||
          (liq.comprador && nombreNormalizado(liq.comprador) !== clave)) continue;
      if (liq.kgRecibidos && liq.kgRechazados != null && liq.kgRechazados >= 0 && liq.kgRechazados <= liq.kgRecibidos) {
        ficha.rechazos.push(liq.kgRechazados / liq.kgRecibidos);
      }
      const vencimiento = pactado.oferta.fechaPago;
      if (!vencimiento || !liq.totalLiquidado || liq.totalLiquidado <= 0) continue;
      const saldo = auditar(caso, { tipo: "saldo", liquidacionId: liq.id });
      if (saldo.datos.deudaDocumentada !== 0) continue;
      const pagosEnFecha = new Map(caso.pagos.filter(p => p.liquidacionId === liq.id && !p.diferenciaId && p.fecha <= vencimiento &&
        p.estado !== "informado" && p.evidenciaIds.some(id => caso.evidencias.some(e => e.id === id))).map(p => [p.id, p.monto]));
      ficha.pagosEvaluables++;
      if ([...pagosEnFecha.values()].reduce((total, pago) => total + BigInt(pago), BigInt(0)) >= BigInt(liq.totalLiquidado)) ficha.pagosEnFecha++;
    }
  }
  return [...grupos.values()].sort((a, b) => a.comprador.localeCompare(b.comprador, "es-CL"));
}
