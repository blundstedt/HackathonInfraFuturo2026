begin;

create table if not exists public.comercial_originales (
  id uuid primary key default gen_random_uuid(),
  ambito text not null,
  sujeto text not null,
  caso_id text not null,
  hash text not null check (hash ~ '^[0-9a-f]{64}$'),
  tipo_mime text not null,
  bytes integer not null check (bytes between 1 and 8388608),
  ruta text not null unique,
  creado_en timestamptz not null default clock_timestamp(),
  foreign key (ambito,sujeto,caso_id) references public.casos_v2 on delete cascade,
  unique (ambito,sujeto,caso_id,hash)
);

alter table public.comercial_originales enable row level security;
revoke all on public.comercial_originales from public,anon,authenticated,service_role;

create or replace function comercial_privado.formato_original(p_mime text)
returns table(extension text,tipo text)
language sql immutable set search_path = '' as $$
  select f.extension,f.tipo from (values
    ('application/pdf','pdf','pdf'),('text/plain','txt','texto'),
    ('image/jpeg','jpg','foto'),('image/png','png','foto'),('image/webp','webp','foto'),
    ('audio/aac','aac','audio'),('audio/amr','amr','audio'),('audio/mp4','m4a','audio'),
    ('audio/mpeg','mp3','audio'),('audio/ogg','ogg','audio'),('audio/wav','wav','audio'),('audio/webm','webm','audio')
  ) f(mime,extension,tipo) where f.mime=p_mime
$$;

create or replace function comercial_privado.ruta_original(p_canal text,p_sujeto text,p_id text,p_hash text,p_mime text) returns text
language sql immutable set search_path = '' as $$
  select 'comercial-v2/'||comercial_privado.ambito(p_canal)||'/'||p_sujeto||'/'
    ||encode(sha256(convert_to(p_id,'UTF8')),'hex')||'/'||p_hash||'.'||f.extension
  from comercial_privado.formato_original(p_mime) f
  where p_sujeto ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' and p_hash ~ '^[0-9a-f]{64}$'
$$;

create or replace function comercial_privado.objeto_disponible(p_ruta text,p_mime text,p_bytes integer) returns boolean
language plpgsql stable set search_path = '' as $$
declare
  existe boolean;
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then return false; end if;
  execute 'select exists (
    select 1 from storage.objects o join storage.buckets b on b.id=o.bucket_id
    where o.bucket_id=$1 and o.name=$2 and b.public is false
      and to_jsonb(o)#>>''{metadata,mimetype}''=$3 and to_jsonb(o)#>>''{metadata,size}''=$4
      and to_jsonb(o)->>''is_delete_marker'' is distinct from ''true'')'
    into existe using 'medios',p_ruta,p_mime,p_bytes::text;
  return existe;
end $$;

create or replace function comercial_privado.bucket_original_privado() returns boolean
language plpgsql stable set search_path = '' as $$
declare
  existe boolean;
begin
  if to_regclass('storage.buckets') is null then return false; end if;
  execute 'select exists(select 1 from storage.buckets where id=$1 and public is false)' into existe using 'medios';
  return existe;
end $$;

create or replace function public.comercial_original_destino(
  p_canal text,p_sujeto text,p_id text,p_hash text,p_mime text,p_bytes integer
) returns text
language sql stable security definer set search_path = '' as $$
  select comercial_privado.ruta_original(p_canal,p_sujeto,p_id,p_hash,p_mime)
  from public.casos_v2 c
  where (c.ambito,c.sujeto,c.id)=(comercial_privado.ambito(p_canal),p_sujeto,p_id) and c.estado<>'archivado'
    and p_bytes between 1 and 8388608 and public.comercial_habilitado(p_canal,p_sujeto)
    and comercial_privado.bucket_original_privado()
    and not exists(select 1 from public.comercial_sujetos s where s.agricultor_id=c.agricultor_id and s.escritura_pausada)
$$;

create or replace function public.comercial_original_registrar(
  p_canal text,p_sujeto text,p_id text,p_hash text,p_mime text,p_bytes integer
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ambito text := comercial_privado.ambito(p_canal);
  v_ruta text;
  original public.comercial_originales%rowtype;
begin
  if v_ambito='real' then perform comercial_privado.bloquear_real(p_sujeto); end if;
  if not coalesce(public.comercial_habilitado(p_canal,p_sujeto),false) then return null; end if;
  perform 1 from public.casos_v2 c where (c.ambito,c.sujeto,c.id)=(v_ambito,p_sujeto,p_id) for update;
  if not found then return null; end if;
  v_ruta := public.comercial_original_destino(p_canal,p_sujeto,p_id,p_hash,p_mime,p_bytes);
  if v_ruta is null or not comercial_privado.objeto_disponible(v_ruta,p_mime,p_bytes) then return null; end if;

  insert into public.comercial_originales(ambito,sujeto,caso_id,hash,tipo_mime,bytes,ruta)
    values(v_ambito,p_sujeto,p_id,p_hash,p_mime,p_bytes,v_ruta)
    on conflict(ambito,sujeto,caso_id,hash) do nothing returning * into original;
  if not found then
    select * into original from public.comercial_originales o
      where (o.ambito,o.sujeto,o.caso_id,o.hash)=(v_ambito,p_sujeto,p_id,p_hash);
  end if;
  if not found or original.tipo_mime<>p_mime or original.bytes<>p_bytes or original.ruta<>v_ruta then return null; end if;
  return jsonb_build_object(
    'id',original.id,'mensajeId',original.id,'hash',original.hash,'creadoEn',original.creado_en,
    'tipo',(select tipo from comercial_privado.formato_original(original.tipo_mime)));
end $$;

create or replace function comercial_privado.evidencia_de_caso(p_canal text,p_sujeto text,p_caso text,p_meta jsonb) returns boolean
language plpgsql stable set search_path = '' as $$
declare
  original public.comercial_originales%rowtype;
begin
  if coalesce(p_meta->>'mensajeId','') !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' then return false; end if;
  select * into original from public.comercial_originales o where o.id=(p_meta->>'mensajeId')::uuid;
  if found then
    return (original.ambito,original.sujeto,original.caso_id)
      is not distinct from (comercial_privado.ambito(p_canal),p_sujeto,p_caso)
      and p_meta->>'id' is not distinct from original.id::text
      and p_meta->>'hash' is not distinct from original.hash
      and p_meta->>'tipo' is not distinct from (select tipo from comercial_privado.formato_original(original.tipo_mime))
      and comercial_privado.objeto_disponible(original.ruta,original.tipo_mime,original.bytes);
  end if;
  return coalesce(comercial_privado.ambito(p_canal)='real'
    and p_sujeto ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$',false)
    and comercial_privado.evidencia_legacy(p_sujeto::uuid,p_caso,p_meta);
end $$;

create or replace function public.comercial_original_leer(
  p_canal text,p_sujeto text,p_id text,p_evidencia text
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  evidencia jsonb;
  original public.comercial_originales%rowtype;
  mensaje public.mensajes%rowtype;
begin
  if not coalesce(public.comercial_habilitado(p_canal,p_sujeto),false) then return null; end if;
  select e into evidencia from public.casos_v2 c cross join lateral jsonb_array_elements(c.datos->'evidencias') e
    where (c.ambito,c.sujeto,c.id)=(comercial_privado.ambito(p_canal),p_sujeto,p_id) and e->>'id'=p_evidencia;
  if not found or not comercial_privado.evidencia_de_caso(p_canal,p_sujeto,p_id,evidencia) then return null; end if;

  select * into original from public.comercial_originales o where o.id=(evidencia->>'mensajeId')::uuid;
  if found then
    return jsonb_build_object('ruta',original.ruta,'tipoMime',original.tipo_mime,'bytes',original.bytes);
  end if;
  select * into mensaje from public.mensajes m where m.id=(evidencia->>'mensajeId')::uuid;
  if not found then return null; end if;
  if mensaje.media_path is null then
    return jsonb_build_object('texto',mensaje.contenido,'tipoMime','text/plain','bytes',octet_length(convert_to(mensaje.contenido,'UTF8')));
  end if;
  if not comercial_privado.bucket_original_privado() then return null; end if;
  return jsonb_build_object('ruta',mensaje.media_path,'tipoMime',mensaje.detalle#>>'{archivo,tipoMime}',
    'bytes',mensaje.detalle#>'{archivo,bytes}');
end $$;

revoke all on function comercial_privado.formato_original(text),comercial_privado.ruta_original(text,text,text,text,text),
  comercial_privado.objeto_disponible(text,text,integer),comercial_privado.evidencia_de_caso(text,text,text,jsonb),
  comercial_privado.bucket_original_privado()
  from public,anon,authenticated,service_role;
revoke all on function public.comercial_original_destino(text,text,text,text,text,integer),
  public.comercial_original_registrar(text,text,text,text,text,integer),public.comercial_original_leer(text,text,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.comercial_original_destino(text,text,text,text,text,integer),
  public.comercial_original_registrar(text,text,text,text,text,integer),public.comercial_original_leer(text,text,text,text)
  to service_role;

commit;
