-- Exclusivamente para el contenedor PostgreSQL vacío de CI.
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users (
  id uuid primary key, phone text, phone_confirmed_at timestamptz, role text,
  is_anonymous boolean default false, deleted_at timestamptz, banned_until timestamptz,
  encrypted_password text, email_confirmed_at timestamptz, raw_user_meta_data jsonb
);
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean);
create table storage.objects (bucket_id text, name text, metadata jsonb, primary key (bucket_id,name));
