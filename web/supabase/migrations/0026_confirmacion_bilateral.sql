begin;

-- Sólo se persiste el digest. La respuesta pertenece a la versión compartida;
-- el poseedor del enlace no constituye una identidad verificada del comprador.
create table comercial_privado.bilateral (
  ambito text not null default 'real' check (ambito='real'),
  sujeto text not null,
  caso_id text not null,
  acuerdo_id text not null,
  version integer not null check (version>0),
  digest text unique check (digest ~ '^[0-9a-f]{64}$'),
  expira_en timestamptz not null,
  campos text[] not null,
  vista jsonb not null,
  huella_acuerdo bytea not null,
  emitido_por text not null check (emitido_por in ('panel','whatsapp')),
  respuesta jsonb,
  decision_agricultor jsonb,
  decision_por text check (decision_por in ('panel','whatsapp')),
  primary key (ambito,sujeto,caso_id,acuerdo_id,version),
  foreign key (ambito,sujeto,caso_id) references public.casos_v2 on delete cascade
);
alter table comercial_privado.bilateral enable row level security;
revoke all on comercial_privado.bilateral from public,anon,authenticated,service_role;
create index bilateral_expira on comercial_privado.bilateral(expira_en) where digest is not null;

-- Toda operación toma los locks en el mismo orden: titular con consentimiento,
-- caso y luego enlace. Así serializa una reemisión, cambio de versión o retiro.
create function comercial_privado.bilateral_caso(p_canal text,p_sujeto text,p_caso text) returns jsonb
language plpgsql set search_path='' as $$
declare caso jsonb;
begin
  if p_canal is null or p_canal not in ('whatsapp','panel')
    or not panel_identidad.canal_v2_autorizado('real',p_sujeto) then return null; end if;
  select datos into caso from public.casos_v2 where ambito='real' and sujeto=p_sujeto and id=p_caso for no key update;
  return caso;
end $$;

create function comercial_privado.bilateral_vista(caso jsonb,acuerdo jsonb,campos text[]) returns jsonb
language sql immutable set search_path='' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'producto',case when 'producto'=any(campos) and jsonb_typeof(coalesce(acuerdo#>'{oferta,producto}',caso->'producto'))='string' then coalesce(acuerdo#>>'{oferta,producto}',caso->>'producto') end,
    'comprador',case when 'comprador'=any(campos) and jsonb_typeof(acuerdo#>'{oferta,comprador}')='string' then acuerdo#>>'{oferta,comprador}' end,
    'cantidadKg',case when 'cantidadKg'=any(campos) and jsonb_typeof(coalesce(acuerdo#>'{cantidadKg,valor}',caso#>'{cantidadKg,valor}'))='number' then coalesce(acuerdo#>'{cantidadKg,valor}',caso#>'{cantidadKg,valor}') end,
    'precio',case when 'precio'=any(campos) and jsonb_typeof(acuerdo#>'{oferta,precio,valor}')='number'
      and jsonb_typeof(acuerdo#>'{oferta,unidad}')='string' and nullif(acuerdo#>>'{oferta,unidad}','') is not null then jsonb_build_object(
        'clp',acuerdo#>'{oferta,precio,valor}','unidad',acuerdo#>>'{oferta,unidad}') end,
    'fechaPago',case when 'fechaPago'=any(campos) and jsonb_typeof(acuerdo#>'{oferta,fechaPago}')='string' then acuerdo#>>'{oferta,fechaPago}' end
  ))
$$;

create function public.bilateral_emitir(p_canal text,p_sujeto text,p_caso text,p_acuerdo text,p_version integer,p_campos text[],p_digest text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  caso jsonb;
  acuerdo jsonb;
  vista_nueva jsonb;
  hash_acuerdo bytea;
  anterior comercial_privado.bilateral%rowtype;
  vence timestamptz;
begin
  if coalesce(p_acuerdo,'')='' or coalesce(p_caso,'')='' or p_version is null or p_version<1 or coalesce(p_digest,'') !~ '^[0-9a-f]{64}$'
    or coalesce(cardinality(p_campos),0) not between 1 and 5 or array_ndims(p_campos)<>1
    or cardinality(p_campos)<>(select count(distinct c) from unnest(p_campos) c)
    or not p_campos <@ array['producto','comprador','cantidadKg','precio','fechaPago'] then
    return comercial_privado.error('invalid','Revisa los campos que quieres compartir.');
  end if;
  caso:=comercial_privado.bilateral_caso(p_canal,p_sujeto,p_caso);
  if caso is null then return comercial_privado.error('not_found','El trato no está disponible.'); end if;
  acuerdo:=caso#>'{acuerdos,-1}';
  if caso->>'estado'='archivado' or acuerdo->>'id' is distinct from p_acuerdo or acuerdo->'version' is distinct from to_jsonb(p_version)
    then return comercial_privado.error('conflict','Elige la versión vigente del acuerdo.'); end if;
  vista_nueva:=comercial_privado.bilateral_vista(caso,acuerdo,p_campos);
  if vista_nueva='{}' then return comercial_privado.error('invalid','Los campos elegidos aún no tienen datos.'); end if;
  hash_acuerdo:=sha256(convert_to(acuerdo::text,'UTF8'));
  select * into anterior from comercial_privado.bilateral where
    (ambito,sujeto,caso_id,acuerdo_id,version)=('real',p_sujeto,p_caso,p_acuerdo,p_version) for update;
  if anterior.respuesta is not null then return comercial_privado.error('conflict','Esta versión ya recibió una respuesta.'); end if;
  if anterior.digest=p_digest then
    if anterior.expira_en<=clock_timestamp() or anterior.vista<>vista_nueva or anterior.huella_acuerdo<>hash_acuerdo
      or not anterior.campos @> p_campos or not anterior.campos <@ p_campos
      then return comercial_privado.error('conflict','Emite un enlace nuevo.'); end if;
    vence:=anterior.expira_en;
  else
    vence:=clock_timestamp()+interval '24 hours';
    insert into comercial_privado.bilateral(sujeto,caso_id,acuerdo_id,version,digest,expira_en,campos,vista,huella_acuerdo,emitido_por)
      values(p_sujeto,p_caso,p_acuerdo,p_version,p_digest,vence,p_campos,vista_nueva,hash_acuerdo,p_canal)
      on conflict (ambito,sujeto,caso_id,acuerdo_id,version) do update set
        digest=excluded.digest,expira_en=excluded.expira_en,campos=excluded.campos,vista=excluded.vista,
        huella_acuerdo=excluded.huella_acuerdo,emitido_por=excluded.emitido_por;
  end if;
  return jsonb_build_object('ok',true,'valor',jsonb_build_object('expiraEn',vence));
exception when unique_violation then
  return comercial_privado.error('conflict','Emite un enlace nuevo.');
end $$;

create function comercial_privado.bilateral_enlace(p_digest text) returns comercial_privado.bilateral
language plpgsql set search_path='' as $$
declare
  b comercial_privado.bilateral%rowtype;
  caso jsonb;
  acuerdo jsonb;
begin
  if coalesce(p_digest,'') !~ '^[0-9a-f]{64}$' then return null; end if;
  -- Lectura inicial sin lock: el digest se vuelve a verificar después del lock del caso.
  select * into b from comercial_privado.bilateral where digest=p_digest and expira_en>clock_timestamp();
  if not found then return null; end if;
  caso:=comercial_privado.bilateral_caso('panel',b.sujeto,b.caso_id);
  if caso is null or caso->>'estado'='archivado' then return null; end if;
  select * into b from comercial_privado.bilateral where digest=p_digest and expira_en>clock_timestamp() for update;
  if not found then return null; end if;
  acuerdo:=caso#>'{acuerdos,-1}';
  if acuerdo->>'id' is distinct from b.acuerdo_id or acuerdo->'version' is distinct from to_jsonb(b.version)
    or sha256(convert_to(acuerdo::text,'UTF8')) is distinct from b.huella_acuerdo
    or comercial_privado.bilateral_vista(caso,acuerdo,b.campos) is distinct from b.vista then return null; end if;
  return b;
end $$;

create function public.bilateral_consultar(p_digest text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b comercial_privado.bilateral%rowtype:=comercial_privado.bilateral_enlace(p_digest);
begin
  if b.digest is null then return comercial_privado.error('not_found','El enlace no está disponible.'); end if;
  return jsonb_build_object('ok',true,'valor',b.vista||jsonb_strip_nulls(jsonb_build_object(
    'version',b.version,'expiraEn',b.expira_en,'respuesta',b.respuesta)));
end $$;

create function public.bilateral_responder(p_digest text,p_decision jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  b comercial_privado.bilateral%rowtype:=comercial_privado.bilateral_enlace(p_digest);
  decision jsonb;
begin
  if b.digest is null then return comercial_privado.error('not_found','El enlace no está disponible.'); end if;
  if p_decision='{"tipo":"aceptar"}'::jsonb then decision:=p_decision;
  elsif jsonb_typeof(p_decision)='object' and p_decision->>'tipo'='proponer' and p_decision-'tipo'-'propuesta'='{}'
    and jsonb_typeof(p_decision->'propuesta')='string' and length(trim(p_decision->>'propuesta')) between 1 and 500 then
    decision:=jsonb_build_object('tipo','proponer','propuesta',trim(p_decision->>'propuesta'));
  else return comercial_privado.error('invalid','Revisa tu respuesta.'); end if;
  if b.respuesta is null then
    update comercial_privado.bilateral set respuesta=jsonb_build_object('version',b.version,'fecha',clock_timestamp(),'decision',decision)
      where digest=p_digest returning respuesta into b.respuesta;
  elsif b.respuesta->'decision'<>decision then
    return comercial_privado.error('conflict','Ya quedó registrada una respuesta para esta versión.');
  end if;
  return jsonb_build_object('ok',true,'valor',b.respuesta);
end $$;

create function public.bilateral_respuesta(p_canal text,p_sujeto text,p_caso text,p_acuerdo text,p_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  caso jsonb:=comercial_privado.bilateral_caso(p_canal,p_sujeto,p_caso);
  registro jsonb;
begin
  if caso is null or not exists(select from jsonb_array_elements(caso->'acuerdos') a
    where a->>'id'=p_acuerdo and a->'version'=to_jsonb(p_version)) then
    return comercial_privado.error('not_found','El acuerdo no está disponible.');
  end if;
  select respuesta||jsonb_strip_nulls(jsonb_build_object('decisionAgricultor',decision_agricultor)) into registro
    from comercial_privado.bilateral where (ambito,sujeto,caso_id,acuerdo_id,version)=('real',p_sujeto,p_caso,p_acuerdo,p_version);
  return jsonb_build_object('ok',true,'valor',registro);
end $$;

-- La decisión del agricultor registra su intención. Cambiar cantidades o precios
-- requiere una versión nueva y la confirmación normal del servicio comercial.
create function public.bilateral_decidir(p_canal text,p_sujeto text,p_caso text,p_acuerdo text,p_version integer,p_aceptar boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  caso jsonb:=comercial_privado.bilateral_caso(p_canal,p_sujeto,p_caso);
  b comercial_privado.bilateral%rowtype;
begin
  if caso is null then return comercial_privado.error('not_found','El trato no está disponible.'); end if;
  select * into b from comercial_privado.bilateral where
    (ambito,sujeto,caso_id,acuerdo_id,version)=('real',p_sujeto,p_caso,p_acuerdo,p_version) for update;
  if p_aceptar is null or b.respuesta#>>'{decision,tipo}' is distinct from 'proponer' then
    return comercial_privado.error('invalid','No hay una propuesta que decidir.');
  end if;
  if b.decision_agricultor is not null then
    if b.decision_agricultor->'aceptar'<>to_jsonb(p_aceptar) then return comercial_privado.error('conflict','La decisión ya quedó registrada.'); end if;
  elsif caso->>'estado'='archivado' or caso#>>'{acuerdos,-1,id}' is distinct from p_acuerdo
    or caso#>'{acuerdos,-1,version}' is distinct from to_jsonb(p_version)
    or sha256(convert_to((caso#>'{acuerdos,-1}')::text,'UTF8')) is distinct from b.huella_acuerdo
    or comercial_privado.bilateral_vista(caso,caso#>'{acuerdos,-1}',b.campos) is distinct from b.vista then
    return comercial_privado.error('conflict','El trato tiene otra versión vigente.');
  else
    update comercial_privado.bilateral set decision_agricultor=jsonb_build_object('aceptar',p_aceptar,'fecha',clock_timestamp(),'version',p_version),
      decision_por=p_canal where (ambito,sujeto,caso_id,acuerdo_id,version)=('real',p_sujeto,p_caso,p_acuerdo,p_version)
      returning decision_agricultor into b.decision_agricultor;
  end if;
  return jsonb_build_object('ok',true,'valor',b.decision_agricultor);
end $$;

-- La invalidación es permanente, incluso si después se reabre un caso archivado.
create function comercial_privado.bilateral_cambio_acuerdo() returns trigger
language plpgsql security definer set search_path='' as $$
declare acuerdo jsonb:=new.datos#>'{acuerdos,-1}';
begin
  update comercial_privado.bilateral b set digest=null
    where (b.ambito,b.sujeto,b.caso_id)=(new.ambito,new.sujeto,new.id) and b.digest is not null
    and (new.estado='archivado' or acuerdo->>'id' is distinct from b.acuerdo_id
      or acuerdo->'version' is distinct from to_jsonb(b.version)
      or sha256(convert_to(acuerdo::text,'UTF8')) is distinct from b.huella_acuerdo
      or comercial_privado.bilateral_vista(new.datos,acuerdo,b.campos) is distinct from b.vista);
  delete from comercial_privado.bilateral where (ambito,sujeto,caso_id)=(new.ambito,new.sujeto,new.id)
    and digest is null and respuesta is null;
  return null;
end $$;
create trigger bilateral_cambio_acuerdo after update of datos,estado on public.casos_v2
  for each row when (old.datos->'acuerdos' is distinct from new.datos->'acuerdos' or old.estado is distinct from new.estado
    or old.datos->'producto' is distinct from new.datos->'producto' or old.datos->'cantidadKg' is distinct from new.datos->'cantidadKg')
  execute function comercial_privado.bilateral_cambio_acuerdo();

create function comercial_privado.bilateral_revocar() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from comercial_privado.bilateral where sujeto=old.id::text and respuesta is null;
  update comercial_privado.bilateral set digest=null where sujeto=old.id::text and digest is not null;
  return null;
end $$;
create trigger bilateral_revocar after update of consentimiento_at,telefono on public.agricultores
  for each row when (old.consentimiento_at is distinct from new.consentimiento_at or old.telefono is distinct from new.telefono)
  execute function comercial_privado.bilateral_revocar();

-- Mantener los registros respondidos aunque venza el acceso público. Las filas
-- de la versión con respuesta se eliminan en cascada al borrar el caso.
create function public.bilateral_purgar() returns void
language plpgsql security definer set search_path='' as $$
begin
  with vencidas as (
    select digest from comercial_privado.bilateral where expira_en<=clock_timestamp() and digest is not null
      and respuesta is null order by expira_en limit 1000 for update skip locked
  ) delete from comercial_privado.bilateral b using vencidas v where b.digest=v.digest;
  with vencidas as (
    select digest from comercial_privado.bilateral where expira_en<=clock_timestamp() and digest is not null
      and respuesta is not null order by expira_en limit 1000 for update skip locked
  ) update comercial_privado.bilateral b set digest=null from vencidas v where b.digest=v.digest;
end $$;

create or replace function public.cron_v2_mantenimiento()
returns void language plpgsql set search_path='' as $$
begin
  perform panel_identidad.chat_purgar_limite();
  perform public.comercial_purgar_confirmaciones();
  perform public.bilateral_purgar();
  with antiguas as (
    select id from public.canal_v2_outbox where estado='entregado' and actualizado_en<statement_timestamp()-interval '30 days'
    order by actualizado_en,id limit 1000 for update skip locked
  ) delete from public.canal_v2_outbox o using antiguas a where o.id=a.id;
end $$;

revoke all on function comercial_privado.bilateral_caso(text,text,text),comercial_privado.bilateral_vista(jsonb,jsonb,text[]),
  comercial_privado.bilateral_enlace(text),comercial_privado.bilateral_cambio_acuerdo(),comercial_privado.bilateral_revocar() from public,anon,authenticated,service_role;
revoke all on function public.bilateral_emitir(text,text,text,text,integer,text[],text),public.bilateral_consultar(text),
  public.bilateral_responder(text,jsonb),public.bilateral_respuesta(text,text,text,text,integer),
  public.bilateral_decidir(text,text,text,text,integer,boolean),public.bilateral_purgar() from public,anon,authenticated;
grant execute on function public.bilateral_emitir(text,text,text,text,integer,text[],text),public.bilateral_consultar(text),
  public.bilateral_responder(text,jsonb),public.bilateral_respuesta(text,text,text,text,integer),
  public.bilateral_decidir(text,text,text,text,integer,boolean),public.bilateral_purgar() to service_role;
commit;
