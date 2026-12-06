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
