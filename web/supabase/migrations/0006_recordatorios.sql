-- El canal habilita el contacto después de verificar su origen y consentimiento.
alter table agricultores add column recordatorios_autorizados_at timestamptz;
create table recordatorios_pago (
  caso_id uuid primary key references casos(id),
  estado text not null check (estado in ('reservado','aceptado','reintentar','revisar')),
  actualizado_en timestamptz not null default now()
);
alter table recordatorios_pago enable row level security;
revoke all on recordatorios_pago from public,anon,authenticated;
grant select,insert,update on recordatorios_pago to service_role;

create function reservar_recordatorio() returns table(caso_id uuid,telefono text)
language sql set search_path=public as $$
  with candidato as (
    select c.id, a.telefono from casos c
    join agricultores a on a.id=c.agricultor_id
    join lateral (select datos from acuerdos where acuerdos.caso_id=c.id order by created_at desc,id desc limit 1) t on true
    left join recordatorios_pago r on r.caso_id=c.id
    where c.estado='acordado' and a.consentimiento_at is not null and a.recordatorios_autorizados_at is not null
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
revoke all on function reservar_recordatorio() from public,anon,authenticated;
grant execute on function reservar_recordatorio() to service_role;
