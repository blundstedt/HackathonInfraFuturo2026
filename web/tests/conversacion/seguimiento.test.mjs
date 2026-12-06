// Lo que pasa después de cerrar un trato: persona de confianza, recordatorio de pago, reclamo con los conceptos reales
// de la liquidación y la pregunta de cierre. IA simulada y JSON temporal, igual que conversacion.test.mjs.
// El envío real por Vonage se prueba en webhook-vonage.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { OFERTAS, PAPAS_PLAZO } from "./fixtures.mjs";

for (const k of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "CROMA_API_KEY", "VERCEL"]) delete process.env[k];
process.chdir(await mkdtemp(path.join(tmpdir(), "acordao-seguimiento-")));

register("./cargador.mjs", import.meta.url);
const { procesarMensaje } = await import("../../lib/canal/index.ts");
const { obtenerConversacion } = await import("../../lib/db/index.ts");
const { lectura, llamadas } = await import("./ia-mock.ts");

const TIEMPO = { timeout: 10_000 };
let n = 0;

// Un chat con su propio teléfono. `copias` junta lo que el canal enviaría a la persona de confianza.
function chat() {
  const telefono = `seguimiento-${process.pid}-${++n}`;
  const copias = [];
  const enlaces = { copia: (c) => copias.push(c) };
  const enviar = async (entrada) => {
    const datos = typeof entrada === "string" ? { texto: entrada } : entrada;
    const r = await procesarMensaje({ telefono, ...datos }, undefined, undefined, enlaces);
    return r.map((x) => x.texto ?? x.pie ?? "").join("\n");
  };
  return Object.assign(enviar, { copias, telefono });
}

const foto = async () => {
  const png = await readFile(new URL("../../lib/ia/fixtures/liquidacion-cebolla.png", import.meta.url));
  return { imagen: { base64: png.toString("base64"), mimeType: "image/png" } };
};

async function conConsentimiento() {
  const enviar = chat();
  await enviar("hola");
  await enviar({ boton: "Sí" });
  return enviar;
}

// Cebolla (sin plazo de pago): deja el trato con Valle Sur cerrado y devuelve lo que el bot dijo al cerrar.
async function cierraCebolla(enviar) {
  await enviar(OFERTAS);
  await enviar("4");
  return enviar({ boton: "Sí" });
}

// Papas con plazo de pago de 30 días: deja el trato cerrado.
async function cierraPapas(enviar) {
  assert.match(await enviar(PAPAS_PLAZO), /¿Cierras el trato con Frutas del Sur\?/);
  return enviar({ boton: "Sí" });
}

async function autorizaConfianza(enviar, nombre = "Ana Pérez", numero = "9 8765 4321") {
  assert.match(await enviar({ boton: "Sí" }), /¿Cómo se llama esa persona\?/);
  assert.match(await enviar(nombre), new RegExp(`WhatsApp de ${nombre}`));
  // El número no queda anotado hasta que la persona confirma nombre, número y qué se le va a avisar.
  assert.match(await enviar(numero), /Confírmame: le aviso a .* ¿Está bien\?/);
  return enviar({ boton: "Sí" });
}

// ---------- 1. Persona de confianza ----------

test("confianza: al cerrar el trato se ofrece, pide nombre y número, y manda una copia corta del trato", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  const cierre = await cierraCebolla(enviar);
  assert.match(cierre, /Anotado el trato con Valle Sur/);
  assert.match(cierre, /¿Quieres que le avise a alguien de confianza/);
  assert.equal(enviar.copias.length, 0, "no se manda nada antes de que la persona lo autorice");

  assert.match(await enviar({ boton: "Sí" }), /¿Cómo se llama esa persona\?/);
  assert.match(await enviar("Ana Pérez"), /¿Cuál es el WhatsApp de Ana Pérez\?/);
  assert.match(await enviar("hola 12"), /Ese número no me sirve/);
  const confirma = await enviar("9 8765 4321");
  assert.match(confirma, /Confírmame: le aviso a Ana Pérez al \+56 9 8765 4321\./);
  assert.match(confirma, /No tendría acceso a tu cuenta ni a tu historial/);
  assert.equal(enviar.copias.length, 0, "con solo el número todavía no se manda nada a un tercero");
  assert.equal((await obtenerConversacion(enviar.telefono)).seguimiento.confianza, undefined);
  const listo = await enviar({ boton: "Sí" });
  assert.match(listo, /Anotado: le aviso a Ana Pérez \(\+56 9 8765 4321\)/);
  assert.match(listo, /Voy a mandarle una copia corta de tu trato a Ana Pérez/);
  assert.doesNotMatch(listo, /Ya le mandé/);

  assert.equal(enviar.copias.length, 1);
  const [copia] = enviar.copias;
  assert.equal(copia.telefono, "56987654321");
  assert.equal(copia.nombre, "Ana Pérez");
  assert.match(copia.texto, /^Hola Ana Pérez, soy Acordao\. Quien te tiene de confianza anotó un trato de cebolla con Valle Sur: 9\.000 kg a \$340 el kilo/);
  assert.match(copia.texto, /flete a cargo del agricultor de \$180\.000/);
  assert.doesNotMatch(copia.texto, /flete tuyo|\[SIMULADO\]/);
  assert.match(copia.texto, /«quitar persona de confianza»/);

  const guardada = (await obtenerConversacion(enviar.telefono)).seguimiento;
  assert.equal(guardada.confianza.telefono, "56987654321");
  assert.deepEqual(guardada.pasos, []);
});

test("confianza: con la autorización, el hallazgo de la liquidación también le llega a la persona", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await cierraCebolla(enviar);
  await autorizaConfianza(enviar);
  assert.equal(enviar.copias.length, 1);

  await enviar(await foto());
  assert.match(await enviar({ boton: "Sí" }), /¿Habías acordado ese cobro con Valle Sur\?/);
  const revision = await enviar({ boton: "No" });
  assert.match(revision, /Le mandé una copia corta a Ana Pérez/);
  assert.equal(enviar.copias.length, 2);
  assert.match(enviar.copias[1].texto, /^Hola Ana Pérez, soy Acordao\. Al revisar la liquidación de Valle Sur encontré cobros que no coinciden con el trato: "Embalaje" por \$86\.400\./);
  assert.equal(enviar.copias[1].telefono, "56987654321");
});

test("confianza: si la liquidación cuadra, la copia dice que cuadra", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await cierraCebolla(enviar);
  await autorizaConfianza(enviar);
  await enviar(await foto());
  await enviar({ boton: "Sí" });
  assert.match(await enviar({ boton: "Sí" }), /Todo cuadra con el trato/);
  assert.match(enviar.copias.at(-1).texto, /La liquidación de Valle Sur cuadra con el trato: indica \$2\.851\.200\./);
});

test("confianza: «quitar persona de confianza» la retira y ya no se manda nada ni se vuelve a ofrecer", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await cierraCebolla(enviar);
  await autorizaConfianza(enviar);
  assert.match(await enviar("Quitar persona de confianza"), /Listo, ya no le aviso a Ana Pérez/);
  assert.equal((await obtenerConversacion(enviar.telefono)).seguimiento.confianza, undefined);

  await enviar(await foto());
  await enviar({ boton: "Sí" });
  await enviar({ boton: "No" });
  assert.equal(enviar.copias.length, 1, "después de quitarla no sale ninguna copia más");
  assert.match(await enviar("quitar persona de confianza"), /No tienes a nadie de confianza anotado/);
});

test("confianza: decir que no no se vuelve a preguntar, y «agregar persona de confianza» lo retoma", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await cierraCebolla(enviar);
  assert.match(await enviar({ boton: "No" }), /Bueno, no le aviso a nadie/);
  assert.equal(enviar.copias.length, 0);

  // Otro trato: ya no se ofrece.
  await enviar(OFERTAS);
  await enviar("4");
  assert.doesNotMatch(await enviar({ boton: "Sí" }), /alguien de confianza/);

  assert.match(await enviar("agregar persona de confianza"), /¿Cómo se llama esa persona\?/);
  assert.match(await enviar("Don Pedro"), /WhatsApp de Don Pedro/);
  assert.match(await enviar("cancelar"), /no anoto a nadie/);
  assert.equal(enviar.copias.length, 0);
});

test("confianza: un número propio o inválido no se acepta, y cualquier otro mensaje descarta la pregunta", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await cierraCebolla(enviar);
  await enviar({ boton: "Sí" });
  await enviar("Ana");
  assert.match(await enviar("123"), /Ese número no me sirve/);
  assert.match(await enviar("mi acuerdo"), /Tu trato con Valle Sur/); // otra cosa: la pregunta se descarta
  await enviar("9 8765 4321");
  assert.equal(enviar.copias.length, 0);
  assert.equal((await obtenerConversacion(enviar.telefono)).seguimiento.confianza, undefined);
});

// ---------- 2. Recordatorio de pago ----------

test("recordatorio: si el trato tiene plazo de pago lo ofrece con la fecha y respeta el sí", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  const cierre = await cierraPapas(enviar);
  assert.match(cierre, /Anotado el trato con Frutas del Sur/);
  assert.match(await enviar({ boton: "No" }), /Este trato se paga a 30 días, o sea hasta el \d{1,2} de \p{L}+\. ¿Quieres que te avise ese día/u);
  assert.match(await enviar({ boton: "Sí" }), /Listo, te aviso el \d{1,2} de \p{L}+ para revisar el pago/u);
  assert.equal((await obtenerConversacion(enviar.telefono)).seguimiento.recordatorios, true);
});

test("recordatorio: con «no» queda sin aviso y se puede cambiar después", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await cierraPapas(enviar);
  await enviar({ boton: "No" });
  assert.match(await enviar({ boton: "No" }), /no te recuerdo el pago/);
  assert.equal((await obtenerConversacion(enviar.telefono)).seguimiento.recordatorios, false);
  assert.match(await enviar("activar recordatorio de pago"), /Listo, te aviso el \d{1,2} de \p{L}+ para revisar el pago/u);
  assert.equal((await obtenerConversacion(enviar.telefono)).seguimiento.recordatorios, true);
  assert.match(await enviar("quitar recordatorio de pago"), /no te voy a recordar el pago/);
  assert.equal((await obtenerConversacion(enviar.telefono)).seguimiento.recordatorios, false);
});

test("recordatorio: sin plazo de pago en el trato no se ofrece nada", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  const cierre = await cierraCebolla(enviar);
  assert.doesNotMatch(cierre, /se paga a|recordar|avise ese día/);
  assert.match(await enviar({ boton: "No" }), /Bueno, no le aviso a nadie/);
  assert.doesNotMatch(await enviar("mi acuerdo"), /se paga a/);
});

test("recordatorio: ya autorizado, el siguiente trato solo lo avisa y no vuelve a preguntar", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await cierraPapas(enviar);
  await enviar({ boton: "No" });
  await enviar({ boton: "Sí" });
  const otro = await cierraPapas(enviar);
  assert.match(otro, /Te aviso el \d{1,2} de \p{L}+ para que revisemos el pago/u);
  assert.doesNotMatch(otro, /¿Quieres que te avise/);
});

test("recordatorio: la copia a la persona de confianza sale una vez por trato, con el trato de papas", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await cierraPapas(enviar);
  await autorizaConfianza(enviar, "Luisa", "56 9 1111 2222");
  assert.match(enviar.copias[0].texto, /anotó un trato de papas con Frutas del Sur: 6\.000 kg a \$42\.000 el saco de 25 kg/);
  assert.equal(enviar.copias[0].telefono, "56911112222");
  // Con la autorización puesta, queda por contestar el recordatorio.
  assert.match(await enviar({ boton: "No" }), /no te recuerdo el pago/);
  const otro = await cierraPapas(enviar);
  assert.match(otro, /Voy a mandarle una copia corta de este trato a Luisa/);
  assert.equal(enviar.copias.length, 2);
});

// ---------- 3. Reclamo con los conceptos de la liquidación ----------

test("reclamo: los conceptos salen de la liquidación del agricultor, sin lista fija, y cada uno con su monto", TIEMPO, async () => {
  lectura.liquidacion = {
    kgRecibidos: 9000,
    kgRechazados: 360,
    lineas: [
      { concepto: "Cebolla aceptada", cantidad: 8640, unidad: "kg", precioUnitario: 340, monto: 2937600 },
      { concepto: "Mantención cámara de frío", monto: -40000 },
      { concepto: "Cuota gremio", monto: -15000 },
    ],
    totalPagado: 2882600,
  };
  try {
    const enviar = await conConsentimiento();
    await cierraCebolla(enviar);
    await enviar({ boton: "No" });
    await enviar(await foto());
    const duda = await enviar({ boton: "Sí" });
    // Cada cargo se pregunta por separado.
    assert.match(duda, /"Mantención cámara de frío" por \$40\.000/);
    assert.doesNotMatch(duda, /Cuota gremio/);
    assert.match(await enviar({ boton: "No" }), /"Cuota gremio" por \$15\.000/);
    const revision = await enviar({ boton: "No" });
    assert.match(revision, /Mantención cámara de frío.*Cuota gremio/s);
    const reclamo = await enviar({ boton: "Sí" });
    assert.match(reclamo, /• "Mantención cámara de frío": \$40\.000, que no tengo registrado en el trato/);
    assert.match(reclamo, /• "Cuota gremio": \$15\.000, que no tengo registrado en el trato/);
    assert.match(reclamo, /¿Me puede revisar y aclarar estas diferencias\? Suman \$55\.000\./);
    assert.doesNotMatch(reclamo, /Embalaje/);
    assert.match(reclamo, /Ley 20\.656/);
  } finally {
    delete lectura.liquidacion;
  }
});

test("reclamo: con un solo cobro cita ese concepto tal como aparece en la liquidación", TIEMPO, async () => {
  lectura.liquidacion = {
    kgRecibidos: 9000,
    kgRechazados: 360,
    lineas: [
      { concepto: "Cebolla aceptada", cantidad: 8640, unidad: "kg", precioUnitario: 340, monto: 2937600 },
      { concepto: "Arriendo de jaulas", monto: -32000 },
    ],
    totalPagado: 2905600,
  };
  try {
    const enviar = await conConsentimiento();
    await cierraCebolla(enviar);
    await enviar({ boton: "No" });
    await enviar(await foto());
    await enviar({ boton: "Sí" });
    await enviar({ boton: "No" });
    const reclamo = await enviar({ boton: "Sí" });
    assert.match(reclamo, /descuento de \$32\.000 por "Arriendo de jaulas" que no tengo registrado en el trato/);
  } finally {
    delete lectura.liquidacion;
  }
});

// ---------- 4. Cierre sin preguntas de siembra ----------

test("cierre: al terminar la revisión ya no se pregunta qué piensa sembrar", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await cierraCebolla(enviar);
  await enviar({ boton: "No" });
  await enviar(await foto());
  await enviar({ boton: "Sí" });
  const cuadra = await enviar({ boton: "Sí" });
  assert.match(cuadra, /Todo cuadra con el trato/);
  assert.doesNotMatch(cuadra, /sembrar/);
  assert.deepEqual((await obtenerConversacion(enviar.telefono)).seguimiento.pasos, []);
});

test("cierre: después del reclamo tampoco se pregunta, y un mensaje de ofertas sigue su camino", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await cierraCebolla(enviar);
  await enviar({ boton: "No" });
  await enviar(await foto());
  await enviar({ boton: "Sí" });
  await enviar({ boton: "No" });
  const reclamo = await enviar({ boton: "Sí" });
  assert.match(reclamo, /Ley 20\.656/);
  assert.doesNotMatch(reclamo, /sembrar/);
  assert.match(await enviar(OFERTAS), /cuántos te rechazan/);
});

// ---------- 5. Un nombre de confianza no atrapa otras consultas ----------

test("confianza: una pregunta o una orden en lugar del nombre no queda como nombre y sigue su camino", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await cierraCebolla(enviar);
  assert.match(await enviar({ boton: "Sí" }), /¿Cómo se llama esa persona\?/);
  const otra = await enviar("¿cuánto vendí este mes?");
  assert.doesNotMatch(otra, /WhatsApp de/);
  const c = await obtenerConversacion(enviar.telefono);
  assert.deepEqual(c.seguimiento.pasos, []);
  assert.equal(c.seguimiento.confianza, undefined);
});

test("confianza: el número de otra persona se confirma, y decir que no no anota a nadie", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await cierraCebolla(enviar);
  await enviar({ boton: "Sí" });
  await enviar("Ana Pérez");
  assert.match(await enviar("9 8765 4321"), /Confírmame/);
  assert.match(await enviar({ boton: "No" }), /no anoto a nadie/);
  assert.equal(enviar.copias.length, 0);
  assert.equal((await obtenerConversacion(enviar.telefono)).seguimiento.confianza, undefined);
});
