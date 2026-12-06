// Cargador para probar las rutas de app/api sin levantar Next: se registra después de cargador.mjs.
// Cambia "next/server" por un after() que guarda las tareas en globalThis.__tareasAfter (la prueba las espera),
// y la tarjeta (JSX con next/og) por un doble que responde una imagen vacía.
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";

const AQUI = fileURLToPath(new URL("./", import.meta.url));
const doble = (nombre) => ({ url: pathToFileURL(path.join(AQUI, "dobles", nombre)).href, shortCircuit: true });

export async function resolve(specifier, context, next) {
  if (specifier === "next/server") return doble("next-server.mjs");
  if (/(^|\/)tarjeta\/route$/.test(specifier)) return doble("tarjeta.mjs");
  return next(specifier, context);
}
