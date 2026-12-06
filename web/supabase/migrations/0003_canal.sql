-- El LID de WhatsApp y el identificador del simulador no son números de teléfono.
alter table public.agricultores alter column telefono drop not null;
alter table public.acuerdos add column datos jsonb;

create table public.canal_conversaciones (
  sesion text not null,
  chat text not null,
  agricultor_id uuid references public.agricultores(id),
  caso_id uuid unique references public.casos(id),
  version bigint not null default 0,
  estado jsonb not null default '{}',
  primary key (sesion, chat)
);

create table public.canal_turnos (
  sesion text not null,
  chat text not null,
  mensaje text not null,
  version bigint not null,
  respuesta jsonb not null,
  creado_en timestamptz not null default now(),
  primary key (sesion, chat, mensaje),
  foreign key (sesion, chat) references public.canal_conversaciones on delete cascade,
  unique (sesion, chat, version)
);

alter table public.canal_conversaciones enable row level security;
alter table public.canal_turnos enable row level security;

create function public.canal_leer_turno(p_sesion text, p_chat text, p_mensaje text)
returns jsonb language sql stable security invoker set search_path = public as $$
  select coalesce((
    select jsonb_build_object('respuesta', t.respuesta)
    from canal_turnos t where (t.sesion, t.chat, t.mensaje) = (p_sesion, p_chat, p_mensaje)
  ), (
    select jsonb_build_object('version', c.version, 'estado', c.estado)
    from canal_conversaciones c where (c.sesion, c.chat) = (p_sesion, p_chat)
  ), '{"version":0}'::jsonb);
$$;

-- Guarda una copia de las condiciones junto con el acuerdo y la oferta exacta que se confirmó.
create function public.canal_guardar_acuerdo(p_caso uuid, p_acuerdo jsonb)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_oferta jsonb := p_acuerdo->'oferta';
  v_oferta_id uuid;
  v_acuerdo_id uuid;
begin
  select id into v_oferta_id from ofertas where caso_id=p_caso and datos=v_oferta order by created_at,id limit 1;
  if v_oferta_id is null then
    insert into ofertas(caso_id,comprador_nombre,comprador_rut,datos)
    values(p_caso,v_oferta#>>'{comprador,nombre}',v_oferta#>>'{comprador,rut}',v_oferta)
    returning id into v_oferta_id;
  end if;
  insert into acuerdos(caso_id,oferta_id,volumen_kg,transcripcion,version,datos)
  values(p_caso,v_oferta_id,(p_acuerdo->>'volumenKg')::numeric,p_acuerdo->>'transcripcion',
         (p_acuerdo->>'version')::int,p_acuerdo) returning id into v_acuerdo_id;
  return v_acuerdo_id;
end;
$$;

create function public.canal_guardar_conciliacion(p_caso uuid, p_liquidacion uuid, p_datos jsonb)
returns void language plpgsql security invoker set search_path = public as $$
begin
  perform 1 from liquidaciones where id=p_liquidacion and caso_id=p_caso for update;
  if not found then raise exception 'Liquidación ajena al caso'; end if;
  insert into observaciones(caso_id,liquidacion_id,version,conciliacion)
    select p_caso,p_liquidacion,coalesce(max(version),0)+1,p_datos
    from observaciones where liquidacion_id=p_liquidacion;
end;
$$;

create function public.canal_confirmar_turno(
  p_sesion text, p_chat text, p_mensaje text, p_version bigint, p_estado jsonb, p_respuesta jsonb
) returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  v public.canal_conversaciones%rowtype;
  v_guardada jsonb;
  v_oferta jsonb;
  v_liq uuid;
  v_tel text;
begin
  insert into canal_conversaciones(sesion,chat) values(p_sesion,p_chat) on conflict do nothing;
  select * into strict v from canal_conversaciones where (sesion,chat)=(p_sesion,p_chat) for update;
  select respuesta into v_guardada from canal_turnos where (sesion,chat,mensaje)=(p_sesion,p_chat,p_mensaje);
  if found then return jsonb_build_object('respuesta',v_guardada); end if;
  if v.version <> p_version then return '{"conflicto":true}'::jsonb; end if;

  if v.caso_id is null then
    if p_chat ~ '^[0-9]+@s\.whatsapp\.net$' then v_tel := split_part(p_chat,'@',1); end if;
    insert into agricultores(telefono) values(v_tel)
      on conflict(telefono) do update set telefono=excluded.telefono returning id into v.agricultor_id;
    insert into casos(agricultor_id) values(v.agricultor_id) returning id into v.caso_id;
  end if;

  if p_estado->'consentimiento'='true'::jsonb and v.estado->'consentimiento' is distinct from 'true'::jsonb then
    update agricultores set consentimiento_at=coalesce(consentimiento_at,now()) where id=v.agricultor_id;
  end if;
  if p_estado->'ofertas' is distinct from v.estado->'ofertas' then
    for v_oferta in select value from jsonb_array_elements(coalesce(p_estado->'ofertas','[]')) loop
      if not exists(select from ofertas where caso_id=v.caso_id and datos=v_oferta) then
        insert into ofertas(caso_id,comprador_nombre,comprador_rut,datos)
          values(v.caso_id,v_oferta#>>'{comprador,nombre}',v_oferta#>>'{comprador,rut}',v_oferta);
      end if;
    end loop;
  end if;
  if jsonb_typeof(p_estado->'acuerdo')='object' and p_estado->'acuerdo' is distinct from v.estado->'acuerdo' then
    perform canal_guardar_acuerdo(v.caso_id,p_estado->'acuerdo');
  end if;
  if jsonb_typeof(p_estado->'liquidacion')='object' and p_estado->'liquidacion' is distinct from v.estado->'liquidacion' then
    insert into liquidaciones(caso_id,datos,confirmada) values(v.caso_id,p_estado->'liquidacion',
      coalesce((p_estado#>>'{liquidacion,confirmadaPorAgricultor}')::boolean,false)) returning id into v_liq;
  end if;
  if jsonb_typeof(p_estado->'conciliacion')='object' and p_estado->'conciliacion' is distinct from v.estado->'conciliacion' then
    if v_liq is null then
      select id into strict v_liq from liquidaciones where caso_id=v.caso_id and datos=p_estado->'liquidacion' order by created_at desc,id limit 1;
    end if;
    perform canal_guardar_conciliacion(v.caso_id,v_liq,p_estado->'conciliacion');
  end if;

  update casos set updated_at=now(),producto=coalesce(p_estado#>>'{ofertas,0,producto}',producto),
    estado=case when jsonb_typeof(p_estado->'conciliacion')='object' then 'revisado'
                when jsonb_typeof(p_estado->'liquidacion')='object' then 'liquidado'
                when jsonb_typeof(p_estado->'acuerdo')='object' then 'acordado' else estado end
    where id=v.caso_id;
  update canal_conversaciones set version=v.version+1,estado=p_estado,agricultor_id=v.agricultor_id,caso_id=v.caso_id
    where (sesion,chat)=(p_sesion,p_chat);
  insert into canal_turnos(sesion,chat,mensaje,version,respuesta) values(p_sesion,p_chat,p_mensaje,v.version+1,p_respuesta);
  insert into mensajes(agricultor_id,caso_id,direccion,tipo,contenido)
    values(v.agricultor_id,v.caso_id,'entrante','canal',null),
          (v.agricultor_id,v.caso_id,'saliente','texto',p_respuesta->>'texto');
  return jsonb_build_object('respuesta',p_respuesta);
end;
$$;

-- También se usa desde el adaptador relacional fuera del flujo de turnos.
create function public.canal_caso_activo(p_agricultor uuid)
returns table(id uuid,estado text) language plpgsql security invoker set search_path = public as $$
begin
  perform 1 from agricultores a where a.id=p_agricultor for update;
  if not found then raise exception 'Agricultor desconocido'; end if;
  return query select c.id,c.estado from casos c where c.agricultor_id=p_agricultor and c.estado <> 'cerrado'
    order by c.updated_at desc,c.id limit 1;
  if not found then
    return query insert into casos(agricultor_id) values(p_agricultor) returning casos.id,casos.estado;
  end if;
end;
$$;

revoke all on function public.canal_leer_turno(text,text,text),
  public.canal_confirmar_turno(text,text,text,bigint,jsonb,jsonb),
  public.canal_caso_activo(uuid),public.canal_guardar_conciliacion(uuid,uuid,jsonb),public.canal_guardar_acuerdo(uuid,jsonb) from public;
do $$
declare v_rol text;
begin
  for v_rol in select rolname from pg_roles where rolname in ('anon','authenticated') loop
    execute format('revoke all on function public.canal_leer_turno(text,text,text),
      public.canal_confirmar_turno(text,text,text,bigint,jsonb,jsonb),public.canal_caso_activo(uuid),
      public.canal_guardar_conciliacion(uuid,uuid,jsonb),public.canal_guardar_acuerdo(uuid,jsonb) from %I', v_rol);
  end loop;
  if exists(select from pg_roles where rolname='service_role') then
    grant execute on function public.canal_leer_turno(text,text,text),
      public.canal_confirmar_turno(text,text,text,bigint,jsonb,jsonb),
      public.canal_caso_activo(uuid),public.canal_guardar_conciliacion(uuid,uuid,jsonb),public.canal_guardar_acuerdo(uuid,jsonb) to service_role;
    grant select,insert,update on public.canal_conversaciones,public.canal_turnos,
      public.agricultores,public.casos,public.ofertas,public.acuerdos,public.liquidaciones,
      public.observaciones,public.mensajes to service_role;
  end if;
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets(id,name,public) values('medios','medios',false) on conflict(id) do nothing;
    if exists(select from storage.buckets where id='medios' and public) then
      raise exception 'El bucket medios existente es público. Se requiere un bucket privado.';
    end if;
  end if;
end;
$$;
