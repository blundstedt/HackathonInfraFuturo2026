import test from "node:test";
import assert from "node:assert/strict";
import { procesarTurnoV2 } from "../../lib/canal/agente-v2.ts";
import { crearPuertoFalso } from "./dobles/puerto-canal.mjs";

const caso = { id: "venta", producto: "cebolla", ofertas: [], acuerdos: [
  { id: "v1", version: 1, oferta:{ comprador:"Comprador de prueba" } },
  { id: "v2", version: 2, oferta:{ comprador:"Comprador de prueba" } },
] };
function ensayo(temporada) {
  const actor = { canal: "whatsapp", sujeto:"10000000-0000-4000-8000-000000000111" };
  const canal = crearPuertoFalso();
  let indice = 0;
  const deps = { canal, temporada, consentimientoVerificado:true, origenCompartir:"https://ejemplo.test",
    ia: { sintetizar: async e => ({texto:e.hechos}), planificar:() => {throw Error("El enlace jamás debe ir al modelo");} } };
  return async (texto, eventoId = "turno-temporada-"+(++indice)) => {
    const r = await procesarTurnoV2({ eventoId, texto }, actor, {
      ejecutar: async (_actor, cmd) => { assert.equal(cmd.tipo,"consultar");return {ok:true,casos:[caso]}; },
    }, deps);
    return {texto:r.respuestas[0]?.texto,voz:r.respuestas[0]?.voz,estado:r.estado,memoria:canal.memorias.get(actor.sujeto)};
  };
}

test("WhatsApp comparte exclusivamente la versión y campos elegidos tras confirmar, sin leer el token por voz", async () => {
  const emisiones = [];
  const token = "a".repeat(64);
  const decir = ensayo({ emitirConfirmacion: async (_actor,s) => {
    emisiones.push(s); return { ok:true,valor:{token,expiraEn:"2026-12-06T18:30:00Z"} };
  } });
  assert.match((await decir("Compartir acuerdo")).texto,/1\..*versión 2/);
  await decir("1"); await decir("producto y precio");
  assert.deepEqual(emisiones,[]);
  await decir("cancelar");
  await decir("compartir acuerdo"); await decir("1"); await decir("kilos, precio y fecha de pago");
  await decir("parece");
  await decir("mi historial");
  assert.match((await decir("sí")).texto, /pausa/);
  assert.match((await decir("retomar")).texto, /kilos, precio, fecha de pago/);
  assert.deepEqual(emisiones,[]);
  const respuesta = await decir("sí","evento-confirmado");
  assert.deepEqual(emisiones,[{casoId:"venta",acuerdoId:"v2",version:2,campos:["cantidadKg","precio","fechaPago"]}]);
  assert.match(respuesta.texto, /https:\/\/ejemplo\.test\/confirmar-trato\/#a{64}/);
  assert.ok(!respuesta.voz.includes(token));
  assert.ok(!JSON.stringify(respuesta.memoria).includes(token));
  assert.equal((await decir("sí","evento-confirmado")).estado,"duplicado");
  assert.equal(emisiones.length,1);
});

test("consultar y decidir sobre una propuesta no altera las condiciones guardadas",async()=>{
  const decisiones=[];
  const decir=ensayo({
    leerRespuesta: async (_actor,casoId,acuerdoId,version) => {
      assert.deepEqual([casoId,acuerdoId,version],["venta","v1",1]);
      return {ok:true,valor:{version,fecha:"2026-12-06",decision:{tipo:"proponer",propuesta:"Cambiar la fecha de retiro"}}};
    },
    decidirPropuesta:async (_actor,...args)=>{decisiones.push(args);return {ok:true,valor:{}};},
  });
  await decir("ver respuesta del comprador");
  assert.match((await decir("1")).texto,/Cambiar la fecha/);
  await decir("rechazar propuesta");
  assert.equal(decisiones.length,0);
  await decir("sí");
  assert.deepEqual(decisiones,[["venta","v1",1,false]]);
});

test("el plan guiado conserva los escenarios, confirma el guardado y recupera el mismo registro",async()=>{
  let guardado, escrituras=0;
  const decir=ensayo({
    guardarPlan:async (_actor,s)=>{
      assert.equal(s.confirmarGuardado,true);
      assert.equal(s.supuestos.transporte.base,"total_clp");
      assert.deepEqual(s.supuestos.escenarios.base,{kilosEsperados:1000,precioClpKg:300});
      escrituras++;
      guardado={id:"plan-prueba",cultivo:s.cultivo,resultadoMotor:{resultados:[{escenario:"base",margenClp:90000}]}};
      return {ok:true,valor:guardado};
    },
    leerPlan:async(_actor,id)=>{assert.equal(id,guardado.id);return {ok:true,valor:guardado};},
  });
  await decir("Planificar siembra");
  let respuesta;
  for (const dato of ["papas","2","5.000","10","200","100","500","100","1.000","300","1.500","350"]) respuesta=await decir(dato);
  assert.match(respuesta.texto,/¿Guardo este plan/);
  assert.equal(escrituras,0);
  assert.match((await decir("sí")).texto,/plan-prueba/);
  assert.equal(escrituras,1);
  assert.match((await decir("ver mi plan")).texto,/90\.000/);
});
