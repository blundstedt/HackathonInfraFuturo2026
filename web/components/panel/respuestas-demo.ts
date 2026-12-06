import { conciliarLiquidacion } from "@/lib/motor";
import { datosDemo, productoDemoInicial, type ProductoDemo } from "@/components/datos-demo";
import type { Acuerdo, Liquidacion, Observacion } from "@/lib/tipos";

// Datos sintéticos exclusivos del modo demo del panel.
const uuid = (grupo: number, id: number) =>
  `a000000${grupo}-0000-4000-8000-${String(id).padStart(12, "0")}`;
const fotoCebolla = "demo/liquidacion-cebolla.png";

function agricultor(indice: number, nombre: string, comuna: string) {
  return {
    id: uuid(1, indice), nombre, comuna, telefono: null,
    consentimiento_at: "2026-11-20T12:00:00-03:00",
  };
}

function evento<Tipo extends string, Datos>(agricultorId: string, id: string, fecha: string, tipo: Tipo, datos: Datos) {
  return { id, agricultor_id: agricultorId, created_at: fecha, tipo, datos };
}

function mensaje(
  agricultorId: string, indice: number, fecha: string, direccion: "entrante" | "saliente",
  tipo: "texto" | "audio" | "imagen", contenido: string, media_path: string | null = null,
) {
  return evento(agricultorId, uuid(2, indice), fecha, "mensaje", { direccion, tipo, contenido, media_path, detalle: null });
}

function guardarTrato(agricultorId: string, indice: number, datos: Acuerdo) {
  return evento(agricultorId, uuid(3, indice), datos.fecha, "trato", datos);
}

function guardarLiquidacion(agricultorId: string, indice: number, fecha: string, datos: Liquidacion) {
  return evento(agricultorId, uuid(4, indice), fecha, "liquidacion", datos);
}

function guardarReclamo(
  agricultorId: string, indice: number, created_at: string, concepto: string, monto: number, recuperado: number, texto: string,
) {
  const id = uuid(5, indice);
  return evento(agricultorId, id, created_at, "reclamo", {
    id, liquidacion_id: uuid(4, indice), concepto, monto, texto, recuperado, created_at,
  });
}

function registrarCargo(indice: number, caso_id: string, created_at: string, concepto: string, monto: number, mensaje: string) {
  const dato: Observacion = {
    tipo: "cargo_no_acordado", concepto, esperado: 0, encontrado: monto,
    diferencia: monto, lineaFuente: 1, mensaje,
  };
  return { observacion_id: uuid(6, indice), liquidacion_id: uuid(4, indice), caso_id, created_at, dato };
}

const luis = agricultor(1, "Luis Rojas", "San Vicente");
const cebolla = datosDemo("cebolla");
const trigo = datosDemo("trigo");
export const agricultorDemo = luis.id;
export const casoDemo = uuid(7, 1);
const fechaCebolla = "2026-12-05T12:08:00-03:00";
const auditoriaCebolla = "2026-12-05T12:12:00-03:00";

const cargosCebolla = [
  registrarCargo(1, casoDemo, auditoriaCebolla, "Embalaje", 86400, "El embalaje no figura entre los cargos acordados."),
];

const detallesCebolla = [
  {
    agricultor: luis,
    eventos: [
      mensaje(luis.id, 1, "2026-12-02T09:12:00-03:00", "entrante", "audio",
        "Tengo nueve mil kilos de cebolla. Don Pato me ofrece cinco mil cuatrocientos por malla de dieciocho kilos y retira acá."),
      mensaje(luis.id, 2, "2026-12-02T09:16:00-03:00", "entrante", "audio",
        "Valle Sur paga trescientos cuarenta el kilo aceptado. Yo llevo la cebolla a la bodega y el flete sale ciento ochenta mil."),
      mensaje(luis.id, 3, "2026-12-02T09:17:00-03:00", "saliente", "texto",
        "Valle Sur te conviene si te rechazan menos del 5,88 % de la carga."),
      mensaje(luis.id, 4, "2026-12-02T09:24:00-03:00", "entrante", "texto", "Sí, anota el trato con Valle Sur."),
      guardarTrato(luis.id, 1, {
        ...cebolla.acuerdo,
        casoId: casoDemo, fecha: "2026-12-02T09:25:00-03:00",
      }),
      mensaje(luis.id, 5, fechaCebolla, "entrante", "imagen", "Liquidación de la venta de cebolla", fotoCebolla),
      mensaje(luis.id, 6, "2026-12-05T12:11:00-03:00", "entrante", "audio",
        "Sí, esos son los kilos y el pago. Nunca acordamos ese descuento por embalaje."),
      guardarLiquidacion(luis.id, 1, auditoriaCebolla, {
        ...cebolla.liquidacion,
        casoId: casoDemo, fecha: fechaCebolla,
      }),
      guardarReclamo(luis.id, 1, auditoriaCebolla, "Embalaje", 86400, 0,
        "Hola, equipo de Comercializadora Valle Sur. En la liquidación de mi venta de cebolla vi un descuento de $86.400 por embalaje que no acordamos. El abono por los kilos aceptados era de $2.937.600 y recibí $2.851.200. Les pido revisar la liquidación y pagar la diferencia de $86.400. Gracias, Luis Rojas."),
      mensaje(luis.id, 7, "2026-12-05T12:13:00-03:00", "saliente", "texto",
        "Detecté $86.400 de embalaje que no estaban en el trato. Te dejé preparado el texto del reclamo."),
    ],
  },
];

const casoTrigo = uuid(7, 2);
const tratoTrigo = { ...trigo.acuerdo, casoId: casoTrigo };
const fechaTrigo = "2026-12-06T10:00:00-03:00";
const liquidacionTrigo = { ...trigo.liquidacion, casoId: casoTrigo, fecha: fechaTrigo };
const detallesTrigo = [{
  agricultor: luis,
  eventos: [
    mensaje(luis.id, 8, "2026-12-05T11:55:00Z", "entrante", "texto", trigo.ofertas),
    guardarTrato(luis.id, 2, tratoTrigo),
    mensaje(luis.id, 9, fechaTrigo, "entrante", "imagen", "Liquidación de la venta de trigo"),
    guardarLiquidacion(luis.id, 2, fechaTrigo, liquidacionTrigo),
  ],
}];
const cargosTrigo = conciliarLiquidacion(tratoTrigo, liquidacionTrigo, [], { cargosConfirmados: true }).observaciones
  .filter(dato => dato.tipo === "cargo_no_acordado")
  .map((dato, indice) => ({
    observacion_id: uuid(6, indice + 2),
    liquidacion_id: uuid(4, 2),
    caso_id: casoTrigo,
    created_at: fechaTrigo,
    dato,
  }));

export function respuestaDemo(recurso: string, offset: number, limit: number, producto: ProductoDemo = productoDemoInicial) {
  if (!datosDemo(producto)) return null;
  const detallesDemo = producto === "trigo" ? detallesTrigo : detallesCebolla;
  const cargosDemo = producto === "trigo" ? cargosTrigo : cargosCebolla;
  const fin = offset + limit;
  const eventos = detallesDemo.flatMap(detalle => detalle.eventos);
  if (recurso.startsWith("expedientes/")) {
    const caso = recurso.split("/")[1];
    const acuerdo = eventos.find(e => e.tipo === "trato" && e.datos.casoId === caso);
    if (acuerdo?.tipo !== "trato") return null;
    const pago = eventos.find(e => e.tipo === "liquidacion" && e.datos.casoId === caso);
    const liquidacion = pago?.tipo === "liquidacion" ? pago.datos : null;
    const reclamo = eventos.find(e => e.tipo === "reclamo" && e.datos.liquidacion_id === pago?.id);
    return {
      caso_id: caso, acuerdo: acuerdo.datos, liquidacion,
      conciliacion: liquidacion ? conciliarLiquidacion(acuerdo.datos, liquidacion, [], { cargosConfirmados: true }) : null,
      reclamo: reclamo?.tipo === "reclamo" ? reclamo.datos : null,
    };
  }
  switch (recurso) {
    case "agricultores": return detallesDemo.map(d => d.agricultor).slice(offset, fin);
    case "cargos": return cargosDemo.slice(offset, fin);
    case "reclamos": return eventos.filter(e => e.tipo === "reclamo").map(e => e.datos).slice(offset, fin);
    case "tratos": return eventos.filter(e => e.tipo === "trato").map(e => ({
      id: e.id, caso_id: e.datos.casoId, datos: e.datos, volumen_kg: e.datos.volumenKg, created_at: e.created_at,
    })).slice(offset, fin);
    default: {
      const detalle = detallesDemo.find(d => recurso === `agricultores/${d.agricultor.id}`);
      return detalle && { agricultor: detalle.agricultor, eventos: detalle.eventos.slice(offset, fin) };
    }
  }
}
