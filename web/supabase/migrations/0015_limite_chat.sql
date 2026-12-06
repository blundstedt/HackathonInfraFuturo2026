-- Límite de mensajes del simulador público (/api/chat): un contador por IP con ventana de tiempo.
-- Guarda solo un hash de la IP, nunca la IP. Solo el servidor (service_role) accede.
create table if not exists public.chat_limite (
  clave text primary key check (clave ~ '^[0-9a-f]{64}$'),
  ventana_inicio timestamptz not null,
  usos integer not null default 0 check (usos >= 0)
);

alter table public.chat_limite enable row level security;
revoke all on public.chat_limite from anon, authenticated;
grant select, insert, update on public.chat_limite to service_role;

-- La actualización condicional serializa las reservas concurrentes de una misma IP.
create or replace function public.chat_reservar_turno(p_clave text)
returns boolean language sql volatile security invoker set search_path = '' as $$
  with reserva as (
    insert into public.chat_limite as limite (clave, ventana_inicio, usos)
    values (p_clave, statement_timestamp(), 1)
    on conflict (clave) do update
    set ventana_inicio = case
          when limite.ventana_inicio <= statement_timestamp() - interval '10 minutes'
            then statement_timestamp() else limite.ventana_inicio end,
        usos = case
          when limite.ventana_inicio <= statement_timestamp() - interval '10 minutes'
            then 1 else limite.usos + 1 end
    where limite.ventana_inicio <= statement_timestamp() - interval '10 minutes'
       or limite.usos < 30
    returning 1
  )
  select exists (select from reserva);
$$;

revoke all on function public.chat_reservar_turno(text) from public, anon, authenticated;
grant execute on function public.chat_reservar_turno(text) to service_role;
