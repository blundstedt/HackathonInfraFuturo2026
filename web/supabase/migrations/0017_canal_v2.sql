begin;
create table if not exists public.canal_v2_memoria (
  ambito text check (ambito in ('real','simulador')),
  sujeto text,
  revision bigint not null default 0 check (revision >= 0),
  datos jsonb not null default '{"contexto":{},"pendientes":[]}',
  lease uuid,
  lease_hasta timestamptz,
  evento text,
  primary key (ambito,sujeto)
);
create table if not exists public.canal_v2_eventos (
  ambito text,
  sujeto text,
  evento text check (evento ~ '^[0-9a-f]{64}$'),
  estado text not null check (estado in ('recibido','procesando','procesado','error')),
  actualizado_en timestamptz not null default clock_timestamp(),
  primary key (ambito,sujeto,evento),
  foreign key (ambito,sujeto) references public.canal_v2_memoria on delete cascade
);
create table if not exists public.canal_v2_outbox (
  id uuid primary key default gen_random_uuid(),
  ambito text not null,
  sujeto text not null,
  evento text not null,
  orden int not null,
  contenido jsonb,
  estado text not null default 'pendiente' check (estado in ('pendiente','enviando','aceptado','entregado','revisar')),
  actualizado_en timestamptz not null default clock_timestamp(),
  disponible_en timestamptz not null default clock_timestamp(),
  lease uuid,
  proveedor_id text unique,
  unique (ambito,sujeto,evento,orden),
  foreign key (ambito,sujeto,evento) references public.canal_v2_eventos on delete cascade
);
create index if not exists canal_v2_outbox_pendiente on public.canal_v2_outbox(ambito,sujeto,disponible_en,id) where estado='pendiente';
alter table public.canal_v2_memoria enable row level security;
alter table public.canal_v2_eventos enable row level security;
alter table public.canal_v2_outbox enable row level security;
revoke all on public.canal_v2_memoria,public.canal_v2_eventos,public.canal_v2_outbox from public,anon,authenticated;
grant select,insert,update,delete on public.canal_v2_memoria,public.canal_v2_eventos,public.canal_v2_outbox to service_role;

create or replace function panel_identidad.canal_v2_titular(p_telefono text)
returns uuid language sql stable security definer set search_path='' as $$
  select t.id from panel_identidad.titular_wa(panel_identidad.telefono_canonico(p_telefono)) t
  join public.comercial_sujetos s on s.agricultor_id=t.id
  where s.migrado_en is not null and s.habilitado and not s.escritura_pausada;
$$;
revoke all on function panel_identidad.canal_v2_titular(text) from public,anon,authenticated;
grant execute on function panel_identidad.canal_v2_titular(text) to service_role;

create or replace function public.canal_v2_resolver(p_telefono text)
returns uuid language sql stable set search_path='' as $$
  select panel_identidad.canal_v2_titular(p_telefono);
$$;

create or replace function panel_identidad.canal_v2_autorizado(p_ambito text,p_sujeto text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_ambito='simulador' then return coalesce(p_sujeto ~ '^[A-Za-z0-9_-]{16,128}$',false); end if;
  if p_ambito is distinct from 'real' or p_sujeto is null or
    p_sujeto !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return false; end if;
  -- Mismo lock que el retiro de consentimiento o la pausa del corte.
  perform from public.agricultores a join public.comercial_sujetos c on c.agricultor_id=a.id
    where a.id=p_sujeto::uuid and a.consentimiento_at is not null and c.habilitado and c.migrado_en is not null
    and not c.escritura_pausada
    and exists(select from panel_identidad.titular_wa(panel_identidad.telefono_canonico(a.telefono)) t where t.id=a.id)
    for share of a,c;
  return found;
end;
$$;

create or replace function public.canal_v2_leer(p_ambito text,p_sujeto text)
returns jsonb language plpgsql set search_path='' as $$
declare resultado jsonb;
begin
  if not panel_identidad.canal_v2_autorizado(p_ambito,p_sujeto) then return null; end if;
  select datos || jsonb_build_object('revision',revision) into resultado from public.canal_v2_memoria
    where (ambito,sujeto)=(p_ambito,p_sujeto);
  return coalesce(resultado,'{"revision":0,"contexto":{},"pendientes":[]}'::jsonb);
end;
$$;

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
    and estado='procesado') then return '{"estado":"duplicado"}'; end if;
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

create or replace function public.canal_v2_guardar(p_ambito text,p_sujeto text,p_revision bigint,p_memoria jsonb,p_lease uuid)
returns text language plpgsql set search_path='' as $$
begin
  if not panel_identidad.canal_v2_autorizado(p_ambito,p_sujeto) then return 'conflict'; end if;
  if jsonb_typeof(p_memoria) is distinct from 'object' or octet_length(p_memoria::text)>65536 then
    raise exception 'Memoria inválida';
  end if;
  if p_lease is null and p_revision=0 then
    insert into public.canal_v2_memoria(ambito,sujeto) values(p_ambito,p_sujeto) on conflict do nothing;
  end if;
  update public.canal_v2_memoria set datos=p_memoria-'revision',revision=revision+1
    where (ambito,sujeto,revision)=(p_ambito,p_sujeto,p_revision)
      and ((p_lease is null and lease is null) or (lease=p_lease and lease_hasta>clock_timestamp()));
  if found then return 'ok'; end if;
  return 'conflict';
end;
$$;

-- La memoria, la deduplicación y la salida se guardan juntas.
create or replace function public.canal_v2_finalizar(
  p_ambito text,p_sujeto text,p_evento text,p_lease uuid,p_estado text,p_revision bigint,p_memoria jsonb,p_salidas jsonb
) returns text language plpgsql set search_path='' as $$
declare m public.canal_v2_memoria%rowtype;
begin
  if not panel_identidad.canal_v2_autorizado(p_ambito,p_sujeto) then return 'conflict'; end if;
  if p_estado is null or p_estado not in ('procesado','error') or jsonb_typeof(p_salidas) is distinct from 'array'
    or jsonb_array_length(p_salidas)>10 or octet_length(p_salidas::text)>65536
    or (p_ambito='simulador' and p_salidas<>'[]'::jsonb)
    or (p_estado='error' and (p_memoria is not null or p_salidas<>'[]'::jsonb)) then
    raise exception 'Salida de turno inválida';
  end if;
  select * into m from public.canal_v2_memoria where (ambito,sujeto)=(p_ambito,p_sujeto) for update;
  if not found or p_lease is null or m.lease is distinct from p_lease or m.evento is distinct from p_evento
    or m.lease_hasta<=clock_timestamp() then return 'conflict'; end if;
  if p_memoria is not null and public.canal_v2_guardar(p_ambito,p_sujeto,p_revision,p_memoria,p_lease)<>'ok'
    then return 'conflict'; end if;
  insert into public.canal_v2_outbox(ambito,sujeto,evento,orden,contenido)
    select p_ambito,p_sujeto,p_evento,ordinality::int,item
    from jsonb_array_elements(p_salidas) with ordinality as s(item,ordinality);
  update public.canal_v2_eventos set estado=p_estado,actualizado_en=clock_timestamp()
    where (ambito,sujeto,evento)=(p_ambito,p_sujeto,p_evento);
  update public.canal_v2_memoria set lease=null,lease_hasta=null,evento=null,revision=revision+1
    where (ambito,sujeto)=(p_ambito,p_sujeto);
  return 'ok';
end;
$$;

create or replace function public.canal_v2_reservar_salida(p_sujeto text)
returns jsonb language plpgsql set search_path='' as $$
declare salida public.canal_v2_outbox%rowtype;
declare numero text;
begin
  if not panel_identidad.canal_v2_autorizado('real',p_sujeto) then return null; end if;
  update public.canal_v2_outbox set estado='revisar',lease=null,contenido=null,actualizado_en=clock_timestamp()
    where ambito='real' and sujeto=p_sujeto and estado='enviando' and actualizado_en<clock_timestamp()-interval '2 minutes';
  select * into salida from public.canal_v2_outbox o
    where o.ambito='real' and o.sujeto=p_sujeto and o.estado='pendiente' and o.disponible_en<=clock_timestamp()
      and not exists(select from public.canal_v2_outbox anterior
        where (anterior.ambito,anterior.sujeto,anterior.evento)=(o.ambito,o.sujeto,o.evento)
          and anterior.orden<o.orden and anterior.estado not in ('aceptado','entregado'))
    order by o.disponible_en,o.orden,o.id limit 1 for update of o skip locked;
  if not found then return null; end if;
  update public.canal_v2_outbox set estado='enviando',lease=gen_random_uuid(),actualizado_en=clock_timestamp()
    where id=salida.id returning * into salida;
  select a.telefono into numero from public.agricultores a where id=p_sujeto::uuid;
  return jsonb_build_object('id',salida.id,'lease',salida.lease,'contenido',salida.contenido,'telefono',numero);
end;
$$;

create or replace function panel_identidad.canal_v2_pendientes_salida()
returns table(sujeto text) language sql security definer set search_path='' as $$
  select o.sujeto from public.canal_v2_outbox o
  join public.comercial_sujetos s on s.agricultor_id::text=o.sujeto
  join public.agricultores a on a.id=s.agricultor_id
  where o.ambito='real' and s.habilitado and s.migrado_en is not null and a.consentimiento_at is not null
    and not s.escritura_pausada
    and ((o.estado='enviando' and o.actualizado_en<clock_timestamp()-interval '2 minutes')
      or (o.estado='pendiente' and o.disponible_en<=clock_timestamp()
        and not exists(select from public.canal_v2_outbox anterior
          where (anterior.ambito,anterior.sujeto,anterior.evento)=(o.ambito,o.sujeto,o.evento)
            and anterior.orden<o.orden and anterior.estado not in ('aceptado','entregado'))))
  group by o.sujeto order by min(o.disponible_en),o.sujeto limit 20;
$$;
create or replace function public.canal_v2_pendientes_salida()
returns table(sujeto text) language sql set search_path='' as $$
  select * from panel_identidad.canal_v2_pendientes_salida();
$$;
revoke all on function panel_identidad.canal_v2_pendientes_salida(),public.canal_v2_pendientes_salida()
  from public,anon,authenticated;
grant execute on function panel_identidad.canal_v2_pendientes_salida(),public.canal_v2_pendientes_salida() to service_role;


create or replace function public.canal_v2_resultado_salida(
  p_sujeto text,p_id uuid,p_lease uuid,p_estado text,p_proveedor_id text
) returns boolean language plpgsql set search_path='' as $$
begin
  if not panel_identidad.canal_v2_autorizado('real',p_sujeto) or p_estado is null
    or p_estado not in ('aceptado','reintentar','revisar') or
    (p_estado='aceptado' and (p_proveedor_id is null or length(p_proveedor_id) not between 1 and 160))
    then return false; end if;
  update public.canal_v2_outbox set estado=case when p_estado='reintentar' then 'pendiente' else p_estado end,
    lease=null,proveedor_id=case when p_estado='aceptado' then p_proveedor_id end,
    contenido=case when p_estado='reintentar' then contenido end,
    disponible_en=clock_timestamp()+interval '1 minute',actualizado_en=clock_timestamp()
    where ambito='real' and sujeto=p_sujeto and id=p_id and lease=p_lease and estado='enviando';
  return found;
end;
$$;

create or replace function public.canal_v2_salida_entregada(p_proveedor_id text)
returns boolean language plpgsql set search_path='' as $$
begin
  update public.canal_v2_outbox set estado='entregado',actualizado_en=clock_timestamp()
    where proveedor_id=p_proveedor_id and estado='aceptado';
  return found;
end;
$$;

create or replace function panel_identidad.canal_v2_purgar_identidad()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' or old.telefono is distinct from new.telefono or old.consentimiento_at is distinct from new.consentimiento_at then
    delete from public.canal_v2_memoria where ambito='real' and sujeto=old.id::text;
  end if;
  return null;
end;
$$;
revoke all on function panel_identidad.canal_v2_purgar_identidad() from public,anon,authenticated,service_role;
drop trigger if exists canal_v2_purgar_identidad on public.agricultores;
create trigger canal_v2_purgar_identidad after delete or update of telefono,consentimiento_at on public.agricultores
  for each row execute function panel_identidad.canal_v2_purgar_identidad();

revoke all on function public.canal_v2_resolver(text),panel_identidad.canal_v2_autorizado(text,text),
  public.canal_v2_leer(text,text),public.canal_v2_reservar(text,text,text),
  public.canal_v2_guardar(text,text,bigint,jsonb,uuid),public.canal_v2_finalizar(text,text,text,uuid,text,bigint,jsonb,jsonb),
  public.canal_v2_reservar_salida(text),public.canal_v2_resultado_salida(text,uuid,uuid,text,text),
  public.canal_v2_salida_entregada(text) from public,anon,authenticated;
grant execute on function public.canal_v2_resolver(text),panel_identidad.canal_v2_autorizado(text,text),
  public.canal_v2_leer(text,text),public.canal_v2_reservar(text,text,text),
  public.canal_v2_guardar(text,text,bigint,jsonb,uuid),public.canal_v2_finalizar(text,text,text,uuid,text,bigint,jsonb,jsonb),
  public.canal_v2_reservar_salida(text),public.canal_v2_resultado_salida(text,uuid,uuid,text,text),
  public.canal_v2_salida_entregada(text) to service_role;
-- El cron legado respeta el corte irreversible aun con COMERCIAL_V2 apagado.
create or replace function panel_identidad.canal_v2_migrado(p_agricultor uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from public.comercial_sujetos where agricultor_id=p_agricultor and migrado_en is not null);
$$;
revoke all on function panel_identidad.canal_v2_migrado(uuid) from public,anon,authenticated;
grant execute on function panel_identidad.canal_v2_migrado(uuid) to service_role;

create or replace function public.reservar_recordatorio() returns table(caso_id uuid,telefono text)
language sql set search_path=public as $$
  with candidato as (
    select c.id, a.telefono from casos c
    join agricultores a on a.id=c.agricultor_id
    join lateral (select datos from acuerdos where acuerdos.caso_id=c.id order by created_at desc,id desc limit 1) t on true
    left join recordatorios_pago r on r.caso_id=c.id
    where c.estado='acordado' and a.consentimiento_at is not null and a.recordatorios_autorizados_at is not null
      and not panel_identidad.canal_v2_migrado(a.id)
      and a.telefono ~ '^[+]?[1-9][0-9]{7,14}$'
      and (r.estado is null or (r.estado='reintentar' and r.actualizado_en < now()-interval '1 hour'))
      and (t.datos->>'fecha')::timestamptz + make_interval(days => (t.datos#>>'{oferta,plazoPagoDias}')::int) <= now()
      and not exists(select from liquidaciones l where l.caso_id=c.id)
    order by c.created_at,c.id limit 1 for update of c skip locked
  ), reserva as (
    insert into recordatorios_pago(caso_id,estado) select id,'reservado' from candidato
    on conflict (caso_id) do update set estado='reservado',actualizado_en=now() where recordatorios_pago.estado='reintentar'
    returning recordatorios_pago.caso_id
  ) select candidato.id,candidato.telefono from candidato join reserva on candidato.id=reserva.caso_id;
$$;

create table if not exists public.recordatorios_pago_v2 (
  id uuid primary key default gen_random_uuid(),
  sujeto text not null,
  agricultor_id uuid not null references public.agricultores(id) on delete cascade,
  caso_id text not null,
  fecha date not null,
  estado text not null check (estado in ('enviando','aceptado','entregado','reintentar','revisar')),
  lease uuid,
  proveedor_id text unique,
  actualizado_en timestamptz not null default clock_timestamp(),
  unique (sujeto,caso_id,fecha)
);
alter table public.recordatorios_pago_v2 enable row level security;
revoke all on public.recordatorios_pago_v2 from public,anon,authenticated;
grant select,insert,update,delete on public.recordatorios_pago_v2 to service_role;

create or replace function panel_identidad.cron_v2_pendientes(p_sujeto text,p_caso text)
returns table(sujeto text,caso_id text,revision bigint,fecha text)
language sql security definer set search_path='' as $$
  select c.sujeto,c.id,c.revision,c.datos#>>'{recordatorio,fecha}'
  from public.casos_v2 c
  join public.comercial_sujetos s on c.sujeto=s.agricultor_id::text
  join public.agricultores a on a.id=s.agricultor_id
  left join public.recordatorios_pago_v2 r on (r.sujeto,r.caso_id,r.fecha::text) =
    (c.sujeto,c.id,c.datos#>>'{recordatorio,fecha}')
  where c.ambito='real' and c.estado in ('acordado','entregado')
    and s.migrado_en is not null and s.habilitado and not s.escritura_pausada
    and a.consentimiento_at is not null and a.recordatorios_autorizados_at is not null
    and exists(select from panel_identidad.titular_wa(panel_identidad.telefono_canonico(a.telefono)) t where t.id=a.id)
    and c.datos#>'{recordatorio,activo}'='true'::jsonb
    and c.datos#>>'{recordatorio,fecha}' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    and c.datos#>>'{recordatorio,fecha}' <= (statement_timestamp() at time zone 'America/Santiago')::date::text
    and (r.estado is null or (r.estado='reintentar' and r.actualizado_en <= statement_timestamp()-interval '1 hour'))
    and (p_sujeto is null or (c.sujeto,c.id)>(p_sujeto,p_caso))
  order by c.sujeto,c.id limit 20;
$$;

create or replace function panel_identidad.cron_v2_reservar(p_sujeto text,p_caso text,p_revision bigint,p_fecha date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare numero text;
declare salida public.recordatorios_pago_v2%rowtype;
begin
  if not panel_identidad.canal_v2_autorizado('real',p_sujeto) then return null; end if;
  select a.telefono into numero from public.agricultores a where a.id=p_sujeto::uuid
    and exists(select from public.comercial_sujetos s where s.agricultor_id=a.id and not s.escritura_pausada)
    and a.recordatorios_autorizados_at is not null and a.telefono ~ '^[+]?[1-9][0-9]{7,14}$';
  if not found then return null; end if;
  perform from public.casos_v2 c where (c.ambito,c.sujeto,c.id,c.revision)=('real',p_sujeto,p_caso,p_revision)
    and c.estado in ('acordado','entregado') and c.datos#>'{recordatorio,activo}'='true'::jsonb
    and c.datos#>>'{recordatorio,fecha}'=p_fecha::text
    and p_fecha <= (clock_timestamp() at time zone 'America/Santiago')::date for share;
  if not found then return null; end if;
  insert into public.recordatorios_pago_v2 as r(sujeto,agricultor_id,caso_id,fecha,estado,lease)
    values(p_sujeto,p_sujeto::uuid,p_caso,p_fecha,'enviando',gen_random_uuid())
  on conflict (sujeto,caso_id,fecha) do update
    set estado='enviando',lease=excluded.lease,actualizado_en=clock_timestamp()
    where r.estado='reintentar' and r.actualizado_en<=clock_timestamp()-interval '1 hour'
  returning * into salida;
  if not found then return null; end if;
  return jsonb_build_object('id',salida.id,'lease',salida.lease,'telefono',numero);
end;
$$;

create or replace function public.cron_v2_resultado(p_id uuid,p_lease uuid,p_estado text,p_proveedor text)
returns boolean language plpgsql set search_path='' as $$
begin
  if p_estado is null or p_estado not in ('aceptado','reintentar','revisar') or
    (p_estado='aceptado' and (p_proveedor is null or length(p_proveedor) not between 1 and 160)) then return false; end if;
  update public.recordatorios_pago_v2 set estado=p_estado,lease=null,
    proveedor_id=case when p_estado='aceptado' then p_proveedor end,actualizado_en=clock_timestamp()
    where id=p_id and lease=p_lease and estado='enviando';
  return found;
end;
$$;

create or replace function public.cron_v2_conciliar_interrumpidos()
returns void language sql set search_path='' as $$
  update public.recordatorios_pago_v2 set estado='revisar',lease=null,actualizado_en=clock_timestamp()
    where estado='enviando' and actualizado_en<clock_timestamp()-interval '2 minutes';
$$;

create or replace function public.cron_v2_entregado(p_proveedor text)
returns boolean language plpgsql set search_path='' as $$
begin
  update public.recordatorios_pago_v2 set estado='entregado',actualizado_en=clock_timestamp()
    where proveedor_id=p_proveedor and estado='aceptado';
  return found;
end;
$$;

revoke all on function panel_identidad.cron_v2_pendientes(text,text),
  panel_identidad.cron_v2_reservar(text,text,bigint,date) from public,anon,authenticated;
grant execute on function panel_identidad.cron_v2_pendientes(text,text),
  panel_identidad.cron_v2_reservar(text,text,bigint,date) to service_role;
create or replace function public.cron_v2_pendientes(p_sujeto text,p_caso text)
returns table(sujeto text,caso_id text,revision bigint,fecha text)
language sql set search_path='' as $$
  select * from panel_identidad.cron_v2_pendientes(p_sujeto,p_caso);
$$;
create or replace function public.cron_v2_reservar(p_sujeto text,p_caso text,p_revision bigint,p_fecha date)
returns jsonb language sql set search_path='' as $$
  select panel_identidad.cron_v2_reservar(p_sujeto,p_caso,p_revision,p_fecha);
$$;

revoke all on function public.cron_v2_pendientes(text,text),public.cron_v2_reservar(text,text,bigint,date),
  public.cron_v2_resultado(uuid,uuid,text,text),public.cron_v2_conciliar_interrumpidos(),public.cron_v2_entregado(text)
  from public,anon,authenticated;
grant execute on function public.cron_v2_pendientes(text,text),public.cron_v2_reservar(text,text,bigint,date),
  public.cron_v2_resultado(uuid,uuid,text,text),public.cron_v2_conciliar_interrumpidos(),public.cron_v2_entregado(text) to service_role;

create index if not exists chat_limite_ventana_inicio on public.chat_limite(ventana_inicio,clave);
create index if not exists canal_v2_outbox_entregadas on public.canal_v2_outbox(actualizado_en,id) where estado='entregado';

create or replace function panel_identidad.chat_purgar_limite()
returns void language sql security definer set search_path='' as $$
  with antiguas as (
    select clave from public.chat_limite where ventana_inicio<statement_timestamp()-interval '1 day'
      order by ventana_inicio,clave limit 1000 for update skip locked
  )
  delete from public.chat_limite c using antiguas a where c.clave=a.clave;
$$;
revoke all on function panel_identidad.chat_purgar_limite() from public,anon,authenticated;
grant execute on function panel_identidad.chat_purgar_limite() to service_role;

create or replace function public.cron_v2_mantenimiento()
returns void language plpgsql set search_path='' as $$
begin
  perform panel_identidad.chat_purgar_limite();
  perform public.comercial_purgar_confirmaciones();
  -- Las huellas de eventos procesados conservan la deduplicación tras esta limpieza.
  with antiguas as (
    select id from public.canal_v2_outbox
      where estado='entregado' and actualizado_en<statement_timestamp()-interval '30 days'
      order by actualizado_en,id limit 1000 for update skip locked
  )
  delete from public.canal_v2_outbox o using antiguas a where o.id=a.id;
end;
$$;
revoke all on function public.cron_v2_mantenimiento() from public,anon,authenticated;
grant execute on function public.cron_v2_mantenimiento() to service_role;


commit;

