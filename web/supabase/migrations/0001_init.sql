-- Esquema inicial. Dueño: Maxi. Cambios: nueva migración 0002_..., nunca editar esta.
-- RLS activado y sin políticas públicas: solo el servidor (service role) lee y escribe.

create extension if not exists pgcrypto;

create table agricultores (
  id uuid primary key default gen_random_uuid(),
  telefono text unique not null,
  nombre text,
  comuna text,
  consentimiento_at timestamptz,
  created_at timestamptz default now()
);

create table casos (
  id uuid primary key default gen_random_uuid(),
  agricultor_id uuid references agricultores(id) on delete cascade,
  producto text,
  estado text not null default 'negociando'
    check (estado in ('negociando','acordado','liquidado','revisado','cerrado')),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table ofertas (
  id uuid primary key default gen_random_uuid(),
  caso_id uuid references casos(id) on delete cascade,
  comprador_nombre text,
  comprador_rut text,
  datos jsonb not null, -- tipo Oferta
  created_at timestamptz default now()
);

create table acuerdos (
  id uuid primary key default gen_random_uuid(),
  caso_id uuid references casos(id) on delete cascade,
  oferta_id uuid references ofertas(id),
  volumen_kg numeric not null,
  audio_path text,
  transcripcion text,
  version int not null default 1,
  created_at timestamptz default now()
);

create table liquidaciones (
  id uuid primary key default gen_random_uuid(),
  caso_id uuid references casos(id) on delete cascade,
  imagen_path text,
  datos jsonb not null, -- tipo Liquidacion
  confirmada boolean not null default false,
  created_at timestamptz default now()
);

-- Expediente vivo: cada recalculo agrega una versión nueva, no borra la anterior.
create table observaciones (
  id uuid primary key default gen_random_uuid(),
  caso_id uuid references casos(id) on delete cascade,
  liquidacion_id uuid references liquidaciones(id) on delete cascade,
  version int not null default 1,
  conciliacion jsonb not null, -- tipo Conciliacion
  created_at timestamptz default now()
);

create table mensajes (
  id uuid primary key default gen_random_uuid(),
  agricultor_id uuid references agricultores(id) on delete cascade,
  caso_id uuid references casos(id) on delete set null,
  direccion text not null check (direccion in ('entrante','saliente')),
  tipo text not null, -- text, audio, image
  contenido text,
  media_path text,
  wa_message_id text unique, -- evita procesar dos veces el reintento de Meta
  created_at timestamptz default now()
);

create table precios_referencia (
  id uuid primary key default gen_random_uuid(),
  producto text not null,
  mercado text not null,
  fecha date not null,
  unidad text,
  precio_promedio numeric,
  fuente_url text,
  unique (producto, mercado, fecha)
);

create table verificaciones_comprador (
  id uuid primary key default gen_random_uuid(),
  rut text not null,
  resultado jsonb not null, -- tipo VerificacionComprador
  consultado_at timestamptz default now()
);

alter table agricultores enable row level security;
alter table casos enable row level security;
alter table ofertas enable row level security;
alter table acuerdos enable row level security;
alter table liquidaciones enable row level security;
alter table observaciones enable row level security;
alter table mensajes enable row level security;
alter table precios_referencia enable row level security;
alter table verificaciones_comprador enable row level security;

-- Storage: crear el bucket privado "medios" desde el panel de Supabase (fotos y audios).
