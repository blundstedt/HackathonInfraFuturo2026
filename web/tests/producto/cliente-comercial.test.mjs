import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crearClienteComercial } from '../../components/panel/v2/cliente.ts';

const casoFixture = JSON.parse(readFileSync(new URL('../../../data/casos/panel_v2_dos_tratos.json', import.meta.url), 'utf8')).casos[0];

const respuesta = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json' },
});

const comandoConsultar = { tipo: 'consultar', consulta: { tipo: 'listar', limite: 20 } };
const comandoDetalle = { tipo: 'consultar', consulta: { tipo: 'detalle', casoId: 'fixture-v2-cebolla-01' } };
const comandoEditar = { tipo: 'cambiar', casoId: 'caso-fixture', revision: 1, idempotencia: 'editar-1', cambio: { tipo: 'editar_borrador', notas: 'Nota de ensayo' } };
const comandoOferta = { tipo: 'cambiar', casoId: 'caso-fixture', revision: 1, idempotencia: 'oferta-1', cambio: { tipo: 'guardar_oferta', oferta: { id: 'oferta-fixture', comprador: 'Comprador ficticio' } } };
const comandoPago = { tipo: 'cambiar', casoId: 'caso-fixture', revision: 1, idempotencia: 'pago-1', cambio: { tipo: 'guardar_pago', pago: { id: 'pago-fixture', fecha: '2026-12-01', monto: 1000, estado: 'informado', evidenciaIds: [] } } };
const comandoSimular = { tipo: 'analizar', casoId: 'caso-fixture', analisis: { tipo: 'simular', escenario: { rechazo: 0.05 } } };
const comandoPreparar = { tipo: 'preparar_confirmacion', casoId: 'caso-fixture', revision: 1, cambio: { tipo: 'archivar' } };
const comandoConfirmar = { tipo: 'confirmar', token: 'token-fixture', idempotencia: 'confirmar-1' };
const okSegunComando = (comando) => {
  if (comando.tipo === 'consultar') return comando.consulta.tipo === 'detalle'
    ? { ok: true, caso: casoFixture }
    : { ok: true, casos: [] };
  if (comando.tipo === 'analizar') return { ok: true, motor: { estado: 'faltan_datos', datos: {}, faltantes: [], advertencias: [] } };
  if (comando.tipo === 'preparar_confirmacion') return { ok: true, confirmacion: { token: 'token-fixture', resumen: 'Archivar el caso', expiraEn: '2026-12-06T13:00:00.000Z' } };
  return { ok: true, caso: { ...casoFixture, id: comando.casoId ?? casoFixture.id } };
};

test('envía comandos de consulta, edición, oferta, pago, simulación y confirmación sin actor', async () => {
  const comandos = [comandoConsultar, comandoDetalle, comandoEditar, comandoOferta, comandoPago, comandoSimular, comandoPreparar, comandoConfirmar];
  const enviados = [];
  const cliente = crearClienteComercial(async (url, init) => {
    enviados.push({ url, init, body: JSON.parse(init.body) });
    return respuesta(200, okSegunComando(JSON.parse(init.body)));
  });

  for (const comando of comandos) {
    const resultado = await cliente(comando);
    assert.equal(resultado.ok, true, `comando rechazado: ${comando.tipo}/${comando.consulta?.tipo ?? comando.analisis?.tipo ?? comando.cambio?.tipo ?? ''} (${resultado.codigo ?? ''})`);
  }

  assert.equal(enviados.length, comandos.length);
  for (let i = 0; i < comandos.length; i += 1) {
    assert.equal(enviados[i].init.method, 'POST');
    assert.equal(enviados[i].url, '/api/comercial');
    assert.equal(enviados[i].init.credentials, 'same-origin');
    assert.equal(enviados[i].init.cache, 'no-store');
    assert.deepEqual(enviados[i].body, comandos[i]);
    assert.equal(Object.hasOwn(enviados[i].body, 'actor'), false);
  }
});

test('un comando con identidad en el cuerpo se rechaza antes del transporte', async () => {
  let peticiones = 0;
  const cliente = crearClienteComercial(async () => { peticiones++; return respuesta(200, { ok: true }); });
  const resultado = await cliente({ ...comandoConsultar, actor: { canal: 'panel', sujeto: 'ensayo' } });
  assert.equal(resultado.codigo, 'invalid');
  assert.equal(peticiones, 0);
});

test('combina la señal del usuario con su timeout y permite abortar el transporte', async () => {
  const controller = new AbortController();
  let signalRecibida;
  const cliente = crearClienteComercial((_url, init) => {
    signalRecibida = init.signal;
    return new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      if (init.signal.aborted) reject(new DOMException('Aborted', 'AbortError'));
    });
  });
  const pendiente = cliente(comandoConsultar, controller.signal);
  controller.abort();
  const resultado = await pendiente;
  assert.equal(signalRecibida.aborted, true);
  assert.equal(resultado.codigo, 'unavailable');
});

test('rechaza cuerpos 200 que no cumplen el contrato en runtime, incluso dentro de un caso', async (t) => {
  const casos = [
    { comando: comandoConsultar, cuerpo: { ok: true, casos: { id: 'no-es-una-lista' } } },
    { comando: comandoEditar, cuerpo: { ok: true } },
    { comando: comandoConfirmar, cuerpo: { ok: true } },
    { comando: comandoDetalle, cuerpo: { ok: true, caso: { ...casoFixture, pagos: { monto: 1 } } } },
  ];
  for (const { comando, cuerpo } of casos) await t.test('respuesta inválida', async () => {
    const cliente = crearClienteComercial(async () => respuesta(200, cuerpo));
    const resultado = await cliente(comando);
    assert.equal(resultado.ok, false);
    assert.equal(resultado.codigo, 'unavailable');
  });
});

test('traduce status HTTP 401, 409 y 503 a errores de contrato', async (t) => {
  for (const [status, codigo] of [[401, 'no_auth'], [409, 'conflict'], [503, 'unavailable']]) {
    await t.test(String(status), async () => {
      const cliente = crearClienteComercial(async () => respuesta(status, { ok: false, codigo, mensaje: 'Respuesta ficticia' }));
      const resultado = await cliente(comandoConsultar);
      assert.equal(resultado.ok, false);
      assert.equal(resultado.codigo, codigo);
      assert.equal(typeof resultado.mensaje, 'string');
    });
  }
});

test('rechaza un sobre de error con campos anidados de tipo incorrecto', async () => {
  const cliente = crearClienteComercial(async () => respuesta(200, { ok: false, codigo: 'no_auth', mensaje: 42 }));
  const resultado = await cliente(comandoConsultar);
  assert.equal(resultado.ok, false);
  assert.equal(resultado.codigo, 'unavailable');
});


test('conserva el cursor aunque el servidor devuelva una página sin filas visibles', async () => {
  const comando = { tipo: 'consultar', consulta: { tipo: 'pendientes', cursor: 'primera-página', limite: 12 } };
  const cliente = crearClienteComercial(async (_url, init) => {
    assert.deepEqual(JSON.parse(init.body), comando);
    return respuesta(200, { ok: true, casos: [], cursor: 'página-siguiente', datos: { parcial: true, alcance: 'página' } });
  });
  const datos = await cliente(comando);
  assert.deepEqual(datos, { ok: true, casos: [], cursor: 'página-siguiente', datos: { parcial: true, alcance: 'página' } });
});

test('un 429 de escritura conserva la espera del servidor y distingue rechazo de resultado incierto', async () => {
  const cliente = crearClienteComercial(async () => new Response(null, { status: 429, headers: { "Retry-After": "19" } }));
  for (const comando of [comandoPago, comandoPreparar, comandoConfirmar]) {
    const r = await cliente(comando);
    assert.equal(r.codigo, "rate_limited");
    assert.equal(r.reintentarEn, 19);
    assert.match(r.mensaje, /19 segundos/);
  }
});

test('la cronología conserva fechas ausentes y cada registro por separado', async () => {
  const { cronologia } = await import('../../components/panel/v2/cronologia.ts');
  const datos = cronologia({ ...casoFixture,
    ofertas: [{id:"o", comprador:"Juan"}], pagos:[{id:"p",fecha:"2026-11-02",estado:"informado"}],
    acuerdos:[{id:"a",fecha:"2026-11-01",version:2}], liquidaciones:[], entregas:[],
    diferencias:[{id:"d", estado:"resuelta",concepto:"Embalaje"}],
  });
  assert.deepEqual(datos.slice(0,2).map(e => e.destino), ["acuerdo-a","pago-p"]);
  assert.deepEqual(datos.filter(e => !e.fecha).map(e => e.destino), ["oferta-o","diferencia-d","diferencia-d"]);
});
