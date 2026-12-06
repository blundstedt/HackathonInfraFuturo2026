begin;

-- 0022 distingue los turnos recibidos con la cola FIFO mediante secuencia.
-- Una respuesta heredada que quedó pendiente no constituye una petición nueva.
alter table public.canal_v2_outbox add column retenida_por_corte_en timestamptz;

create function comercial_privado.canal_v2_conservar_salida_retenida() returns trigger
language plpgsql set search_path='' as $$
begin
  if old.retenida_por_corte_en is not null and new.estado in ('pendiente','revisar') then
    new.estado:='revisar';
    new.contenido:=coalesce(new.contenido,old.contenido);
    new.preparando:=false;
    new.lease:=null;
  end if;
  return new;
end $$;
create trigger canal_v2_conservar_salida_retenida before update of estado on public.canal_v2_outbox
  for each row execute function comercial_privado.canal_v2_conservar_salida_retenida();

-- Mantenimiento administrativo del corte. Mantiene id, texto y evidencia de
-- proveedor. Una entrega iniciada puede aún recibir aceptación o callback.
create function comercial_privado.canal_v2_retener_previas() returns void
language plpgsql set search_path='' as $$
begin
  update public.canal_v2_outbox o set retenida_por_corte_en=clock_timestamp()
    from public.canal_v2_eventos e
    where (e.ambito,e.sujeto,e.evento)=(o.ambito,o.sujeto,o.evento) and e.secuencia is null
      and o.ambito='real' and o.estado in ('pendiente','enviando') and o.retenida_por_corte_en is null;
  -- Guardar primero la hija porque 0022 limpia las voces cuyo texto requiere revisión.
  update public.canal_v2_outbox set estado='revisar',actualizado_en=clock_timestamp()
    where retenida_por_corte_en is not null and parte=1 and (estado='pendiente' or estado='enviando' and preparando);
  update public.canal_v2_outbox set estado='revisar',actualizado_en=clock_timestamp()
    where retenida_por_corte_en is not null and parte=0 and (estado='pendiente' or estado='enviando' and preparando);
end $$;

select comercial_privado.canal_v2_retener_previas();

-- Se elige la cabeza global con el lock del titular. Sólo entonces se compara
-- su huella con la del webhook. B nunca adelanta a A mientras A espera cuota.
create function comercial_privado.canal_v2_tomar_salida(p_sujeto text,p_evento text,p_voz boolean)
returns jsonb language plpgsql set search_path='' as $$
declare salida public.canal_v2_outbox%rowtype;
declare numero text;
begin
  if not panel_identidad.canal_v2_autorizado('real',p_sujeto) then return null; end if;
  perform from public.canal_v2_memoria where (ambito,sujeto)=('real',p_sujeto) for update;
  -- Preparar audio o enlace no contacta a Vonage. Al vencer ese lease se puede repetir.
  update public.canal_v2_outbox set estado='pendiente',preparando=false,lease=null,actualizado_en=clock_timestamp()
    where ambito='real' and sujeto=p_sujeto and estado='enviando' and preparando
      and actualizado_en<clock_timestamp()-interval '2 minutes';
  update public.canal_v2_outbox set estado='revisar',lease=null,contenido=null,actualizado_en=clock_timestamp()
    where ambito='real' and sujeto=p_sujeto and estado='enviando' and actualizado_en<clock_timestamp()-interval '2 minutes';
  select o.* into salida from public.canal_v2_outbox o
    join public.canal_v2_eventos e using(ambito,sujeto,evento)
    where o.ambito='real' and o.sujeto=p_sujeto and o.estado in ('pendiente','enviando')
      and not exists(select from public.canal_v2_outbox b where
        (b.ambito,b.sujeto,b.evento)=(o.ambito,o.sujeto,o.evento) and b.parte=0 and (b.orden,b.parte)<(o.orden,o.parte) and b.estado='revisar')
    order by e.secuencia nulls first,e.actualizado_en,o.evento,o.orden,o.parte limit 1 for update of o;
  if not found or salida.estado='enviando' or salida.disponible_en>clock_timestamp() or
    (p_evento is not null and salida.evento<>p_evento) then return null; end if;
  update public.canal_v2_outbox set estado='enviando',preparando=p_voz,lease=gen_random_uuid(),actualizado_en=clock_timestamp()
    where id=salida.id returning * into salida;
  if p_voz and salida.parte=0 and jsonb_typeof(salida.contenido->'voz')='string' and length(trim(salida.contenido->>'voz'))>0 then
    insert into public.canal_v2_outbox(ambito,sujeto,evento,orden,parte,contenido)
      values(salida.ambito,salida.sujeto,salida.evento,salida.orden,1,jsonb_build_object('tipo','voz','texto',salida.contenido->>'voz'))
      on conflict do nothing;
    update public.canal_v2_outbox set contenido=contenido-'voz' where id=salida.id returning * into salida;
  end if;
  select a.telefono into numero from public.agricultores a where id=p_sujeto::uuid;
  return jsonb_build_object('id',salida.id,'lease',salida.lease,'contenido',salida.contenido,'telefono',numero,'durable',p_voz,'intentos',salida.rechazos_cuota);
end;
$$;


create or replace function public.canal_v2_reservar_salida(p_sujeto text)
returns jsonb language sql security definer set search_path='' as $$
  select comercial_privado.canal_v2_tomar_salida(p_sujeto,null,false)
$$;
create or replace function public.canal_v2_reservar_salida_durable(p_sujeto text)
returns jsonb language sql security definer set search_path='' as $$
  select comercial_privado.canal_v2_tomar_salida(p_sujeto,null,true)
$$;
create function public.canal_v2_reservar_salida_evento(p_sujeto text,p_evento text)
returns jsonb language sql security definer set search_path='' as $$
  select comercial_privado.canal_v2_tomar_salida(p_sujeto,p_evento,true)
    where p_evento ~ '^[0-9a-f]{64}$'
$$;

revoke all on function comercial_privado.canal_v2_conservar_salida_retenida(),comercial_privado.canal_v2_retener_previas(),
  comercial_privado.canal_v2_tomar_salida(text,text,boolean) from public,anon,authenticated,service_role;
revoke all on function public.canal_v2_reservar_salida_evento(text,text) from public,anon,authenticated;
grant execute on function public.canal_v2_reservar_salida_evento(text,text) to service_role;
commit;
