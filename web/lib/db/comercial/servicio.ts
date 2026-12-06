import { randomUUID } from "node:crypto";
import type { Actor, Cambio, Caso, Comando, Consulta, Dict, MotorComercial, Resultado, ServicioComercial } from "../../comercial/contrato.ts";
import { historialCompradores } from "../../motor/historial.ts";
import { acumularCaso, crearTotales } from "./resumen.ts";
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
    case "resolver_diferencia": {
      const concepto = (caso.diferencias.find(d => d.id === c.diferenciaId)?.concepto ?? c.diferenciaId).slice(0, 120);
      return c.pagoId ? "Acreditar el recupero de " + concepto + " y cerrar si está cubierto por completo."
        : "Cambiar " + concepto + " a " + c.estado.replaceAll("_", " ");
    }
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
  if (q.tipo === "compradores") {
    const lista = await repo.listar(actor, q);
    const historial: Caso[] = [];
    let cursor: string | undefined;
    let bytes = 0;
    for (let i = 0; i < 100; i++) {
      const pagina = !q.cursor && !cursor && q.limite === 100 ? lista : await repo.listar(actor, { ...q, limite: 100, cursor });
      for (const caso of pagina.casos) {
        bytes += Buffer.byteLength(JSON.stringify(caso));
        if (bytes > 16 * 1024 * 1024) return fallo("unavailable", "Elige un período más corto para revisar los compradores.");
        historial.push(caso);
      }
      if (!pagina.cursor) return { ok: true, ...lista, datos: { historial: historialCompradores(historial, q.comprador) } };
      if (pagina.cursor === cursor) return noDisponible();
      cursor = pagina.cursor;
    }
    return fallo("unavailable", "Elige un período más corto para revisar los compradores.");
  }
  if (q.tipo !== "resumen" && q.tipo !== "pendientes") return { ok: true, ...await repo.listar(actor, q) };
  if (!motor) return noDisponible();

  const totales = crearTotales();
  const comparaciones: Dict[] = [];
  const casos: Caso[] = [];
  const esResumen = q.tipo === "resumen";
  const limite = q.limite ?? 25;
  let cursor = esResumen ? undefined : q.cursor;
  const vistos = new Set<string>();
  for (let i = 0; i < 100; i++) {
    const pagina = await repo.listar(actor, { ...q, cursor, limite: esResumen ? 100 : limite });
    for (const caso of pagina.casos) {
      if (vistos.has(caso.id)) return noDisponible();
      vistos.add(caso.id);
      if (!acumularCaso(totales, caso, q, motor, comparaciones)) continue;
      if (casos.length < limite) casos.push(caso);
      if (!Object.values(totales).every(Number.isSafeInteger)) return fallo("invalid", "El total supera el rango admitido.");
    }
    if (!esResumen || !pagina.cursor) return { ok: true, casos, ...(!esResumen && pagina.cursor ? { cursor: pagina.cursor } : {}),
      datos: { ...totales, comparaciones, alcance: esResumen ? "período" : "página", fechaPeriodo: "movimiento_comercial",
        hallazgosConFecha: !q.desde && !q.hasta, parcial: totales.casosConSaldoIncierto > 0 || totales.ventasSinPrecioCompleto > 0 } };
    if (pagina.cursor === cursor) return noDisponible();
    cursor = pagina.cursor;
  }
  return fallo("unavailable", "El resumen supera el límite de consulta. Elige un período más corto.");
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
