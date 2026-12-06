// Genera SQL para una base de desarrollo con las migraciones aplicadas.
// node --experimental-strip-types supabase/asesores-desarrollo.mjs UUID_A UUID_B
// Los dos UUID corresponden a cuentas de correo ya creadas en Supabase Auth.
import { readFileSync } from "node:fs";
import { conciliarLiquidacion } from "../lib/motor/index.ts";

const asesores = process.argv.slice(2).map(id => id.toLowerCase());
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;
if (asesores.length !== 2 || new Set(asesores).size !== 2 || asesores.some(id => !uuid.test(id))) {
  throw new Error("Se requieren dos UUID distintos de Supabase Auth.");
}

const caso = JSON.parse(readFileSync(new URL("../../data/casos/caso_cebolla.json", import.meta.url), "utf8"));
const literal = texto => "'" + texto.replaceAll("'", "''") + "'";
const json = valor => literal(JSON.stringify(valor)) + "::jsonb";
const personas = [
  {
    id: "27d73af9-676d-4dad-a254-bdacaed73f34",
    telefono: "+12025550151",
    nombre: "María Torres (prueba)",
    comuna: "San Carlos",
    tratos: [
      { clave: "asesores-desarrollo-pendiente", oferta: caso.ofertas[0], estado: "pendiente" },
      { clave: "asesores-desarrollo-cargo", oferta: caso.ofertas[1], estado: "confirmando_cargo" },
    ],
  },
  {
    id: "e3d5d29b-d14c-4af9-bf0d-c9f8807960e5",
    telefono: "+12025550152",
    nombre: "José Rivas (prueba)",
    comuna: "Bulnes",
    tratos: [
      { clave: "asesores-desarrollo-reclamo", oferta: caso.ofertas[1], estado: "revisado" },
    ],
  },
];

function proyectar({ clave, oferta, estado }, telefono) {
  const acuerdo = {
    casoId: clave,
    oferta,
    volumenKg: caso.volumenKg,
    fecha: "2026-12-01",
    version: 1,
  };
  const base = { consentimiento: true, acuerdo, ofertas: caso.ofertas, rechazoSupuesto: 0.04, historial: [] };
  const sql = [`insert into public.bot_conversaciones(telefono, estado)
    values (${literal(telefono)}, ${json({ ...base, estado: "acordado" })})
    on conflict (telefono) do update set estado = excluded.estado, actualizado_en = clock_timestamp();`];
  if (estado === "pendiente") return sql.join("\n  ");

  const lecturaPendiente = { ...caso.liquidacionB, casoId: clave, confirmadaPorAgricultor: false };
  const lectura = { ...base, lecturaPendiente };
  const paso = datos => `update public.bot_conversaciones set estado = ${json(datos)},
    actualizado_en = clock_timestamp() where telefono = ${literal(telefono)};`;
  const liquidacion = { ...lecturaPendiente, confirmadaPorAgricultor: true };
  const cargosEnDuda = conciliarLiquidacion(acuerdo, liquidacion, caso.ofertas).observaciones
    .filter(o => o.tipo === "dato_faltante" && o.encontrado !== undefined)
    .map(({ concepto, encontrado }) => ({ concepto, monto: encontrado }));
  sql.push(paso({ ...lectura, estado: "confirmando_liquidacion" }));
  sql.push(paso({ ...lectura, estado: "confirmando_cargo", cargosEnDuda }));
  if (estado === "confirmando_cargo") return sql.join("\n  ");

  const ultimaConciliacion = conciliarLiquidacion(acuerdo, liquidacion, caso.ofertas, { cargosConfirmados: true });
  const cargo = ultimaConciliacion.observaciones.find(o => o.tipo === "cargo_no_acordado");
  if (!cargo || cargo.diferencia <= 0) throw new Error("El caso dorado debe tener un cargo no acordado.");
  const comprador = oferta.comprador.nombre;
  const historial = [{
    fecha: "2026-12-06T00:00:00Z",
    producto: oferta.producto,
    comprador,
    volumenKg: acuerdo.volumenKg,
    netoPagado: liquidacion.totalPagado,
    cobrosNoAcordados: cargo.diferencia,
  }];
  const auditado = { ...base, historial, ultimaConciliacion };
  sql.push(paso({
    ...auditado,
    estado: "ofreciendo_reclamo",
    reclamoPendiente: { comprador, concepto: cargo.concepto, monto: cargo.diferencia },
  }));
  sql.push(paso({
    ...auditado,
    estado: "inicio",
    ultimaRespuesta: [
      { tipo: "texto", texto: "Guardé el borrador del reclamo de prueba." },
      { tipo: "texto", texto: `Solicito revisar el descuento por ${cargo.concepto.toLowerCase()} y devolver la diferencia.` },
    ],
  }));
  return sql.join("\n  ");
}

console.log("\\set ON_ERROR_STOP on\nbegin;");
for (const [i, { id, telefono, nombre, comuna, tratos }] of personas.entries()) {
  const asesor = literal(asesores[i]);
  const agricultor = literal(id);
  console.log(`do $seed$
declare
  agregado uuid;
begin
  if not exists (select from auth.users where id = ${asesor} and role = 'authenticated'
      and email_confirmed_at is not null and is_anonymous is false) then
    raise exception 'El asesor % debe tener una cuenta de correo confirmada', ${asesor};
  end if;
  insert into public.agricultores (id, telefono, nombre, comuna, consentimiento_at)
    values (${agricultor}, ${literal(telefono)}, ${literal(nombre)}, ${literal(comuna)}, clock_timestamp())
    on conflict (telefono) do nothing returning id into agregado;
  if agregado is null then
    if not exists (select from public.agricultores where id = ${agricultor} and telefono = ${literal(telefono)})
        or not exists (select from public.panel_carteras where agricultor_id = ${agricultor} and asesor_id = ${asesor})
        or exists (select from public.panel_carteras where agricultor_id = ${agricultor} and asesor_id <> ${asesor}) then
      raise exception 'El agricultor de prueba ya existe con otro identificador o cartera';
    end if;
    return;
  end if;
  if exists (select from public.bot_conversaciones where telefono = ${literal(telefono)}) then
    raise exception 'El teléfono de prueba ya tiene una conversación';
  end if;
  ${tratos.map(trato => proyectar(trato, telefono)).join("\n  ")}
  insert into public.panel_carteras (asesor_id, agricultor_id) values (${asesor}, ${agricultor});
end $seed$;`);
}
console.log("commit;");
