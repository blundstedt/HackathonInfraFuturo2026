import assert from "node:assert/strict";
import test from "node:test";
import { crearServicioTemporada } from "./temporada.ts";

const actor = { canal:"panel", sujeto:"22840000-0000-4000-8000-000000000001" };
const escenario = { kilosEsperados:100, precioClpKg:500 };
const supuestos = { hectareas:1, fijosClp:1700, variablesClpKg:15, transporte:{base:"total_clp",valor:100}, comercializacion:{base:"clp_por_kg",valor:3},
  escenarios:{ conservador:escenario, base:escenario, optimista:escenario } };
const guardar = { idempotencia:"guardar-1", cultivo:"Peras", supuestos, confirmarGuardado:true };

test("plan explícito guarda el cálculo del motor con unidades. Parcial conserva faltantes y una simulación no escribe", async t => {
  const anterior = process.env.COMERCIAL_V2;
  process.env.COMERCIAL_V2 = "1";
  t.after(() => { if (anterior === undefined) delete process.env.COMERCIAL_V2; else process.env.COMERCIAL_V2 = anterior; });
  const llamadas = [];
  const servicio = crearServicioTemporada(async (nombre, args) => {
    llamadas.push({nombre,args});
    return { ok:true, valor: { cultivo:args.p_cultivo, supuestos:args.p_supuestos, resultadoMotor:args.p_resultado } };
  });
  const resultado = await servicio.guardarPlan(actor, guardar);
  assert.equal(resultado.valor.resultadoMotor.resultados[1].margenClp,46400);
  assert.deepEqual(resultado.valor.supuestos, supuestos);
  assert.equal(llamadas[0].nombre,"temporada_guardar_plan");
  const parcial = await servicio.guardarPlan(actor,{...guardar,supuestos:{hectareas:1}});
  assert.deepEqual(parcial.valor.resultadoMotor.faltantes,["costos fijos en CLP"]);
  for (const solicitud of [
    {...guardar,confirmarGuardado:false}, {...guardar,supuestos:{hectareas:-1}}, {...guardar,supuestos:{resultadoMotor:{}}},
    {...guardar,supuestos:{transporte:{base:"toneladas",valor:2}}}, {...guardar,supuestos:{escenarios:{base:{precioClpKg:null}}}},
  ]) assert.equal((await servicio.guardarPlan(actor,solicitud)).ok,false);
  assert.equal((await servicio.guardarPlan({...actor,canal:"simulador"},guardar)).codigo,"no_auth");
  assert.equal(llamadas.length,2);
});

test("temporada filtra pagos por sus fechas y distingue todos los abonos de aquellos con respaldo real",async t => {
  const anterior=process.env.COMERCIAL_V2;
  process.env.COMERCIAL_V2="1";
  t.after(() => { if (anterior===undefined) delete process.env.COMERCIAL_V2; else process.env.COMERCIAL_V2=anterior; });
  const fecha="2026-02-01";
  const caso={ id:"a", estado:"acordado", acuerdos:[{version:1,fecha,oferta:{comprador:"Valle",cargos:[]}}], ofertas:[], entregas:[], liquidaciones:[], evidencias:[{id:"e"}], diferencias:[],
    pagos:[{id:"1",fecha,monto:100,estado:"informado",evidenciaIds:[]},{id:"2",fecha,monto:60,estado:"confirmado",evidenciaIds:["e"]},
      {id:"3",fecha:"2026-01-10",monto:15,estado:"informado",evidenciaIds:[]}]};
  let llamadas=0;
  const servicio=crearServicioTemporada(async (_nombre,args) => {
    llamadas++;
    assert.equal(args.p_sujeto,actor.sujeto);
    return {ok:true,valor:{casos:[caso],cursor:"a"}};
  });
  const pagina=await servicio.consultarTemporada(actor,{desde:fecha});
  assert.equal(pagina.valor.cursor,"a");
  assert.equal(pagina.valor.filas[0].pagosInformados,160);
  assert.equal(pagina.valor.filas[0].pagosDocumentados,60);
  for (const f of [{desde:"2026-02-31"},{desde:"2026-03-01",hasta:"2026-01-01"},{limite:101},{cursor:" "},{sujeto:"otra-persona"}]) {
    assert.equal((await servicio.consultarTemporada(actor,f)).codigo,"invalid");
  }
  assert.equal(llamadas,1);
});
