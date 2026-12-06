// Doble de PuertoCanal para pruebas: memoria con revisión (CAS), turnos con lease y duplicados.
export function crearPuertoFalso() {
  const memorias = new Map();
  const turnos = new Map(); // clave -> { estado, lease }
  const finalizados = [];
  return {
    finalizados,
    memorias,
    async resolverWhatsApp() { return null; },
    async leerMemoria(actor) { return structuredClone(memorias.get(actor.sujeto) ?? { revision: 0, contexto: {}, pendientes: [] }); },
    async guardarMemoria(actor, esperada, memoria) {
      const actual = memorias.get(actor.sujeto) ?? { revision: 0 };
      if (actual.revision !== esperada) return "conflict";
      memorias.set(actor.sujeto, { ...structuredClone(memoria), revision: esperada + 1 });
      return "ok";
    },
    async reservarTurno(actor, eventoId) {
      const k = `${actor.sujeto}:${eventoId}`;
      const t = turnos.get(k);
      if (t?.estado === "procesado") return { estado: "duplicado" };
      if (t?.estado === "reservado") return { estado: "ocupado" };
      turnos.set(k, { estado: "reservado", lease: `lease-${k}` });
      return { estado: "reservado", lease: `lease-${k}` };
    },
    async finalizarTurno(actor, eventoId, lease, estado) {
      const k = `${actor.sujeto}:${eventoId}`;
      turnos.set(k, { estado: estado === "procesado" ? "procesado" : "error", lease });
      finalizados.push({ eventoId, estado });
    },
  };
}
