export function crucesEnvolvente(rectas: {
  ofertaId: string;
  netoSinRechazo: number;
  netoConTodoRechazado: number;
}[]) {
  const ordenadas = rectas.map(({ ofertaId, netoSinRechazo, netoConTodoRechazado }) => ({
    ofertaId,
    inicial: netoSinRechazo,
    pendiente: netoConTodoRechazado - netoSinRechazo,
  })).sort((a, b) => a.pendiente - b.pendiente || b.inicial - a.inicial);
  const distintas: { ids: string[]; inicial: number; pendiente: number }[] = [];
  for (const { ofertaId, inicial, pendiente } of ordenadas) {
    const anterior = distintas.at(-1);
    if (anterior?.pendiente === pendiente) {
      if (anterior.inicial === inicial) anterior.ids.push(ofertaId);
    } else {
      distintas.push({ ids: [ofertaId], inicial, pendiente });
    }
  }
  const envolvente: (typeof distintas[number] & { desde: number })[] = [];
  for (const recta of distintas) {
    let desde = -Infinity;
    for (let anterior = envolvente.at(-1); anterior; anterior = envolvente.at(-1)) {
      desde = (anterior.inicial - recta.inicial) / (recta.pendiente - anterior.pendiente);
      if (desde >= anterior.desde) break;
      envolvente.pop();
    }
    envolvente.push({ ...recta, desde });
  }
  const cruces: { rechazo: number; ofertasIds: string[] }[] = [];
  for (const [indice, { desde, ids }] of envolvente.entries()) {
    if (desde < 0 || desde > 1) continue;
    const anterior = cruces.at(-1);
    if (anterior?.rechazo === desde) {
      anterior.ofertasIds.push(...ids);
    } else {
      cruces.push({ rechazo: Math.abs(desde), ofertasIds: [...envolvente[indice - 1].ids, ...ids] });
    }
  }
  return cruces;
}
