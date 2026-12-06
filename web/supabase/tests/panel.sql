-- Ejecutar tras 0011, con un rol administrador. Para probar el antiguo panel de
-- asesores, ejecutar git show d472a3e:web/supabase/tests/panel.sql sobre un esquema
-- histórico que tenga 0001–0010 sin aplicar 0011.
begin;

insert into auth.users(id, role, phone, phone_confirmed_at) values
  ('c0110000-0000-4000-8000-000000000001','authenticated','12025550121',now()),
  ('c0110000-0000-4000-8000-000000000002','authenticated','+12025550122',now()),
  ('c0110000-0000-4000-8000-000000000003','authenticated','+12025550123',now()),
  ('c0110000-0000-4000-8000-000000000004','authenticated',null,null),
  ('c0110000-0000-4000-8000-000000000005','authenticated','12025550124',null);
insert into agricultores(id, telefono, nombre, consentimiento_at) values
  ('c0120000-0000-4000-8000-000000000001','+12025550121','Panel fixture A',now()),
  ('c0120000-0000-4000-8000-000000000002','+12025550122','Panel fixture B',now()),
  ('c0120000-0000-4000-8000-000000000003','demo-acordao-panel-fixture','Panel fixture demo',now()),
  ('c0120000-0000-4000-8000-000000000004','sim:c0120000-0000-4000-8000-000000000004','Panel fixture sim',now()),
  ('c0120000-0000-4000-8000-000000000005','demo','Panel fixture legacy',now()),
  ('c0120000-0000-4000-8000-000000000006','+12025550124','Panel fixture sin verificar',now()),
  ('c0120000-0000-4000-8000-000000000007','+12025550125','Panel fixture sin usuario',now());
insert into panel_carteras(asesor_id, agricultor_id) values
  ('c0110000-0000-4000-8000-000000000001','c0120000-0000-4000-8000-000000000002'),
  ('c0110000-0000-4000-8000-000000000001','c0120000-0000-4000-8000-000000000003'),
  ('c0110000-0000-4000-8000-000000000001','c0120000-0000-4000-8000-000000000004'),
  ('c0110000-0000-4000-8000-000000000001','c0120000-0000-4000-8000-000000000005'),
  ('c0110000-0000-4000-8000-000000000004','c0120000-0000-4000-8000-000000000001'),
  ('c0110000-0000-4000-8000-000000000005','c0120000-0000-4000-8000-000000000006');

do $$
declare
  a uuid;
  c uuid;
  l uuid;
  clave text;
begin
  for a in select id from agricultores where id::text like 'c0120000-0000-4000-8000-%' loop
    clave := 'bot-no-publicar-' || a::text;
    c := replace(a::text,'c012','c013')::uuid;
    insert into casos(id,agricultor_id,clave_trato,estado,producto) values(c,a,clave,'revisado','cebolla');
    perform canal_guardar_acuerdo(c,jsonb_build_object(
      'casoId',clave,'version',1,'volumenKg',90,'fecha','2026-12-06T00:00:00Z',
      'oferta','{"comprador":{"nombre":"Fixture panel"},"producto":"cebolla","precioUnitario":340,"cargosDeclarados":[]}'::jsonb
    ));
    insert into liquidaciones(caso_id,datos,confirmada) values(c,jsonb_build_object(
      'casoId',clave,'kgRecibidos',90,'kgRechazados',0,'totalPagado',90,
      'lineas','[{"concepto":"embalaje","monto":-10}]'::jsonb,'confirmadaPorAgricultor',true
    ),true) returning id into l;
    perform canal_guardar_conciliacion(c,l,
      '{"netoEsperado":100,"netoPagado":90,"observaciones":[{"concepto":"embalaje","tipo":"cargo_no_acordado","diferencia":10}]}'::jsonb);
    insert into reclamos(liquidacion_id,concepto,monto,recuperado) values(l,'embalaje',10,5);
    insert into mensajes(agricultor_id,caso_id,direccion,tipo,contenido) values(a,c,'entrante','texto','Fixture conversación');
  end loop;
end $$;

insert into mensajes(agricultor_id,caso_id,direccion,tipo,contenido) values
  ('c0120000-0000-4000-8000-000000000001',null,'entrante','texto','Mensaje propio sin trato'),
  ('c0120000-0000-4000-8000-000000000002',null,'entrante','texto','Mensaje ajeno sin trato'),
  ('c0120000-0000-4000-8000-000000000001','c0130000-0000-4000-8000-000000000002','entrante','texto','Mensaje de trato ajeno');

-- Una observación histórica puede tener dos claves foráneas válidas que discrepan.
with lectura_ajena as (
  insert into liquidaciones(caso_id,datos)
  values('c0130000-0000-4000-8000-000000000002','{}'::jsonb) returning id
)
insert into observaciones(caso_id,liquidacion_id,conciliacion)
select 'c0130000-0000-4000-8000-000000000001', id,
  '{"observaciones":[{"concepto":"cargo de liquidación ajena","tipo":"cargo_no_acordado","diferencia":1000}]}'::jsonb
from lectura_ajena;

do $$
declare
  firma text := 'public.panel_personal_consultar(uuid,text,uuid,integer,bigint,text,date)';
begin
  if has_function_privilege('anon',firma,'execute') or has_function_privilege('authenticated',firma,'execute')
    or has_table_privilege('authenticated','public.panel_carteras','select,insert')
    or has_schema_privilege('authenticated','panel_identidad','usage')
    or has_table_privilege('service_role','panel_identidad.usuarios','select,insert')
    or has_table_privilege('service_role','public.panel_carteras','select')
    or to_regprocedure('public.panel_consultar(uuid,text,uuid,integer,bigint,text,date)') is not null then
    raise exception 'El cliente puede consultar el alcance o ejecutar el RPC';
  end if;
end $$;

set local role service_role;
do $$
declare
  ana uuid := 'c0110000-0000-4000-8000-000000000001';
  bea uuid := 'c0110000-0000-4000-8000-000000000002';
  vacio uuid := 'c0110000-0000-4000-8000-000000000003';
  campo_a uuid := 'c0120000-0000-4000-8000-000000000001';
  campo_b uuid := 'c0120000-0000-4000-8000-000000000002';
  caso_a uuid := 'c0130000-0000-4000-8000-000000000001';
  caso_b uuid := 'c0130000-0000-4000-8000-000000000002';
  recurso text;
  salida jsonb;
begin
  if panel_personal_consultar(ana,'agricultores',null,100,0,null,null)#>>'{0,id}' is distinct from campo_a::text
    or panel_personal_consultar(bea,'agricultores',null,100,0,null,null)#>>'{0,id}' is distinct from campo_b::text
    or panel_personal_consultar(ana,'agricultores',null,100,1,null,null) <> '[]'::jsonb then
    raise exception 'La historia incluye agricultores ajenos o simulados';
  end if;

  if panel_personal_consultar(ana,'agricultor',campo_b,100,0,null,null) is not null
    or panel_personal_consultar(ana,'expediente',caso_b,100,0,null,null) is not null
    or panel_personal_consultar(bea,'agricultor',campo_a,100,0,null,null) is not null
    or panel_personal_consultar(bea,'expediente',caso_a,100,0,null,null) is not null
    or panel_personal_consultar(ana,'expediente','c0130000-0000-4000-8000-000000000003',100,0,null,null) is not null
    or panel_personal_consultar(ana,'expediente','c0130000-0000-4000-8000-000000000004',100,0,null,null) is not null then
    raise exception 'La API permite leer un expediente ajeno o simulado';
  end if;

  foreach recurso in array array['agricultores','tratos','liquidaciones','cargos','reclamos'] loop
    if jsonb_array_length(panel_personal_consultar(ana,recurso,null,100,0,null,null)) is distinct from 1
      or panel_personal_consultar(vacio,recurso,null,100,0,null,null) is distinct from '[]'::jsonb then
      raise exception 'Alcance incorrecto en %', recurso;
    end if;
  end loop;
  if panel_personal_consultar('c0110000-0000-4000-8000-000000000004','agricultores',null,100,0,null,null) <> '[]'
    or panel_personal_consultar('c0110000-0000-4000-8000-000000000005','agricultores',null,100,0,null,null) <> '[]' then
    raise exception 'La cuenta sin teléfono verificado recibió un historial';
  end if;
  if panel_personal_consultar(ana,'metricas',null,100,0,null,null) is distinct from
       '{"tratos_registrados":1,"cobros_detectados":1,"total_recuperado":5}'::jsonb
    or panel_personal_consultar(vacio,'metricas',null,100,0,null,null) is distinct from
       '{"tratos_registrados":0,"cobros_detectados":0,"total_recuperado":0}'::jsonb then
    raise exception 'Las métricas muestran tratos ajenos';
  end if;
  if panel_personal_consultar(ana,'precios',null,100,0,'cebolla','2026-11-30') is distinct from
     panel_personal_consultar(vacio,'precios',null,100,0,'cebolla','2026-11-30') then
    raise exception 'Las referencias de precios deben ser comunes';
  end if;

  salida := panel_personal_consultar(ana,'agricultor',campo_a,100,0,null,null);
  if jsonb_array_length(salida->'eventos') is distinct from 5
    or exists (
      select from jsonb_array_elements(salida->'eventos') e
      where e->>'tipo' in ('trato','liquidacion') and e#>>'{datos,casoId}' is distinct from caso_a::text
    ) or salida::text like '%bot-no-publicar-%'
    or salida::text not like '%Mensaje propio sin trato%'
    or salida::text like '%ajeno%' then
    raise exception 'La cronología no usa el UUID canónico: %', salida;
  end if;

  salida := panel_personal_consultar(ana,'expediente',caso_a,100,0,null,null);
  if salida->>'caso_id' is distinct from caso_a::text
    or not (salida ?& array['acuerdo','liquidacion','conciliacion','reclamo'])
    or salida::text like '%bot-no-publicar-%' then
    raise exception 'Forma incorrecta de expediente: %', salida;
  end if;

  if panel_personal_consultar(ana,'tratos',null,100,0,null,null)#>>'{0,datos,casoId}' is distinct from caso_a::text
    or panel_personal_consultar(ana,'liquidaciones',null,100,0,null,null)#>>'{0,datos,casoId}' is distinct from caso_a::text then
    raise exception 'Las listas no usan el UUID canónico';
  end if;
end $$;

reset role;
update agricultores set consentimiento_at = null where id = 'c0120000-0000-4000-8000-000000000001';
set local role service_role;
do $$
declare
  ana uuid := 'c0110000-0000-4000-8000-000000000001';
begin
  if panel_personal_consultar(ana,'agricultor','c0120000-0000-4000-8000-000000000001',100,0,null,null) is not null
    or panel_personal_consultar(ana,'expediente','c0130000-0000-4000-8000-000000000001',100,0,null,null) is not null
    or panel_personal_consultar(ana,'tratos',null,100,0,null,null) is distinct from '[]'::jsonb
    or panel_personal_consultar(ana,'metricas',null,100,0,null,null) is distinct from
       '{"tratos_registrados":0,"cobros_detectados":0,"total_recuperado":0}'::jsonb then
    raise exception 'La retirada del consentimiento no cerró las consultas del panel';
  end if;
end $$;

reset role;
update agricultores set consentimiento_at = now() where id = 'c0120000-0000-4000-8000-000000000001';

do $$
declare
  ana uuid := 'c0110000-0000-4000-8000-000000000001';
  bea uuid := 'c0110000-0000-4000-8000-000000000002';
  reemplazo uuid := 'c0110000-0000-4000-8000-000000000006';
  campo_a uuid := 'c0120000-0000-4000-8000-000000000001';
  caso_a uuid := 'c0130000-0000-4000-8000-000000000001';
begin
  insert into agricultores(telefono, consentimiento_at) values ('12025550121', now());
  if panel_personal_consultar(ana,'expediente',caso_a,100,0,null,null) is not null then
    raise exception 'Dos agricultores con un mismo teléfono habilitaron una lectura';
  end if;
  delete from agricultores where telefono = '12025550121';

  insert into auth.users(id, role, phone, phone_confirmed_at)
  values(reemplazo, 'authenticated', '+12025550121', now());
  if panel_personal_consultar(ana,'expediente',caso_a,100,0,null,null) is not null
    or panel_personal_consultar(reemplazo,'expediente',caso_a,100,0,null,null) is not null then
    raise exception 'Dos cuentas con un mismo teléfono habilitaron una lectura';
  end if;
  delete from auth.users where id = reemplazo;

  update auth.users set phone_confirmed_at = null where id = ana;
  if panel_personal_consultar(ana,'expediente',caso_a,100,0,null,null) is not null then
    raise exception 'La cuenta mantuvo la lectura tras perder la verificación';
  end if;
  update auth.users set phone_confirmed_at = now() where id = ana;
  if panel_personal_consultar(ana,'expediente',caso_a,100,0,null,null) is null then
    raise exception 'El titular no recuperó la lectura tras verificar el mismo teléfono';
  end if;

  update agricultores set telefono = '12025550122' where id = campo_a;
  if panel_personal_consultar(ana,'expediente',caso_a,100,0,null,null) is not null
    or panel_personal_consultar(bea,'expediente',caso_a,100,0,null,null) is not null then
    raise exception 'Cambiar el número del agricultor reasignó su historial';
  end if;
  update agricultores set telefono = '+12025550121' where id = campo_a;

  update auth.users set phone = '12025550125', phone_confirmed_at = now() where id = ana;
  if panel_personal_consultar(ana,'agricultores',null,100,0,null,null) <> '[]' then
    raise exception 'Cambiar el número de Auth reasignó el historial';
  end if;
  delete from auth.users where id = ana;
  insert into auth.users(id, role, phone, phone_confirmed_at)
  values(reemplazo, 'authenticated', '+12025550121', now());
  if panel_personal_consultar(reemplazo,'expediente',caso_a,100,0,null,null) is not null then
    raise exception 'Otra cuenta heredó datos del teléfono tras la eliminación del titular';
  end if;

  update auth.users set phone_confirmed_at = now() where id = 'c0110000-0000-4000-8000-000000000005';
  if panel_personal_consultar('c0110000-0000-4000-8000-000000000005','agricultores',null,100,0,null,null)
     #>>'{0,id}' is distinct from 'c0120000-0000-4000-8000-000000000006' then
    raise exception 'Confirmar un teléfono nuevo no habilitó su propio historial';
  end if;
end $$;

rollback;
