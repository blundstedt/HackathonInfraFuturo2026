-- Ejecutar después de aplicar todas las migraciones, con un rol administrador.
begin;

insert into auth.users(id, role) values
  ('c0110000-0000-4000-8000-000000000001','authenticated'),
  ('c0110000-0000-4000-8000-000000000002','authenticated'),
  ('c0110000-0000-4000-8000-000000000003','authenticated');
insert into agricultores(id, telefono, nombre, consentimiento_at) values
  ('c0120000-0000-4000-8000-000000000001','+12025550121','Panel fixture A',now()),
  ('c0120000-0000-4000-8000-000000000002','+12025550122','Panel fixture B',now()),
  ('c0120000-0000-4000-8000-000000000003','demo-acordao-panel-fixture','Panel fixture demo',now()),
  ('c0120000-0000-4000-8000-000000000004','sim:c0120000-0000-4000-8000-000000000004','Panel fixture sim',now()),
  ('c0120000-0000-4000-8000-000000000005','demo','Panel fixture legacy',now());
insert into panel_carteras(asesor_id, agricultor_id) values
  ('c0110000-0000-4000-8000-000000000001','c0120000-0000-4000-8000-000000000001'),
  ('c0110000-0000-4000-8000-000000000001','c0120000-0000-4000-8000-000000000003'),
  ('c0110000-0000-4000-8000-000000000001','c0120000-0000-4000-8000-000000000004'),
  ('c0110000-0000-4000-8000-000000000001','c0120000-0000-4000-8000-000000000005'),
  ('c0110000-0000-4000-8000-000000000002','c0120000-0000-4000-8000-000000000002');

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
  firma text := 'public.panel_consultar(uuid,text,uuid,integer,bigint,text,date)';
begin
  if has_function_privilege('anon',firma,'execute') or has_function_privilege('authenticated',firma,'execute')
    or has_table_privilege('authenticated','public.panel_carteras','select,insert')
    or has_table_privilege('anon','public.panel_cartera_operativa','select') then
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
  if panel_consultar(ana,'agricultores',null,100,0,null,null)#>>'{0,id}' is distinct from campo_a::text
    or panel_consultar(bea,'agricultores',null,100,0,null,null)#>>'{0,id}' is distinct from campo_b::text
    or panel_consultar(ana,'agricultores',null,100,1,null,null) <> '[]'::jsonb then
    raise exception 'La cartera incluye agricultores ajenos o simulados';
  end if;

  if panel_consultar(ana,'agricultor',campo_b,100,0,null,null) is not null
    or panel_consultar(ana,'expediente',caso_b,100,0,null,null) is not null
    or panel_consultar(bea,'agricultor',campo_a,100,0,null,null) is not null
    or panel_consultar(bea,'expediente',caso_a,100,0,null,null) is not null
    or panel_consultar(ana,'expediente','c0130000-0000-4000-8000-000000000003',100,0,null,null) is not null
    or panel_consultar(ana,'expediente','c0130000-0000-4000-8000-000000000004',100,0,null,null) is not null then
    raise exception 'La API permite leer un expediente ajeno o simulado';
  end if;

  foreach recurso in array array['agricultores','tratos','liquidaciones','cargos','reclamos'] loop
    if jsonb_array_length(panel_consultar(ana,recurso,null,100,0,null,null)) is distinct from 1
      or panel_consultar(vacio,recurso,null,100,0,null,null) is distinct from '[]'::jsonb then
      raise exception 'Alcance incorrecto en %', recurso;
    end if;
  end loop;
  if panel_consultar(ana,'metricas',null,100,0,null,null) is distinct from
       '{"tratos_registrados":1,"cobros_detectados":1,"total_recuperado":5}'::jsonb
    or panel_consultar(vacio,'metricas',null,100,0,null,null) is distinct from
       '{"tratos_registrados":0,"cobros_detectados":0,"total_recuperado":0}'::jsonb then
    raise exception 'Las métricas no respetan la cartera';
  end if;
  if panel_consultar(ana,'precios',null,100,0,'cebolla','2026-11-30') is distinct from
     panel_consultar(vacio,'precios',null,100,0,'cebolla','2026-11-30') then
    raise exception 'Las referencias de precios deben ser comunes';
  end if;

  salida := panel_consultar(ana,'agricultor',campo_a,100,0,null,null);
  if jsonb_array_length(salida->'eventos') is distinct from 4
    or exists (
      select from jsonb_array_elements(salida->'eventos') e
      where e->>'tipo' in ('trato','liquidacion') and e#>>'{datos,casoId}' is distinct from caso_a::text
    ) or salida::text like '%bot-no-publicar-%' then
    raise exception 'La cronología no usa el UUID canónico: %', salida;
  end if;

  salida := panel_consultar(ana,'expediente',caso_a,100,0,null,null);
  if salida->>'caso_id' is distinct from caso_a::text
    or not (salida ?& array['acuerdo','liquidacion','conciliacion','reclamo'])
    or salida::text like '%bot-no-publicar-%' then
    raise exception 'Forma incorrecta de expediente: %', salida;
  end if;

  if panel_consultar(ana,'tratos',null,100,0,null,null)#>>'{0,datos,casoId}' is distinct from caso_a::text
    or panel_consultar(ana,'liquidaciones',null,100,0,null,null)#>>'{0,datos,casoId}' is distinct from caso_a::text then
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
  if panel_consultar(ana,'agricultor','c0120000-0000-4000-8000-000000000001',100,0,null,null) is not null
    or panel_consultar(ana,'expediente','c0130000-0000-4000-8000-000000000001',100,0,null,null) is not null
    or panel_consultar(ana,'tratos',null,100,0,null,null) is distinct from '[]'::jsonb
    or panel_consultar(ana,'metricas',null,100,0,null,null) is distinct from
       '{"tratos_registrados":0,"cobros_detectados":0,"total_recuperado":0}'::jsonb then
    raise exception 'La retirada del consentimiento no cerró las consultas del panel';
  end if;
end $$;

rollback;
