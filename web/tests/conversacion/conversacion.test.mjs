// Pruebas de conversación de punta a punta: llaman a procesarMensaje (lib/canal) sin WhatsApp ni servidor.
// Uso (desde web/):
//   npm run test:conversacion                            -> IA simulada (determinista, sin red)
//   IA_REAL=1 npm run test:conversacion                  -> IA real; lee las keys de web/.env.local (o ENV_FILE)
//   (PowerShell: $env:IA_REAL="1"; npm run test:conversacion)
// La conversación se guarda en un JSON temporal: nunca toca Supabase. Las pruebas marcadas "todo" son de
// lenguaje natural y dependen de interpretarMensaje: si fallan se informan pero no rompen la batería.
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { mkdtemp, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { OFERTAS, OFERTAS_HABLADAS, audio } from "./fixtures.mjs";

const IA_REAL = process.env.IA_REAL === "1";
if (IA_REAL) {
  const archivoEnv = process.env.ENV_FILE ?? new URL("../../.env.local", import.meta.url);
  if (existsSync(archivoEnv)) process.loadEnvFile(archivoEnv);
}
for (const k of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "CROMA_API_KEY", "VERCEL"]) delete process.env[k];
process.chdir(await mkdtemp(path.join(tmpdir(), "acordao-pruebas-")));

register("./cargador.mjs", import.meta.url);
const { procesarMensaje } = await import("../../lib/canal/index.ts");

const TIEMPO = { timeout: IA_REAL ? 180_000 : 10_000 };
const PENDIENTE = "lenguaje natural: depende de interpretarMensaje";
let n = 0;

function chat() {
  const telefono = `prueba-${process.pid}-${++n}`;
  return async (entrada) => {
    const datos = typeof entrada === "string" ? { texto: entrada } : entrada;
    const r = await procesarMensaje({ telefono, ...datos });
    return r.map((x) => x.texto ?? x.pie ?? "").join("\n");
  };
}

// Deja la conversación con consentimiento dado y la comparación de la cebolla hecha (9.000 kg, 4% de rechazo).
async function hastaComparacion(enviar) {
  await enviar("hola");
  await enviar({ boton: "Sí" });
  assert.match(await enviar(OFERTAS), /cuántos te rechazan/);
  return enviar("4");
}

async function hastaTrato(enviar) {
  await hastaComparacion(enviar);
  assert.match(await enviar({ boton: "Sí" }), /Anotado el trato con Valle Sur/);
}

const foto = async () => {
  const png = await readFile(new URL("../../lib/ia/fixtures/liquidacion-cebolla.png", import.meta.url));
  return { imagen: { base64: png.toString("base64"), mimeType: "image/png" } };
};

// ---------- Caso dorado ----------

test("cebolla: comparación con 4% de rechazo y umbral de unos 530 kilos (5,88%)", TIEMPO, async () => {
  const comp = await hastaComparacion(chat());
  assert.match(comp, /Te conviene Valle Sur: te deja \$2\.757\.600, \$57\.600 más que Don Pato \(\$2\.700\.000\)/);
  assert.match(comp, /Calculé con 360 kilos rechazados/);
  assert.match(comp, /más de unos 530 kilos, te conviene más Don Pato/);
});

test("rechazo desconocido: presenta el 4% como un supuesto para comparar", TIEMPO, async () => {
  const enviar = chat();
  await enviar("hola");
  await enviar({ boton: "Sí" });
  await enviar(OFERTAS);
  const resultado = await enviar("no sé");
  assert.match(resultado, /supuse un rechazo de 4 de cada 100 kilos/);
  assert.match(resultado, /Te conviene Valle Sur/);
});

test("cebolla: con flete de $250.000 conviene Don Pato y el umbral baja a unos 320 kilos (3,59%)", TIEMPO, async () => {
  const enviar = chat();
  await hastaComparacion(enviar);
  const r = await enviar("el flete subió a 250 mil");
  assert.match(r, /Flete actualizado a \$250\.000/);
  assert.match(r, /Te conviene Don Pato: te deja \$2\.700\.000/);
  assert.match(r, /Valle Sur te convendría solo si te rechazan menos de unos 320 kilos/);
});

test("cebolla: foto de la liquidación, cobro de embalaje de $86.400 y reclamo", TIEMPO, async () => {
  const enviar = chat();
  await hastaTrato(enviar);
  assert.match(await enviar("mi acuerdo"), /Valle Sur.*9\.000 kg a \$340 el kilo, flete tuyo de \$180\.000, pagan solo lo aceptado/);

  const lectura = await enviar(await foto());
  assert.match(lectura, /Recibidos 9\.000 kg, rechazados 360 kg/);
  assert.match(lectura, /Total pagado: \$2\.851\.200/);

  assert.match(await enviar({ boton: "Sí" }), /Embalaje.*\$86\.400.*¿Habías acordado ese cobro con Valle Sur\?/s);
  const revision = await enviar({ boton: "No" });
  assert.match(revision, /\$86\.400/);
  assert.match(revision, /te habría convenido más Don Pato: te habría dejado \$2\.700\.000, y con Valle Sur te quedan \$2\.671\.200/);
  assert.doesNotMatch(revision, /\[SIMULADO\]|Copia enviada|persona de confianza/);

  const reclamo = await enviar({ boton: "Sí" });
  assert.match(reclamo, /descuento de \$86\.400 por "(Descuento )?Embalaje"/);
  assert.match(reclamo, /flete de mi cargo de \$180\.000/);
  assert.match(reclamo, /Ley 20\.656/);

  assert.match(await enviar("¿cuánto me pagaron este mes?"), /\$2\.851\.200 en 1 venta/);
});

test("cebolla: si el embalaje estaba acordado, queda pendiente verificar comprador y flete", TIEMPO, async () => {
  const enviar = chat();
  await hastaTrato(enviar);
  await enviar(await foto());
  await enviar({ boton: "Sí" });
  const revision = await enviar({ boton: "Sí" });
  assert.match(revision, /No encontré cobros de más/);
  assert.match(revision, /Falta un RUT válido/);
  assert.match(revision, /Falta confirmar si el flete/);
});

test("foto antes de tener trato: pide primero las ofertas", TIEMPO, async () => {
  const enviar = chat();
  await enviar("hola");
  await enviar({ boton: "Sí" });
  assert.match(await enviar(await foto()), /Primero cuéntame el trato/);
});

// ---------- Consentimiento ----------

test("consentimiento: el primer mensaje pide aceptar y nada avanza sin el sí", TIEMPO, async () => {
  const enviar = chat();
  assert.match(await enviar("hola"), /¿Aceptas\?/);
  assert.match(await enviar("mi acuerdo"), /¿Aceptas\?/);
  assert.match(await enviar({ boton: "No" }), /Si cambias de idea/);
  assert.match(await enviar({ boton: "Sí" }), /Mándame las ofertas/);
});

test("consentimiento: un audio con las ofertas antes del sí se atiende al aceptar", TIEMPO, async () => {
  const enviar = chat();
  assert.match(await enviar({ audio: audio(OFERTAS) }), /¿Aceptas\?/);
  const r = await enviar({ boton: "Sí" });
  assert.match(r, /Ahora reviso lo que me mandaste/);
  assert.match(r, /cuántos te rechazan/);
});

test("consentimiento: un texto largo antes del sí también se guarda", TIEMPO, async () => {
  const enviar = chat();
  await enviar(OFERTAS);
  assert.match(await enviar("sí"), /Ahora reviso lo que me mandaste[\s\S]*cuántos te rechazan/);
});

test("consentimiento escrito: \"ya po\"", TIEMPO, async () => {
  const enviar = chat();
  await enviar("hola");
  assert.match(await enviar("ya po"), /Mándame las ofertas/);
});

test("consentimiento escrito: \"no po\"", TIEMPO, async () => {
  const enviar = chat();
  await enviar(OFERTAS);
  assert.match(await enviar("no po"), /Si cambias de idea/);
  assert.match(await enviar("sí"), /Mándame las ofertas/);
});

// ---------- Sí / no en lenguaje natural ----------

test("cerrar el trato escribiendo \"sí\"", TIEMPO, async () => {
  const enviar = chat();
  await hastaComparacion(enviar);
  assert.match(await enviar("sí"), /Anotado el trato con Valle Sur/);
});

test("cerrar el trato con \"dale nomás\"", TIEMPO, async () => {
  const enviar = chat();
  await hastaComparacion(enviar);
  assert.match(await enviar("dale nomás"), /Anotado el trato con Valle Sur/);
});

test("elegir otro comprador escribiendo \"con Don Pato\"", TIEMPO, async () => {
  const enviar = chat();
  await hastaComparacion(enviar);
  assert.match(await enviar("con Don Pato"), /Anotado el trato con Don Pato/);
});

test("no querer el reclamo con \"no po\"", TIEMPO, async () => {
  const enviar = chat();
  await hastaTrato(enviar);
  await enviar(await foto());
  await enviar({ boton: "Sí" });
  await enviar({ boton: "No" });
  assert.match(await enviar("no po"), /Si cambias de idea/);
});

test("cobro no acordado respondido con \"nunca me dijeron\"", TIEMPO, async () => {
  const enviar = chat();
  await hastaTrato(enviar);
  await enviar(await foto());
  await enviar({ boton: "Sí" });
  assert.match(await enviar("nunca me dijeron"), /te habría convenido más Don Pato/);
});

// ---------- Números dichos con palabras ----------

test("ofertas dichas con palabras (\"nueve mil kilos\", \"cinco cuatro la malla\", \"ciento ochenta lucas\")", TIEMPO, async () => {
  const enviar = chat();
  await enviar("hola");
  await enviar({ boton: "Sí" });
  assert.match(await enviar({ audio: audio(OFERTAS_HABLADAS) }), /cuántos te rechazan/);
  const comp = await enviar("cuatro de cada cien");
  assert.match(comp, /Te conviene Valle Sur: te deja \$2\.757\.600/);
  assert.match(comp, /más de unos 530 kilos/);
});

test("rechazo dicho con palabras: \"cinco de cada cien\"", TIEMPO, async () => {
  const enviar = chat();
  await enviar("hola");
  await enviar({ boton: "Sí" });
  await enviar(OFERTAS);
  // 5% de 9.000 = 450 kilos rechazados.
  assert.match(await enviar("cinco de cada cien"), /Calculé con 450 kilos rechazados/);
});

test("flete corregido con palabras: \"el flete subió a doscientos cincuenta lucas\"", TIEMPO, async () => {
  const enviar = chat();
  await hastaComparacion(enviar);
  const r = await enviar("el flete subió a doscientos cincuenta lucas");
  assert.match(r, /Te conviene Don Pato/);
  assert.match(r, /menos de unos 320 kilos/);
});

// ---------- Correcciones, preguntas y comandos ----------

test("corrección: \"no, eran ocho mil\" recalcula con 8.000 kilos", TIEMPO, async () => {
  const enviar = chat();
  await hastaComparacion(enviar);
  const r = await enviar("no, eran ocho mil");
  // 4% de 8.000 = 320 kilos. El flete no cambia con los kilos, así que el umbral sube a ~5,1%: unos 410 kilos.
  assert.match(r, /Calculé con 320 kilos rechazados/);
  assert.match(r, /más de unos 410 kilos/);
});

test("pregunta libre: \"¿y por qué no Don Pato?\" responde sin perder el trato en curso", TIEMPO, async () => {
  const enviar = chat();
  await hastaComparacion(enviar);
  const r = await enviar("¿y por qué no Don Pato?");
  assert.match(r, /Don Pato/);
  assert.match(r, /\$2\.700\.000/);
  assert.doesNotMatch(r, /Te conviene Valle Sur: te deja/, "no debe repetir la comparación entera");
  assert.match(await enviar({ boton: "Sí" }), /Anotado el trato con Valle Sur/);
});

test("repetir: vuelve a mandar la última respuesta", TIEMPO, async () => {
  const enviar = chat();
  const comp = await hastaComparacion(enviar);
  assert.equal(await enviar("repetir"), comp);
});

test("repetir con \"otra vez\"", TIEMPO, async () => {
  const enviar = chat();
  const comp = await hastaComparacion(enviar);
  assert.equal(await enviar("otra vez"), comp);
});

test("repetir la lectura de la foto con el botón", TIEMPO, async () => {
  const enviar = chat();
  await hastaTrato(enviar);
  const lectura = await enviar(await foto());
  assert.match(await enviar({ boton: "Repetir" }), /Total pagado: \$2\.851\.200/);
  assert.match(lectura, /¿Está bien\?/);
});

test("\"mi acuerdo\" sin trato y con trato", TIEMPO, async () => {
  const enviar = chat();
  await enviar("hola");
  await enviar({ boton: "Sí" });
  assert.match(await enviar("mi acuerdo"), /Todavía no tienes un trato anotado/);
  await enviar(OFERTAS);
  await enviar("4");
  await enviar({ boton: "Sí" });
  assert.match(await enviar("mi acuerdo"), /Tu trato con Valle Sur/);
});

test("reiniciar: borra todo y vuelve a pedir consentimiento", TIEMPO, async () => {
  const enviar = chat();
  await hastaTrato(enviar);
  assert.match(await enviar("reiniciar"), /Conversación reiniciada/);
  assert.match(await enviar("mi acuerdo"), /¿Aceptas\?/);
});

test("empezar de nuevo con \"empecemos de nuevo\"", TIEMPO, async () => {
  const enviar = chat();
  await hastaTrato(enviar);
  await enviar("empecemos de nuevo");
  assert.doesNotMatch(await enviar("mi acuerdo"), /Tu trato con Valle Sur/);
});
