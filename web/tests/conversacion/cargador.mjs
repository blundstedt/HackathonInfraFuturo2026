// Cargador de módulos para las pruebas de conversación: resuelve el alias "@/" de Next (tsconfig) a web/
// y cambia "@/lib/ia" por el mock determinista, o por la IA real con IA_REAL=1.
import { statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const WEB = fileURLToPath(new URL("../../", import.meta.url));
const AQUI = fileURLToPath(new URL("./", import.meta.url));

export async function resolve(specifier, context, next) {
  if (specifier === "@/lib/ia") {
    const archivo = process.env.IA_REAL === "1" ? "ia-real.ts" : "ia-mock.ts";
    return { url: pathToFileURL(path.join(AQUI, archivo)).href, shortCircuit: true };
  }
  if (specifier.startsWith("@/")) {
    const base = path.join(WEB, specifier.slice(2));
    const encontrado = [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")].find((p) => statSync(p, { throwIfNoEntry: false })?.isFile());
    if (encontrado) return { url: pathToFileURL(encontrado).href, shortCircuit: true };
  }
  return next(specifier, context);
}
