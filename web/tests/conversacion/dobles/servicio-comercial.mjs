// Doble de ServicioComercial SOLO para pruebas: revisión (CAS), idempotencia, tokens de un solo uso con TTL,
// aislamiento por titular y un «motor» mínimo. No es el servicio real de Maxi ni el motor de Daniel.
export function crearServicioFalso({ ahora = () => Date.now(), ttlMs = 600_000 } = {}) {
  const almacen = new Map(); // sujeto -> { casos: Map, idem: Map }
  const tokens = new Map();
  const llamadas = [];
  let contador = 0;
  const de = (sujeto) => { if (!almacen.has(sujeto)) almacen.set(sujeto, { casos: new Map(), idem: new Map() }); return almacen.get(sujeto); };
  const copia = (x) => structuredClone(x);
  const ok = (extra) => ({ ok: true, ...extra });
  const err = (codigo, mensaje = codigo) => ({ ok: false, codigo, mensaje });

  function aplicar(caso, cambio) {
    switch (cambio.tipo) {
      case "editar_borrador": if (cambio.producto) caso.producto = cambio.producto; if (cambio.cantidadKg) caso.cantidadKg = cambio.cantidadKg; if (cambio.notas) caso.notas = cambio.notas; break;
      case "guardar_oferta": { const i = caso.ofertas.findIndex((o) => o.id === cambio.oferta.id); if (i >= 0) caso.ofertas[i] = { ...caso.ofertas[i], ...cambio.oferta }; else caso.ofertas.push(cambio.oferta); break; }
      case "guardar_acuerdo": caso.acuerdos.push(cambio.acuerdo); caso.estado = "acordado"; break;
      case "guardar_entrega": caso.entregas.push(cambio.entrega); break;
      case "guardar_liquidacion": caso.liquidaciones.push(cambio.liquidacion); break;
      case "guardar_pago": caso.pagos.push(cambio.pago); break;
      case "adjuntar_evidencia": caso.evidencias.push(cambio.evidencia); break;
      case "recordatorio": caso.recordatorio = { fecha: cambio.fecha, activo: cambio.activo }; break;
      case "archivar": caso.estado = "archivado"; break;
    }
    caso.revision += 1;
  }

  function motor(caso, a) {
    const kg = caso.cantidadKg?.valor;
    const ofertas = [];
    const faltantes = [];
    for (const o of caso.ofertas) {
      const precio = a.escenario?.precio !== undefined && (a.escenario.ofertaId ?? a.ofertaId) === o.id ? a.escenario.precio : o.precio?.valor;
      if (precio === undefined || kg === undefined) continue;
      const flete = o.flete?.valor ?? 0;
      ofertas.push({ ofertaId: o.id, bruto: precio * kg, costos: flete, neto: Math.round(precio * kg - flete), supuestos: [] });
    }
    if (kg === undefined) faltantes.push("cantidad_kg");
    if (caso.ofertas.some((o) => o.rechazo === undefined)) faltantes.push("rechazo");
    const mejoresIds = ofertas.length ? [ofertas.reduce((m, x) => (x.neto > m.neto ? x : m)).ofertaId] : [];
    if (a.tipo === "saldo") {
      const pagosInformados = caso.pagos.reduce((s, p) => s + p.monto, 0);
      const falt = caso.liquidaciones.length ? [] : ["liquidacion"];
      return { estado: falt.length ? "provisional" : "completo", datos: { pagosInformados, pagosDocumentados: 0 }, faltantes: falt, advertencias: [] };
    }
    if (a.tipo === "conciliar") {
      const l = caso.liquidaciones.find((x) => x.id === a.liquidacionId) ?? caso.liquidaciones.at(-1);
      if (!l) return { estado: "faltan_datos", datos: {}, faltantes: ["liquidacion"], advertencias: [] };
      const cobros = l.lineas.filter((x) => x.monto < 0);
      const diferencias = cobros.map((x) => ({ id: `d-${x.id}`, concepto: x.concepto, sentido: "desfavorable", monto: Math.abs(x.monto), lineaIds: [x.id], explicacion: "cobro no acordado", estado: "pendiente", evidenciaIds: [] }));
      return { estado: "completo", datos: { perjuicioNeto: diferencias.reduce((s, d) => s + d.monto, 0) }, faltantes: [], advertencias: [], diferencias };
    }
    const completo = faltantes.length === 0;
    return { estado: completo ? "completo" : "provisional", datos: { ofertas, mejoresIds, umbrales: [] }, faltantes, advertencias: [] };
  }

  const servicio = {
    llamadas,
    almacen,
    async ejecutar(actor, c) {
      llamadas.push({ sujeto: actor.sujeto, tipo: c.tipo, cambio: c.cambio?.tipo, comando: copia(c) });
      const mia = de(actor.sujeto);
      if (servicio.caido) return err("unavailable");
      switch (c.tipo) {
        case "consultar": {
          const q = c.consulta;
          let casos = [...mia.casos.values()];
          if (q.tipo === "detalle" || q.tipo === "documentos") { const x = mia.casos.get(q.casoId); return x ? ok({ caso: copia(x) }) : err("not_found"); }
          if (q.comprador) casos = casos.filter((x) => x.ofertas.some((o) => o.comprador.toLowerCase().includes(q.comprador.toLowerCase())));
          if (q.tipo === "resumen" || q.tipo === "pendientes") {
            return ok({ casos: copia(casos), datos: { vendidoConocido: 0, pagosInformados: casos.reduce((s, x) => s + x.pagos.reduce((t, p) => t + p.monto, 0), 0), pagosDocumentados: 0, casosConSaldoIncierto: casos.length } });
          }
          return ok({ casos: copia(casos.slice(0, q.limite ?? 10)) });
        }
        case "crear": {
          if (mia.idem.has(c.idempotencia)) return copia(mia.idem.get(c.idempotencia));
          const caso = { id: `caso-${++contador}`, revision: 1, creadoEn: "2026-12-06T10:00:00Z", actualizadoEn: "2026-12-06T10:00:00Z", producto: c.producto, cantidadKg: c.cantidadKg, estado: "borrador", ofertas: [], acuerdos: [], entregas: [], liquidaciones: [], pagos: [], diferencias: [], evidencias: [] };
          mia.casos.set(caso.id, caso);
          const r = ok({ caso: copia(caso) });
          mia.idem.set(c.idempotencia, r);
          return copia(r);
        }
        case "cambiar": {
          if (mia.idem.has(c.idempotencia)) return copia(mia.idem.get(c.idempotencia));
          const caso = mia.casos.get(c.casoId);
          if (!caso) return err("not_found");
          if (servicio.conflictoUnaVez) { servicio.conflictoUnaVez = false; caso.revision += 1; return err("conflict"); }
          if (c.revision !== caso.revision) return err("conflict");
          if (caso.estado === "acordado" && ["editar_borrador", "guardar_oferta"].includes(c.cambio.tipo) && !c.confirmacion) return err("needs_confirmation");
          aplicar(caso, c.cambio);
          const r = ok({ caso: copia(caso) });
          mia.idem.set(c.idempotencia, r);
          return copia(r);
        }
        case "preparar_confirmacion": {
          const caso = mia.casos.get(c.casoId);
          if (!caso) return err("not_found");
          if (c.revision !== caso.revision) return err("conflict");
          const token = `tok-${++contador}`;
          const expiraEn = new Date(ahora() + ttlMs).toISOString();
          tokens.set(token, { sujeto: actor.sujeto, casoId: c.casoId, revision: c.revision, cambio: copia(c.cambio), expira: ahora() + ttlMs, usado: false });
          return ok({ confirmacion: { token, resumen: `Cambio ${c.cambio.tipo}`, expiraEn } });
        }
        case "confirmar": {
          const t = tokens.get(c.token);
          if (!t || t.sujeto !== actor.sujeto) return err("not_found");
          if (t.usado) return copia(t.resultado);
          if (ahora() > t.expira) return err("invalid", "expirado");
          const caso = mia.casos.get(t.casoId);
          if (caso.revision !== t.revision) return err("conflict");
          aplicar(caso, t.cambio);
          t.usado = true;
          t.resultado = ok({ caso: copia(caso) });
          return copia(t.resultado);
        }
        case "analizar": {
          const caso = mia.casos.get(c.casoId);
          if (!caso) return err("not_found");
          return ok({ motor: motor(caso, { ...c.analisis, tipo: c.analisis.tipo }) });
        }
      }
      return err("invalid");
    },
  };
  return servicio;
}
