-- Tres entregas durante un turno activo, reentrega, timeout y cuota.
begin;
insert into public.agricultores(id,telefono,consentimiento_at) values
  ('91422025-4b6f-4e01-bb0e-c3568e490123','+12025550179',now());
insert into public.comercial_sujetos(agricultor_id,migrado_en,habilitado,conteos)
  values ('91422025-4b6f-4e01-bb0e-c3568e490123',now(),true,'{}');
set local role service_role;

do $$
declare
  titular constant text:='91422025-4b6f-4e01-bb0e-c3568e490123';
  entrada constant jsonb:='{"from":"+12025550179","to":"+12025550111","message_type":"text"}';
  evento text;
  lease uuid;
  anterior uuid;
  salida jsonb;
begin
  for i in 1..4 loop
    evento:=repeat(i::text,64);
    if public.canal_v2_encolar(titular,evento,entrada||jsonb_build_object('text',i))
      then raise exception 'Acusó recibo de trabajo pendiente'; end if;
    if i=1 then
      lease:=(public.canal_v2_reservar('real',titular,evento)->>'lease')::uuid;
      if lease is null then raise exception 'No reservó'; end if;
    end if;
  end loop;
  if public.canal_v2_primera_entrada(titular) is not null then raise exception 'Lease activo'; end if;
  if public.canal_v2_reservar('real',titular,repeat('2',64))->>'estado' is distinct from 'ocupado' then
    raise exception 'Aceptó un segundo procesador'; end if;
  update public.canal_v2_memoria set lease_hasta=now()-interval '1 second' where sujeto=titular;
  anterior:=lease;

  for i in 1..4 loop
    evento:=repeat(i::text,64);
    if public.canal_v2_primera_entrada(titular)->>'text' is distinct from i::text then raise exception 'Orden'; end if;
    if public.canal_v2_encolar(titular,evento,entrada||'{"text":"duplicado"}'::jsonb) then
      raise exception 'Acusó recibo antes de tiempo'; end if;
    lease:=(public.canal_v2_reservar('real',titular,evento)->>'lease')::uuid;
    if lease is null then raise exception 'No reservó'; end if;
    if public.canal_v2_finalizar('real',titular,evento,anterior,'procesado',null,null,'[]')<>'conflict' then
      raise exception 'Permitió escritura de lease antiguo'; end if;
    if public.canal_v2_finalizar('real',titular,evento,lease,'procesado',null,null,'[{"tipo":"texto","texto":"respuesta"}]')<>'ok' then
      raise exception 'No cerró'; end if;
    if public.canal_v2_encolar(titular,evento,entrada) then raise exception 'Confirmó con outbox pendiente'; end if;
  end loop;
  if exists(select from public.canal_v2_eventos e where e.sujeto=titular and e.entrada is not null) then
    raise exception 'Retuvo el payload ya atendido'; end if;

  salida:=public.canal_v2_reservar_salida(titular);
  if not public.canal_v2_aplazar_salida(titular,(salida->>'id')::uuid,(salida->>'lease')::uuid,120000)
    then raise exception 'No aplazó %',salida; end if;
  if exists(select from public.canal_v2_outbox where id=(salida->>'id')::uuid and disponible_en < now()+interval '2 minutes') then raise exception 'Adelantó el envío'; end if;
  if public.canal_v2_reservar_salida(titular) is not null then raise exception 'No respetó Retry-After/orden'; end if;
  update public.canal_v2_outbox set disponible_en=now() where id=(salida->>'id')::uuid;
  for i in 1..4 loop
    salida:=public.canal_v2_reservar_salida(titular);
    if not public.canal_v2_resultado_salida(titular,(salida->>'id')::uuid,(salida->>'lease')::uuid,'aceptado','salida-cola-'||i)
      or not public.canal_v2_encolar(titular,repeat(i::text,64),entrada) then raise exception 'Reprocesó o descartó un turno'; end if;
  end loop;

  evento:=repeat('a',64);
  perform public.canal_v2_encolar(titular,evento,entrada);
  for i in 1..3 loop
    lease:=(public.canal_v2_reservar('real',titular,evento)->>'lease')::uuid;
    if lease is null or public.canal_v2_finalizar('real',titular,evento,lease,'error',null,null,'[]')<>'ok' then
      raise exception 'No registró el fallo confirmado'; end if;
  end loop;
  if public.canal_v2_primera_entrada(titular) is not null or
    public.canal_v2_reservar('real',titular,evento)->>'estado' is distinct from 'duplicado' then
    raise exception 'No cerró los reintentos'; end if;
  salida:=public.canal_v2_reservar_salida(titular);
  if salida#>>'{contenido,voz}' is null then raise exception 'Fallo sin aviso'; end if;
  perform public.canal_v2_resultado_salida(titular,(salida->>'id')::uuid,(salida->>'lease')::uuid,'aceptado','aviso-terminal');

  evento:=repeat('b',64);
  perform public.canal_v2_encolar(titular,evento,entrada);
  lease:=(public.canal_v2_reservar('real',titular,evento)->>'lease')::uuid;
  perform public.canal_v2_finalizar('real',titular,evento,lease,'procesado',null,null,
    '[{"tipo":"texto","texto":"Saldo","voz":"Saldo hablado"}]');
  salida:=public.canal_v2_reservar_salida_durable(titular);
  if salida#>>'{contenido,texto}' is distinct from 'Saldo' or salida#>>'{contenido,voz}' is not null then
    raise exception 'Texto y voz no se separaron'; end if;
  if not public.canal_v2_iniciar_envio(titular,(salida->>'id')::uuid,(salida->>'lease')::uuid) then
    raise exception 'No inició envío de texto'; end if;
  perform public.canal_v2_resultado_salida(titular,(salida->>'id')::uuid,(salida->>'lease')::uuid,'aceptado','texto-con-voz');
  salida:=public.canal_v2_reservar_salida_durable(titular);
  anterior:=(salida->>'lease')::uuid;
  if salida#>>'{contenido,tipo}' is distinct from 'voz' then raise exception 'No reservó voz'; end if;
  -- Muerte del worker durante síntesis: todavía no entregó nada a Vonage.
  update public.canal_v2_outbox set actualizado_en=now()-interval '3 minutes' where id=(salida->>'id')::uuid;
  salida:=public.canal_v2_reservar_salida_durable(titular);
  if salida#>>'{contenido,texto}' is distinct from 'Saldo hablado' or (salida->>'lease')::uuid=anterior or
    public.canal_v2_iniciar_envio(titular,(salida->>'id')::uuid,anterior) then
    raise exception 'Voz perdida o lease antiguo vigente'; end if;
  if not public.canal_v2_iniciar_envio(titular,(salida->>'id')::uuid,(salida->>'lease')::uuid) then
    raise exception 'No inició la voz'; end if;
  -- Muerte después del POST a Vonage: podría haber sido aceptado.
  update public.canal_v2_outbox set actualizado_en=now()-interval '3 minutes' where id=(salida->>'id')::uuid;
  if public.canal_v2_reservar_salida_durable(titular) is not null then raise exception 'Reenvió la voz ambigua'; end if;
  if not public.canal_v2_encolar(titular,evento,entrada) then raise exception 'Reenvió texto ya aceptado'; end if;
end $$;
rollback;
