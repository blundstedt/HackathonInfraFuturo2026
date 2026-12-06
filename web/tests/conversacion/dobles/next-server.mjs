// Doble de "next/server": after() no corre al responder, sino cuando la prueba espera las tareas.
const tareas = (globalThis.__tareasAfter ??= []);
export function after(tarea) {
  tareas.push(Promise.resolve().then(typeof tarea === "function" ? tarea : () => tarea));
}
