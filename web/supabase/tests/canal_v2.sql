-- Ejecutar con psql sobre una base local con 0001–0017 aplicadas.
begin;
insert into public.agricultores(id,telefono,consentimiento_at,recordatorios_autorizados_at) values
  ('10000000-0000-4000-8000-000000000001','+12025550151',now(),now()),
  ('10000000-0000-4000-8000-000000000002','+12025550152',now(),now());

insert into public.casos(id,agricultor_id,estado) values
  ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','acordado'),
  ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','acordado');
select public.canal_guardar_acuerdo(id,jsonb_build_object('fecha',now()-interval '2 days',
  'volumenKg',100,'version',1,'oferta','{"comprador":{"nombre":"Ficticio"},"plazoPagoDias":1}'::jsonb))
  from public.casos where id in ('20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002');

insert into public.comercial_sujetos(agricultor_id,migrado_en,habilitado,conteos)
  values ('10000000-0000-4000-8000-000000000001',now(),true,'{}');
insert into public.casos_v2(ambito,sujeto,agricultor_id,id,revision,datos,actualizado_en,creado_en,estado)
  values ('real','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','prueba',1,
    '{"id":"prueba","revision":1,"recordatorio":{"fecha":"2025-01-01","activo":true}}',now(),now(),'acordado');
insert into public.chat_limite(clave,ventana_inicio,usos) values
  (repeat('e',64),statement_timestamp()-interval '2 days',3),
  (repeat('f',64),statement_timestamp(),3);
insert into public.comercial_confirmaciones(digest,ambito,sujeto,caso_id,revision,cambio,expira_en,canal) values
  (repeat('e',64),'real','10000000-0000-4000-8000-000000000001','prueba',1,'{}',statement_timestamp()-interval '2 days','panel'),
  (repeat('f',64),'real','10000000-0000-4000-8000-000000000001','prueba',1,'{}',statement_timestamp()+interval '1 day','panel');

set local role service_role;
select public.cron_v2_mantenimiento();
reset role;
do $$
begin
  if exists(select from public.chat_limite where clave=repeat('e',64))
    or not exists(select from public.chat_limite where clave=repeat('f',64))
    or exists(select from public.comercial_confirmaciones where digest=repeat('e',64))
    or not exists(select from public.comercial_confirmaciones where digest=repeat('f',64)) then
    raise exception 'Mantenimiento borró registros vigentes o conservó vencidos';
  end if;
end $$;

update public.comercial_sujetos set escritura_pausada=true where agricultor_id='10000000-0000-4000-8000-000000000001';
set local role service_role;
do $$
begin
  if exists(select from public.cron_v2_pendientes(null,null)) or
    public.cron_v2_reservar('10000000-0000-4000-8000-000000000001','prueba',1,'2025-01-01') is not null then
    raise exception 'Cron V2 reservó con escrituras pausadas';
  end if;
end $$;
reset role;
update public.comercial_sujetos set escritura_pausada=false where agricultor_id='10000000-0000-4000-8000-000000000001';
set local role service_role;

do $$
declare
  titular constant text:='10000000-0000-4000-8000-000000000001';
  ajeno constant text:='10000000-0000-4000-8000-000000000002';
  evento constant text:=repeat('a',64);
  segundo constant text:=repeat('b',64);
  sesion constant text:=repeat('ce',32);
  lease uuid;
  renovado uuid;
  salida jsonb;
  aviso jsonb;
  pref constant jsonb:='{"contexto":{"preferencia":"texto"},"pendientes":[]}';
begin
  if has_table_privilege(current_user,'public.casos_v2','select') then raise exception 'Acceso directo a casos'; end if;
  if public.canal_v2_resolver('+12025550151')::text is distinct from titular
    or public.canal_v2_resolver('+12025550152') is not null then raise exception 'Resolución de titular'; end if;
  if not public.panel_wa_emitir('+12025550151',repeat('cd',32)) then raise exception 'No emitió sesión'; end if;
  if not public.panel_wa_canjear(repeat('cd',32),sesion) then raise exception 'No canjeó sesión'; end if;
  if panel_identidad.agricultor_del_usuario(public.panel_wa_resolver(sesion))::text is distinct from titular then raise exception 'UUID distinto al panel'; end if;

  if public.canal_v2_leer('simulador','preferencia-primera')->>'revision' is distinct from '0'
    or public.canal_v2_guardar('simulador','preferencia-primera',0,pref,null) is distinct from 'ok'
    or public.canal_v2_guardar('simulador','preferencia-primera',0,pref,null) is distinct from 'conflict' then
    raise exception 'CAS de preferencia sin turno no creó la memoria o aceptó una revisión repetida';
  end if;
  if public.canal_v2_leer('simulador','preferencia-primera')#>>'{contexto,preferencia}' is distinct from 'texto' then
    raise exception 'El CAS independiente no conservó la preferencia';
  end if;


  lease := (public.canal_v2_reservar('real',titular,evento)->>'lease')::uuid;
  if lease is null or public.canal_v2_reservar('real',titular,segundo)->>'estado' is distinct from 'ocupado'
    or public.canal_v2_reservar('real',ajeno,evento) is not null then raise exception 'Lease ausente o cruzado'; end if;
  if public.canal_v2_guardar('real',titular,1,pref,lease) is distinct from 'ok'
    or public.canal_v2_guardar('real',titular,1,pref,lease) is distinct from 'conflict' then raise exception 'CAS inválido'; end if;
  if public.canal_v2_leer('simulador',titular)->'contexto' is distinct from '{}'::jsonb then raise exception 'Cruce simulador'; end if;

  update public.canal_v2_memoria set lease_hasta=now()-interval '1 second' where sujeto=titular;
  if public.canal_v2_guardar('real',titular,2,pref,null) is distinct from 'conflict' then
    raise exception 'CAS independiente con lease vencido y sin recuperar'; end if;
  renovado := (public.canal_v2_reservar('real',titular,evento)->>'lease')::uuid;
  if renovado is null or renovado=lease then raise exception 'Reintento sin nuevo lease'; end if;
  if public.canal_v2_guardar('real',titular,2,pref,lease) is distinct from 'conflict'
    or public.canal_v2_guardar('real',titular,3,pref,lease) is distinct from 'conflict'
    or public.canal_v2_guardar('real',titular,3,pref,null) is distinct from 'conflict'
    then raise exception 'El lease vencido o ausente escribió durante el nuevo turno'; end if;
  if public.canal_v2_finalizar('real',titular,evento,lease,'procesado',1,pref,'[]') is distinct from 'conflict' then
    raise exception 'Lease anterior confirmó'; end if;
  if public.canal_v2_finalizar('real',titular,evento,renovado,'procesado',3,pref,
    '[{"texto":"Uno"},{"texto":"Dos"}]') is distinct from 'ok' then raise exception 'No confirmó el turno'; end if;
  if public.canal_v2_reservar('real',titular,evento)->>'estado' is distinct from 'duplicado' then raise exception 'Dedup'; end if;
  if public.canal_v2_guardar('real',titular,5,pref,null) is distinct from 'ok' then
    raise exception 'CAS independiente después de terminar el turno'; end if;

  if (select sujeto from public.canal_v2_pendientes_salida()) is distinct from titular then raise exception 'Salida no recuperable'; end if;
  salida:=public.canal_v2_reservar_salida(titular);
  if salida->>'telefono' is distinct from '+12025550151' or salida#>>'{contenido,texto}' is distinct from 'Uno' or public.canal_v2_reservar_salida(titular) is not null
    or public.canal_v2_reservar_salida(ajeno) is not null then raise exception 'Salida duplicada o cruzada'; end if;
  if not public.canal_v2_resultado_salida(titular,(salida->>'id')::uuid,(salida->>'lease')::uuid,'reintentar',null)
    or public.canal_v2_reservar_salida(titular) is not null then raise exception 'No respetó la pausa para reintento'; end if;
  update public.canal_v2_outbox set disponible_en=now()-interval '1 minute' where id=(salida->>'id')::uuid;
  salida:=public.canal_v2_reservar_salida(titular);
  if not public.canal_v2_resultado_salida(titular,(salida->>'id')::uuid,(salida->>'lease')::uuid,'aceptado','proveedor-ficticio')
    or not public.canal_v2_salida_entregada('proveedor-ficticio') then raise exception 'Estado de entrega'; end if;
  update public.canal_v2_outbox set actualizado_en=now()-interval '31 days' where id=(salida->>'id')::uuid;
  perform public.cron_v2_mantenimiento();
  if exists(select from public.canal_v2_outbox where id=(salida->>'id')::uuid)
    or public.canal_v2_reservar('real',titular,evento)->>'estado' is distinct from 'duplicado' then
    raise exception 'La limpieza de outbox perdió la deduplicación o conservó la entrega';
  end if;

  salida:=public.canal_v2_reservar_salida(titular);
  if salida#>>'{contenido,texto}' is distinct from 'Dos' then raise exception 'Orden de salida'; end if;

  if (select caso_id from public.reservar_recordatorio()) is distinct from '20000000-0000-4000-8000-000000000002'::uuid
    or exists(select from public.reservar_recordatorio()) then raise exception 'Cron V1 cruzó el corte'; end if;
  if (select sujeto from public.cron_v2_pendientes(null,null)) is distinct from titular then raise exception 'Candidato V2'; end if;
  if public.cron_v2_reservar(titular,'prueba',2,'2025-01-01') is not null
    or public.cron_v2_reservar(ajeno,'prueba',1,'2025-01-01') is not null then raise exception 'Reserva fuera de revisión o titular'; end if;
  aviso:=public.cron_v2_reservar(titular,'prueba',1,'2025-01-01');
  if aviso is null or public.cron_v2_reservar(titular,'prueba',1,'2025-01-01') is not null then raise exception 'Reserva V2 duplicada'; end if;
  if not public.cron_v2_resultado((aviso->>'id')::uuid,(aviso->>'lease')::uuid,'reintentar',null)
    or public.cron_v2_reservar(titular,'prueba',1,'2025-01-01') is not null then raise exception 'Cron no aplicó pausa'; end if;
  update public.recordatorios_pago_v2 set actualizado_en=now()-interval '2 hours' where sujeto=titular;
  aviso:=public.cron_v2_reservar(titular,'prueba',1,'2025-01-01');
  if aviso is null then raise exception 'No recuperó 429'; end if;
  update public.recordatorios_pago_v2 set actualizado_en=now()-interval '3 minutes' where sujeto=titular;
  perform public.cron_v2_conciliar_interrumpidos();
  if public.cron_v2_reservar(titular,'prueba',1,'2025-01-01') is not null then raise exception 'Reenvío tras falla ambigua'; end if;

  update public.agricultores set consentimiento_at=null where id=titular::uuid;
  if public.canal_v2_resolver('+12025550151') is not null or public.panel_wa_resolver(sesion) is not null or
    public.canal_v2_leer('real',titular) is not null or exists(select from public.canal_v2_outbox where sujeto=titular) then
    raise exception 'Revocación incompleta'; end if;
end $$;

reset role;
set local role anon;
do $$
begin
  if has_function_privilege(current_user,'public.canal_v2_resolver(text)','execute') or
     has_function_privilege(current_user,'public.cron_v2_pendientes(text,text)','execute') or
     has_function_privilege(current_user,'public.cron_v2_mantenimiento()','execute') then
    raise exception 'RPC disponible a usuarios anónimos';
  end if;
end $$;
rollback;
