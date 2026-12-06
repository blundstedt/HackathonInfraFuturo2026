import fotoLiquidacion from "@/lib/ia/fixtures/liquidacion-cebolla.png";
import type { EstadoCaso } from "@/lib/tipos";
import { cargosDemo, conciliacionesDemo, detallesDemo, medioCebolla, metricasDemo } from "./respuestas-demo";

export type EstadoSeguimiento = "con-alerta" | "pago-pendiente" | "negociando" | "cerrado";

function prepararExpediente({ agricultor, eventos }: (typeof detallesDemo)[number]) {
  const acuerdos = eventos.filter((evento) => evento.tipo === "trato");
  const liquidaciones = eventos.filter((evento) => evento.tipo === "liquidacion");
  const reclamos = eventos.filter((evento) => evento.tipo === "reclamo");

  const tratos = acuerdos.map(({ datos: acuerdo }) => {
    const pagos = liquidaciones.filter(({ datos }) => datos.casoId === acuerdo.casoId);
    const cargos = cargosDemo.filter((cargo) => pagos.some(({ id }) => id === cargo.liquidacion_id));
    const reclamosTrato = reclamos
      .filter(({ datos }) => pagos.some(({ id }) => id === datos.liquidacion_id))
      .map(({ datos }) => ({
        fecha: datos.created_at,
        estado: datos.recuperado >= datos.monto ? "resuelto" as const : "preparado" as const,
        texto: datos.texto,
      }));
    const alertas = cargos.map(({ observacion_id, liquidacion_id, created_at, dato }) => ({
      id: observacion_id,
      agricultorId: agricultor.id,
      comprador: acuerdo.oferta.comprador.nombre,
      concepto: dato.concepto,
      monto: dato.diferencia,
      fecha: created_at,
      corregida: reclamos.some(({ datos }) => datos.liquidacion_id === liquidacion_id
        && datos.concepto === dato.concepto && datos.recuperado >= datos.monto),
    }));
    const pagosConfirmados = pagos.some(({ datos }) => datos.confirmadaPorAgricultor);
    const estado: EstadoCaso = !pagosConfirmados ? "acordado"
      : alertas.some(({ corregida }) => !corregida) ? "revisado" : "cerrado";

    return {
      acuerdo, estado, alertas, reclamos: reclamosTrato,
      liquidaciones: pagos.map(({ id, created_at, datos }) => ({
        liquidacion: { ...datos, id, fecha: datos.fecha ?? created_at },
        auditoria: conciliacionesDemo[id],
        observaciones: cargos.filter(({ liquidacion_id }) => liquidacion_id === id).map(({ dato }) => dato),
      })),
    };
  });

  const alertas = tratos.flatMap((trato) => trato.alertas);
  const estado: EstadoSeguimiento = alertas.some(({ corregida }) => !corregida) ? "con-alerta"
    : tratos.some((trato) => trato.estado === "acordado") ? "pago-pendiente"
    : tratos.length === 0 ? "negociando" : "cerrado";
  const mensajes = eventos.filter((evento) => evento.tipo === "mensaje").map(({ id, created_at, datos }) => ({
    id,
    fecha: created_at,
    autor: datos.direccion === "entrante" ? "agricultor" as const : "acordao" as const,
    tipo: datos.tipo === "imagen" ? "foto" as const : datos.tipo,
    texto: datos.contenido,
    fotoUrl: datos.media_path === medioCebolla ? fotoLiquidacion.src : undefined,
  }));

  return {
    agricultor: {
      id: agricultor.id,
      nombre: agricultor.nombre,
      comuna: agricultor.comuna,
      producto: acuerdos.at(-1)?.datos.oferta.producto ?? "Sin trato",
      actividad: eventos.at(-1)?.created_at ?? agricultor.consentimiento_at,
      estado,
    },
    mensajes, tratos, alertas,
  };
}

const expedientes = detallesDemo.map(prepararExpediente);
export type ExpedientePanel = (typeof expedientes)[number];
export type AgricultorPanel = ExpedientePanel["agricultor"];

export const agricultores = expedientes.map(({ agricultor }) => agricultor);
export const alertas = expedientes.flatMap((expediente) => expediente.alertas)
  .sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha));
const tratos = expedientes.flatMap((expediente) => expediente.tratos);

export const resumen = {
  recuperado: metricasDemo.total_recuperado,
  cobrosDetectados: metricasDemo.cobros_detectados,
  tratosActivos: tratos.filter(({ estado }) => estado !== "cerrado").length,
  pagosPendientes: tratos.filter(({ estado }) => estado === "acordado").length,
  seguimiento: agricultores.filter(({ estado }) => estado === "con-alerta" || estado === "pago-pendiente"),
};

const compradoresRegistrados = new Set(tratos.map(({ acuerdo }) => acuerdo.oferta.comprador.nombre));
export const compradores = [...compradoresRegistrados].map((nombre) => {
  const hallazgos = alertas.filter((alerta) => alerta.comprador === nombre);
  return {
    nombre,
    cobrosDetectados: hallazgos.length,
    cobrosCorregidos: hallazgos.filter(({ corregida }) => corregida).length,
    alertas: hallazgos,
  };
});

export function obtenerExpediente(id: string) {
  return expedientes.find(({ agricultor }) => agricultor.id === id);
}
