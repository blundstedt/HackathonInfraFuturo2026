-- PostgreSQL local con migraciones 0001–0018 aplicadas. Todo se revierte.
begin;

insert into public.agricultores(id,telefono,consentimiento_at,recordatorios_autorizados_at,
  confianza_nombre,confianza_telefono,confianza_autorizada_at) values
  ('18000000-0000-4000-8000-000000000001','+12025550170',now(),now(),'Contacto legado','+12025550175',now()),
  ('18000000-0000-4000-8000-000000000002','+12025550171',now(),now(),null,null,null);
insert into public.casos(id,agricultor_id,estado)
  values ('18000000-0000-4000-8000-000000000010','18000000-0000-4000-8000-000000000002','acordado');
insert into public.recordatorios_pago(caso_id,estado) values ('18000000-0000-4000-8000-000000000010','reservado');
insert into public.bot_conversaciones(telefono,estado,actualizado_en) values
  ('+12025550170','{"estado":"acordado","consentimiento":true,"seguimiento":{"confianza":{"telefono":"+12025550175"}}}',now()),
  ('+12025550171','{"estado":"acordado","consentimiento":true,"ultimaRespuesta":[{"texto":"Información antigua"}],"seguimiento":{"confianza":{"telefono":"+12025550175"}}}',now());
insert into public.comercial_sujetos(agricultor_id,migrado_en,habilitado,conteos)
  values ('18000000-0000-4000-8000-000000000001',now(),true,'{}');
insert into public.casos_v2(ambito,sujeto,agricultor_id,id,revision,datos,actualizado_en,creado_en,estado)
  values ('real','18000000-0000-4000-8000-000000000001','18000000-0000-4000-8000-000000000001','prueba',1,
    '{"id":"prueba","revision":1,"recordatorio":{"fecha":"2025-01-01","activo":true}}',now(),now(),'acordado');
insert into public.comercial_confirmaciones(digest,ambito,sujeto,caso_id,revision,cambio,expira_en,consentimiento_at)
  values(repeat('a1',32),'real','18000000-0000-4000-8000-000000000001','prueba',1,'{}',
    now()+interval '5 minutes',now());
insert into public.recordatorios_pago_v2(sujeto,agricultor_id,caso_id,fecha,estado,lease)
  values ('18000000-0000-4000-8000-000000000001','18000000-0000-4000-8000-000000000001','prueba',
    '2025-01-01','enviando','18000000-0000-4000-8000-000000000099');
insert into public.canal_v2_memoria(ambito,sujeto) values ('real','18000000-0000-4000-8000-000000000001');
insert into public.canal_v2_eventos(ambito,sujeto,evento,estado)
  values('real','18000000-0000-4000-8000-000000000001',repeat('a2',32),'procesado');
insert into public.canal_v2_outbox(ambito,sujeto,evento,orden,contenido)
  values('real','18000000-0000-4000-8000-000000000001',repeat('a2',32),1,'{"texto":"pendiente"}');

do $$
begin
  if has_function_privilege('anon','public.privacidad_preparar(text,text,text,jsonb)','execute')
    or has_function_privilege('authenticated','public.privacidad_confirmar(text,text,text)','execute')
    or has_table_privilege('service_role','panel_identidad.confianza_v2','select') then
    raise exception 'Permisos incorrectos para privacidad';
  end if;
end $$;

set local role service_role;
do $$
declare sesion text := repeat('b1',32);
declare otra text := repeat('b2',32);
declare sesion_alterna text := repeat('b3',32);
declare titular text := '+12025550170';
declare contacto jsonb := '{"nombre":"Contacto","telefono":"+12025550172","alcance":"hallazgos"}';
begin
  if not public.panel_wa_emitir(titular,repeat('c1',32))
    or not public.panel_wa_canjear(repeat('c1',32),sesion)
    or not public.panel_wa_emitir('+12025550171',repeat('c2',32))
    or not public.panel_wa_canjear(repeat('c2',32),otra)
    or not public.panel_wa_emitir(titular,repeat('c3',32))
    or not public.panel_wa_canjear(repeat('c3',32),sesion_alterna)
    or not public.panel_wa_emitir(titular,repeat('c4',32)) then
    raise exception 'No fue posible crear sesiones y enlace válidos';
  end if;
  if public.privacidad_v1_leer(titular)->>'bloqueada' is distinct from 'true'
    or public.privacidad_v1_leer(titular)->'estado' is distinct from 'null'::jsonb
    or public.privacidad_v1_leer('+12025550171')#>>'{estado,consentimiento}' is distinct from 'true' then
    raise exception 'La lectura V1 no separa correctamente al titular migrado del legado';
  end if;
  if public.privacidad_preparar('sin sesión',repeat('d1',32),'activar_confianza',contacto)->>'codigo' is distinct from 'no_auth'
    or public.privacidad_preparar(sesion,repeat('d1',32),'activar_confianza',
      contacto || jsonb_build_object('telefono',titular))->>'codigo' is distinct from 'invalid'
    or public.privacidad_preparar(sesion,repeat('d1',32),'activar_confianza',contacto)->>'ok' is distinct from 'true' then
    raise exception 'Validación de sesión, teléfono propio o preparación de contacto';
  end if;
  if public.privacidad_confirmar(otra,repeat('d1',32),'+12025550172')->>'codigo' is distinct from 'needs_confirmation'
    or public.privacidad_confirmar(sesion_alterna,repeat('d1',32),'+12025550172')->>'codigo' is distinct from 'needs_confirmation'
    or public.privacidad_confirmar(sesion,repeat('d1',32),'+12025550173')->>'codigo' is distinct from 'needs_confirmation'
    or public.privacidad_confirmar(sesion,repeat('d1',32),'+12025550172')->>'codigo' is distinct from 'needs_confirmation'
    or public.privacidad_preparar(sesion,repeat('d2',32),'activar_confianza',contacto)->>'ok' is distinct from 'true'
    or public.privacidad_confirmar(sesion,repeat('d2',32),'+12025550172')->>'ok' is distinct from 'true' then
    raise exception 'Vinculación de la confirmación, reingreso del número o uso único';
  end if;
end $$;
reset role;

do $$
begin
  if not exists(select from panel_identidad.confianza_v2 where agricultor_id='18000000-0000-4000-8000-000000000001'
    and telefono='+12025550172' and alcance='hallazgos')
    or (select count(*) from public.canal_v2_outbox) <> 1 then
    raise exception 'La preferencia no quedó guardada o disparó un envío';
  end if;
end $$;

set local role service_role;
do $$
declare sesion text := repeat('b1',32);
begin
  if public.privacidad_preparar(sesion,repeat('d3',32),'desactivar_confianza','{}')->>'ok' is distinct from 'true'
    or public.privacidad_confirmar(sesion,repeat('d3',32),'DESACTIVAR CONTACTO')->>'ok' is distinct from 'true'
    or public.privacidad_preparar(sesion,repeat('d4',32),'retirar_consentimiento','{}')->>'ok' is distinct from 'true' then
    raise exception 'No confirmó la desactivación o no preparó retiro';
  end if;
end $$;
reset role;
do $$
begin
  if exists(select from panel_identidad.confianza_v2) then raise exception 'Contacto sigue activo'; end if;
end $$;
update panel_identidad.privacidad_confirmaciones set expira_en=clock_timestamp()-interval '1 second';

set local role service_role;
do $$
declare sesion text := repeat('b1',32);
begin
  if public.privacidad_confirmar(sesion,repeat('d4',32),'RETIRAR CONSENTIMIENTO')->>'codigo' is distinct from 'needs_confirmation' then
    raise exception 'La confirmación expirada fue aceptada';
  end if;
  if public.privacidad_preparar(sesion,repeat('d5',32),'retirar_consentimiento','{}')->>'ok' is distinct from 'true'
    or public.privacidad_confirmar(sesion,repeat('d5',32),'RETIRAR CONSENTIMIENTO')->>'ok' is distinct from 'true' then
    raise exception 'No se confirmó el retiro';
  end if;
  if public.panel_wa_resolver(sesion) is not null
    or public.panel_wa_resolver(repeat('b3',32)) is not null
    or public.panel_wa_canjear(repeat('c4',32),repeat('b4',32))
    or public.panel_wa_resolver(repeat('b2',32)) is null then
    raise exception 'Vencimiento, retiro, revocación de credenciales o aislamiento del titular';
  end if;
end $$;
reset role;
do $$
declare titular uuid := '18000000-0000-4000-8000-000000000001';
begin
  if exists(select from public.agricultores where id=titular and (consentimiento_at is not null or
      recordatorios_autorizados_at is not null or confianza_telefono is not null))
    or exists(select from public.canal_v2_outbox where sujeto=titular::text)
    or not exists(select from public.recordatorios_pago_v2 where agricultor_id=titular and estado='revisar' and lease is null)
    or not exists(select from public.casos_v2 where agricultor_id=titular and datos#>'{recordatorio,activo}'='false' and revision=2)
    or not exists(select from public.comercial_versiones where sujeto=titular::text and accion='retiro_consentimiento')
    or exists(select from public.comercial_confirmaciones where sujeto=titular::text and consumido_en is null) then
    raise exception 'El retiro mantuvo una preferencia o salida pendiente, o perdió el historial';
  end if;
end $$;

-- Retiro directo por el operador legado también ejecuta los triggers.
update public.agricultores set consentimiento_at=null where id='18000000-0000-4000-8000-000000000002';
do $$
begin
  if not exists(select from public.recordatorios_pago where caso_id='18000000-0000-4000-8000-000000000010' and estado='revisar')
    or public.panel_wa_resolver(repeat('b2',32)) is not null
    or public.privacidad_v1_leer('+12025550171')->>'retirada' is distinct from 'true'
    or public.privacidad_v1_leer('+12025550171')->'estado' is distinct from 'null'::jsonb
    or not exists(select from public.bot_conversaciones where telefono='+12025550171'
      and estado->>'estado'='consentir' and not (estado ?| array['consentimiento','seguimiento','ultimaRespuesta'])) then
    raise exception 'El retiro legado mantuvo un recordatorio o sesión';
  end if;
end $$;

-- Un consentimiento posterior no revive enlaces o sesiones anteriores.
update public.agricultores set consentimiento_at=clock_timestamp() where id='18000000-0000-4000-8000-000000000001';
update public.agricultores set consentimiento_at=clock_timestamp() where id='18000000-0000-4000-8000-000000000002';
do $$
begin
  if public.panel_wa_resolver(repeat('b1',32)) is not null
    or public.panel_wa_canjear(repeat('c4',32),repeat('b4',32)) then
    raise exception 'Revivió una credencial anterior';
  end if;
end $$;

set local role service_role;
do $$
declare numero text := '+12025550171';
declare vieja jsonb := '{"telefono":"+12025550171","estado":"acordado","consentimiento":true}';
declare sello uuid := (public.privacidad_v1_leer(numero)->>'generacion')::uuid;
begin
  if sello is null or public.privacidad_v1_leer(numero)#>>'{estado,estado}' is distinct from 'consentir'
    or public.privacidad_v1_guardar(numero,null,vieja) is distinct from 'conflict' then
    raise exception 'El consentimiento posterior revivió el estado de una escritura V1 anterior';
  end if;
  begin
    update public.bot_conversaciones set estado=vieja where telefono=numero;
    raise exception 'El upsert V1 directo ignoró el retiro previo';
  exception when sqlstate '55000' then null;
  end;
  if public.privacidad_v1_guardar(numero,sello,vieja) is distinct from 'ok' then
    raise exception 'No guardó una operación posterior con consentimiento y sello vigentes';
  end if;
end $$;
reset role;

rollback;
