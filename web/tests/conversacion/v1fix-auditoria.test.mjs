// Auditoría V1 corregida: signos, faltantes, cargos uno por uno, abono mixto y audio con la advertencia.
// IA simulada y JSON temporal, igual que seguimiento.test.mjs. La liquidación leída se arma en cada prueba.
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { OFERTAS } from "./fixtures.mjs";

for (const k of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "CROMA_API_KEY", "VERCEL"]) delete process.env[k];
process.chdir(await mkdtemp(path.join(tmpdir(), "acordao-v1fix-")));

register("./cargador.mjs", import.meta.url);
const { procesarMensaje } = await import("../../lib/canal/index.ts");
const { obtenerConversacion } = await import("../../lib/db/index.ts");
const { lectura } = await import("./ia-mock.ts");

const TIEMPO = { timeout: 10_000 };
let n = 0;

// Trato cebolla con Valle Sur: 9.000 kg a $340, rechazo de 360 kg. Con 8.640 kg aceptados el bruto es $2.937.600.
const ABONO = { concepto: "Cebolla aceptada", cantidad: 8640, unidad: "kg", precioUnitario: 340, monto: 2937600 };
const liquidacion = (lineas, comprador) => ({
  comprador,
  kgRecibidos: 9000,
  kgRechazados: 360,
  lineas,
  totalPagado: lineas.reduce((t, l) => t + l.monto, 0),
});

function chat() {
  const telefono = `v1fix-${process.pid}-${++n}`;
  const enviar = async (entrada) => {
    const datos = typeof entrada === "string" ? { texto: entrada } : entrada;
    const r = await procesarMensaje({ telefono, ...datos });
    enviar.ultima = r;
    return r.map((x) => x.texto ?? x.pie ?? "").join("\n");
  };
  enviar.telefono = telefono;
  enviar.voz = () => enviar.ultima.map((x) => x.voz ?? "").join(" ");
  return enviar;
}

const foto = async () => {
  const png = await readFile(new URL("../../lib/ia/fixtures/liquidacion-cebolla.png", import.meta.url));
  return { imagen: { base64: png.toString("base64"), mimeType: "image/png" } };
};

// Deja el trato con Valle Sur cerrado y la foto de la liquidación ya confirmada como bien leída.
async function conTratoYLectura(lineas, comprador = "Valle Sur") {
  lectura.liquidacion = liquidacion(lineas, comprador);
  const enviar = chat();
  await enviar("hola");
  await enviar({ boton: "Sí" });
  await enviar(OFERTAS);
  await enviar("4");
  await enviar({ boton: "Sí" });
  await enviar({ boton: "No" }); // sin persona de confianza
  await enviar(await foto());
  return enviar;
}
const limpiar = () => delete lectura.liquidacion;

test("diferencia favorable: lo cobrado de menos no se suma al reclamo y el perjuicio neto va aparte", TIEMPO, async () => {
  try {
    // Abonan $12.400 más de lo que corresponde y además descuentan $86.400 que no estaban en el trato.
    const enviar = await conTratoYLectura([{ ...ABONO, monto: 2950000 }, { concepto: "Embalaje", monto: -86400 }]);
    assert.match(await enviar({ boton: "Sí" }), /¿Habías acordado ese cobro con Valle Sur\?/);
    const revision = await enviar({ boton: "No" });
    assert.match(revision, /A tu favor:/);
    assert.match(revision, /\$12\.400 a tu favor/);
    assert.match(revision, /Perjuicio neto: \$74\.000/);
    assert.doesNotMatch(revision, /\$98\.800/, "no se suman favorables como si fueran cobros");

    const reclamo = await enviar({ boton: "Sí" });
    assert.match(reclamo, /descuento de \$86\.400 por "Embalaje"/);
    assert.match(reclamo, /también vi \$12\.400 a mi favor; considerando eso, la diferencia neta sería \$74\.000/);
    assert.doesNotMatch(reclamo, /\$98\.800/);
    assert.doesNotMatch(reclamo, /Le pido devolver/, "el reclamo pide aclarar, no acusa");

    const historial = (await obtenerConversacion(enviar.telefono)).historial;
    assert.equal(historial.at(-1).cobrosNoAcordados, 86400, "el historial guarda lo cobrado en contra, sin restar lo favorable");
  } finally {
    limpiar();
  }
});

test("solo diferencia favorable: no hay reclamo ni se dice que todo cuadra", TIEMPO, async () => {
  try {
    const enviar = await conTratoYLectura([{ ...ABONO, monto: 2950000 }]);
    const r = await enviar({ boton: "Sí" });
    assert.match(r, /No encontré cobros en tu contra/);
    assert.match(r, /\$12\.400 a tu favor/);
    assert.doesNotMatch(r, /Todo cuadra/);
    assert.equal(enviar.ultima.some((x) => x.tipo === "botones"), false, "no ofrece mensaje de reclamo");
  } finally {
    limpiar();
  }
});

test("cobros vacíos con faltantes: no dice que todo cuadra ni guarda el caso como revisado", TIEMPO, async () => {
  try {
    const enviar = await conTratoYLectura([]);
    const r = await enviar({ boton: "Sí" });
    assert.doesNotMatch(r, /Todo cuadra/);
    assert.match(r, /Falta el detalle de la liquidación/);
    const conv = await obtenerConversacion(enviar.telefono);
    assert.equal(conv.historial.length, 0, "una revisión incompleta no entra al historial");
    assert.equal(conv.estado, "acordado");
    assert.doesNotMatch(r, /sembrar/, "no pide datos de siembra con la revisión abierta");
  } finally {
    limpiar();
  }
});

test("la liquidación indica un total: no se presenta como plata recibida", TIEMPO, async () => {
  try {
    const enviar = await conTratoYLectura([ABONO, { concepto: "Embalaje", monto: -86400 }]);
    await enviar({ boton: "Sí" });
    await enviar({ boton: "No" }); // el cobro no estaba acordado
    await enviar({ boton: "No" }); // no prepara reclamo
    const historial = await enviar("¿cuánto me pagaron este mes?");
    assert.doesNotMatch(historial, /te pagaron/i);
    assert.match(historial, /no sé si ya te llegó/);
  } finally {
    limpiar();
  }
});

test("cargo múltiple: cada cargo se pregunta solo y 'no sé' no equivale a 'no acordado'", TIEMPO, async () => {
  try {
    const enviar = await conTratoYLectura([ABONO, { concepto: "Mantención cámara de frío", monto: -40000 }, { concepto: "Cuota gremio", monto: -15000 }]);
    const primera = await enviar({ boton: "Sí" });
    assert.match(primera, /"Mantención cámara de frío" por \$40\.000/);
    assert.doesNotMatch(primera, /Cuota gremio/);
    assert.deepEqual(enviar.ultima.at(-1).botones, ["Sí", "No", "No sé"]);

    assert.match(await enviar({ boton: "Sí" }), /"Cuota gremio" por \$15\.000/); // el primero estaba acordado
    const resultado = await enviar("no sé");

    // Uno acordado y otro desconocido: no hay nada que reclamar y falta saber de uno.
    assert.doesNotMatch(resultado, /Todo cuadra/);
    assert.match(resultado, /No encontré cobros de más/);
    assert.match(resultado, /No sé si acordaron "Cuota gremio" por \$15\.000/);
    assert.equal(enviar.ultima.some((x) => x.tipo === "botones"), false, "no se reclama lo que no se sabe");

    const conv = await obtenerConversacion(enviar.telefono);
    assert.equal(conv.acuerdo.oferta.cargosDeclarados.length, 0, "el acuerdo guardado no cambia en silencio");
    assert.equal(conv.historial.length, 0);
  } finally {
    limpiar();
  }
});

test("cargo múltiple: solo se reclama el que el agricultor dijo que no estaba acordado", TIEMPO, async () => {
  try {
    const enviar = await conTratoYLectura([ABONO, { concepto: "Mantención cámara de frío", monto: -40000 }, { concepto: "Cuota gremio", monto: -15000 }]);
    await enviar({ boton: "Sí" });
    await enviar({ boton: "Sí" }); // mantención acordada
    const revision = await enviar({ boton: "No" }); // cuota no acordada
    assert.match(revision, /Cuota gremio/);
    const reclamo = await enviar({ boton: "Sí" });
    assert.match(reclamo, /"Cuota gremio" que no tengo registrado|"Cuota gremio" por/);
    assert.doesNotMatch(reclamo, /Mantención/);
    assert.match(reclamo, /\$15\.000/);
  } finally {
    limpiar();
  }
});

test("abono mixto: el abono menor al trato entra al reclamo junto con el cargo", TIEMPO, async () => {
  try {
    // Abonan $37.600 menos de lo acordado y además descuentan $86.400 sin acuerdo.
    const enviar = await conTratoYLectura([{ ...ABONO, monto: 2900000 }, { concepto: "Embalaje", monto: -86400 }]);
    await enviar({ boton: "Sí" });
    const revision = await enviar({ boton: "No" });
    assert.match(revision, /Antes de descuentos, el trato da \$2\.937\.600 y los abonos por venta suman \$2\.900\.000/);
    const reclamo = await enviar({ boton: "Sí" });
    assert.match(reclamo, /Embalaje/);
    assert.match(reclamo, /Abonos por la venta: según el trato correspondían \$2\.937\.600 y la liquidación indica \$2\.900\.000, \$37\.600 menos/);
    assert.match(reclamo, /Suman \$124\.000\./);
  } finally {
    limpiar();
  }
});

test("liquidación de otro comprador: pide confirmar antes de revisarla contra el trato abierto", TIEMPO, async () => {
  try {
    const enviar = await conTratoYLectura([ABONO, { concepto: "Embalaje", monto: -86400 }], "Don Pato");
    const pregunta = await enviar({ boton: "Sí" });
    assert.match(pregunta, /parece ser de "Don Pato", pero el trato que tengo abierto es con Valle Sur/);
    assert.doesNotMatch(pregunta, /Habías acordado/);
    const no = await enviar({ boton: "No" });
    assert.match(no, /no la reviso con ese trato/);
    assert.equal((await obtenerConversacion(enviar.telefono)).historial.length, 0);
  } finally {
    limpiar();
  }
});

test("audio de la comparación: trae la cifra, la condición que puede cambiar el resultado y la pregunta", TIEMPO, async () => {
  const enviar = chat();
  await enviar("hola");
  await enviar({ boton: "Sí" });
  await enviar(OFERTAS);
  await enviar("4");
  const voz = enviar.voz();
  assert.match(voz, /Te conviene Valle Sur: te deja \$/);
  assert.match(voz, /Valle Sur te convendría solo si te rechazan menos de unos 320 kilos|te conviene más/);
  assert.match(voz, /¿Cierras el trato con /);
});
