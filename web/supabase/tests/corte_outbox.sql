-- Un mensaje de hoy nunca debe liberar respuestas heredadas ni adelantarse al
-- Retry-After de otro turno vigente. Datos sintéticos, transacción revertida.
begin;
insert into public.agricultores(id,telefono,consentimiento_at)
values ('472dc32f-ad02-4c9f-91aa-aaaa11110051','+12025550146',now());
insert into public.comercial_sujetos(agricultor_id,migrado_en,habilitado,conteos)
values ('472dc32f-ad02-4c9f-91aa-aaaa11110051',now(),true,'{}');
insert into public.canal_v2_memoria(ambito,sujeto) values ('real','472dc32f-ad02-4c9f-91aa-aaaa11110051');
insert into public.canal_v2_eventos(ambito,sujeto,evento,estado,secuencia)
select 'real','472dc32f-ad02-4c9f-91aa-aaaa11110051',repeat(i::text,64),'procesado',
case when i>=8 then i end from generate_series(1,9) g(i);
insert into public.canal_v2_outbox(ambito,sujeto,evento,orden,contenido)
select ambito,sujeto,evento,1,'{"tipo":"texto","texto":"ensayo","voz":"ensayo hablado"}'::jsonb
from public.canal_v2_eventos where sujeto='472dc32f-ad02-4c9f-91aa-aaaa11110051';
update public.canal_v2_outbox set estado='aceptado',proveedor_id='corte-ya-aceptado',contenido=null
where evento=repeat('7',64) and sujeto='472dc32f-ad02-4c9f-91aa-aaaa11110051';
insert into public.canal_v2_outbox(ambito,sujeto,evento,orden,parte,contenido)
values ('real','472dc32f-ad02-4c9f-91aa-aaaa11110051',repeat('1',64),1,1,'{"tipo":"voz","texto":"anterior"}');

select comercial_privado.canal_v2_retener_previas();
set local role service_role;
do $$
declare titular constant text:='472dc32f-ad02-4c9f-91aa-aaaa11110051'; a constant text:=repeat('8',64);
b constant text:=repeat('9',64); salida jsonb; id_a uuid; n integer;
begin
  select count(*) into n from public.canal_v2_outbox where sujeto=titular and estado='revisar'
    and retenida_por_corte_en is not null and contenido is not null;
  if n<>7 then raise exception 'Esperaba seis históricos y una voz preservados, encontró %',n; end if;
  if not public.canal_v2_salida_entregada('corte-ya-aceptado') then raise exception 'Callback anterior perdido'; end if;
  if public.canal_v2_reservar_salida_evento(titular,repeat('1',64)) is not null then raise exception 'Reactivó una salida antigua'; end if;
  if public.canal_v2_reservar_salida_evento(titular,b) is not null then raise exception 'B adelantó a A'; end if;
  salida:=public.canal_v2_reservar_salida_evento(titular,a);
  id_a:=(salida->>'id')::uuid;
  if id_a is null then raise exception 'No reservó A'; end if;
  perform public.canal_v2_aplazar_salida(titular,id_a,(salida->>'lease')::uuid,60000);
  if public.canal_v2_reservar_salida_evento(titular,b) is not null or public.canal_v2_reservar_salida_evento(titular,a) is not null then
    raise exception 'No respetó Retry-After'; end if;
  update public.canal_v2_outbox set disponible_en=now() where id=id_a;
  salida:=public.canal_v2_reservar_salida_evento(titular,a);
  perform public.canal_v2_resultado_salida(titular,id_a,(salida->>'lease')::uuid,'aceptado','corte-a-texto');
  salida:=public.canal_v2_reservar_salida_evento(titular,a);
  if salida#>>'{contenido,tipo}' is distinct from 'voz' then raise exception 'No reservó la voz de A'; end if;
  perform public.canal_v2_resultado_salida(titular,(salida->>'id')::uuid,(salida->>'lease')::uuid,'aceptado','corte-a-voz');
  if public.canal_v2_reservar_salida_evento(titular,a) is not null then raise exception 'A arrastró respuesta de B'; end if;
  if public.canal_v2_reservar_salida_evento(titular,b) is null then raise exception 'B no pudo despacharse'; end if;
end $$;
rollback;
