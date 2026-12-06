// Doble del proveedor de IA del agente: devuelve el plan que la prueba le indica (como si el modelo lo hubiera propuesto).
export function crearIAFalsa(responder, sintesis) {
  const llamadas = { planificar: [], sintetizar: [] };
  return {
    llamadas,
    async planificar(e) { llamadas.planificar.push(e); return responder(e.texto, e); },
    async sintetizar(e) { llamadas.sintetizar.push(e); if (!sintesis) throw new Error("sin síntesis"); return sintesis(e); },
  };
}
