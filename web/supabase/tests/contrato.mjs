// Genera una prueba SQL que reproduce las dos respuestas publicadas en el contrato.
import assert from "node:assert/strict";
import { conciliarLiquidacion } from "../../lib/motor/index.ts";
import { readFileSync } from "node:fs";
const contrato = readFileSync(new URL("../EXPEDIENTE.md", import.meta.url), "utf8");
const ejemplos = Array.from(contrato.matchAll(/^`{3}json\r?\n([\s\S]*?)\r?\n`{3}/gm), m => JSON.parse(m[1]));
assert.equal(ejemplos.length, 2);
const [{ caso_id: uuidPendiente, ...pendiente }, { caso_id: uuidConfirmado, ...confirmado }] = ejemplos;
assert.equal(uuidPendiente, uuidConfirmado);
const json = valor => "'" + JSON.stringify(valor).replaceAll("'", "''") + "'::jsonb";
const telefonoCanal = "+12025550138";
const clave = telefonoCanal + "-ejemplo";
const trato = { ...pendiente.acuerdo, casoId: clave };
const estado = { consentimiento: true, acuerdo: trato, historial: [] };
const { liquidacion, conciliacion, reclamo } = confirmado;
const actual = conciliarLiquidacion(trato, { ...liquidacion, casoId: clave }, [], { cargosConfirmados: true });
// El expediente V1 puede convivir con campos adicionales de auditoría del motor V2.
for (const [campo, esperado] of Object.entries(conciliacion)) assert.deepEqual(actual[campo], esperado);
console.log(`begin;
do $prueba$
declare
  titular uuid;
  ajeno uuid := gen_random_uuid();
  caso uuid;
  emitido jsonb;
  huella text := repeat('ab',32);
begin
  insert into bot_conversaciones(telefono,estado) values ('${telefonoCanal}',${json(estado)});
  caso := expediente_resolver('${telefonoCanal}', '${clave}');
  if not panel_wa_emitir('${telefonoCanal}', repeat('7e',32))
     or not panel_wa_canjear(repeat('7e',32), repeat('7f',32)) then
    raise exception 'No se pudo abrir la sesión de WhatsApp del titular';
  end if;
  titular := panel_wa_resolver(repeat('7f',32));
  if caso is null or (panel_personal_consultar(titular,'expediente',caso,100,0,null,null) - 'caso_id') is distinct from ${json(pendiente)}
     or expediente_leer(caso) is distinct from ${json(pendiente)} then
    raise exception 'El acuerdo proyectado difiere del ejemplo pendiente';
  end if;
  if panel_personal_consultar(ajeno,'expediente',caso,100,0,null,null) is not null then
    raise exception 'El expediente pendiente apareció en el historial de otro teléfono';
  end if;
  emitido := comprobante_emitir('${telefonoCanal}', '${clave}', huella);
  if (emitido->>'caso_id')::uuid is distinct from caso
     or comprobante_leer(huella) is distinct from ${json(pendiente)} then
    raise exception 'El comprobante debe abrir el mismo trato pendiente';
  end if;
  update bot_conversaciones set estado=${json({...estado,lecturaPendiente:liquidacion})} where telefono='${telefonoCanal}';
  update bot_conversaciones set estado=${json({...estado,historial:[{producto:"cebolla"}],ultimaConciliacion:conciliacion,reclamoPendiente:{concepto:reclamo.concepto,monto:reclamo.monto}})} where telefono='${telefonoCanal}';
  if expediente_resolver('${telefonoCanal}', '${clave}') is distinct from caso
     or (panel_personal_consultar(titular,'expediente',caso,100,0,null,null) - 'caso_id') is distinct from ${json(confirmado)}
     or expediente_leer(caso) is distinct from ${json(confirmado)}
     or comprobante_leer(huella) is distinct from ${json(confirmado)} then
    raise exception 'Al confirmar, ambos lectores deben ver el ejemplo completo con el mismo UUID';
  end if;
  perform comprobante_revocar(huella);
  if comprobante_leer(huella) is not null
     or (panel_personal_consultar(titular,'expediente',caso,100,0,null,null) - 'caso_id') is distinct from ${json(confirmado)}
     or panel_personal_consultar(ajeno,'expediente',caso,100,0,null,null) is not null then
    raise exception 'Revocar el enlace debe conservar el expediente disponible sólo para su titular';
  end if;
end $prueba$;
rollback;`);
