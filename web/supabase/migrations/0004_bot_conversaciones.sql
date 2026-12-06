-- Estado de la conversación del bot de WhatsApp (lib/db) y control de mensajes repetidos por reintentos del webhook.
-- Solo el servidor (service_role) accede; no hay acceso público.
create table if not exists public.bot_conversaciones (
  telefono text primary key,
  estado jsonb not null,
  actualizado_en timestamptz not null default now()
);

create table if not exists public.bot_mensajes (
  id text primary key,
  recibido_en timestamptz not null default now()
);

alter table public.bot_conversaciones enable row level security;
alter table public.bot_mensajes enable row level security;
revoke all on public.bot_conversaciones, public.bot_mensajes from anon, authenticated;
grant select, insert, update on public.bot_conversaciones, public.bot_mensajes to service_role;
