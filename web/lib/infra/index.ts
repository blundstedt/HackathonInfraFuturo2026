const eventos = {
  cron: [
    "Falta configurar Vonage",
    "No se pudo consultar la reserva",
    "No se pudo guardar el resultado",
    "Vonage aceptó el recordatorio",
    "Vonage pidió reintentar",
    "El envío requiere revisión",
    "Ejecución terminada",
  ],
  salud: ["La consulta a la base de datos falló", "El esquema comercial no está disponible"],
} as const;

type Modulo = keyof typeof eventos;
type Mensaje<M extends Modulo> = (typeof eventos)[M][number];

// Solo el catálogo y contadores acotados llegan a los logs. Los detalles de los
// proveedores y los datos de usuarios nunca se serializan.
export function registrar<M extends Modulo>(modulo: M, mensaje: Mensaje<M>, detalle?: unknown) {
  const conocido = Object.hasOwn(eventos, modulo);
  const prefijo = conocido ? modulo : "infra";
  const mensajeSeguro = conocido && (eventos[modulo] as readonly unknown[]).includes(mensaje)
    ? mensaje : "Evento sin registrar en el catálogo";
  const contador = detalle && typeof detalle === "object"
    ? Object.getOwnPropertyDescriptor(detalle, "aceptados")?.value : undefined;
  const sufijo = Number.isInteger(contador) && contador >= 0 && contador <= 999
    ? ` aceptados=${contador}` : "";
  const referencia = detalle && typeof detalle === "object"
    ? Object.getOwnPropertyDescriptor(detalle, "correlacion")?.value : undefined;
  const correlacion = typeof referencia === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(referencia)
    ? " correlacion=" + referencia : "";
  console.info(`[acordao:${prefijo}] ${mensajeSeguro}${sufijo}${correlacion}`);
}
