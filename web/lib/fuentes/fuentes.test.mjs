import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { precioMayoristaHoy, verificarComprador } from "./index.ts";

const boletin = JSON.parse(readFileSync(new URL("./odepa.json", import.meta.url), "utf8"));
const corte = new Date(`${boletin.cierreBoletin}T12:00:00Z`);

test("ODEPA devuelve el último dato local con su fecha real y metadatos", async () => {
  assert.ok(boletin.referencias.length > 0);
  for (const referencia of boletin.referencias) {
    const dato = await precioMayoristaHoy(referencia.producto, corte);
    assert.deepEqual(dato, referencia);
    assert.notEqual(await precioMayoristaHoy(referencia.producto, corte), dato);
    assert.ok(dato.fecha <= boletin.cierreBoletin);
    assert.ok(dato.mercado);
    assert.ok(Number.isSafeInteger(dato.precioPromedio) && dato.precioPromedio > 0);
    assert.match(dato.unidad, /^CLP con IVA por /);
    assert.match(new URL(dato.fuenteUrl).hostname, /^(www\.)?odepa\.gob\.cl$/);
  }
});

test("ODEPA normaliza tildes, plurales y mayúsculas y rechaza productos desconocidos", async () => {
  for (const referencia of boletin.referencias) {
    const producto = referencia.producto;
    const plural = producto === "nuez" ? "nueces" : `${producto}s`;
    const conTilde = plural.replace(/[aeiou]/, vocal => `${vocal}\u0301`);
    for (const entrada of [producto.toUpperCase(), plural, `  ${conTilde}  `]) {
      assert.deepEqual(await precioMayoristaHoy(entrada, corte), referencia, entrada);
    }
  }
  const disponibles = new Set(boletin.referencias.map(referencia => referencia.producto));
  for (const producto of ["frutilla", "nuez", "frambuesa", "producto inventado"]) {
    if (!disponibles.has(producto)) assert.equal(await precioMayoristaHoy(producto, corte), null);
  }
});

test("ODEPA conserva el último registro después del domingo y no anticipa datos futuros en Chile", async () => {
  const antesDelCorteEnChile = new Date(`${boletin.cierreBoletin}T02:59:59Z`);
  const unaSemanaDespues = new Date(corte);
  unaSemanaDespues.setUTCDate(unaSemanaDespues.getUTCDate() + 7);
  for (const referencia of boletin.referencias) {
    assert.equal(await precioMayoristaHoy(referencia.producto, antesDelCorteEnChile), null);
    assert.deepEqual(await precioMayoristaHoy(referencia.producto, unaSemanaDespues), referencia);
    assert.equal(await precioMayoristaHoy(referencia.producto, new Date("invalid")), null);
  }
});

const interprete = process.platform === "win32" ? "python" : "python3";

function escribirXlsx(ruta, modo) {
  const script = String.raw`
import sys, zipfile
path, mode = sys.argv[1:]
market = "Terminal Hortofrutícola Agro Chillán"
products = {
    "Cebolla": ["Sin especificar", market, "18000", "0", "0", "0", "18000", "$/malla 18 kilos"],
    "Frambuesas": ["Sin especificar", market, "0", "0", "0", "7500", "0", "$/bandeja 2 kilos"],
    "Papa": ["Asterix", market, "18000", "0", "0", "0", "18000", "$/saco 25 kilos"],
}

def row(number, values):
    cells = []
    for index, value in enumerate(values):
        address = chr(65 + index) + str(number)
        cells.append(f'<c r="{address}" t="inlineStr"><is><t>{value}</t></is></c>')
    return f'<row r="{number}">' + ''.join(cells) + '</row>'

rows = {}
for product, data in products.items():
    if mode == "incomplete":
        if product == "Papa":
            data[7] = ""
        else:
            data[2:7] = ["0"] * 5
    body = [
        row(1, ["Precios mayoristas promedio de primera calidad"]),
        row(2, ["Semana del 30 de noviembre al 4 de diciembre 2026"]),
        row(3, ["(pesos nominales con IVA)"]),
        row(4, [product]),
        row(5, ["Variedad", "Mercado", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Unidad de comercialización"]),
        row(6, data),
    ]
    if mode == "ambiguous" and product == "Cebolla":
        body.append(row(7, data))
    rows[product] = ''.join(body)
with zipfile.ZipFile(path, 'w') as z:
    z.writestr('xl/workbook.xml','<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'+''.join('<sheet name="%s" sheetId="%d" r:id="rId%d"/>'%(p,i,i) for i,p in enumerate(products,1))+'</sheets></workbook>')
    z.writestr('xl/_rels/workbook.xml.rels','<Relationships>'+''.join('<Relationship Id="rId%d" Target="worksheets/sheet%d.xml"/>'%(i,i) for i in range(1,len(products)+1))+'</Relationships>')
    for i,p in enumerate(products,1): z.writestr('xl/worksheets/sheet%d.xml'%i,'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+rows[p]+'</sheetData></worksheet>')
`;
  const salida = spawnSync(interprete, ["-c", script, ruta, modo], { encoding: "utf8" });
  assert.equal(salida.status, 0, salida.stderr);
}

test("actualizador ODEPA publica filas válidas, omite ambiguas o incompletas y conserva snapshot si falla", t => {
  const python = spawnSync(interprete, ["--version"], { encoding: "utf8" });
  if (python.status !== 0) return t.skip("Python 3 no está disponible para las pruebas del importador XLSX");
  const dir = mkdtempSync(join(tmpdir(), "acordao-odepa-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const xlsx = join(dir, "boletin.xlsx");
  const salida = join(dir, "odepa.json");
  const fuente = "https://www.odepa.gob.cl/wp-content/uploads/2026/12/Boletin_Semanal_Precios_Mayoristas_20261204.xlsx";
  const scriptPath = fileURLToPath(new URL("../../scripts/actualizar-odepa.py", import.meta.url));
  const ejecutar = () => spawnSync(interprete, [scriptPath, "--xlsx", xlsx, "--fuente", fuente, "--salida", salida], { encoding: "utf8" });

  escribirXlsx(xlsx, "ambiguous");
  const actualizacion = ejecutar();
  assert.equal(actualizacion.status, 0, actualizacion.stderr);
  const bytesAnteriores = readFileSync(salida);
  const resultado = JSON.parse(bytesAnteriores);
  assert.equal(resultado.cierreBoletin, "2026-12-04");
  assert.deepEqual(resultado.referencias.map(precio => precio.producto), ["frambuesa", "papa"]);
  assert.equal(resultado.referencias[0].fecha, "2026-12-03");
  assert.equal(resultado.referencias[0].precioPromedio, 7_500);
  assert.equal(resultado.referencias[1].precioPromedio, 18_000);

  escribirXlsx(xlsx, "incomplete");
  const incompleto = ejecutar();
  assert.notEqual(incompleto.status, 0);
  assert.deepEqual(readFileSync(salida), bytesAnteriores);

  writeFileSync(xlsx, "archivo inválido");
  const corrupto = ejecutar();
  assert.notEqual(corrupto.status, 0);
  assert.deepEqual(readFileSync(salida), bytesAnteriores);
});

test("Croma comunica coincidencias de texto sin atribuir causas al comprador", async t => {
  const previa = process.env.CROMA_API_KEY;
  process.env.CROMA_API_KEY = "prueba";
  t.after(() => {
    if (previa === undefined) delete process.env.CROMA_API_KEY;
    else process.env.CROMA_API_KEY = previa;
  });
  t.mock.method(globalThis, "fetch", async (url, opciones) => {
    assert.equal(url, "https://api.croma.run/cl/pjud/civil-court-rulings-search/v1");
    assert.equal(JSON.parse(opciones.body).query, "Empresa ficticia");
    return Response.json({ data: { total: 3, as_of: "2026-12-05T10:03:11Z" } });
  });
  const resultado = await verificarComprador("SINTETICO", "Empresa ficticia");
  assert.match(resultado.fuente, /3 coincidencias de texto/);
  assert.match(resultado.fuente, /identidad.*pendientes de revisión/i);
  assert.equal(resultado.causasJudiciales, undefined);
  assert.equal(resultado.activoEnSii, undefined);
});

test("Croma admite cero coincidencias y exige clave y nombre", async t => {
  const previa = process.env.CROMA_API_KEY;
  process.env.CROMA_API_KEY = "prueba";
  t.after(() => {
    if (previa === undefined) delete process.env.CROMA_API_KEY;
    else process.env.CROMA_API_KEY = previa;
  });
  t.mock.method(globalThis, "fetch", async () => Response.json({ data: { total: 0, as_of: "2026-12-05" } }));
  const cero = await verificarComprador("SINTETICO", "Empresa ficticia");
  assert.match(cero.fuente, /0 coincidencias/);
  assert.equal(cero.causasJudiciales, undefined);
  assert.equal(await verificarComprador("SINTETICO"), null);

  delete process.env.CROMA_API_KEY;
  assert.equal(await verificarComprador("SINTETICO", "Empresa ficticia"), null);
});

test("Croma rechaza respuestas inválidas y maneja errores HTTP, JSON y de red", async t => {
  const previa = process.env.CROMA_API_KEY;
  process.env.CROMA_API_KEY = "prueba";
  t.after(() => {
    if (previa === undefined) delete process.env.CROMA_API_KEY;
    else process.env.CROMA_API_KEY = previa;
  });
  t.mock.method(globalThis, "fetch", async () => Response.json({ data: { total: "3", as_of: "ayer" } }));
  assert.equal(await verificarComprador("SINTETICO", "Empresa ficticia"), null);
  globalThis.fetch.mock.mockImplementation(async () => Response.json({}, { status: 401 }));
  assert.equal(await verificarComprador("SINTETICO", "Empresa ficticia"), null);
  globalThis.fetch.mock.mockImplementation(async () => new Response("no es JSON"));
  assert.equal(await verificarComprador("SINTETICO", "Empresa ficticia"), null);
  globalThis.fetch.mock.mockImplementation(async () => { throw new Error("sin red"); });
  assert.equal(await verificarComprador("SINTETICO", "Empresa ficticia"), null);
});
