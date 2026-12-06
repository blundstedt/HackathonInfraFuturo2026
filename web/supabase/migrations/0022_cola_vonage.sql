begin;

-- El payload existe sólo mientras el evento espera o requiere un nuevo intento.
-- El retiro del permiso ya borra memoria, eventos y salidas en cascada (0017).
alter table public.canal_v2_eventos
  add column entrada jsonb,
  add column secuencia bigint,
  add column intentos integer not null default 0;
create sequence comercial_privado.canal_v2_orden;
grant usage on sequence comercial_privado.canal_v2_orden to service_role;
create index canal_v2_entrada_fifo on public.canal_v2_eventos(sujeto,secuencia)
  where ambito='real' and entrada is not null;

-- El texto y su narración conservan el mismo orden lógico, con leases y UUID
-- de proveedor independientes. Esto también admite las salidas antiguas.
alter table public.canal_v2_outbox
  add column parte smallint not null default 0 check (parte in (0,1)),
  add column preparando boolean not null default false,
  add column rechazos_cuota integer not null default 0,
  drop constraint canal_v2_outbox_ambito_sujeto_evento_orden_key,
  add unique (ambito,sujeto,evento,orden,parte);

create function public.canal_v2_encolar(p_sujeto text,p_evento text,p_entrada jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if not panel_identidad.canal_v2_autorizado('real',p_sujeto) or
     p_evento !~ '^[0-9a-f]{64}$' or jsonb_typeof(p_entrada) is distinct from 'object' or
     octet_length(p_entrada::text)>65536 or
     panel_identidad.canal_v2_titular(p_entrada->>'from')::text is distinct from p_sujeto then
    raise exception 'Entrada del canal inválida';
  end if;
  insert into public.canal_v2_memoria(ambito,sujeto) values('real',p_sujeto) on conflict do nothing;
  perform from public.canal_v2_memoria where (ambito,sujeto)=('real',p_sujeto) for update;
  insert into public.canal_v2_eventos(ambito,sujeto,evento,estado,entrada,secuencia)
    values('real',p_sujeto,p_evento,'recibido',p_entrada,nextval('comercial_privado.canal_v2_orden'))
    on conflict do nothing;
  -- También recupera eventos del despliegue anterior que quedaron en error/procesando.
  update public.canal_v2_eventos set entrada=p_entrada,secuencia=nextval('comercial_privado.canal_v2_orden')
    where (ambito,sujeto,evento)=('real',p_sujeto,p_evento) and secuencia is null and estado<>'procesado';

  -- No confirmar al proveedor hasta que su trabajo durable ya esté atendido.
  return not exists(select from public.canal_v2_eventos where (ambito,sujeto,evento)=('real',p_sujeto,p_evento)
                    and entrada is not null)
     and not exists(select from public.canal_v2_outbox where (ambito,sujeto,evento)=('real',p_sujeto,p_evento)
                    and estado in ('pendiente','enviando')
                    and not exists(select from public.canal_v2_outbox b where (b.ambito,b.sujeto,b.evento)=('real',p_sujeto,p_evento)
                                   and b.parte=0 and (b.orden,b.parte)<(canal_v2_outbox.orden,canal_v2_outbox.parte) and b.estado='revisar'));
end $$;

create function public.canal_v2_primera_entrada(p_sujeto text) returns jsonb
language plpgsql set search_path='' as $$
begin
  if not panel_identidad.canal_v2_autorizado('real',p_sujeto) then return null; end if;
  return (select e.entrada from public.canal_v2_eventos e join public.canal_v2_memoria m using(ambito,sujeto)
    where e.ambito='real' and e.sujeto=p_sujeto and e.entrada is not null
    and (m.lease_hasta is null or m.lease_hasta<=clock_timestamp()) order by e.secuencia limit 1);
end $$;

create function public.canal_v2_pendientes_entrada() returns table(sujeto text)
language sql security definer set search_path='' as $$
  select e.sujeto from public.canal_v2_eventos e join public.canal_v2_memoria m using(ambito,sujeto)
    join public.comercial_sujetos s on s.agricultor_id::text=e.sujeto
    join public.agricultores a on a.id=s.agricultor_id
    where e.ambito='real' and e.entrada is not null and s.habilitado and not s.escritura_pausada
    and a.consentimiento_at is not null and (m.lease_hasta is null or m.lease_hasta<=clock_timestamp())
    group by e.sujeto order by min(e.secuencia) limit 20;
$$;

create function comercial_privado.canal_v2_actualizar_entrada() returns trigger
language plpgsql security definer set search_path='' as $$
declare aviso constant text:='No pude terminar este mensaje. Pregúntame qué quedó anotado antes de repetirlo.';
begin
  if new.entrada is not null then
    if new.estado='procesando' then
      new.intentos:=old.intentos+1;
    elsif new.estado='procesado' then
      new.entrada:=null;
    elsif new.estado='error' and new.intentos>=3 and exists(
      select from public.canal_v2_memoria m where (m.ambito,m.sujeto,m.evento)=(new.ambito,new.sujeto,new.evento)
        and m.lease_hasta>clock_timestamp()) then
      -- Sólo un fallo confirmado en el lease vigente termina los intentos.
      new.entrada:=null;
      insert into public.canal_v2_outbox(ambito,sujeto,evento,orden,contenido)
        values(new.ambito,new.sujeto,new.evento,1,jsonb_build_object('tipo','texto','texto',aviso,'voz',aviso))
        on conflict do nothing;
    end if;
  end if;
  return new;
end $$;
create trigger canal_v2_actualizar_entrada before update of estado on public.canal_v2_eventos
  for each row execute function comercial_privado.canal_v2_actualizar_entrada();

-- Un trabajador que leyó la cabeza de la cola antes que otro debe volver a
-- verificarla bajo el mismo lock de memoria que protege el lease del turno.
create or replace function public.canal_v2_reservar(p_ambito text,p_sujeto text,p_evento text)
returns jsonb language plpgsql set search_path='' as $$
declare m public.canal_v2_memoria%rowtype;
declare instante timestamptz;
declare nuevo uuid;
begin
  if not panel_identidad.canal_v2_autorizado(p_ambito,p_sujeto) then return null; end if;
  insert into public.canal_v2_memoria(ambito,sujeto) values(p_ambito,p_sujeto) on conflict do nothing;
  select * into strict m from public.canal_v2_memoria where (ambito,sujeto)=(p_ambito,p_sujeto) for update;
  if exists(select from public.canal_v2_eventos where (ambito,sujeto,evento)=(p_ambito,p_sujeto,p_evento)
    and (estado='procesado' or (secuencia is not null and entrada is null))) then return '{"estado":"duplicado"}'; end if;
  if p_ambito='real' and exists(select from public.canal_v2_eventos
    where ambito='real' and sujeto=p_sujeto and entrada is not null) and
    (select evento from public.canal_v2_eventos where ambito='real' and sujeto=p_sujeto and entrada is not null
      order by secuencia limit 1) is distinct from p_evento then return '{"estado":"ocupado"}'; end if;
  instante:=clock_timestamp();
  if m.lease_hasta>instante then return '{"estado":"ocupado"}'; end if;
  if m.evento is not null then
    update public.canal_v2_eventos set estado='error',actualizado_en=instante
      where (ambito,sujeto,evento)=(p_ambito,p_sujeto,m.evento) and estado='procesando';
  end if;
  insert into public.canal_v2_eventos(ambito,sujeto,evento,estado) values(p_ambito,p_sujeto,p_evento,'recibido')
    on conflict do nothing;
  update public.canal_v2_eventos set estado='procesando',actualizado_en=instante
    where (ambito,sujeto,evento)=(p_ambito,p_sujeto,p_evento);
  nuevo:=gen_random_uuid();
  update public.canal_v2_memoria set lease=nuevo,lease_hasta=instante+interval '2 minutes',evento=p_evento,
    revision=revision+1 where (ambito,sujeto)=(p_ambito,p_sujeto);
  return jsonb_build_object('estado','reservado','lease',nuevo);
end;
$$;

create or replace function public.canal_v2_reservar_salida(p_sujeto text)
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
  if not found or salida.estado='enviando' or salida.disponible_en>clock_timestamp() then return null; end if;
  update public.canal_v2_outbox set estado='enviando',lease=gen_random_uuid(),actualizado_en=clock_timestamp()
    where id=salida.id returning * into salida;
  select a.telefono into numero from public.agricultores a where id=p_sujeto::uuid;
  return jsonb_build_object('id',salida.id,'lease',salida.lease,'contenido',salida.contenido,'telefono',numero);
end;
$$;

-- La narración se desdobla al reservar usando el transporte nuevo, incluso
-- cuando el texto fue creado por la versión anterior. Nunca se duplica al reintentar.
create function public.canal_v2_reservar_salida_durable(p_sujeto text)
returns jsonb language plpgsql set search_path='' as $$
declare
  reserva jsonb:=public.canal_v2_reservar_salida(p_sujeto);
  salida public.canal_v2_outbox%rowtype;
begin
  if reserva is null then return null; end if;
  update public.canal_v2_outbox set preparando=true where id=(reserva->>'id')::uuid returning * into salida;
  if salida.parte=0 and jsonb_typeof(salida.contenido->'voz')='string' and length(trim(salida.contenido->>'voz'))>0 then
    insert into public.canal_v2_outbox(ambito,sujeto,evento,orden,parte,contenido)
      values(salida.ambito,salida.sujeto,salida.evento,salida.orden,1,jsonb_build_object('tipo','voz','texto',salida.contenido->>'voz'))
      on conflict do nothing;
    update public.canal_v2_outbox set contenido=contenido-'voz' where id=salida.id returning * into salida;
  end if;
  return reserva||jsonb_build_object('contenido',salida.contenido,'durable',true,'intentos',salida.rechazos_cuota);
end $$;

create function public.canal_v2_iniciar_envio(p_sujeto text,p_id uuid,p_lease uuid)
returns boolean language plpgsql set search_path='' as $$
begin
  if not panel_identidad.canal_v2_autorizado('real',p_sujeto) then return false; end if;
  update public.canal_v2_outbox set preparando=false,actualizado_en=clock_timestamp()
    where (ambito,sujeto,id,lease,estado)=('real',p_sujeto,p_id,p_lease,'enviando')
    and preparando and actualizado_en>clock_timestamp()-interval '2 minutes';
  return found;
end $$;
create function public.canal_v2_aplazar_salida(p_sujeto text,p_id uuid,p_lease uuid,p_espera_ms bigint)
returns boolean language plpgsql set search_path='' as $$
begin
  if not panel_identidad.canal_v2_autorizado('real',p_sujeto) then return false; end if;
  update public.canal_v2_outbox set estado='pendiente', preparando=false, lease=null, rechazos_cuota=rechazos_cuota+1,
    disponible_en=clock_timestamp()+make_interval(secs=>greatest(coalesce(p_espera_ms,0)/1000.0,
       least(300, power(2,least(rechazos_cuota+1,9)))*(1+random()/4))),
    actualizado_en=clock_timestamp()
    where (ambito,sujeto,id,lease,estado)=('real',p_sujeto,p_id,p_lease,'enviando');
  return found;
end $$;

-- Una narración que depende de un texto incierto no debe quedar pendiente
-- para siempre ni ocupar el cupo del cron de recuperación.
create function comercial_privado.canal_v2_revisar_voz() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.canal_v2_outbox set estado='revisar',contenido=null,preparando=false,lease=null,actualizado_en=clock_timestamp()
    where (ambito,sujeto,evento,orden,parte,estado)=(new.ambito,new.sujeto,new.evento,new.orden,1,'pendiente');
  return null;
end $$;
create trigger canal_v2_revisar_voz after update of estado on public.canal_v2_outbox
  for each row when (new.parte=0 and new.estado='revisar' and old.estado<>'revisar')
  execute function comercial_privado.canal_v2_revisar_voz();

revoke all on function comercial_privado.canal_v2_actualizar_entrada(),comercial_privado.canal_v2_revisar_voz() from public,anon,authenticated,service_role;
revoke all on function public.canal_v2_encolar(text,text,jsonb),public.canal_v2_primera_entrada(text),
  public.canal_v2_pendientes_entrada(),public.canal_v2_reservar_salida_durable(text),
  public.canal_v2_iniciar_envio(text,uuid,uuid),public.canal_v2_aplazar_salida(text,uuid,uuid,bigint)
  from public,anon,authenticated;
grant execute on function public.canal_v2_encolar(text,text,jsonb),public.canal_v2_primera_entrada(text),
  public.canal_v2_pendientes_entrada(),public.canal_v2_reservar_salida_durable(text),
  public.canal_v2_iniciar_envio(text,uuid,uuid),public.canal_v2_aplazar_salida(text,uuid,uuid,bigint) to service_role;
commit;
