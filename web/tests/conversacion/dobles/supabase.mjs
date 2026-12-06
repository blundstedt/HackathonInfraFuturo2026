// Doble mínimo del REST de Supabase (PostgREST) en memoria, para ver qué guardaría el bot sin tocar la base real.
// Entiende lo que usan lib/db: filtros col=eq.x (también detalle->>campo=eq.x), on_conflict con
// resolution=ignore-duplicates o merge-duplicates, return=representation y PATCH.
export const SUPABASE_URL = "https://supabase.test";

export function crearSupabaseFalso() {
  const tablas = new Map();
  const tabla = (nombre) => (tablas.has(nombre) ? tablas.get(nombre) : tablas.set(nombre, []).get(nombre));

  const filtros = (params) =>
    [...params]
      .filter(([, v]) => v.startsWith("eq."))
      .map(([col, v]) => {
        const valor = v.slice(3);
        const [base, campo] = col.split("->>");
        return (fila) => String(campo ? fila[base]?.[campo] : fila[col]) === valor;
      });

  async function atender(url, init = {}) {
    const u = new URL(url);
    const nombre = u.pathname.replace("/rest/v1/", "");
    const metodo = (init.method ?? "GET").toUpperCase();
    const prefer = new Headers(init.headers).get("prefer") ?? "";
    const filas = tabla(nombre);
    const coincide = (f) => filtros(u.searchParams).every((ok) => ok(f));
    const json = (datos) => new Response(datos === undefined ? "" : JSON.stringify(datos), { status: 200 });

    if (metodo === "GET") return json(filas.filter(coincide));
    if (metodo === "PATCH") {
      const cambios = JSON.parse(init.body);
      filas.filter(coincide).forEach((f) => Object.assign(f, cambios));
      return json(undefined);
    }
    if (metodo === "POST") {
      const clave = u.searchParams.get("on_conflict");
      const nuevas = [].concat(JSON.parse(init.body));
      const insertadas = [];
      for (const fila of nuevas) {
        const previa = clave ? filas.find((f) => f[clave] === fila[clave]) : undefined;
        if (previa && prefer.includes("ignore-duplicates")) continue;
        if (previa) Object.assign(previa, fila);
        else filas.push({ ...fila });
        insertadas.push(fila);
      }
      return json(prefer.includes("return=representation") ? insertadas : undefined);
    }
    return new Response("", { status: 405 });
  }

  return { tablas, tabla, atender };
}
