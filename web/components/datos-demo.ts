import type { Acuerdo, Liquidacion } from "@/lib/tipos";

interface DatosDemo {
  nombre: string;
  productor: string;
  compradorDocumento: string;
  folio: string;
  ofertas: string;
  acuerdo: Acuerdo;
  liquidacion: Liquidacion;
}

const cebolla: DatosDemo = {
  nombre: "Cebolla",
  productor: "Luis Sepúlveda",
  compradorDocumento: "COMERCIALIZADORA VALLE SUR LTDA.",
  folio: "004512",
  ofertas:
    "Tengo 9.000 kilos de cebolla. Don Pato me ofrece 5.400 la malla de 18 kilos y la retira en el campo. Valle Sur me paga 340 el kilo puesto en su bodega, pero el flete de 180 mil lo pago yo y solo me pagan los kilos que aceptan.",
  acuerdo: {
    casoId: "demo-cebolla", volumenKg: 9000, fecha: "2026-12-05T15:00:00-03:00", version: 1,
    oferta: {
      id: "B", producto: "cebolla", comprador: { nombre: "Comercializadora Valle Sur" },
      modalidad: "por_kilo", precioUnitario: 340, retiraEnPredio: false,
      fleteCargoAgricultor: 180000, pagaSoloAceptado: true, cargosDeclarados: [],
    },
  },
  liquidacion: {
    casoId: "demo-cebolla", kgRecibidos: 9000, kgRechazados: 360,
    lineas: [
      { concepto: "Cebolla aceptada", cantidad: 8640, unidad: "kg", precioUnitario: 340, monto: 2937600 },
      { concepto: "Embalaje", cantidad: 8640, unidad: "kg", precioUnitario: -10, monto: -86400 },
    ],
    totalPagado: 2851200, confirmadaPorAgricultor: true,
  },
};

// Variante sintética basada en el trigo del ensayo del comprobante privado.
const trigo: DatosDemo = {
  nombre: "Trigo",
  productor: "Luis Sepúlveda",
  compradorDocumento: "COOPERATIVA TRIGAL DE PRUEBA",
  folio: "004513",
  ofertas:
    "Tengo 1.250 kilos de trigo. Molino El Alba me paga 370 pesos por cada kilo entregado y retira en el campo sin cobros. La Cooperativa Trigal de Prueba retira en el campo, me paga 400 pesos por kilo aceptado y me cobra 1.000 pesos por el pesaje.",
  acuerdo: {
    casoId: "demo-trigo", volumenKg: 1250, fecha: "2026-12-05T12:00:00Z", version: 1,
    oferta: {
      id: "B", producto: "trigo", comprador: { nombre: "Cooperativa Trigal de Prueba" },
      modalidad: "por_kilo", precioUnitario: 400, retiraEnPredio: true, fleteCargoAgricultor: 0,
      pagaSoloAceptado: true, cargosDeclarados: [{ concepto: "Pesaje", montoFijo: 1000 }],
    },
  },
  liquidacion: {
    casoId: "demo-trigo", kgRecibidos: 1250, kgRechazados: 50,
    lineas: [
      { concepto: "Trigo aceptado", cantidad: 1200, unidad: "kg", precioUnitario: 400, monto: 480000 },
      { concepto: "Pesaje", monto: -1000 },
      { concepto: "Secado", monto: -6000 },
      { concepto: "Descarga", monto: -2500 },
    ],
    totalPagado: 470500, confirmadaPorAgricultor: true,
  },
};

export const productosDemo = ["cebolla", "trigo"] as const;
export type ProductoDemo = typeof productosDemo[number];
export const productoDemoInicial: ProductoDemo = "cebolla";

export function datosDemo(producto: ProductoDemo): DatosDemo;
export function datosDemo(producto: string): DatosDemo | undefined;
export function datosDemo(producto: string): DatosDemo | undefined {
  switch (producto) {
    case "cebolla": return cebolla;
    case "trigo": return trigo;
    default: return undefined;
  }
}
