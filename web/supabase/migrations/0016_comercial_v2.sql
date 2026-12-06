begin;

create table if not exists public.comercial_sujetos (
  agricultor_id uuid primary key references public.agricultores(id) on delete cascade,
  migrado_en timestamptz,
  habilitado boolean not null default false,
  conteos jsonb,
  check (not habilitado or (migrado_en is not null and conteos is not null))
);

create table if not exists public.casos_v2 (
  ambito text not null check (ambito in ('real','simulador')),
  sujeto text not null,
  agricultor_id uuid references public.agricultores(id) on delete cascade,
  id text not null check (length(id) between 1 and 200),
  revision bigint not null check (revision between 1 and 9007199254740991),
  datos jsonb not null check (jsonb_typeof(datos) = 'object' and datos->>'id' = id and datos->>'revision' = revision::text),
  actualizado_en timestamptz not null,
  creado_en timestamptz not null,
  estado text not null check (estado in ('borrador','acordado','entregado','cerrado','archivado')),
  primary key (ambito,sujeto,id),
  check ((ambito = 'real' and agricultor_id is not null and agricultor_id::text = sujeto)
    or (ambito = 'simulador' and agricultor_id is null))
);
create index if not exists casos_v2_cronologia on public.casos_v2(ambito,sujeto,actualizado_en desc,id desc);
create index if not exists casos_v2_estado on public.casos_v2(ambito,sujeto,estado,actualizado_en desc);
create unique index if not exists casos_v2_legacy on public.casos_v2(sujeto,(datos->>'legacyId')) where ambito = 'real' and datos ? 'legacyId';

create table if not exists public.comercial_versiones (
  ambito text not null,
  sujeto text not null,
  caso_id text not null,
  revision bigint not null,
  accion text not null,
  datos jsonb not null,
  creado_en timestamptz not null default now(),
  primary key (ambito,sujeto,caso_id,revision),
  foreign key (ambito,sujeto,caso_id) references public.casos_v2 on delete cascade
);
alter table public.comercial_versiones add column if not exists cambio jsonb;

create table if not exists public.comercial_legacy_historial (
  ambito text not null default 'real' check (ambito='real'),
  sujeto text not null,
  caso_id text not null,
  id uuid not null,
  tipo text not null check (tipo in ('revision','reclamo')),
  datos jsonb not null,
  primary key (ambito,sujeto,caso_id,tipo,id),
  foreign key (ambito,sujeto,caso_id) references public.casos_v2 on delete cascade
);

create table if not exists public.comercial_reintentos (
  ambito text not null,
  sujeto text not null,
  caso_id text not null,
  clave text not null check (length(clave) between 1 and 240),
  solicitud jsonb not null,
  resultado jsonb not null,
  primary key (ambito,sujeto,clave),
  foreign key (ambito,sujeto,caso_id) references public.casos_v2 on delete cascade
);

create table if not exists public.comercial_confirmaciones (
  digest text primary key check (digest ~ '^[0-9a-f]{64}$'),
  ambito text not null,
  sujeto text not null,
  caso_id text not null,
  revision bigint not null,
  cambio jsonb not null,
  expira_en timestamptz not null,
  consumido_en timestamptz,
  foreign key (ambito,sujeto,caso_id) references public.casos_v2 on delete cascade
);
create index if not exists comercial_confirmaciones_vencimiento on public.comercial_confirmaciones(expira_en);
alter table public.comercial_confirmaciones add column if not exists consentimiento_at timestamptz;
alter table public.comercial_confirmaciones add column if not exists canal text check (canal in ('panel','whatsapp','simulador'));

alter table public.comercial_sujetos enable row level security;
alter table public.casos_v2 enable row level security;
alter table public.comercial_versiones enable row level security;
alter table public.comercial_legacy_historial enable row level security;
alter table public.comercial_reintentos enable row level security;
alter table public.comercial_confirmaciones enable row level security;
revoke all on public.comercial_sujetos,public.casos_v2,public.comercial_versiones,public.comercial_legacy_historial,
  public.comercial_reintentos,public.comercial_confirmaciones from public,anon,authenticated,service_role;

create schema if not exists comercial_privado;
revoke all on schema comercial_privado from public,anon,authenticated,service_role;

create or replace function comercial_privado.ambito(canal text) returns text
language sql immutable set search_path = '' as $$
  select case canal when 'simulador' then 'simulador' when 'panel' then 'real' when 'whatsapp' then 'real' end
$$;

create or replace function public.comercial_habilitado(p_canal text,p_sujeto text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when comercial_privado.ambito(p_canal) = 'simulador' then p_sujeto ~ '^[A-Za-z0-9_-]{16,128}$'
    when comercial_privado.ambito(p_canal) = 'real' then exists (
      select 1 from public.comercial_sujetos s join public.agricultores a on a.id=s.agricultor_id
      where s.agricultor_id=case when p_sujeto ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then p_sujeto::uuid end
        and s.habilitado and s.migrado_en is not null and a.consentimiento_at is not null)
    else false end
$$;

create or replace function comercial_privado.bloquear_real(p_sujeto text) returns void
language plpgsql set search_path = '' as $$
begin
  if p_sujeto ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    perform 1 from public.agricultores where id=p_sujeto::uuid for no key update;
  end if;
end $$;

create or replace function comercial_privado.error(codigo text,mensaje text) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('ok',false,'codigo',codigo,'mensaje',mensaje)
$$;

create or replace function public.comercial_leer(p_canal text,p_sujeto text,p_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select datos from public.casos_v2
   where (ambito,sujeto,id)=(comercial_privado.ambito(p_canal),p_sujeto,p_id)
     and public.comercial_habilitado(p_canal,p_sujeto)
$$;

create or replace function public.comercial_listar(p_canal text,p_sujeto text,p_consulta jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  limite integer := least(100,greatest(1,coalesce((p_consulta->>'limite')::integer,25)));
  desde date := (p_consulta->>'desde')::date;
  hasta date := (p_consulta->>'hasta')::date;
  cursor_datos jsonb := (p_consulta->>'cursor')::jsonb;
  ultimo timestamptz := (cursor_datos->>0)::timestamptz;
  ultimo_id text := cursor_datos->>1;
  resultado jsonb;
begin
  if not coalesce(public.comercial_habilitado(p_canal,p_sujeto),false) then return '{"casos":[]}'::jsonb; end if;
  with pagina as (
    select c.datos,c.actualizado_en,c.id
    from public.casos_v2 c
    where (c.ambito,c.sujeto)=(comercial_privado.ambito(p_canal),p_sujeto)
      and (ultimo is null or (c.actualizado_en,c.id)<(ultimo,ultimo_id))
      and (desde is null or c.creado_en >= (desde::timestamp at time zone 'America/Santiago'))
      and (hasta is null or c.creado_en < ((hasta+1)::timestamp at time zone 'America/Santiago'))
      and (p_consulta->>'producto' is null or lower(c.datos->>'producto')=lower(p_consulta->>'producto'))
      and (p_consulta->>'comprador' is null or exists (
        select 1 from jsonb_array_elements(c.datos->'ofertas') oferta
        where lower(oferta->>'comprador')=lower(p_consulta->>'comprador')
        union all
        select 1 from jsonb_array_elements(c.datos->'acuerdos') acuerdo
        where lower(acuerdo#>>'{oferta,comprador}')=lower(p_consulta->>'comprador')))
    order by c.actualizado_en desc,c.id desc limit limite+1
  ), numerada as (
    select *,row_number() over(order by actualizado_en desc,id desc) n from pagina
  )
  select jsonb_strip_nulls(jsonb_build_object(
    'casos', coalesce(jsonb_agg(datos order by n) filter(where n<=limite),'[]'::jsonb),
    'cursor',case when max(n)>limite then max(jsonb_build_array(actualizado_en,id)::text) filter(where n=limite) end
  )) into resultado from numerada;
  return resultado;
end $$;

create or replace function public.comercial_repetir(p_canal text,p_sujeto text,p_clave text,p_solicitud jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when r.solicitud=p_solicitud then r.resultado
     else comercial_privado.error('conflict','La clave ya se usó para otra solicitud.') end
  from public.comercial_reintentos r
  where (r.ambito,r.sujeto,r.clave)=(comercial_privado.ambito(p_canal),p_sujeto,p_clave)
    and public.comercial_habilitado(p_canal,p_sujeto)
$$;

create or replace function public.comercial_preparar(
  p_canal text,p_sujeto text,p_id text,p_revision bigint,p_cambio jsonb,p_digest text,p_resumen text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  espacio text := comercial_privado.ambito(p_canal);
  actual bigint;
  vence timestamptz := clock_timestamp() + interval '10 minutes';
begin
  if espacio='real' then perform comercial_privado.bloquear_real(p_sujeto); end if;
  if not coalesce(public.comercial_habilitado(p_canal,p_sujeto),false) then
    return comercial_privado.error('unavailable','La versión comercial no está habilitada.');
  end if;
  if coalesce(p_digest,'') !~ '^[0-9a-f]{64}$' or coalesce(jsonb_typeof(p_cambio),'') <> 'object'
      or coalesce(length(btrim(p_resumen)),0) not between 1 and 500 then
    return comercial_privado.error('invalid','Revisa el cambio que vas a confirmar.');
  end if;
  if espacio='real' and exists(select 1 from public.comercial_sujetos where agricultor_id=p_sujeto::uuid and escritura_pausada) then
    return comercial_privado.error('unavailable','Las escrituras comerciales estan pausadas.');
  end if;
  select revision into actual from public.casos_v2
    where (ambito,sujeto,id)=(espacio,p_sujeto,p_id) for update;
  if not found then return comercial_privado.error('not_found','No encontramos ese caso.'); end if;
  if actual<>p_revision then return comercial_privado.error('conflict','El caso cambió. Vuelve a abrirlo.'); end if;
  insert into public.comercial_confirmaciones(digest,ambito,sujeto,caso_id,revision,cambio,expira_en,canal,consentimiento_at)
    values(p_digest,espacio,p_sujeto,p_id,p_revision,p_cambio,vence,p_canal,
      case when espacio='real' then (select a.consentimiento_at from public.agricultores a where a.id=p_sujeto::uuid) end);
  return jsonb_build_object('ok',true,'confirmacion',jsonb_build_object('resumen',p_resumen,'expiraEn',vence));
end $$;

create or replace function public.comercial_leer_confirmacion(p_canal text,p_sujeto text,p_digest text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('casoId',c.caso_id,'revision',c.revision,'cambio',c.cambio)
  from public.comercial_confirmaciones c
  where (c.ambito,c.sujeto,c.digest)=(comercial_privado.ambito(p_canal),p_sujeto,p_digest)
    and c.canal=p_canal
    and c.consumido_en is null and c.expira_en > statement_timestamp()
    and (c.ambito='simulador' or exists (
      select 1 from public.agricultores a where a.id::text=p_sujeto and a.consentimiento_at=c.consentimiento_at))
    and public.comercial_habilitado(p_canal,p_sujeto)
$$;

alter table public.comercial_sujetos add column if not exists escritura_pausada boolean not null default false;

create or replace function public.comercial_actor_panel(p_digest text) returns uuid
language sql stable security definer set search_path = '' as $$
  select panel_identidad.agricultor_del_usuario(public.panel_wa_resolver(p_digest))
$$;

create or replace function public.comercial_evidencia_verificada(p_sujeto uuid,p_mensaje uuid,p_hash text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  mensaje public.mensajes%rowtype;
  existe boolean;
  archivo jsonb;
  extension_archivo text;
begin
  if coalesce(p_hash,'') !~ '^[0-9a-f]{64}$' then return false; end if;
  select m.* into mensaje from public.mensajes m join public.agricultores a on a.id=m.agricultor_id
    where m.id=p_mensaje and a.id=p_sujeto and a.consentimiento_at is not null
      and m.direccion='entrante'
      and not exists(select 1 from public.casos c where c.id=m.caso_id and c.borrado_por is not null);
  if not found then return false; end if;
  if mensaje.media_path is null then
    return mensaje.tipo='text' and mensaje.contenido is not null
      and encode(sha256(convert_to(mensaje.contenido,'UTF8')),'hex')=p_hash;
  end if;
  archivo := mensaje.detalle->'archivo';
  extension_archivo := split_part(split_part(mensaje.media_path,'/',3),'.',2);
  if not public.panel_es_adjunto(p_sujeto,mensaje.media_path)
    or split_part(split_part(mensaje.media_path,'/',3),'.',1)<>p_hash
    or archivo->>'sha256' is distinct from p_hash
    or jsonb_typeof(archivo->'bytes') is distinct from 'number'
    or not coalesce(case extension_archivo
      when 'aac' then archivo->>'tipoMime' in ('audio/aac','audio/aacp')
      when 'amr' then archivo->>'tipoMime' in ('audio/amr','audio/amr-wb')
      when 'm4a' then archivo->>'tipoMime' in ('audio/mp4','audio/x-m4a','audio/m4a')
      when 'mp3' then archivo->>'tipoMime' in ('audio/mpeg','audio/mp3')
      when 'ogg' then archivo->>'tipoMime' in ('audio/ogg','application/ogg')
      when 'wav' then archivo->>'tipoMime' in ('audio/wav','audio/x-wav','audio/wave')
      when 'webm' then archivo->>'tipoMime' in ('audio/webm','video/webm')
      when 'jpg' then archivo->>'tipoMime'='image/jpeg'
      when 'png' then archivo->>'tipoMime'='image/png'
      when 'webp' then archivo->>'tipoMime'='image/webp'
      else false end,false)
    or to_regclass('storage.objects') is null or to_regclass('storage.buckets') is null then return false; end if;
  if (archivo->>'bytes')::numeric not between 1 and 26214400
    or (archivo->>'bytes')::numeric <> trunc((archivo->>'bytes')::numeric) then return false; end if;
  execute 'select exists(select 1 from storage.objects o join storage.buckets b on b.id=o.bucket_id
    where o.bucket_id=$1 and o.name=$2 and b.public is false)'
    into existe using 'medios',mensaje.media_path;
  return existe;
end $$;

create or replace function comercial_privado.evidencia_legacy(p_sujeto uuid,p_caso text,p_meta jsonb) returns boolean
language plpgsql stable set search_path = '' as $$
declare
  original public.mensajes%rowtype;
begin
  if coalesce(p_meta->>'mensajeId','') !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' then return false; end if;
  select m.* into original
    from public.mensajes m join public.casos_v2 c
      on c.ambito='real' and c.agricultor_id=m.agricultor_id and c.datos->>'legacyId'=m.caso_id::text
    where m.id=(p_meta->>'mensajeId')::uuid and c.agricultor_id=p_sujeto and c.id=p_caso;
  if not found then return false; end if;
  if original.tipo not in ('text','image','audio') or p_meta->>'tipo' is distinct from (case original.tipo
    when 'text' then 'texto' when 'image' then 'foto' when 'audio' then 'audio' end) then return false; end if;
  return public.comercial_evidencia_verificada(p_sujeto,original.id,p_meta->>'hash');
end $$;

create or replace function comercial_privado.evidencia_de_caso(p_canal text,p_sujeto text,p_caso text,p_meta jsonb) returns boolean
language sql stable set search_path = '' as $$
  select case when comercial_privado.ambito(p_canal)='real'
    and p_sujeto ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    then comercial_privado.evidencia_legacy(p_sujeto::uuid,p_caso,p_meta) else false end
$$;

create or replace function comercial_privado.referencias(items jsonb,destinos jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when items is null then true
    when jsonb_typeof(items)<>'array' then false
    else not exists(
      select 1 from jsonb_array_elements(items) ref
      where jsonb_typeof(ref)<>'string'
        or not exists(select 1 from jsonb_array_elements(destinos) d where d->'id'=ref)
    ) and (select count(*)=count(distinct ref) from jsonb_array_elements(items) ref)
  end
$$;

create or replace function comercial_privado.numero(dato jsonb,minimo numeric,maximo numeric,entero boolean default false) returns boolean
language sql immutable set search_path = '' as $$
  select case when dato is null then true when jsonb_typeof(dato)<>'number' then false else
    (dato::numeric between minimo and maximo) and (not entero or trunc(dato::numeric)=dato::numeric) end
$$;

create or replace function comercial_privado.dato(dato jsonb,maximo numeric,entero boolean,destinos jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select dato is null or (
    jsonb_typeof(dato)='object' and dato ? 'valor' and coalesce(dato->>'certeza' in ('estimado','informado','confirmado','documentado'),false)
    and comercial_privado.numero(dato->'valor',0,maximo,entero)
    and (not (dato ? 'evidenciaId') or comercial_privado.referencias(jsonb_build_array(dato->'evidenciaId'),destinos))
  )
$$;

create or replace function comercial_privado.fecha_civil(p_fecha text, p_obligatoria boolean default false) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  if p_fecha is null then return not p_obligatoria; end if;
  return p_fecha ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and extract(year from p_fecha::date) between 1 and 9999;
exception when invalid_datetime_format or datetime_field_overflow then
  return false;
end $$;

create or replace function comercial_privado.valido(caso jsonb,anterior jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  maximo constant numeric := 9007199254740991;
  clave text;
  item jsonb;
  evidencia jsonb := caso->'evidencias';
  oferta jsonb;
  version_final numeric;
  ultima_version numeric;
begin
  if jsonb_typeof(caso) is distinct from 'object' or coalesce(length(btrim(caso->>'id')),0) not between 1 and 200
    or not comercial_privado.dato(caso->'cantidadKg',maximo,false,evidencia) then return false; end if;
  foreach clave in array array['ofertas','acuerdos','entregas','liquidaciones','pagos','diferencias','evidencias'] loop
    if jsonb_typeof(caso->clave) is distinct from 'array' or jsonb_array_length(caso->clave)>2000 then return false; end if;
    if exists(select 1 from jsonb_array_elements(caso->clave) x
      where jsonb_typeof(x)<>'object' or jsonb_typeof(x->'id') is distinct from 'string' or length(btrim(x->>'id')) not between 1 and 1024
        or not comercial_privado.referencias(x->'evidenciaIds',evidencia))
      or (select count(*)<>count(distinct x->>'id') from jsonb_array_elements(caso->clave) x)
    then return false; end if;
    if anterior is not null and clave<>'diferencias' and exists(
      select 1 from jsonb_array_elements(anterior->clave) previo
      where not exists(select 1 from jsonb_array_elements(caso->clave) siguiente where siguiente->'id'=previo->'id'
        and case when clave in ('acuerdos','entregas','evidencias') then siguiente=previo
          when clave='pagos' then (siguiente - array['estado','evidenciaIds'])=(previo - array['estado','evidenciaIds'])
            and (siguiente->'evidenciaIds') @> (previo->'evidenciaIds')
            and array_position(array['informado','documentado','confirmado'],siguiente->>'estado') >= array_position(array['informado','documentado','confirmado'],previo->>'estado')
          when clave='liquidaciones' and previo->>'confirmada'='true' then (siguiente-'aclaraciones')=(previo-'aclaraciones')
          else true end)
    ) then return false; end if;
  end loop;

  for oferta in
    select x from jsonb_array_elements(caso->'ofertas') x union all
    select x->'oferta' from jsonb_array_elements(caso->'acuerdos') x
  loop
    if jsonb_typeof(oferta) is distinct from 'object' or coalesce(length(btrim(oferta->>'comprador')),0)=0
      or not comercial_privado.dato(oferta->'precio',maximo,false,evidencia)
      or not comercial_privado.dato(oferta->'flete',maximo,true,evidencia)
      or not comercial_privado.dato(oferta->'rechazo',1,false,evidencia)
      or not comercial_privado.numero(oferta->'kgPorUnidad',0,maximo)
      or not comercial_privado.numero(oferta->'cantidadMaxKg',0,maximo)
      or not comercial_privado.numero(oferta->'plazoDias',0,maximo,true)
      or not comercial_privado.fecha_civil(oferta->>'fechaPago')
      or not comercial_privado.fecha_civil(oferta->>'fechaRetiro')
    then return false; end if;
    if oferta ? 'cargos' then
      if jsonb_typeof(oferta->'cargos') is distinct from 'array' then return false; end if;
      if exists(select 1 from jsonb_array_elements(oferta->'cargos') x where
        coalesce(length(btrim(x->>'id')),0)=0 or coalesce(length(btrim(x->>'concepto')),0)=0 or
        not (x ? 'valor') or not coalesce(case x->>'tipo'
          when 'fijo' then comercial_privado.numero(x->'valor',0,maximo,true) and not (x ? 'base')
          when 'por_kg' then comercial_privado.numero(x->'valor',0,maximo) and (x->>'base') in ('aceptado','entregado')
          when 'porcentaje' then comercial_privado.numero(x->'valor',0,1) and (x->>'base')='bruto'
          else false end,false))
        or (select count(*)<>count(distinct x->>'id') from jsonb_array_elements(oferta->'cargos') x)
      then return false; end if;
    end if;
  end loop;

  if exists(select 1 from jsonb_array_elements(caso->'acuerdos') x
    where not (x ? 'version') or not comercial_privado.numero(x->'version',1,maximo,true)
      or not comercial_privado.dato(x->'cantidadKg',maximo,false,evidencia)
      or not comercial_privado.fecha_civil(x->>'fecha',true)
      or not coalesce(x->>'respaldo' in ('agricultor','compartido','confirmacion_comprador'),false))
    or (select count(*)<>count(distinct x->>'version') from jsonb_array_elements(caso->'acuerdos') x)
  then return false; end if;
  if anterior is not null then
    select coalesce(max((x->>'version')::numeric),0) into ultima_version from jsonb_array_elements(anterior->'acuerdos') x;
    select coalesce(max((x->>'version')::numeric),0) into version_final from jsonb_array_elements(caso->'acuerdos') x;
    if version_final not in (ultima_version,ultima_version+1)
      or jsonb_array_length(caso->'acuerdos')-jsonb_array_length(anterior->'acuerdos') <> version_final-ultima_version
    then return false; end if;
  end if;

  if exists(select 1 from jsonb_array_elements(caso->'entregas') x
    where not comercial_privado.numero(x->'kg',0,maximo) or not comercial_privado.fecha_civil(x->>'fecha',true)) then return false; end if;
  for item in select x from jsonb_array_elements(caso->'liquidaciones') x loop
    if jsonb_typeof(item->'lineas') is distinct from 'array' or jsonb_typeof(item->'entregaIds') is distinct from 'array'
      or jsonb_typeof(item->'confirmada') is distinct from 'boolean'
      or not comercial_privado.referencias(item->'entregaIds',caso->'entregas')
      or (item ? 'acuerdoVersion' and not exists(select 1 from jsonb_array_elements(caso->'acuerdos') a where a->'version'=item->'acuerdoVersion'))
      or not comercial_privado.numero(item->'kgRecibidos',0,maximo)
      or not comercial_privado.numero(item->'kgRechazados',0,coalesce((item->>'kgRecibidos')::numeric,maximo))
      or not comercial_privado.numero(item->'totalLiquidado',0,maximo,true)
      or not comercial_privado.fecha_civil(item->>'fecha')
    then return false; end if;
    if exists(select 1 from jsonb_array_elements(item->'lineas') x
      where coalesce(length(btrim(x->>'id')),0)=0 or coalesce(length(btrim(x->>'concepto')),0)=0 or not (x ? 'monto')
        or not comercial_privado.numero(x->'monto',-maximo,maximo,true)
        or not comercial_privado.numero(x->'cantidad',0,maximo) or not comercial_privado.numero(x->'precio',-maximo,maximo))
      or (select count(*)<>count(distinct x->>'id') from jsonb_array_elements(item->'lineas') x)
    then return false; end if;
    if item ? 'aclaraciones' then
      if jsonb_typeof(item->'aclaraciones') is distinct from 'object' then return false; end if;
      if exists(select 1 from jsonb_each_text(item->'aclaraciones') a
        where a.value not in ('acordado','no_acordado','desconocido')
          or not exists(select 1 from jsonb_array_elements(item->'lineas') l where l->>'id'=a.key))
      then return false; end if;
    end if;
  end loop;

  if exists(select 1 from jsonb_array_elements(caso->'pagos') x where not (x ? 'monto')
      or not comercial_privado.numero(x->'monto',1,maximo,true)
      or not comercial_privado.fecha_civil(x->>'fecha',true)
      or not coalesce(x->>'estado' in ('informado','confirmado','documentado'),false)
      or (x->>'estado' in ('documentado','confirmado') and coalesce(jsonb_array_length(x->'evidenciaIds'),0)=0)
      or (x ? 'liquidacionId' and not comercial_privado.referencias(jsonb_build_array(x->'liquidacionId'),caso->'liquidaciones'))
      or (x ? 'diferenciaId' and not comercial_privado.referencias(jsonb_build_array(x->'diferenciaId'),caso->'diferencias')))
  then return false; end if;
  if exists(select 1 from jsonb_array_elements(caso->'diferencias') x
    where not coalesce(x->>'sentido' in ('desfavorable','favorable','incierto','neutro'),false)
      or not comercial_privado.numero(x->'monto',1,maximo,true)
      or not comercial_privado.numero(x->'recuperado',0,coalesce((x->>'monto')::numeric,maximo),true)
      or not coalesce(x->>'estado' in ('pendiente','aclarada','solicitud_preparada','enviada_informada','resuelta'),false))
  then return false; end if;
  if caso ? 'recordatorio' and (jsonb_typeof(caso->'recordatorio') is distinct from 'object'
    or not comercial_privado.fecha_civil(caso#>>'{recordatorio,fecha}',true)
    or jsonb_typeof(caso#>'{recordatorio,activo}') is distinct from 'boolean') then return false; end if;
  return true;
end $$;

create or replace function public.comercial_guardar(
  p_canal text,p_sujeto text,p_revision bigint,p_caso jsonb,p_clave text,p_solicitud jsonb,p_cambio jsonb,p_digest text
) returns jsonb language plpgsql security definer set search_path = '' as $$
<<guardar>>
declare
  espacio text := comercial_privado.ambito(p_canal);
  caso_id text := p_caso->>'id';
  accion text := p_cambio->>'tipo';
  actual public.casos_v2%rowtype;
  confirmacion public.comercial_confirmaciones%rowtype;
  resultado jsonb;
  evidencia jsonb;
  pago jsonb;
  permitidos text[];
  instante timestamptz := clock_timestamp();
begin
  if espacio='real' then perform comercial_privado.bloquear_real(p_sujeto); end if;
  if not coalesce(public.comercial_habilitado(p_canal,p_sujeto),false) then
    return comercial_privado.error('unavailable','La version comercial no esta habilitada.');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(espacio || ':' || p_sujeto,0));
  if espacio='real' and exists(select 1 from public.comercial_sujetos where agricultor_id=p_sujeto::uuid and escritura_pausada) then
    return comercial_privado.error('unavailable','Las escrituras comerciales estan pausadas.');
  end if;
  resultado := public.comercial_repetir(p_canal,p_sujeto,p_clave,p_solicitud);
  if resultado is not null then return resultado; end if;
  if coalesce(length(btrim(p_clave)),0) not between 1 and 240 or jsonb_typeof(p_solicitud) is distinct from 'object'
    or p_solicitud ? 'token' or coalesce((p_solicitud->'confirmacion') ? 'token',false)
    or p_revision is null or p_revision not between 0 and 9007199254740990
    or p_caso->>'revision' is distinct from (p_revision+1)::text or coalesce(length(caso_id),0) not between 1 and 200
  then return comercial_privado.error('invalid','Revisa el caso, la revision y la clave de reintento.'); end if;

  select * into actual from public.casos_v2 where (ambito,sujeto,id)=(espacio,p_sujeto,caso_id) for update;
  if p_revision=0 then
    if found then return comercial_privado.error('conflict','El caso ya existe.'); end if;
    if p_solicitud->>'tipo' is distinct from 'crear' or p_cambio is not null or p_digest is not null or p_caso ? 'legacyId'
      or p_caso->>'estado' is distinct from 'borrador'
      or exists(select 1 from unnest(array['ofertas','acuerdos','entregas','liquidaciones','pagos','diferencias','evidencias']) campo
        where p_caso->campo is distinct from '[]'::jsonb)
    then return comercial_privado.error('invalid','El caso nuevo debe ser un borrador vacio.'); end if;
    accion := 'crear';
  else
    if not found then return comercial_privado.error('not_found','No encontramos ese caso.'); end if;
    if actual.revision<>p_revision then return comercial_privado.error('conflict','El caso cambio. Vuelve a abrirlo.'); end if;
    if actual.estado='archivado' then return comercial_privado.error('conflict','El caso esta archivado.'); end if;
    if accion is null or coalesce(p_solicitud->>'tipo','') not in ('cambiar','confirmar') or
      (p_solicitud->>'tipo'='cambiar' and (p_solicitud->>'casoId' is distinct from caso_id
        or p_solicitud->>'revision' is distinct from p_revision::text or p_solicitud->'cambio' is distinct from p_cambio
        or p_solicitud#>>'{confirmacion,huella}' is distinct from p_digest))
      or (p_solicitud->>'tipo'='confirmar' and p_solicitud->>'huella' is distinct from p_digest)
      or p_caso->'creadoEn' is distinct from actual.datos->'creadoEn'
      or p_caso->'legacyId' is distinct from actual.datos->'legacyId'
    then return comercial_privado.error('invalid','La solicitud no coincide con el cambio.'); end if;
    if p_digest is not null or accion not in ('editar_borrador','guardar_oferta') then
      select * into confirmacion from public.comercial_confirmaciones c
        where (c.ambito,c.sujeto,c.digest,c.caso_id,c.revision)=(espacio,p_sujeto,p_digest,guardar.caso_id,p_revision) for update;
      if not found or confirmacion.consumido_en is not null or confirmacion.expira_en<=clock_timestamp()
        or confirmacion.cambio is distinct from p_cambio
        or confirmacion.canal is distinct from p_canal
        or (espacio='real' and confirmacion.consentimiento_at is distinct from
          (select a.consentimiento_at from public.agricultores a where a.id=p_sujeto::uuid)) then
        return comercial_privado.error('needs_confirmation','La confirmacion vencio o ya fue utilizada.');
      end if;
    end if;
    permitidos := case accion
      when 'editar_borrador' then array['producto','cantidadKg','notas']
      when 'guardar_oferta' then array['ofertas']
      when 'guardar_acuerdo' then array['acuerdos','estado']
      when 'guardar_entrega' then array['entregas','estado']
      when 'guardar_liquidacion' then array['liquidaciones','diferencias','estado']
      when 'aclarar_cargo' then array['liquidaciones','diferencias','estado']
      when 'guardar_pago' then array['pagos']
      when 'resolver_diferencia' then array['diferencias']
      when 'adjuntar_evidencia' then array['evidencias']
      when 'recordatorio' then array['recordatorio']
      when 'archivar' then array['estado','recordatorio']
      end;
    if permitidos is null or (p_caso - (permitidos || array['revision','actualizadoEn'])) is distinct from
      (actual.datos - (permitidos || array['revision','actualizadoEn']))
      or (accion='editar_borrador' and actual.estado<>'borrador')
      or (accion='archivar' and p_caso->>'estado' is distinct from 'archivado')
      or (accion<>'archivar' and p_caso->>'estado'='archivado')
    then return comercial_privado.error('invalid','La operación no coincide con los campos autorizados.'); end if;
  end if;

  if not comercial_privado.valido(p_caso,actual.datos) then
    return comercial_privado.error('invalid','Revisa los datos y las referencias dentro del caso.');
  end if;
  for evidencia in
    select e from jsonb_array_elements(p_caso->'evidencias') e
    where not exists(select 1 from jsonb_array_elements(actual.datos->'evidencias') antigua where antigua->'id'=e->'id')
  loop
    if not comercial_privado.evidencia_de_caso(p_canal,p_sujeto,caso_id,evidencia)
      or (select count(*) from jsonb_array_elements(p_caso->'evidencias') otra where otra->>'mensajeId'=evidencia->>'mensajeId') <> 1 then
      return comercial_privado.error('invalid','El original no pertenece a este caso, ya se adjuntó o no está disponible.');
    end if;
  end loop;
  if accion in ('guardar_pago','resolver_diferencia') then
    for pago in select x from jsonb_array_elements(p_caso->'pagos') x
      where x->>'estado' in ('documentado','confirmado') and
        ((accion='guardar_pago' and x->'id'=p_cambio#>'{pago,id}')
        or (accion='resolver_diferencia' and x->'diferenciaId'=p_cambio->'diferenciaId' and p_cambio ? 'pagoId'))
    loop
      for evidencia in select e from jsonb_array_elements(p_caso->'evidencias') e where (pago->'evidenciaIds') @> jsonb_build_array(e->'id')
      loop
        if not comercial_privado.evidencia_de_caso(p_canal,p_sujeto,caso_id,evidencia) then
          return comercial_privado.error('invalid','El respaldo del pago requiere verificar su original en este caso.');
        end if;
      end loop;
    end loop;
  end if;

  p_caso := jsonb_set(p_caso,'{actualizadoEn}',to_jsonb(instante));
  if p_revision=0 then
    p_caso := jsonb_set(p_caso,'{creadoEn}',to_jsonb(instante));
    insert into public.casos_v2(ambito,sujeto,agricultor_id,id,revision,datos,actualizado_en,creado_en,estado)
      values(espacio,p_sujeto,case when espacio='real' then p_sujeto::uuid end,caso_id,1,p_caso,instante,instante,p_caso->>'estado');
  else
    update public.casos_v2 c set revision=p_revision+1,datos=p_caso,actualizado_en=instante,estado=p_caso->>'estado'
      where (c.ambito,c.sujeto,c.id,c.revision)=(espacio,p_sujeto,caso_id,p_revision);
    if not found then return comercial_privado.error('conflict','El caso cambio. Vuelve a abrirlo.'); end if;
  end if;
  if p_digest is not null then
    update public.comercial_confirmaciones set consumido_en=instante where digest=p_digest;
  end if;
  insert into public.comercial_versiones(ambito,sujeto,caso_id,revision,accion,datos,cambio)
    values(espacio,p_sujeto,caso_id,p_revision+1,accion,p_caso,p_cambio);
  resultado := jsonb_build_object('ok',true,'caso',p_caso);
  insert into public.comercial_reintentos(ambito,sujeto,caso_id,clave,solicitud,resultado)
    values(espacio,p_sujeto,caso_id,p_clave,p_solicitud,resultado);
  return resultado;
exception when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
  return comercial_privado.error('invalid','Revisa los datos y las referencias dentro del caso.');
end $$;

-- Importacion de la proyeccion historica. La version original permanece en V1
-- para comprobantes previos, conciliaciones historicas y originales privados.
create or replace function comercial_privado.oferta_v1(p_id text,p_datos jsonb,p_nombre text) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id',p_id,'comprador',coalesce(nullif(btrim(p_datos#>>'{comprador,nombre}'),''),nullif(btrim(p_nombre),''),'Comprador sin identificar'),
    'producto',p_datos->'producto',
    'unidad',case p_datos->>'modalidad' when 'por_caja' then 'caja' when 'por_kilo' then 'kg' end,
    'precio',case when jsonb_typeof(p_datos->'precioUnitario')='number' then jsonb_build_object('valor',p_datos->'precioUnitario','certeza','informado') end,
    'kgPorUnidad',p_datos->'kgPorCaja',
    'retiro',case p_datos->'retiraEnPredio' when 'true'::jsonb then 'predio' when 'false'::jsonb then 'bodega' end,
    'flete',case when jsonb_typeof(p_datos->'fleteCargoAgricultor')='number' then jsonb_build_object('valor',p_datos->'fleteCargoAgricultor','certeza','informado') end,
    'pagaSoloAceptado',p_datos->'pagaSoloAceptado',
    'plazoDias',p_datos->'plazoPagoDias',
    'cargosAclarados',case when jsonb_typeof(p_datos->'cargosDeclarados')='array' then true end,
    'cargos',(select coalesce(jsonb_agg(cargo order by n,t),'[]'::jsonb) from (
      select n,1 t,jsonb_build_object('id',n::text||'-fijo','concepto',x->>'concepto','tipo','fijo','valor',x->'montoFijo') cargo
      from jsonb_array_elements(case when jsonb_typeof(p_datos->'cargosDeclarados')='array' then p_datos->'cargosDeclarados' else '[]'::jsonb end) with ordinality q(x,n)
      where jsonb_typeof(x->'montoFijo')='number'
      union all
      select n,2 t,jsonb_build_object('id',n::text||'-kg','concepto',x->>'concepto','tipo','por_kg','valor',x->'montoPorKg','base','aceptado')
      from jsonb_array_elements(case when jsonb_typeof(p_datos->'cargosDeclarados')='array' then p_datos->'cargosDeclarados' else '[]'::jsonb end) with ordinality q(x,n)
      where jsonb_typeof(x->'montoPorKg')='number'
    ) cargos)
  ))
$$;

create or replace function comercial_privado.fecha_v1(p_texto text,p_respaldo timestamptz) returns text
language plpgsql stable set search_path = '' as $$
begin
  if p_texto ~ '^\d{4}-\d{2}-\d{2}$' then return p_texto::date::text; end if;
  if p_texto ~ '(Z|[+-][0-9]{2}:[0-9]{2})$' then return (p_texto::timestamptz at time zone 'America/Santiago')::date::text; end if;
  return (p_respaldo at time zone 'America/Santiago')::date::text;
exception when invalid_datetime_format or datetime_field_overflow then
  return (p_respaldo at time zone 'America/Santiago')::date::text;
end $$;

create or replace function comercial_privado.evidencia_mensaje(p_mensaje public.mensajes) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id',p_mensaje.id,'mensajeId',p_mensaje.id,'creadoEn',p_mensaje.created_at,
    'tipo',case p_mensaje.tipo when 'audio' then 'audio' when 'image' then 'foto' when 'text' then 'texto' else 'otro' end,
    'hash',case when p_mensaje.media_path is null and p_mensaje.tipo='text' and p_mensaje.contenido is not null
      then encode(sha256(convert_to(p_mensaje.contenido,'UTF8')),'hex')
      when public.comercial_evidencia_verificada(p_mensaje.agricultor_id,p_mensaje.id,p_mensaje.detalle#>>'{archivo,sha256}')
      then p_mensaje.detalle#>>'{archivo,sha256}' end
  ))
$$;

create or replace function comercial_privado.caso_v1(c public.casos) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id',c.id,'legacyId',c.id,'revision',1,
    'creadoEn',coalesce(c.created_at,c.updated_at,statement_timestamp()),
    'actualizadoEn',coalesce(c.updated_at,c.created_at,statement_timestamp()),
    'producto',c.producto,
    'estado',case c.estado when 'negociando' then 'borrador' when 'acordado' then 'acordado'
      when 'cerrado' then 'cerrado' else 'entregado' end,
    'ofertas',coalesce((select jsonb_agg(comercial_privado.oferta_v1(o.id::text,o.datos,o.comprador_nombre) order by o.created_at,o.id)
      from public.ofertas o where o.caso_id=c.id),'[]'::jsonb),
    'acuerdos',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',a.id,'version',a.version,
      'oferta',comercial_privado.oferta_v1(coalesce(o.id::text,'oferta-'||a.id::text),coalesce(a.datos->'oferta',o.datos),o.comprador_nombre),
      'cantidadKg',jsonb_build_object('valor',a.volumen_kg,'certeza','confirmado'),
      'fecha',comercial_privado.fecha_v1(a.datos->>'fecha',coalesce(a.created_at,c.created_at,statement_timestamp())),
      'respaldo','agricultor','evidenciaIds',case when a.audio_path is not null then jsonb_build_array('audio-acuerdo-'||a.id::text) else '[]'::jsonb end
    )) order by a.version,a.created_at,a.id)
      from public.acuerdos a left join public.ofertas o on o.id=a.oferta_id and o.caso_id=c.id
      where a.caso_id=c.id),'[]'::jsonb),
    'entregas','[]'::jsonb,
    'liquidaciones',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',l.id,'entregaIds','[]'::jsonb,'fecha',comercial_privado.fecha_v1(l.datos->>'fecha',coalesce(l.created_at,c.created_at,statement_timestamp())),
      'kgRecibidos',l.datos->'kgRecibidos','kgRechazados',l.datos->'kgRechazados','confirmada',l.confirmada,
      'evidenciaIds',case when l.imagen_path is not null then jsonb_build_array('foto-liquidacion-'||l.id::text) else '[]'::jsonb end,
      'totalLiquidado',l.datos->'totalPagado',
      'lineas',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id',l.id::text||':'||n::text,'concepto',x->'concepto','monto',x->'monto',
        'cantidad',x->'cantidad','unidad',x->'unidad','precio',x->'precioUnitario')) order by n)
        from jsonb_array_elements(case when jsonb_typeof(l.datos->'lineas')='array' then l.datos->'lineas' else '[]'::jsonb end) with ordinality q(x,n)),'[]'::jsonb)
    )) order by l.created_at,l.id)
      from public.liquidaciones l where l.caso_id=c.id),'[]'::jsonb),
    'pagos','[]'::jsonb,
    'diferencias',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',r.id,'concepto',r.concepto,'sentido','desfavorable','monto',case when r.monto>0 then r.monto end,
      'lineaIds','[]'::jsonb,'explicacion',coalesce(r.texto,'Reclamo registrado en el historial anterior.'),
      'estado',case when r.texto is not null then 'solicitud_preparada' else 'pendiente' end,'evidenciaIds','[]'::jsonb
    )) order by r.created_at,r.id) from public.reclamos r join public.liquidaciones l on l.id=r.liquidacion_id where l.caso_id=c.id),'[]'::jsonb),
    'evidencias',coalesce((select jsonb_agg(e.datos order by e.datos->>'creadoEn',e.datos->>'id') from (
      select comercial_privado.evidencia_mensaje(m) datos from public.mensajes m
      where m.caso_id=c.id and m.agricultor_id=c.agricultor_id and m.direccion='entrante'
        and (m.media_path is not null or (m.tipo='text' and m.contenido is not null))
      union all
      select jsonb_build_object('id','audio-acuerdo-'||a.id::text,'tipo','audio','creadoEn',coalesce(a.created_at,c.created_at,statement_timestamp()),
        'descripcion','Audio vinculado al acuerdo anterior') from public.acuerdos a
      where a.caso_id=c.id and a.audio_path is not null
      union all
      select jsonb_build_object('id','foto-liquidacion-'||l.id::text,'tipo','foto','creadoEn',coalesce(l.created_at,c.created_at,statement_timestamp()),
        'descripcion','Imagen vinculada a la liquidacion anterior') from public.liquidaciones l
      where l.caso_id=c.id and l.imagen_path is not null
    ) e),'[]'::jsonb)
  ))
$$;

create or replace function public.comercial_importar(p_sujeto uuid,p_activar boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  sello timestamptz;
  registro public.casos%rowtype;
  caso jsonb;
  origen jsonb;
  destino jsonb;
  conteos_previos jsonb;
begin
  perform comercial_privado.bloquear_real(p_sujeto::text);
  if not exists(select 1 from public.agricultores where id=p_sujeto and consentimiento_at is not null) then
    return comercial_privado.error('not_found','No encontramos un titular con consentimiento vigente.');
  end if;
  select migrado_en,conteos into sello,conteos_previos from public.comercial_sujetos where agricultor_id=p_sujeto;
  if sello is not null then return jsonb_build_object('ok',true,'migrado',true,'conteos',conteos_previos); end if;
  if p_activar is true and exists (
    with estados as (
      select b.estado from public.bot_conversaciones b join public.agricultores a
        on a.telefono=b.telefono or panel_identidad.telefono_canonico(a.telefono)=panel_identidad.telefono_canonico(b.telefono)
      where a.id=p_sujeto
      union all
      select c.estado from public.canal_conversaciones c where c.agricultor_id=p_sujeto
    )
    select 1 from estados e where
      coalesce(e.estado->>'estado','inicio') not in ('inicio','acordado','consentir')
      or exists(select 1 from unnest(array['lecturaPendiente','reclamoPendiente','mensajePendiente','cargosEnDuda']) campo
        where e.estado->campo is not null and e.estado->campo<>'null'::jsonb and e.estado->campo<>'[]'::jsonb)
      or (e.estado#>>'{acuerdo,casoId}' is not null and not exists(select 1 from public.casos c
        where c.agricultor_id=p_sujeto and c.borrado_por is null and c.clave_trato=e.estado#>>'{acuerdo,casoId}'))
      or exists(select 1 from jsonb_array_elements(case when jsonb_typeof(e.estado->'ofertas')='array' then e.estado->'ofertas' else '[]'::jsonb end) oferta
        where not exists(select 1 from public.ofertas o join public.casos c on c.id=o.caso_id
          where c.agricultor_id=p_sujeto and c.borrado_por is null and c.clave_trato=e.estado#>>'{acuerdo,casoId}' and o.datos=oferta))
      or exists(select 1 from jsonb_array_elements(case when jsonb_typeof(e.estado->'historial')='array' then e.estado->'historial' else '[]'::jsonb end) trato
        where not exists(select 1 from public.casos c where c.agricultor_id=p_sujeto and c.borrado_por is null and c.clave_trato=trato->>'casoId'))
  ) then return comercial_privado.error('conflict','Completa o respalda la conversación anterior antes de activar V2. Hay ofertas, una revisión o historial aún sin proyectar.');
  end if;
  for registro in select * from public.casos where agricultor_id=p_sujeto and borrado_por is null order by created_at,id loop
    caso := comercial_privado.caso_v1(registro);
    if not comercial_privado.valido(caso,null) then
      raise exception 'Importacion no verificable para un caso anterior' using errcode='22023';
    end if;
    insert into public.casos_v2(ambito,sujeto,agricultor_id,id,revision,datos,actualizado_en,creado_en,estado)
      values('real',p_sujeto::text,p_sujeto,registro.id::text,1,caso,(caso->>'actualizadoEn')::timestamptz,(caso->>'creadoEn')::timestamptz,caso->>'estado')
      on conflict(ambito,sujeto,id) do update set datos=excluded.datos,estado=excluded.estado,
        creado_en=excluded.creado_en,actualizado_en=excluded.actualizado_en where casos_v2.revision=1;
    insert into public.comercial_versiones(ambito,sujeto,caso_id,revision,accion,datos)
      values('real',p_sujeto::text,registro.id::text,1,'importar_legacy',caso)
      on conflict(ambito,sujeto,caso_id,revision) do update set datos=excluded.datos
      where comercial_versiones.accion='importar_legacy';
  end loop;
  delete from public.casos_v2 c where c.ambito='real' and c.sujeto=p_sujeto::text and c.revision=1 and c.datos ? 'legacyId'
    and not exists(select 1 from public.casos original where original.id::text=c.datos->>'legacyId' and original.agricultor_id=p_sujeto and original.borrado_por is null);
  delete from public.comercial_legacy_historial where sujeto=p_sujeto::text;
  insert into public.comercial_legacy_historial(sujeto,caso_id,id,tipo,datos)
    select p_sujeto::text,c.id::text,o.id,'revision',to_jsonb(o)
      from public.observaciones o join public.casos c on c.id=o.caso_id
      where c.agricultor_id=p_sujeto and c.borrado_por is null
    union all
    select p_sujeto::text,c.id::text,r.id,'reclamo',to_jsonb(r)
      from public.reclamos r join public.liquidaciones l on l.id=r.liquidacion_id join public.casos c on c.id=l.caso_id
      where c.agricultor_id=p_sujeto and c.borrado_por is null;

  with ids as (select id from public.casos where agricultor_id=p_sujeto and borrado_por is null)
  select jsonb_build_object(
    'casos',(select count(*) from ids),
    'ofertas',(select count(*) from public.ofertas o join ids i on i.id=o.caso_id),
    'acuerdos',(select count(*) from public.acuerdos a join ids i on i.id=a.caso_id),
    'liquidaciones',(select count(*) from public.liquidaciones l join ids i on i.id=l.caso_id),
    'diferencias',(select count(*) from public.reclamos r join public.liquidaciones l on l.id=r.liquidacion_id join ids i on i.id=l.caso_id),
    'pagos',0,'revisiones',(select count(*) from public.observaciones o join ids i on i.id=o.caso_id),
    'evidencias',(select count(*) from public.mensajes m join ids i on i.id=m.caso_id where m.agricultor_id=p_sujeto
      and m.direccion='entrante' and (m.media_path is not null or (m.tipo='text' and m.contenido is not null)))
      +(select count(*) from public.acuerdos a join ids i on i.id=a.caso_id where a.audio_path is not null)
      +(select count(*) from public.liquidaciones l join ids i on i.id=l.caso_id where l.imagen_path is not null)
  ) into origen;
  select jsonb_build_object(
    'casos',count(*),
    'ofertas',coalesce(sum(jsonb_array_length(datos->'ofertas')),0),
    'acuerdos',coalesce(sum(jsonb_array_length(datos->'acuerdos')),0),
    'liquidaciones',coalesce(sum(jsonb_array_length(datos->'liquidaciones')),0),
    'diferencias',coalesce(sum(jsonb_array_length(datos->'diferencias')),0),
    'pagos',coalesce(sum(jsonb_array_length(datos->'pagos')),0),
    'revisiones',(select count(*) from public.comercial_legacy_historial where sujeto=p_sujeto::text and tipo='revision'),
    'evidencias',coalesce(sum(jsonb_array_length(datos->'evidencias')),0)
  ) into destino from public.casos_v2 where ambito='real' and sujeto=p_sujeto::text;
  if origen<>destino then raise exception 'Conteos de importacion no coinciden' using errcode='22023'; end if;
  if p_activar is true then sello := clock_timestamp(); end if;
  insert into public.comercial_sujetos(agricultor_id,migrado_en,habilitado,conteos)
    values(p_sujeto,sello,p_activar is true,destino)
    on conflict(agricultor_id) do update set migrado_en=excluded.migrado_en,habilitado=excluded.habilitado,conteos=excluded.conteos;
  return jsonb_build_object('ok',true,'migrado',sello is not null,'conteos',destino);
end $$;

create or replace function public.comercial_purgar_confirmaciones() returns bigint
language sql security definer set search_path = '' as $$
  with vencidas as (
    select digest from public.comercial_confirmaciones where expira_en < statement_timestamp() - interval '1 day'
    order by expira_en limit 1000 for update skip locked
  ), purgadas as (
    delete from public.comercial_confirmaciones c using vencidas v where c.digest=v.digest returning 1
  )
  select count(*) from purgadas
$$;

create or replace function comercial_privado.proteger_legacy() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  fila jsonb;
  titular uuid;
  titulares uuid[] := '{}';
  filas jsonb[];
begin
  filas := case tg_op when 'INSERT' then array[to_jsonb(new)] when 'DELETE' then array[to_jsonb(old)]
    else array[to_jsonb(old),to_jsonb(new)] end;
  foreach fila in array filas loop
    titular := null;
    case tg_table_name
      when 'bot_conversaciones' then
        titulares := titulares || array(select a.id from public.agricultores a
          where a.telefono=fila->>'telefono' or panel_identidad.telefono_canonico(a.telefono)=panel_identidad.telefono_canonico(fila->>'telefono'));
      when 'casos' then
        titular := coalesce(fila->>'agricultor_id',fila->>'borrado_por')::uuid;
      when 'canal_conversaciones' then
        titular := (fila->>'agricultor_id')::uuid;
      when 'canal_turnos' then
        select agricultor_id into titular from public.canal_conversaciones where sesion=fila->>'sesion' and chat=fila->>'chat';
      when 'reclamos' then
        select c.agricultor_id into titular from public.liquidaciones l join public.casos c on c.id=l.caso_id where l.id=(fila->>'liquidacion_id')::uuid;
      else
        select c.agricultor_id into titular from public.casos c where c.id=(fila->>'caso_id')::uuid;
    end case;
    if titular is not null then titulares := array_append(titulares,titular); end if;
  end loop;
  for titular in select distinct sujeto from unnest(titulares) sujeto order by sujeto loop
    perform comercial_privado.bloquear_real(titular::text);
    if exists(select 1 from public.comercial_sujetos s join public.agricultores a on a.id=s.agricultor_id
      where s.agricultor_id=titular and s.migrado_en is not null) then
      raise exception 'El titular ya usa la version comercial nueva' using errcode='55000';
    end if;
  end loop;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;

do $$
declare
  tabla text;
begin
  foreach tabla in array array['bot_conversaciones','canal_conversaciones','canal_turnos','casos','ofertas','acuerdos',
    'liquidaciones','observaciones','reclamos','recordatorios_pago','mensajes']
  loop
    execute format('drop trigger if exists comercial_v2_proteger_legacy on public.%I',tabla);
    execute format('create trigger comercial_v2_proteger_legacy before insert or update or delete on public.%I for each row execute function comercial_privado.proteger_legacy()',tabla);
  end loop;
end $$;

revoke all on all functions in schema comercial_privado from public,anon,authenticated,service_role;

do $$
declare
  firma text;
begin
  foreach firma in array array['comercial_habilitado(text,text)','comercial_leer(text,text,text)',
    'comercial_listar(text,text,jsonb)','comercial_repetir(text,text,text,jsonb)',
    'comercial_preparar(text,text,text,bigint,jsonb,text,text)','comercial_leer_confirmacion(text,text,text)',
    'comercial_guardar(text,text,bigint,jsonb,text,jsonb,jsonb,text)','comercial_actor_panel(text)',
    'comercial_evidencia_verificada(uuid,uuid,text)','comercial_importar(uuid,boolean)','comercial_purgar_confirmaciones()']
  loop
    execute 'revoke all on function public.' || firma || ' from public,anon,authenticated,service_role';
    execute 'grant execute on function public.' || firma || ' to service_role';
  end loop;
end $$;

commit;
