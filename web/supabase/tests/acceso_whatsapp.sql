-- Pruebas de las credenciales del historial de WhatsApp.
begin;

insert into agricultores(id, telefono, consentimiento_at) values
  ('c0310000-0000-4000-8000-000000000001','+12025550163','2026-12-01'),
  ('c0310000-0000-4000-8000-000000000002','12025550164',now()),
  ('c0310000-0000-4000-8000-000000000003','+12025550165',null),
  ('c0310000-0000-4000-8000-000000000004','+12025550166',now()),
  ('c0310000-0000-4000-8000-000000000005','12025550166',now());

do $$
declare
  firma text;
begin
  foreach firma in array array['panel_wa_emitir(text,text)', 'panel_wa_canjear(text,text)',
    'panel_wa_resolver(text)', 'panel_wa_salir(text)'] loop
    if has_function_privilege('anon', 'public.' || firma, 'execute')
      or has_function_privilege('authenticated', 'public.' || firma, 'execute')
      or not has_function_privilege('service_role', 'public.' || firma, 'execute') then
      raise exception 'Permisos incorrectos para %', firma;
    end if;
  end loop;
  if exists (select from pg_trigger where tgrelid = 'auth.users'::regclass
    and tgname in ('panel_proteger_clave_existente', 'panel_fijar_usuario')) then
    raise exception 'El acceso WA mantiene un trigger anterior en Auth';
  end if;
end $$;

set local role service_role;
do $$
declare
  primera text := repeat('11',32);
  segunda text := repeat('22',32);
  sesion_a text := repeat('a1',32);
  sesion_b text := repeat('b1',32);
  uuid_a uuid;
  uuid_b uuid;
begin
  if panel_wa_emitir('12025550165',repeat('31',32))
    or panel_wa_emitir('12025550166',repeat('32',32))
    or panel_wa_emitir('12025550167',repeat('33',32))
    or panel_wa_emitir('12025550163','digest-no-valido')
    or panel_wa_emitir(null,repeat('34',32)) then
    raise exception 'Chequeo de teléfono, consentimiento, unicidad o huella falló';
  end if;
  if not panel_wa_emitir('12025550163',primera)
    or not panel_wa_emitir('+12025550164',segunda)
    or panel_wa_emitir('+12025550164',primera)
    or panel_wa_canjear(primera,primera)
    or not panel_wa_canjear(primera,sesion_a)
    or panel_wa_canjear(primera,sesion_b)
    or panel_wa_canjear(segunda,sesion_a)
    or not panel_wa_canjear(segunda,sesion_b) then
    raise exception 'El canje no fue de uso único o una colisión consumió un enlace válido';
  end if;
  uuid_a := panel_wa_resolver(sesion_a);
  uuid_b := panel_wa_resolver(sesion_b);
  if uuid_a is null or uuid_b is null or uuid_a = uuid_b
    or uuid_a = 'c0310000-0000-4000-8000-000000000001'
    or panel_wa_resolver(primera) is not null
    or panel_wa_resolver('incorrecto') is not null then
    raise exception 'La sesión debe tener un UUID propio y exigir su propia huella';
  end if;
  perform panel_wa_salir(sesion_a);
  perform panel_wa_salir(sesion_a);
  if panel_wa_resolver(sesion_a) is not null
    or panel_personal_consultar(uuid_a,'agricultores',null,10,0,null,null) <> '[]'
    or panel_wa_resolver(sesion_b) is distinct from uuid_b then
    raise exception 'Salir mantuvo abierta una sesión o afectó a otro titular';
  end if;
  perform set_config('prueba.wa_vencida', uuid_b::text, true);
  if not panel_wa_emitir('12025550163',repeat('33',32))
    or not panel_wa_emitir('12025550164',repeat('44',32))
    or not panel_wa_emitir('12025550164',repeat('55',32))
    or not panel_wa_canjear(repeat('55',32),repeat('e1',32)) then
    raise exception 'Faltan enlaces para probar caducidad y retiro';
  end if;
end $$;

reset role;
update panel_identidad.enlaces_wa set expira_en = clock_timestamp() - interval '1 second'
where digest = decode(repeat('33',32),'hex');
update panel_identidad.sesiones_wa set expira_en = clock_timestamp() - interval '1 second'
where digest = decode(repeat('b1',32),'hex');
do $$
begin
  if panel_wa_resolver(repeat('b1',32)) is not null
    or panel_personal_consultar(current_setting('prueba.wa_vencida')::uuid,'agricultores',null,10,0,null,null) <> '[]'
    or panel_wa_resolver(repeat('e1',32)) is null then
    raise exception 'La caducidad debe verificarse en el resolver y en cada lectura';
  end if;
end $$;

update agricultores set consentimiento_at = null where telefono = '12025550164';
update agricultores set consentimiento_at = now() where telefono = '12025550164';

set local role service_role;
do $$
begin
  if panel_wa_canjear(repeat('33',32),repeat('c1',32))
    or panel_wa_canjear(repeat('44',32),repeat('d1',32))
    or panel_wa_resolver(repeat('e1',32)) is not null then
    raise exception 'Un acceso vencido o retirado sigue funcionando';
  end if;
end $$;

rollback;
