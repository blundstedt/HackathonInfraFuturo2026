import { randomUUID } from "node:crypto";
import type { Actor, Cambio, Caso, Comando, Consulta, MotorComercial, Resultado, ServicioComercial } from "../../comercial/contrato.ts";
import { aplicarCambio, validarComando } from "./cambios.ts";
import { crearRepositorioComercial, type RepositorioComercial } from "./repositorio.ts";

const fallo = (codigo: Extract<Resultado, { ok: false }>["codigo"], mensaje: string): Resultado => ({ ok: false, codigo, mensaje });
const noDisponible = () => fallo("unavailable", "El servicio comercial no está disponible.");
const noEncontrado = () => fallo("not_found", "El caso no está disponible.");
const sensible = (c: Cambio) => !["editar_borrador", "guardar_oferta"].includes(c.tipo);

function resumenCambio(c: Cambio, caso: Caso) {
  switch (c.tipo) {
    case "guardar_acuerdo": {
      const { oferta, cantidadKg, version } = c.acuerdo;
      const precio = oferta.precio ? "$" + oferta.precio.valor.toLocaleString("es-CL") + " por " + (oferta.unidad ?? "unidad por confirmar") : "precio pendiente";
      const kilos = cantidadKg ?? caso.cantidadKg;
      return "Guardar acuerdo versión " + version + " con " + oferta.comprador.slice(0, 100) + ". " + (kilos ? kilos.valor.toLocaleString("es-CL") + " kg" : "Cantidad pendiente") + ", " + precio + ".";
    }
    case "guardar_pago": return "Registrar pago de $" + c.pago.monto.toLocaleString("es-CL") + " del " + c.pago.fecha + " como " + c.pago.estado;
    case "guardar_entrega": return "Registrar entrega del " + c.entrega.fecha + (c.entrega.kg !== undefined ? " por " + c.entrega.kg + " kg" : "");
    case "guardar_liquidacion": return "Guardar liquidación " + c.liquidacion.id + (c.liquidacion.totalLiquidado !== undefined ? " por $" + c.liquidacion.totalLiquidado.toLocaleString("es-CL") : "");
    case "aclarar_cargo": {
      const linea = caso.liquidaciones.find(l => l.id === c.liquidacionId)?.lineas.find(l => l.id === c.lineaId);
      return "Marcar " + (linea?.concepto ?? c.lineaId).slice(0, 120) + (linea ? " de $" + Math.abs(linea.monto).toLocaleString("es-CL") : "") + " como " + c.respuesta.replaceAll("_", " ");
    }
    case "resolver_diferencia": return "Cambiar " + (caso.diferencias.find(d => d.id === c.diferenciaId)?.concepto ?? c.diferenciaId).slice(0, 120) + " a " + c.estado.replaceAll("_", " ");
    case "adjuntar_evidencia": return "Adjuntar evidencia " + c.evidencia.tipo + " al caso";
    case "recordatorio": return c.activo ? "Autorizar recordatorio de pago para el " + c.fecha : "Desactivar recordatorio de pago";
    case "archivar": return "Archivar este caso y conservar su historial";
    case "guardar_oferta": return "Guardar oferta de " + c.oferta.comprador;
    case "editar_borrador": return "Actualizar el borrador";
  }
}

async function consultar(repo: RepositorioComercial, actor: Actor, q: Consulta, motor?: MotorComercial): Promise<Resultado> {
  if (q.tipo === "detalle" || q.tipo === "documentos") {
    const caso = q.casoId && await repo.leer(actor, q.casoId);
    if (!caso) return noEncontrado();
    return { ok: true, caso, ...(q.tipo === "documentos" ? { datos: { evidencias: caso.evidencias } } : {}) };
  }
  const pagina = await repo.listar(actor, q);
  if (q.tipo !== "pendientes" && q.tipo !== "resumen") return { ok: true, ...pagina };
  if (!motor) return noDisponible();
  const totales = { vendidoConocido: 0, pagosInformados: 0, pagosDocumentados: 0, saldoConocido: 0, casosConSaldoIncierto: 0 };
  const casos: Caso[] = [];
  for (const caso of pagina.casos) {
    const saldo = motor.ejecutar(caso, { tipo: "saldo" });
    const d = saldo.datos;
    const incierto = saldo.estado !== "completo" || !Number.isSafeInteger(d.saldoDocumentado);
    if (q.tipo === "pendientes" && !incierto && Number(d.deudaDocumentada ?? d.saldoDocumentado) <= 0 && !caso.diferencias.some(x => x.estado === "pendiente")) continue;
    casos.push(caso);
    if (incierto) totales.casosConSaldoIncierto++;
    const fuentes = { vendidoConocido: "obligacionConocida", pagosInformados: "pagosInformados", pagosDocumentados: "pagosDocumentados", saldoConocido: "saldoDocumentado" } as const;
    for (const clave of Object.keys(fuentes) as (keyof typeof fuentes)[]) {
      const monto = d[fuentes[clave]];
      if (typeof monto === "number" && Number.isSafeInteger(monto)) totales[clave] += monto;
      if (!Number.isSafeInteger(totales[clave])) return fallo("invalid", "El subtotal supera el rango admitido.");
    }
  }
  return { ok: true, ...pagina, casos, datos: { ...totales, alcance: "página", parcial: Boolean(q.cursor || pagina.cursor || totales.casosConSaldoIncierto) } };
}

export function crearServicioComercial(motor?: MotorComercial, repo: RepositorioComercial = crearRepositorioComercial()): ServicioComercial {
  return {
    async ejecutar(actor: Actor, cmd: Comando): Promise<Resultado> {
      try {
        if (!actor || !["whatsapp", "panel", "simulador"].includes(actor.canal) || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(actor.sujeto)) return fallo("no_auth", "Se necesita una sesión válida.");
        if (!validarComando(cmd)) return fallo("invalid", "Revisa los campos del comando.");
        if (!await repo.habilitado(actor)) return noDisponible();
        if (cmd.tipo === "consultar") return await consultar(repo, actor, cmd.consulta, motor);
        if (cmd.tipo === "analizar") {
          const caso = await repo.leer(actor, cmd.casoId);
          if (!caso) return noEncontrado();
          return motor ? { ok: true, motor: motor.ejecutar(caso, cmd.analisis) } : noDisponible();
        }
        if ("idempotencia" in cmd) {
          const repetido = await repo.repetir(actor, cmd.idempotencia, cmd);
          if (repetido) return repetido;
        }
        const ahora = new Date().toISOString();
        if (cmd.tipo === "crear") {
          if (cmd.cantidadKg?.evidenciaId) return fallo("invalid", "Adjunta primero la evidencia al caso.");
          const caso: Caso = { id: randomUUID(), revision: 1, creadoEn: ahora, actualizadoEn: ahora, estado: "borrador",
            ofertas: [], acuerdos: [], entregas: [], liquidaciones: [], pagos: [], diferencias: [], evidencias: [],
            ...(cmd.producto ? { producto: cmd.producto } : {}), ...(cmd.cantidadKg ? { cantidadKg: cmd.cantidadKg } : {}) };
          return await repo.guardar(actor, { caso, revision: 0, idempotencia: cmd.idempotencia, solicitud: cmd });
        }
        const propuesta = cmd.tipo === "confirmar" ? await repo.leerConfirmacion(actor, cmd.token) : cmd;
        if (!propuesta) {
          if ("idempotencia" in cmd) {
            const anterior = await repo.repetir(actor, cmd.idempotencia, cmd);
            if (anterior) return anterior;
          }
          return fallo("conflict", "La confirmación expiró o ya fue utilizada.");
        }
        const caso = await repo.leer(actor, propuesta.casoId);
        if (!caso) return noEncontrado();
        if (caso.revision !== propuesta.revision) {
          if ("idempotencia" in cmd) {
            const anterior = await repo.repetir(actor, cmd.idempotencia, cmd);
            if (anterior) return anterior;
          }
          return fallo("conflict", "El caso cambió. Actualiza antes de confirmar.");
        }
        const cambio = propuesta.cambio;
        const token = cmd.tipo === "confirmar" ? cmd.token : cmd.tipo === "cambiar" ? cmd.confirmacion?.token : undefined;
        if (cmd.tipo === "cambiar" && sensible(cambio) && !token) return fallo("needs_confirmation", "Prepara y confirma este cambio.");
        const resultado = aplicarCambio(caso, cambio, motor);
        if (!resultado.ok || !resultado.caso) return resultado;
        if (cmd.tipo === "preparar_confirmacion") return await repo.preparar(actor, { casoId: caso.id, revision: caso.revision, cambio, resumen: resumenCambio(cambio, caso) });
        const actualizado = { ...resultado.caso, revision: caso.revision + 1, actualizadoEn: ahora };
        return await repo.guardar(actor, { caso: actualizado, revision: caso.revision, idempotencia: cmd.idempotencia, solicitud: cmd, cambio, token });
      } catch {
        return noDisponible();
      }
    },
  };
}
