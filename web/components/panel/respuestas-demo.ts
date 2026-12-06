import { conciliarLiquidacion } from "@/lib/motor";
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
const marta = agricultor(2, "Marta Fuentes", "Pichidegua");
const rosa = agricultor(3, "Rosa Morales", "Peumo");
const oscar = agricultor(4, "Óscar Muñoz", "Las Cabras");
const elena = agricultor(5, "Elena Soto", "Rengo");
const valleSur = "Comercializadora Valle Sur";
const tierraFertil = "Cooperativa Tierra Fértil";
const elMolino = "Central Agrícola El Molino";
const fechaCebolla = "2026-12-05T12:08:00-03:00";
const fechaTomate = "2026-12-02T11:00:00-03:00";
const fechaZapallo = "2026-12-01T15:00:00-03:00";
const auditoriaCebolla = "2026-12-05T12:12:00-03:00";



export const metricasDemo = { tratos_registrados: 4, cobros_detectados: 3, total_recuperado: 78000 };

export const cargosDemo = [
  registrarCargo(1, uuid(7, 1), auditoriaCebolla, "Embalaje", 86400, "El embalaje no figura entre los cargos acordados."),
  registrarCargo(3, uuid(7, 3), fechaTomate, "Selección", 46000, "El cobro por selección no estaba acordado."),
  registrarCargo(4, uuid(7, 4), fechaZapallo, "Comisión", 32000, "La comisión no estaba acordada."),
];

export const detallesDemo = [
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
        casoId: uuid(7, 1), fecha: "2026-12-02T09:25:00-03:00", version: 1, volumenKg: 9000,
        oferta: {
          comprador: { nombre: valleSur }, producto: "cebolla", modalidad: "por_kilo",
          precioUnitario: 340, fleteCargoAgricultor: 180000, retiraEnPredio: false,
          pagaSoloAceptado: true, cargosDeclarados: [],
        },
      }),
      mensaje(luis.id, 5, fechaCebolla, "entrante", "imagen", "Liquidación de la venta de cebolla", fotoCebolla),
      mensaje(luis.id, 6, "2026-12-05T12:11:00-03:00", "entrante", "audio",
        "Sí, esos son los kilos y el pago. Nunca acordamos ese descuento por embalaje."),
      guardarLiquidacion(luis.id, 1, auditoriaCebolla, {
        casoId: uuid(7, 1), fecha: fechaCebolla, kgRecibidos: 9000, kgRechazados: 360,
        lineas: [
          { concepto: "Cebolla aceptada", cantidad: 8640, unidad: "kg", precioUnitario: 340, monto: 2937600 },
          { concepto: "Embalaje", cantidad: 8640, unidad: "kg", precioUnitario: -10, monto: -86400 },
        ],
        totalPagado: 2851200, confirmadaPorAgricultor: true,
      }),
      guardarReclamo(luis.id, 1, auditoriaCebolla, "Embalaje", 86400, 0,
        "Hola, equipo de Comercializadora Valle Sur. En la liquidación de mi venta de cebolla vi un descuento de $86.400 por embalaje que no acordamos. El abono por los kilos aceptados era de $2.937.600 y recibí $2.851.200. Les pido revisar la liquidación y pagar la diferencia de $86.400. Gracias, Luis Rojas."),
      mensaje(luis.id, 7, "2026-12-05T12:13:00-03:00", "saliente", "texto",
        "Detecté $86.400 de embalaje que no estaban en el trato. Te dejé preparado el texto del reclamo."),
    ],
  },
  {
    agricultor: marta,
    eventos: [
      mensaje(marta.id, 8, "2026-12-03T10:30:00-03:00", "entrante", "audio",
        "Cerré cuatro mil kilos de papa a doscientos ochenta el kilo. Me pagan a siete días y retiran en el predio."),
      guardarTrato(marta.id, 2, {
        casoId: uuid(7, 2), fecha: "2026-12-03T10:31:00-03:00", version: 1, volumenKg: 4000,
        oferta: {
          comprador: { nombre: tierraFertil }, producto: "papa", modalidad: "por_kilo",
          precioUnitario: 280, retiraEnPredio: true, fleteCargoAgricultor: 0,
          pagaSoloAceptado: false, cargosDeclarados: [], plazoPagoDias: 7,
        },
      }),
      mensaje(marta.id, 9, "2026-12-04T16:00:00-03:00", "entrante", "texto", "Ya retiraron la papa. Quedé esperando el comprobante del pago."),
    ],
  },
  {
    agricultor: rosa,
    eventos: [
      guardarTrato(rosa.id, 3, {
        casoId: uuid(7, 3), fecha: "2026-11-27T10:00:00-03:00", version: 1, volumenKg: 2300,
        oferta: {
          comprador: { nombre: valleSur }, producto: "tomate", modalidad: "por_kilo",
          precioUnitario: 420, retiraEnPredio: true, fleteCargoAgricultor: 0,
          pagaSoloAceptado: false, cargosDeclarados: [],
        },
      }),
      mensaje(rosa.id, 10, "2026-12-02T10:35:00-03:00", "entrante", "texto", "En la liquidación del tomate me descontaron por selección. No estaba en el trato."),
      guardarLiquidacion(rosa.id, 3, fechaTomate, {
        casoId: uuid(7, 3), fecha: fechaTomate, kgRecibidos: 2300, kgRechazados: 0,
        lineas: [{ concepto: "Tomate", monto: 966000 }, { concepto: "Selección", monto: -46000 }],
        totalPagado: 920000, confirmadaPorAgricultor: true,
      }),
      guardarReclamo(rosa.id, 3, fechaTomate, "Selección", 46000, 46000,
        "Hola. Les pido revisar el cobro de $46.000 por selección en mi liquidación de tomate. El cobro no aparece en el trato. Gracias, Rosa Morales."),
      mensaje(rosa.id, 11, "2026-12-03T11:30:00-03:00", "entrante", "texto", "Valle Sur me devolvió los $46.000."),
    ],
  },
  {
    agricultor: oscar,
    eventos: [
      guardarTrato(oscar.id, 4, {
        casoId: uuid(7, 4), fecha: "2026-11-26T09:00:00-03:00", version: 1, volumenKg: 2000,
        oferta: {
          comprador: { nombre: elMolino }, producto: "zapallo", modalidad: "por_kilo",
          precioUnitario: 320, retiraEnPredio: true, fleteCargoAgricultor: 0,
          pagaSoloAceptado: false, cargosDeclarados: [],
        },
      }),
      mensaje(oscar.id, 12, "2026-12-01T14:58:00-03:00", "entrante", "texto", "En el pago del zapallo aparece una comisión que no acordamos."),
      guardarLiquidacion(oscar.id, 4, fechaZapallo, {
        casoId: uuid(7, 4), fecha: fechaZapallo, kgRecibidos: 2000, kgRechazados: 0,
        lineas: [{ concepto: "Zapallo", monto: 640000 }, { concepto: "Comisión", monto: -32000 }],
        totalPagado: 608000, confirmadaPorAgricultor: true,
      }),
      guardarReclamo(oscar.id, 4, fechaZapallo, "Comisión", 32000, 32000,
        "Hola. Les pido revisar la comisión de $32.000 aplicada en la liquidación de zapallo. No la incluimos en el trato. Gracias, Óscar Muñoz."),
      mensaje(oscar.id, 13, "2026-12-02T15:20:00-03:00", "entrante", "texto", "Ya me pagaron los $32.000 que faltaban."),
    ],
  },
  {
    agricultor: elena,
    eventos: [
      mensaje(elena.id, 14, "2026-12-01T09:13:00-03:00", "entrante", "audio",
        "Me ofrecieron comprar el trigo. Voy a preguntar qué descuentos aplican por humedad."),
    ],
  },
];

export function respuestaDemo(recurso: string, offset: number, limit: number) {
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
    case "metricas": return metricasDemo;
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
