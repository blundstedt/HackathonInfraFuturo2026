import test from "node:test";
import assert from "node:assert/strict";
import { servirDocumento } from "../../app/api/comercial/documento/descarga.ts";
import { servirCargaOriginal } from "../../app/api/comercial/documento/original/carga.ts";
import { PDFDocument } from "../../app/trato/_vendor/pdf-lib/index.mjs";

const sujeto = "11111111-1111-4111-8111-111111111111";
const usuario = "22222222-2222-4222-8222-222222222222";
const mensajeId = "33333333-3333-4333-8333-333333333333";
const hash = "a".repeat(64);
const fecha = "2026-12-06";
const creadoEn = fecha + "T10:30:00Z";
const acuerdo = {
  id: "trato1", version: 1, fecha, respaldo: "agricultor", evidenciaIds: ["foto"],
  cantidadKg: { valor: 4500, certeza: "confirmado" },
  oferta: { id: "oferta", comprador: "\t =SUM(1,2)", producto: "Cebolla", precio: { valor: 310.5, certeza: "confirmado" },
    flete: { valor: 0, certeza: "confirmado" }, pagaSoloAceptado: false, unidad: "kg", notas: "Letra \"grande\"\npara lectura." },
};
const nuevo = { ...acuerdo, id: "trato2", version: 2, evidenciaIds: [], oferta: { ...acuerdo.oferta, comprador: "Compradora V2" } };
const caso = { id: "caso", revision: 4, creadoEn, actualizadoEn: creadoEn, estado: "acordado", acuerdos: [acuerdo, nuevo],
  ofertas: [], entregas: [], liquidaciones: [], pagos: [], diferencias: [],
  evidencias: [{ id: "foto", tipo: "foto", creadoEn, mensajeId, hash, descripcion: "Imagen original" }] };
const acceso = { actor: { canal: "panel", sujeto }, digest: "digest ficticio" };
const dependencias = { sesion: async () => acceso, cuota: async () => true };
const servicio = {
  async ejecutar(actor, comando) {
    assert.equal(comando.tipo, "consultar");
    assert.equal(comando.consulta.tipo, "detalle");
    if (actor.sujeto === sujeto && comando.consulta.casoId === caso.id) return { ok: true, caso };
    return { ok: false, codigo: "not_found", mensaje: "Caso no encontrado." };
  },
};
const req = query => new Request("http://localhost/api/comercial/documento?" + query);

test("los documentos exigen sesión, caso propio y cuota y devuelven no-store", async () => {
  const query = req("tipo=pdf&casoId=caso");
  const { cuota } = dependencias;
  for (const [status, deps] of [
    [401, { cuota, sesion: async () => null }],
    [403, { cuota, sesion: async () => ({ ...acceso, actor: { ...acceso.actor, canal: "simulador" } }) }],
    [404, { cuota, sesion: async () => ({ ...acceso, actor: { ...acceso.actor, sujeto: usuario } }) }],
    [429, { ...dependencias, cuota: async () => false }],
  ]) {
    const response = await servirDocumento(query, servicio, deps);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
});

test("PDF descargable, versión exacta y última por defecto", async () => {
  for (const [filtro, version] of [["&version=1", 1], ["", 2]]) {
    const response = await servirDocumento(req("tipo=pdf&casoId=caso" + filtro), servicio, dependencias);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "application/pdf");
    assert.equal(response.headers.get("content-disposition"), 'attachment; filename="comprobante-v' + version + '.pdf"');
    const archivo = await PDFDocument.load(await response.arrayBuffer());
    assert.equal(archivo.getTitle(), "Comprobante del trato");
    assert.ok(archivo.getPageCount() >= 1);
  }
  assert.equal((await servirDocumento(req("tipo=pdf&casoId=caso&version=3"), servicio, dependencias)).status, 404);
});

test("CSV separa versiones y neutraliza fórmulas incluso con tabulador y comillas", async () => {
  const response = await servirDocumento(req("tipo=csv&casoId=caso&version=1"), servicio, dependencias);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-disposition"), /attachment.*\.csv/);
  const csv = await response.text();
  assert.match(csv, /"'\t =SUM\(1,2\)"/);
  assert.match(csv, /"Letra ""grande""\npara lectura\."/);
  assert.match(csv, /"Flete a cargo del agricultor en CLP",0,"confirmado"/);
  assert.match(csv, /Imagen original/);
  assert.doesNotMatch(csv, /Compradora V2/);
  assert.doesNotMatch(csv, new RegExp(mensajeId));
  const todas = await servirDocumento(req("tipo=csv&casoId=caso"), servicio, dependencias);
  assert.match(await todas.text(), /Compradora V2/);
});

test("la evidencia requiere pertenecer al caso y a la versión si se solicita", async () => {
  let llamadas = 0;
  const original = async (actor, casoId, evidenciaId) => {
    llamadas += 1;
    assert.deepEqual(actor, acceso.actor);
    assert.equal(casoId, caso.id);
    assert.equal(evidenciaId, "foto");
    return new Response("contenido", { headers: { "content-type": "image/png", "content-disposition": "inline", "x-privado": "ruta" } });
  };
  const deps = { ...dependencias, original };
  for (const filtro of ["&evidenciaId=ajena", "&evidenciaId=foto&version=2"]) {
    assert.equal((await servirDocumento(req("tipo=evidencia&casoId=caso" + filtro), servicio, deps)).status, 404);
  }
  assert.equal(llamadas, 0);
  const query = req("tipo=evidencia&casoId=caso&evidenciaId=foto&version=1");
  const response = await servirDocumento(query, servicio, deps);
  assert.equal(response.headers.get("content-disposition"), 'attachment; filename="evidencia.png"');
  assert.equal(response.headers.get("x-privado"), null);
  assert.equal(await response.text(), "contenido");
  assert.equal((await servirDocumento(query, servicio, { ...deps, original: async () => null })).status, 503);
  assert.equal((await servirDocumento(query, servicio, { ...deps, original: async () => new Response("html", { headers: {
    "content-type": "text/html",
  } }) })).status, 503);
});

test("la descarga real exige que Supabase verifique el medio legado para el titular y caso antes del bucket", async t => {
  const claves = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"];
  const previas = claves.map(clave => process.env[clave]);
  t.after(() => claves.forEach((clave, i) => {
    if (previas[i] === undefined) delete process.env[clave];
    else process.env[clave] = previas[i];
  }));
  process.env.SUPABASE_URL = "https://supabase.example";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "clave_ficticia";
  const ruta = "historial/" + sujeto + "/" + hash + ".png";
  let permitir = true;
  const mock = t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.pathname === "/rest/v1/rpc/comercial_original_leer") {
      assert.deepEqual(JSON.parse(init.body), { p_canal: "panel", p_sujeto: sujeto, p_id: caso.id, p_evidencia: "foto" });
      return Response.json(permitir ? { ruta, tipoMime: "image/png", bytes: 6 } : null);
    }
    assert.equal(url.pathname, "/storage/v1/object/authenticated/medios/" + ruta);
    return new Response("imagen");
  });
  const query = req("tipo=evidencia&casoId=caso&evidenciaId=foto");
  assert.equal(await (await servirDocumento(query, servicio, dependencias)).text(), "imagen");
  assert.equal(mock.mock.callCount(), 2);
  permitir = false;
  assert.equal((await servirDocumento(query, servicio, dependencias)).status, 503);
  assert.equal(mock.mock.callCount(), 3);
});

test("descarga PDF, texto, foto y audio registrados como originales V2 del caso", async () => {
  for (const [tipo, mime, extension] of [
    ["pdf", "application/pdf", "pdf"], ["texto", "text/plain; charset=utf-8", "txt"],
    ["foto", "image/jpeg", "jpg"], ["audio", "audio/ogg", "ogg"],
  ]) {
    const evidencia = { id: "evidencia-v2", tipo, creadoEn, hash };
    const datos = { ...caso, evidencias: [evidencia] };
    const propio = { ejecutar: async actor => actor.sujeto === sujeto
      ? { ok: true, caso: datos } : { ok: false, codigo: "not_found", mensaje: "Caso no encontrado." } };
    let consultas = 0;
    const deps = { ...dependencias, original: async (actor, casoId, evidenciaId, range) => {
      consultas += 1;
      assert.equal(actor.sujeto, sujeto);
      assert.equal(casoId, caso.id);
      assert.equal(evidenciaId, evidencia.id);
      assert.equal(range, null);
      return new Response("original", { headers: { "content-type": mime, "content-disposition": "inline", "x-ruta": "secreta" } });
    } };
    const url = req("tipo=evidencia&casoId=caso&evidenciaId=evidencia-v2");
    const response = await servirDocumento(url, propio, deps);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-disposition"), 'attachment; filename="evidencia.' + extension + '"');
    assert.equal(response.headers.get("content-type"), mime);
    assert.equal(response.headers.get("x-ruta"), null);
    assert.equal(await response.text(), "original");
    assert.equal((await servirDocumento(url, propio, { ...deps, sesion: async () => ({
      ...acceso, actor: { ...acceso.actor, sujeto: usuario },
    }) })).status, 404);
    assert.equal(consultas, 1);
  }
});

const carga = ({
  casoId = caso.id, revision = String(caso.revision), origin = "https://acordao.example",
  mime = "application/pdf", contenido = "%PDF-1.7\n", extra = "",
} = {}) => new Request("https://acordao.example/api/comercial/documento/original?casoId=" + casoId + "&revision=" + revision + extra, {
  method: "POST", headers: { origin, "content-type": mime }, body: contenido,
});

test("la carga privada autoriza el caso y prepara el adjunto sin cambiar el expediente", async () => {
  const comandos = [];
  const evidencia = { id: "pdf", tipo: "pdf", creadoEn, hash };
  const autorizada = { ejecutar: async (actor, comando) => {
    assert.equal(actor.sujeto, sujeto);
    comandos.push(comando);
    return comando.tipo === "consultar"
      ? { ok: true, caso }
      : { ok: true, confirmacion: { token: "opaco", resumen: "Adjuntar evidencia", expiraEn: creadoEn } };
  } };
  const r = await servirCargaOriginal(carga(), autorizada, { ...dependencias, registrar: async (actor, casoId, datos) => {
    assert.equal(actor.sujeto, sujeto);
    assert.equal(casoId, caso.id);
    assert.equal(datos.tipoMime, "application/pdf");
    assert.equal(new TextDecoder().decode(datos.bytes), "%PDF-1.7\n");
    return evidencia;
  } });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).confirmacion.token, "opaco");
  assert.deepEqual(comandos, [
    { tipo: "consultar", consulta: { tipo: "detalle", casoId: caso.id } },
    { tipo: "preparar_confirmacion", casoId: caso.id, revision: caso.revision, cambio: { tipo: "adjuntar_evidencia", evidencia } },
  ]);
  assert.equal(caso.evidencias.length, 1);
});

test("la carga rechaza origen, sujeto arbitrario, formato, tamaño, versión y servicio pausado antes de registrar", async () => {
  let registradas = 0;
  const deps = { ...dependencias, registrar: async () => { registradas += 1; throw new Error("Registro inesperado"); } };
  for (const [request, esperado] of [
    [carga({ origin: "https://intruso.example" }), 403],
    [carga({ extra: "&sujeto=" + usuario }), 400],
    [carga({ mime: "image/svg+xml" }), 415],
    [carga({ mime: "text/plain; charset=windows-1252" }), 415],
    [carga({ revision: "9" }), 409],
    [carga({ casoId: "ajeno" }), 404],
    [carga({ contenido: "x".repeat(4 * 1024 * 1024 + 1) }), 413],
    [carga({ contenido: "" }), 400],
  ]) {
    assert.equal((await servirCargaOriginal(request, servicio, deps)).status, esperado);
  }
  const pausado = { ejecutar: async () => ({ ok: false, codigo: "unavailable", mensaje: "Servicio V2 pausado." }) };
  assert.equal((await servirCargaOriginal(carga(), pausado, deps)).status, 503);
  assert.equal((await servirCargaOriginal(carga(), servicio, { ...deps, sesion: async () => null })).status, 401);
  assert.equal((await servirCargaOriginal(carga(), servicio, { ...deps, cuota: async () => false })).status, 429);
  assert.equal(registradas, 0);
  assert.equal((await servirCargaOriginal(carga(), servicio, { ...deps, registrar: async () => {
    throw new TypeError("Firma inválida");
  } })).status, 400);
});

function casoTemporada(n, comprador, extra = {}) {
  return { ...caso, id: "c" + n, acuerdos: [{ ...acuerdo, id: "a" + n, oferta: { ...acuerdo.oferta, comprador } }],
    pagos: [{ id: "p1" + n, fecha, monto: 1000, estado: "informado", evidenciaIds: [] }, { id: "p2" + n, fecha, monto: 500, estado: "documentado", evidenciaIds: [] }],
    diferencias: [{ id: "d" + n, concepto: "Descuento", sentido: "desfavorable", monto: 200, lineaIds: [], explicacion: "x", estado: "pendiente", evidenciaIds: [] }], ...extra };
}
const otro = "44444444-4444-4444-8444-444444444444";
const datosTemporada = { [sujeto]: [1, 2, 3].map(n => casoTemporada(n, n === 2 ? "=HYPERLINK(\"x\")" : "Comprador " + n)), [otro]: [casoTemporada(9, "Ajeno")] };
const llamadas = [];
function paginaTemporada(casos, cursor) {
  return { ok: true, valor: { filas: casos.map(caso => ({ caso, pagosInformados:1500, pagosDocumentados:500 })), cursor } };
}
const temporada = {
  async consultarTemporada(actor, filtros) {
    llamadas.push({ sujeto: actor.sujeto, ...filtros });
    const todos = datosTemporada[actor.sujeto] ?? [];
    const desde = Number(filtros.cursor ?? 0);
    return paginaTemporada(todos.slice(desde, desde+1), desde+1 < todos.length ? String(desde+1) : undefined);
  },
};
const depsTemporada = { ...dependencias, temporada };
test("la temporada recorre todas las páginas del titular, con CSV seguro y sin datos ajenos", async () => {
  llamadas.length = 0;
  const csv = await servirDocumento(req("tipo=temporada-csv&desde=2026-01-01&hasta=2026-12-31&producto=Cebolla"), servicio, depsTemporada);
  assert.equal(csv.status, 200);
  assert.equal(csv.headers.get("content-disposition"), 'attachment; filename="carpeta-temporada.csv"');
  const texto = await csv.text();
  assert.equal(llamadas.length, 3);
  assert.ok(llamadas.every(l => l.sujeto === sujeto && l.producto === "Cebolla" && l.desde === "2026-01-01" && l.limite === 100));
  assert.match(texto, /Comprador 1/); assert.match(texto, /Comprador 3/);
  assert.doesNotMatch(texto, /Ajeno/);
  assert.match(texto, /"'=HYPERLINK/);
  assert.match(texto, /pagos_informados_clp/);
  assert.doesNotMatch(texto, /https?:\/\//);
  const otroTitular = await servirDocumento(req("tipo=temporada-csv"), servicio,
    { ...depsTemporada, sesion: async () => ({ ...acceso, actor: { ...acceso.actor, sujeto: otro } }) });
  const ajeno = await otroTitular.text();
  assert.match(ajeno, /Ajeno/); assert.doesNotMatch(ajeno, /Comprador 1/);
});

test("la temporada en PDF es multipágina y rechaza sesión vencida y filtros inválidos", async () => {
  const muchos = Array.from({ length: 60 }, (_, n) => casoTemporada(n, "Comprador " + n));
  const grande = { async consultarTemporada() { return paginaTemporada(muchos); } };
  const pdf = await servirDocumento(req("tipo=temporada-pdf"), servicio, { ...dependencias, temporada: grande });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  const archivo = await PDFDocument.load(await pdf.arrayBuffer());
  assert.equal(archivo.getTitle(), "Carpeta de temporada");
  assert.ok(archivo.getPageCount() > 2);
  const vencida = await servirDocumento(req("tipo=temporada-pdf"), servicio, { ...depsTemporada, sesion: async () => null });
  assert.equal(vencida.status, 401);
  for (const q of ["desde=2026-13-xx", "desde=2026-05-01&hasta=2026-01-01", "casoId=caso", "extra=1"]) {
    assert.equal((await servirDocumento(req("tipo=temporada-pdf&" + q), servicio, depsTemporada)).status, 400, q);
  }
});
