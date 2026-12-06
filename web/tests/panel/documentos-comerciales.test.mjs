import test from "node:test";
import assert from "node:assert/strict";
import { servirDocumento } from "../../app/api/comercial/documento/descarga.ts";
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
  const original = async (sesion, evidencia) => {
    llamadas += 1;
    assert.deepEqual(sesion, acceso);
    assert.equal(evidencia.mensajeId, mensajeId);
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

test("la descarga real resuelve la identidad del panel antes de leer del bucket privado", async t => {
  const claves = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"];
  const previas = claves.map(clave => process.env[clave]);
  t.after(() => claves.forEach((clave, i) => {
    if (previas[i] === undefined) delete process.env[clave];
    else process.env[clave] = previas[i];
  }));
  process.env.SUPABASE_URL = "https://supabase.example";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "clave_ficticia";
  const ruta = "historial/" + sujeto + "/" + hash + ".png";
  let resolver = true;
  let permitir = true;
  let verificar = true;
  const mock = t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.pathname === "/rest/v1/rpc/panel_wa_resolver") {
      assert.deepEqual(JSON.parse(init.body), { p_sesion_digest: acceso.digest });
      return Response.json(resolver ? usuario : null);
    }
    if (url.pathname === "/rest/v1/rpc/panel_personal_medio") {
      assert.deepEqual(JSON.parse(init.body), { p_usuario: usuario, p_mensaje: mensajeId });
      return Response.json(permitir ? ruta : "historial/" + usuario + "/" + hash + ".png");
    }
    if (url.pathname === "/rest/v1/rpc/comercial_evidencia_verificada") {
      assert.deepEqual(JSON.parse(init.body), { p_sujeto: sujeto, p_mensaje: mensajeId, p_hash: hash });
      return Response.json(verificar);
    }
    assert.equal(url.pathname, "/storage/v1/object/authenticated/medios/" + ruta);
    return new Response("imagen");
  });
  const query = req("tipo=evidencia&casoId=caso&evidenciaId=foto");
  assert.equal(await (await servirDocumento(query, servicio, dependencias)).text(), "imagen");
  assert.equal(mock.mock.callCount(), 4);
  verificar = false;
  assert.equal((await servirDocumento(query, servicio, dependencias)).status, 503);
  assert.equal(mock.mock.callCount(), 7);
  permitir = false;
  assert.equal((await servirDocumento(query, servicio, dependencias)).status, 503);
  assert.equal(mock.mock.callCount(), 9);
  resolver = false;
  assert.equal((await servirDocumento(query, servicio, dependencias)).status, 503);
  assert.equal(mock.mock.callCount(), 10);
});
