-- Proyección transaccional del estado que escribe el canal de Vonage.
alter table casos add column clave_trato text;
create unique index casos_agricultor_trato on casos(agricultor_id,clave_trato);
alter table mensajes add column detalle jsonb;
create index mensajes_cronologia on mensajes(agricultor_id,created_at,id);
create table reclamos (
  id uuid primary key default gen_random_uuid(),
  liquidacion_id uuid not null unique references liquidaciones(id),
  concepto text not null,
  monto bigint not null,
  texto text,
  recuperado bigint not null default 0 check (recuperado >= 0),
  created_at timestamptz not null default now()
);
alter table reclamos enable row level security;

create function bot_proyectar_estado() returns trigger language plpgsql
set search_path = public as $$
declare
  actual jsonb := new.estado;
  previo jsonb := case when tg_op='UPDATE' then old.estado else '{}'::jsonb end;
  trato jsonb := actual->'acuerdo';
  pendiente jsonb := actual->'reclamoPendiente';
  id_agricultor uuid;
  id_caso uuid;
  id_liq uuid;
  lectura jsonb;
begin
  if actual->>'consentimiento' is distinct from 'true' then return new; end if;
  insert into agricultores(telefono,consentimiento_at) values(new.telefono,new.actualizado_en)
    on conflict (telefono) do update set consentimiento_at=coalesce(agricultores.consentimiento_at,excluded.consentimiento_at)
    returning id into id_agricultor;
  if trato->>'casoId' is null then return new; end if;
  insert into casos(agricultor_id,clave_trato,producto,estado)
    values(id_agricultor,trato->>'casoId',trato#>>'{oferta,producto}','acordado')
    on conflict (agricultor_id,clave_trato) do update set updated_at=new.actualizado_en
    returning id into id_caso;
  if trato is distinct from previo->'acuerdo' or not exists(select from acuerdos where caso_id=id_caso) then
    perform canal_guardar_acuerdo(id_caso,trato);
  end if;
  if jsonb_array_length(coalesce(actual->'historial','[]')) > jsonb_array_length(coalesce(previo->'historial','[]')) then
    lectura := previo->'lecturaPendiente';
    if lectura is not null then
      insert into liquidaciones(caso_id,datos,confirmada) values(id_caso,
        lectura || jsonb_build_object('casoId',trato->>'casoId','confirmadaPorAgricultor',true),true)
        returning id into id_liq;
      perform canal_guardar_conciliacion(id_caso,id_liq,actual->'ultimaConciliacion');
      update casos set estado='revisado' where id=id_caso;
      if pendiente is not null then
        insert into reclamos(liquidacion_id,concepto,monto) values(id_liq,pendiente->>'concepto',(pendiente->>'monto')::bigint);
      end if;
    end if;
  elsif previo ? 'reclamoPendiente' and pendiente is null and jsonb_array_length(coalesce(actual->'ultimaRespuesta','[]'))=2 then
    update reclamos set texto=actual#>>'{ultimaRespuesta,1,texto}' where liquidacion_id=(
      select id from liquidaciones where caso_id=id_caso order by created_at desc,id desc limit 1);
  end if;
  return new;
end $$;
create trigger bot_estado_panel after insert or update on bot_conversaciones
for each row execute function bot_proyectar_estado();

create view panel_cargos with (security_invoker=true) as
select o.id as observacion_id,o.caso_id,o.liquidacion_id,o.created_at,x.dato
from (select distinct on (liquidacion_id) * from observaciones
      order by liquidacion_id,version desc,created_at desc,id desc) o
cross join lateral jsonb_array_elements(o.conciliacion->'observaciones') x(dato)
where x.dato->>'tipo'='cargo_no_acordado'
   or (x.dato->>'tipo'='diferencia_monto' and x.dato ? 'lineaFuente' and (x.dato->>'diferencia')::numeric>0);

create view panel_metricas with (security_invoker=true) as select
(select count(distinct caso_id) from acuerdos) as tratos_registrados,
(select count(*) from panel_cargos) as cobros_detectados,
(select coalesce(sum(recuperado),0) from reclamos) as total_recuperado;

create view panel_precios with (security_invoker=true) as
select distinct on (producto,mercado,unidad,date_trunc('week',fecha::timestamp))
  producto,mercado,unidad,fecha,precio_promedio,fuente_url,date_trunc('week',fecha::timestamp)::date as semana
from precios_referencia order by producto,mercado,unidad,date_trunc('week',fecha::timestamp),fecha desc;

insert into precios_referencia(producto,mercado,unidad,fecha,precio_promedio,fuente_url) values
('cebolla','Terminal Hortofrutícola Agro Chillán','CLP con IVA por malla de 18 kg, primera calidad','2026-12-04',18000,
'https://www.odepa.gob.cl/wp-content/uploads/2026/12/Boletin_Semanal_Precios_Mayoristas_20261204.pdf#page=5')
on conflict do nothing;

revoke all on reclamos,panel_metricas,panel_cargos,panel_precios from public,anon,authenticated;
grant select,insert,update on reclamos to service_role;
grant select on panel_metricas,panel_cargos,panel_precios,precios_referencia to service_role;

create view panel_eventos with (security_invoker=true) as
select agricultor_id,id,created_at,'mensaje'::text tipo,
       jsonb_build_object('direccion',direccion,'tipo',tipo,'contenido',contenido,'media_path',media_path,'detalle',detalle) datos
from mensajes
union all
select c.agricultor_id,a.id,a.created_at,'trato',a.datos from acuerdos a join casos c on c.id=a.caso_id
union all
select c.agricultor_id,l.id,l.created_at,'liquidacion',l.datos from liquidaciones l join casos c on c.id=l.caso_id
union all
select c.agricultor_id,r.id,r.created_at,'reclamo',to_jsonb(r) from reclamos r
join liquidaciones l on l.id=r.liquidacion_id join casos c on c.id=l.caso_id;
revoke all on panel_eventos from public,anon,authenticated;
grant select on panel_eventos to service_role;
