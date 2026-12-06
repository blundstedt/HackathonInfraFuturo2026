import { readFileSync } from "node:fs";
import { conciliarLiquidacion } from "../lib/motor/index.ts";

const fixture = JSON.parse(readFileSync(new URL("../../data/casos/caso_cebolla.json", import.meta.url), "utf8"));
const personas = [
  ["Luis Muñoz", "San Carlos"], ["Elena Rojas", "Chillán Viejo"],
  ["Rosa Vidal", "Bulnes"], ["Manuel Salas", "San Ignacio"],
  ["Ana Soto", "Coihueco"], ["Pedro Leiva", "Ñiquén"],
];
const literal = (x) => "'" + String(x).replaceAll("'", "''") + "'";
const json = (x) => literal(JSON.stringify(x)) + "::jsonb";

console.log("begin;");
for (const [i, [nombre, comuna]] of personas.entries()) {
  const clave = "demo-acordao-" + (i + 1);
  const fecha = `2026-11-${20 + i}T14:00:00Z`;
  const oferta = { ...fixture.ofertas[1], plazoPagoDias: 7 };
  const acuerdo = { casoId: clave, oferta, volumenKg: fixture.volumenKg, version: 1, fecha };
  const liquidacion = { ...fixture.liquidacionB, casoId: clave, confirmadaPorAgricultor: true };
  if (i % 2) {
    liquidacion.lineas = liquidacion.lineas.slice(0, 1);
    liquidacion.totalPagado = liquidacion.lineas[0].monto;
  }
  const auditoria = conciliarLiquidacion(acuerdo, liquidacion, fixture.ofertas, { cargosConfirmados: true });
  const cargo = auditoria.observaciones.find(o => o.tipo === "cargo_no_acordado");
  console.log(`do $$ declare a uuid; c uuid; l uuid; f timestamptz := ${literal(fecha)}; begin
    insert into agricultores(telefono,nombre,comuna,consentimiento_at,created_at)
    values(${literal(clave)},${literal(nombre)},${literal(comuna)},f,f)
    on conflict(telefono) do nothing returning id into a;
    if a is null then return; end if;
    insert into casos(agricultor_id,clave_trato,producto,estado,created_at)
    values(a,${literal(clave)},'cebolla','${i === 5 ? "acordado" : "revisado"}',f) returning id into c;
    perform canal_guardar_acuerdo(c,${json(acuerdo)});
    update acuerdos set created_at=f where caso_id=c;
    insert into mensajes(agricultor_id,caso_id,direccion,tipo,contenido,created_at) values
    (a,c,'entrante','texto','Cierro con Valle Sur.',f-interval '1 minute'),
    (a,c,'saliente','texto','Guardé tu trato con Valle Sur.',f);`);
  if (i < 5) {
    console.log(`insert into liquidaciones(caso_id,datos,confirmada,created_at)
      values(c,${json(liquidacion)},true,f+interval '7 days') returning id into l;
      perform canal_guardar_conciliacion(c,l,${json(auditoria)});`);
    if (cargo) console.log(`insert into reclamos(liquidacion_id,concepto,monto,recuperado,created_at,texto)
      values(l,${literal(cargo.concepto)},${cargo.diferencia},${i === 2 ? cargo.diferencia : 0},f+interval '7 days 1 minute',
      'Solicito revisar el descuento de embalaje y devolver la diferencia acordada.');`);
  }
  console.log("end $$;");
}
console.log("commit;");
