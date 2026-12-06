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
const telefono = "+12025550138";
const clave = telefono + "-ejemplo";
const trato = { ...pendiente.acuerdo, casoId: clave };
const estado = { consentimiento: true, acuerdo: trato, historial: [] };
const { liquidacion, conciliacion, reclamo } = confirmado;
assert.deepEqual(conciliacion, conciliarLiquidacion(trato, { ...liquidacion, casoId: clave }, [], { cargosConfirmados: true }));
console.log(`begin;
do $prueba$
declare
  asesor uuid := gen_random_uuid();
  caso uuid;
  emitido jsonb;
  huella text := repeat('ab',32);
begin
  insert into bot_conversaciones(telefono,estado) values ('${telefono}',${json(estado)});
  caso := expediente_resolver('${telefono}', '${clave}');
  insert into auth.users(id, role) values (asesor, 'authenticated');
  insert into panel_carteras select asesor, agricultor_id from casos where id=caso;
  if caso is null or (panel_consultar(asesor,'expediente',caso,100,0,null,null) - 'caso_id') is distinct from ${json(pendiente)}
     or expediente_leer(caso) is distinct from ${json(pendiente)} then
    raise exception 'El acuerdo proyectado difiere del ejemplo pendiente';
  end if;
  emitido := comprobante_emitir('${telefono}', '${clave}', huella);
  if (emitido->>'caso_id')::uuid is distinct from caso
     or comprobante_leer(huella) is distinct from ${json(pendiente)} then
    raise exception 'El comprobante debe abrir el mismo trato pendiente';
  end if;
  update bot_conversaciones set estado=${json({...estado,lecturaPendiente:liquidacion})} where telefono='${telefono}';
  update bot_conversaciones set estado=${json({...estado,historial:[{producto:"cebolla"}],ultimaConciliacion:conciliacion,reclamoPendiente:{concepto:reclamo.concepto,monto:reclamo.monto}})} where telefono='${telefono}';
  if expediente_resolver('${telefono}', '${clave}') is distinct from caso
     or (panel_consultar(asesor,'expediente',caso,100,0,null,null) - 'caso_id') is distinct from ${json(confirmado)}
     or expediente_leer(caso) is distinct from ${json(confirmado)}
     or comprobante_leer(huella) is distinct from ${json(confirmado)} then
    raise exception 'Al confirmar, ambos lectores deben ver el ejemplo completo con el mismo UUID';
  end if;
  perform comprobante_revocar(huella);
  if comprobante_leer(huella) is not null then raise exception 'La revocación debe ser inmediata'; end if;
end $prueba$;
rollback;`);
