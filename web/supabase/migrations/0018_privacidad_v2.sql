begin;

alter table public.agricultores add column if not exists privacidad_v1_generacion uuid;
alter table public.bot_conversaciones add column if not exists privacidad_v1_generacion uuid;

-- Si el operador había retirado el permiso antes de esta migración, una
-- memoria V1 con consentimiento true sigue siendo anterior al retiro.
update public.agricultores a set privacidad_v1_generacion=gen_random_uuid()
  where a.consentimiento_at is null and a.privacidad_v1_generacion is null
    and exists(select from public.bot_conversaciones b where b.telefono=a.telefono
      and b.estado->'consentimiento'='true'::jsonb);

create table if not exists panel_identidad.confianza_v2 (
  agricultor_id uuid primary key references public.agricultores(id) on delete cascade,
  telefono text not null check (telefono ~ '^\+[1-9][0-9]{7,14}$'),
  nombre text not null check (char_length(nombre) between 1 and 100),
  alcance text not null check (alcance in ('trato','hallazgos','ambos')),
  autorizado_en timestamptz not null
);

create table if not exists panel_identidad.privacidad_confirmaciones (
  agricultor_id uuid primary key references public.agricultores(id) on delete cascade,
  digest text not null unique check (digest ~ '^[0-9a-f]{64}$'),
  sesion_id uuid not null references panel_identidad.sesiones_wa(id) on delete cascade,
  consentimiento_at timestamptz not null,
  operacion text not null check (operacion in ('retirar_consentimiento','activar_confianza','desactivar_confianza')),
  payload jsonb not null check (jsonb_typeof(payload)='object'),
  expira_en timestamptz not null
);
create index if not exists privacidad_confirmaciones_expiracion
  on panel_identidad.privacidad_confirmaciones(expira_en);

alter table panel_identidad.confianza_v2 enable row level security;
alter table panel_identidad.privacidad_confirmaciones enable row level security;
revoke all on panel_identidad.confianza_v2,panel_identidad.privacidad_confirmaciones
  from public,anon,authenticated,service_role;

-- El trigger de acceso WA revoca enlaces y sesiones. El de comprobantes anula
-- sus enlaces y el de canal V2 elimina memoria, eventos y outbox por cascada.
create or replace function panel_identidad.privacidad_limpiar_preferencias()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  new.recordatorios_autorizados_at := null;
  new.confianza_nombre := null;
  new.confianza_telefono := null;
  new.confianza_autorizada_at := null;
  new.privacidad_v1_generacion := gen_random_uuid();
  return new;
end $$;

create or replace function panel_identidad.privacidad_cancelar_pendientes()
returns trigger language plpgsql security definer set search_path='' as $$
declare instante timestamptz := clock_timestamp();
begin
  delete from panel_identidad.confianza_v2 where agricultor_id=old.id;
  delete from panel_identidad.privacidad_confirmaciones where agricultor_id=old.id;
  update public.comercial_confirmaciones set consumido_en=instante
    where ambito='real' and sujeto=old.id::text and consumido_en is null;

  -- Evita invertir el orden de candados con una operación V1 en curso.
  -- Si esa fila está ocupada, el sello de la ficha invalida su contenido igual.
  with libre as (
    select telefono from public.bot_conversaciones where telefono=old.telefono
      and not panel_identidad.canal_v2_migrado(old.id) for update skip locked
  )
  update public.bot_conversaciones b set
    estado=jsonb_build_object('telefono',old.telefono,'estado','consentir','rechazoSupuesto',0.04,
      'ofertas','[]'::jsonb,'historial','[]'::jsonb),
    actualizado_en=instante,privacidad_v1_generacion=new.privacidad_v1_generacion
    from libre where b.telefono=libre.telefono;

  update public.recordatorios_pago r set estado='revisar',actualizado_en=instante
    from public.casos c where c.id=r.caso_id and c.agricultor_id=old.id
      and r.estado in ('reservado','reintentar')
      and not panel_identidad.canal_v2_migrado(old.id);
  update public.recordatorios_pago_v2 set estado='revisar',lease=null,actualizado_en=instante
    where agricultor_id=old.id and estado in ('enviando','reintentar');
  with actualizados as (
    update public.casos_v2 c
      set revision=c.revision+1,actualizado_en=instante,
        datos=c.datos || jsonb_build_object('revision',c.revision+1,'actualizadoEn',instante,
          'recordatorio',c.datos->'recordatorio' || '{"activo":false}'::jsonb)
      where c.ambito='real' and c.agricultor_id=old.id and c.datos#>'{recordatorio,activo}'='true'::jsonb
      returning c.ambito,c.sujeto,c.id,c.revision,c.datos
  )
  insert into public.comercial_versiones(ambito,sujeto,caso_id,revision,accion,datos)
    select ambito,sujeto,id,revision,'retiro_consentimiento',datos from actualizados;
  return null;
end $$;

drop trigger if exists privacidad_limpiar_preferencias on public.agricultores;
create trigger privacidad_limpiar_preferencias before update of consentimiento_at on public.agricultores
  for each row when (old.consentimiento_at is not null and new.consentimiento_at is null)
  execute function panel_identidad.privacidad_limpiar_preferencias();
drop trigger if exists privacidad_cancelar_pendientes on public.agricultores;
create trigger privacidad_cancelar_pendientes after update of consentimiento_at on public.agricultores
  for each row when (old.consentimiento_at is not null and new.consentimiento_at is null)
  execute function panel_identidad.privacidad_cancelar_pendientes();

-- La ficha y la memoria efectiva comparten un sello. El retiro no bloquea la
-- fila de conversación (el escritor legado la puede tener bloqueada); el
-- sello invalida el snapshot anterior en el mismo instante del retiro.
create or replace function public.privacidad_v1_capacidad()
returns table (version integer) language sql stable security invoker set search_path='' as $$
  values (1)
$$;

create or replace function public.privacidad_v1_leer(p_telefono text)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'bloqueada',case when a.id is null then false else panel_identidad.canal_v2_migrado(a.id) end,
    'retirada',a.id is not null and a.consentimiento_at is null and a.privacidad_v1_generacion is not null,
    'generacion',a.privacidad_v1_generacion,
    'estado',case when not coalesce(panel_identidad.canal_v2_migrado(a.id),false)
        and not (a.consentimiento_at is null and a.privacidad_v1_generacion is not null)
        and a.privacidad_v1_generacion is not distinct from b.privacidad_v1_generacion
      then b.estado end
  )
  from (select p_telefono as telefono) consulta
  left join public.agricultores a using (telefono)
  left join public.bot_conversaciones b using (telefono)
$$;

create or replace function public.privacidad_v1_guardar(p_telefono text,p_generacion uuid,p_estado jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare titular public.agricultores%rowtype;
declare previa public.bot_conversaciones%rowtype;
declare limpia jsonb := jsonb_build_object('telefono',p_telefono,'estado','consentir','rechazoSupuesto',0.04,'ofertas','[]'::jsonb,'historial','[]'::jsonb);
begin
  if jsonb_typeof(p_estado) is distinct from 'object' or p_estado->>'telefono' is distinct from p_telefono then return 'invalid'; end if;
  select * into titular from public.agricultores where telefono=p_telefono for no key update;
  if titular.id is not null and (panel_identidad.canal_v2_migrado(titular.id)
      or (titular.consentimiento_at is null and titular.privacidad_v1_generacion is not null)) then return 'bloqueada'; end if;
  if p_generacion is distinct from titular.privacidad_v1_generacion and p_estado is distinct from limpia then return 'conflict'; end if;
  select * into previa from public.bot_conversaciones where telefono=p_telefono for update;
  if titular.privacidad_v1_generacion is distinct from previa.privacidad_v1_generacion then
    insert into public.bot_conversaciones(telefono,estado,actualizado_en,privacidad_v1_generacion)
      values(p_telefono,limpia,clock_timestamp(),titular.privacidad_v1_generacion)
      on conflict (telefono) do update set estado=excluded.estado,actualizado_en=excluded.actualizado_en,
        privacidad_v1_generacion=excluded.privacidad_v1_generacion;
  end if;
  insert into public.bot_conversaciones(telefono,estado,actualizado_en,privacidad_v1_generacion)
    values(p_telefono,p_estado,clock_timestamp(),titular.privacidad_v1_generacion)
    on conflict (telefono) do update set estado=excluded.estado,actualizado_en=excluded.actualizado_en,
      privacidad_v1_generacion=excluded.privacidad_v1_generacion;
  return 'ok';
end $$;

-- Bloquea upserts directos de aplicaciones viejas después de un retiro,
-- incluso si el consentimiento se concede de nuevo por un flujo verificado.
create or replace function panel_identidad.privacidad_v1_proteger_upsert()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if current_user='service_role' and exists(
    select from public.agricultores a where a.telefono=new.telefono and a.privacidad_v1_generacion is not null
  ) then raise exception 'La conversación requiere un sello de consentimiento vigente' using errcode='55000'; end if;
  return new;
end $$;
drop trigger if exists privacidad_v1_proteger_upsert on public.bot_conversaciones;
create trigger privacidad_v1_proteger_upsert before insert or update of estado on public.bot_conversaciones
  for each row execute function panel_identidad.privacidad_v1_proteger_upsert();
revoke all on function panel_identidad.privacidad_v1_proteger_upsert() from public,anon,authenticated,service_role;

create or replace function public.privacidad_preparar(
  p_sesion_digest text,p_token_digest text,p_operacion text,p_payload jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare sesion uuid := public.panel_wa_resolver(p_sesion_digest);
declare titular uuid := panel_identidad.agricultor_del_usuario(sesion);
declare agricultor public.agricultores%rowtype;
declare vence timestamptz := clock_timestamp()+interval '5 minutes';
declare confirmacion text;
begin
  if titular is null then return comercial_privado.error('no_auth','Se necesita una sesión vigente.'); end if;
  select * into agricultor from public.agricultores where id=titular for no key update;
  if agricultor.consentimiento_at is null or public.panel_wa_resolver(p_sesion_digest) is distinct from sesion then
    return comercial_privado.error('no_auth','Se necesita una sesión vigente.');
  end if;
  if p_token_digest is null or p_token_digest !~ '^[0-9a-f]{64}$' or p_operacion is null or
      p_operacion not in ('retirar_consentimiento','activar_confianza','desactivar_confianza') or
      jsonb_typeof(p_payload) is distinct from 'object' then
    return comercial_privado.error('invalid','Revisa la solicitud de privacidad.');
  end if;
  if p_operacion='activar_confianza' then
    if (p_payload-'nombre'-'telefono'-'alcance')<>'{}'::jsonb or
        jsonb_typeof(p_payload->'nombre') is distinct from 'string' or
        char_length(btrim(p_payload->>'nombre')) not between 1 and 100 or
        jsonb_typeof(p_payload->'telefono') is distinct from 'string' or
        not coalesce((p_payload->>'telefono') ~ '^\+[1-9][0-9]{7,14}$',false) or
        panel_identidad.telefono_canonico(agricultor.telefono)=panel_identidad.telefono_canonico(p_payload->>'telefono') or
        not coalesce((p_payload->>'alcance') in ('trato','hallazgos','ambos'),false) then
      return comercial_privado.error('invalid','Revisa el nombre, número y alcance del contacto.');
    end if;
    confirmacion := 'Vuelve a escribir el número completo del contacto con su código de país.';
  else
    if p_payload<>'{}'::jsonb then return comercial_privado.error('invalid','Revisa la solicitud de privacidad.'); end if;
    confirmacion := case when p_operacion='retirar_consentimiento' then 'Escribe RETIRAR CONSENTIMIENTO.'
      else 'Escribe DESACTIVAR CONTACTO.' end;
  end if;

  -- Limpieza acotada sin esperar a otras solicitudes de privacidad.
  with vencidas as (
    select agricultor_id from panel_identidad.privacidad_confirmaciones
      where expira_en<=clock_timestamp() and agricultor_id<>titular
      order by expira_en limit 32 for update skip locked
  )
  delete from panel_identidad.privacidad_confirmaciones c using vencidas v where c.agricultor_id=v.agricultor_id;

  insert into panel_identidad.privacidad_confirmaciones(
    agricultor_id,digest,sesion_id,consentimiento_at,operacion,payload,expira_en
  ) values(titular,p_token_digest,sesion,agricultor.consentimiento_at,p_operacion,p_payload,vence)
  on conflict (agricultor_id) do update set digest=excluded.digest,sesion_id=excluded.sesion_id,
    consentimiento_at=excluded.consentimiento_at,operacion=excluded.operacion,payload=excluded.payload,expira_en=excluded.expira_en;
  return jsonb_build_object('ok',true,'expiraEn',vence,'instruccion',confirmacion);
end $$;

create or replace function public.privacidad_confirmar(
  p_sesion_digest text,p_token_digest text,p_confirmacion text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare sesion uuid := public.panel_wa_resolver(p_sesion_digest);
declare titular uuid := panel_identidad.agricultor_del_usuario(sesion);
declare agricultor public.agricultores%rowtype;
declare pendiente panel_identidad.privacidad_confirmaciones%rowtype;
declare esperado text;
begin
  if titular is null then return comercial_privado.error('no_auth','Se necesita una sesión vigente.'); end if;
  select * into agricultor from public.agricultores where id=titular for no key update;
  if agricultor.consentimiento_at is null or public.panel_wa_resolver(p_sesion_digest) is distinct from sesion then
    return comercial_privado.error('no_auth','Se necesita una sesión vigente.');
  end if;
  select * into pendiente from panel_identidad.privacidad_confirmaciones where agricultor_id=titular
    and digest=p_token_digest and sesion_id=sesion and consentimiento_at=agricultor.consentimiento_at
    and expira_en>clock_timestamp() for update;
  if not found then
    delete from panel_identidad.privacidad_confirmaciones where agricultor_id=titular and expira_en<=clock_timestamp();
    return comercial_privado.error('needs_confirmation','La confirmación venció o ya se utilizó.');
  end if;

  esperado := case pendiente.operacion when 'retirar_consentimiento' then 'RETIRAR CONSENTIMIENTO'
    when 'desactivar_confianza' then 'DESACTIVAR CONTACTO' else pendiente.payload->>'telefono' end;
  delete from panel_identidad.privacidad_confirmaciones where agricultor_id=titular;
  if p_confirmacion is distinct from esperado then
    return comercial_privado.error('needs_confirmation','La confirmación no coincide. Inicia la solicitud de nuevo.');
  end if;

  if pendiente.operacion='retirar_consentimiento' then
    update public.agricultores set consentimiento_at=null where id=titular;
  elsif pendiente.operacion='desactivar_confianza' then
    delete from panel_identidad.confianza_v2 where agricultor_id=titular;
  else
    insert into panel_identidad.confianza_v2(agricultor_id,nombre,telefono,alcance,autorizado_en)
      values(titular,btrim(pendiente.payload->>'nombre'),pendiente.payload->>'telefono',pendiente.payload->>'alcance',clock_timestamp())
    on conflict (agricultor_id) do update set nombre=excluded.nombre,telefono=excluded.telefono,
      alcance=excluded.alcance,autorizado_en=excluded.autorizado_en;
  end if;
  return jsonb_build_object('ok',true,'operacion',pendiente.operacion);
end $$;

revoke all on function panel_identidad.privacidad_limpiar_preferencias(),panel_identidad.privacidad_cancelar_pendientes()
  from public,anon,authenticated,service_role;
revoke all on function public.privacidad_preparar(text,text,text,jsonb),public.privacidad_confirmar(text,text,text)
  from public,anon,authenticated;
grant execute on function public.privacidad_preparar(text,text,text,jsonb),public.privacidad_confirmar(text,text,text)
  to service_role;
revoke all on function public.privacidad_v1_capacidad(), public.privacidad_v1_leer(text), public.privacidad_v1_guardar(text,uuid,jsonb)
  from public,anon,authenticated;
grant execute on function public.privacidad_v1_capacidad(), public.privacidad_v1_leer(text), public.privacidad_v1_guardar(text,uuid,jsonb) to service_role;

commit;
