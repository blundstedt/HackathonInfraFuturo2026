-- Se conserva el identificador de un trato borrado para rechazar turnos antiguos.
-- Quitar el propietario lo excluye de consultas, comprobantes y reservas de pago.
alter table public.casos add column borrado_por uuid references public.agricultores(id) on delete cascade;
alter table public.casos add constraint casos_borrado_coherente
  check (borrado_por is null or (agricultor_id is null and clave_trato is not null and estado = 'cerrado'));
create unique index casos_borrado_clave on public.casos(borrado_por, clave_trato) where borrado_por is not null;

-- Vincula la lectura confirmada mientras el bot pregunta por un cargo.
alter table public.casos add column liquidacion_por_revisar uuid references public.liquidaciones(id) on delete set null;

create function public.bot_ignorar_trato_borrado() returns trigger
language plpgsql set search_path = public as $$
begin
  if exists (
    select 1 from casos c
    join agricultores a on a.id = c.borrado_por
    where a.telefono = new.telefono and c.clave_trato = new.estado#>>'{acuerdo,casoId}'
  ) then
    return null;
  end if;
  return new;
end $$;
revoke all on function public.bot_ignorar_trato_borrado() from public, anon, authenticated;
create trigger bot_ignorar_trato_borrado
before insert or update of estado on public.bot_conversaciones
for each row execute function public.bot_ignorar_trato_borrado();

-- La validez del enlace también se comprueba en lectura. Sellar la revocación
-- impide recuperar una credencial anterior aunque después cambie el consentimiento.
create function public.comprobantes_invalidar_anteriores() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'agricultores' then
    update public.comprobantes set revocado_en = statement_timestamp()
      where agricultor_id = old.id and revocado_en is null;
  else
    update public.comprobantes set revocado_en = statement_timestamp()
      where caso_id = old.id and revocado_en is null;
  end if;
  return new;
end $$;
revoke all on function public.comprobantes_invalidar_anteriores() from public, anon, authenticated, service_role;
create trigger retiro_invalidar_comprobantes after update of consentimiento_at on public.agricultores
for each row when (old.consentimiento_at is not null and old.consentimiento_at is distinct from new.consentimiento_at)
execute function public.comprobantes_invalidar_anteriores();
create trigger propietario_invalidar_comprobantes after update of agricultor_id on public.casos
for each row when (old.agricultor_id is not null and old.agricultor_id is distinct from new.agricultor_id)
execute function public.comprobantes_invalidar_anteriores();

-- La emisión usa el mismo orden de bloqueos que la proyección (agricultor y caso).
-- Un retiro o cambio de propietario concurrente ve y revoca todo enlace ya emitido.
create or replace function public.comprobante_emitir(p_telefono text, p_clave text, p_digest text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  id_agricultor uuid;
  consentimiento_vigente timestamptz;
  id_caso uuid;
  vence timestamptz;
begin
  select id, consentimiento_at into id_agricultor, consentimiento_vigente
    from public.agricultores
    where telefono = p_telefono and consentimiento_at is not null
      and telefono ~ '^[+]?[1-9][0-9]{7,14}$'
    for share;
  if not found then return null; end if;

  select id into id_caso from public.casos
    where id = public.expediente_resolver(p_telefono, p_clave) and agricultor_id = id_agricultor
    for share;
  if not found then return null; end if;

  insert into public.comprobantes(digest, caso_id, agricultor_id, consentimiento_at)
    values(decode(p_digest, 'hex'), id_caso, id_agricultor, consentimiento_vigente)
    returning expira_en into vence;
  return jsonb_build_object('caso_id', id_caso, 'expira_en', vence);
end $$;

create or replace function public.bot_proyectar_estado() returns trigger
language plpgsql set search_path = public as $$
declare
  actual jsonb := new.estado;
  previo jsonb := case when tg_op = 'UPDATE' then old.estado else '{}'::jsonb end;
  trato jsonb := actual->'acuerdo';
  pendiente jsonb := actual->'reclamoPendiente';
  clave_anterior text := previo#>>'{acuerdo,casoId}';
  nueva_aceptacion boolean :=
    previo->>'estado' = 'consentir' and previo->'consentimiento' is distinct from 'true'::jsonb
    and actual->>'estado' = 'inicio' and actual#>>'{acuerdo,casoId}' is null and actual->'historial' = '[]'::jsonb;
  id_agricultor uuid;
  consentimiento_vigente timestamptz;
  pregunta_cargo boolean :=
    previo->>'estado' = 'confirmando_liquidacion' and actual->>'estado' = 'confirmando_cargo'
    and actual->'lecturaPendiente' = previo->'lecturaPendiente';
  revision_final boolean;
  id_caso uuid;
  id_pendiente uuid;
  id_liq uuid;
  lectura jsonb;
begin
  if actual->'consentimiento' is distinct from 'true'::jsonb then return new; end if;

  -- El operador puede retirar el consentimiento sin perder el historial.
  -- Bloquear la fila serializa la proyección con ese retiro.
  select id, consentimiento_at into id_agricultor, consentimiento_vigente
    from agricultores where telefono = new.telefono for update;
  if not found then
    insert into agricultores(telefono, consentimiento_at) values(new.telefono, clock_timestamp())
      on conflict (telefono) do nothing;
    select id, consentimiento_at into id_agricultor, consentimiento_vigente
      from agricultores where telefono = new.telefono for update;
  end if;
  if id_agricultor is null then return new; end if;

  if previo->>'estado' = 'confirmando_borrado' and clave_anterior is not null
    and actual->>'estado' = 'inicio' and (trato is null or trato = 'null'::jsonb) then
    update casos
      set agricultor_id = null, borrado_por = id_agricultor, estado = 'cerrado',
        liquidacion_por_revisar = null, updated_at = new.actualizado_en
      where agricultor_id = id_agricultor and clave_trato = clave_anterior;
    return new;
  end if;

  if consentimiento_vigente is null then
    if nueva_aceptacion is not true then return new; end if;
    update agricultores set consentimiento_at = clock_timestamp() where id = id_agricultor;
  end if;

  if trato->>'casoId' is null or exists (
    select 1 from casos where borrado_por = id_agricultor and clave_trato = trato->>'casoId'
  ) then return new; end if;
  insert into casos(agricultor_id,clave_trato,producto,estado)
    values(id_agricultor,trato->>'casoId',trato#>>'{oferta,producto}','acordado')
    on conflict (agricultor_id,clave_trato) do update set updated_at = new.actualizado_en
    returning id, liquidacion_por_revisar into id_caso, id_pendiente;
  if trato is distinct from previo->'acuerdo' or not exists(select from acuerdos where caso_id = id_caso) then
    perform canal_guardar_acuerdo(id_caso,trato);
  end if;

  revision_final := jsonb_typeof(actual->'ultimaConciliacion') = 'object' and
    (case when jsonb_typeof(actual->'historial') = 'array' then jsonb_array_length(actual->'historial') else 0 end) >
    (case when jsonb_typeof(previo->'historial') = 'array' then jsonb_array_length(previo->'historial') else 0 end);
  if (pregunta_cargo or revision_final) and jsonb_typeof(previo->'lecturaPendiente') = 'object' then
    lectura := previo->'lecturaPendiente' ||
      jsonb_build_object('casoId',trato->>'casoId','confirmadaPorAgricultor',true);
    if pregunta_cargo or previo->>'estado' = 'confirmando_cargo' then
      select id into id_liq from liquidaciones
        where id = id_pendiente and caso_id = id_caso and confirmada and datos = lectura;
    end if;
    if id_liq is null then
      insert into liquidaciones(caso_id,datos,confirmada,created_at)
        values(id_caso,lectura,true,clock_timestamp()) returning id into id_liq;
    end if;
    if pregunta_cargo then
      update casos set estado = 'liquidado', liquidacion_por_revisar = id_liq where id = id_caso;
    else
      perform canal_guardar_conciliacion(id_caso,id_liq,actual->'ultimaConciliacion');
      update casos set estado = 'revisado', liquidacion_por_revisar = null where id = id_caso;
      if pendiente is not null then
        insert into reclamos(liquidacion_id,concepto,monto)
          values(id_liq,pendiente->>'concepto',(pendiente->>'monto')::bigint);
      end if;
    end if;
  elsif previo ? 'reclamoPendiente' and pendiente is null and (case when jsonb_typeof(actual->'ultimaRespuesta') = 'array'
      then jsonb_array_length(actual->'ultimaRespuesta') else 0 end) = 2 then
    update reclamos set texto = actual#>>'{ultimaRespuesta,1,texto}' where liquidacion_id = (
      select id from liquidaciones where caso_id = id_caso order by created_at desc,id desc limit 1
    );
  end if;
  return new;
end $$;

create or replace view public.panel_eventos with (security_invoker = true) as
select m.agricultor_id,m.id,m.created_at,'mensaje'::text tipo,
       jsonb_build_object('direccion',m.direccion,'tipo',m.tipo,'contenido',m.contenido,'media_path',m.media_path,'detalle',m.detalle) datos
from mensajes m
where not exists(select 1 from casos c where c.id = m.caso_id and c.borrado_por is not null)
union all
select c.agricultor_id,a.id,a.created_at,'trato',a.datos from acuerdos a join casos c on c.id = a.caso_id
where c.borrado_por is null
union all
select c.agricultor_id,l.id,l.created_at,'liquidacion',l.datos from liquidaciones l join casos c on c.id = l.caso_id
where c.borrado_por is null
union all
select c.agricultor_id,r.id,r.created_at,'reclamo',to_jsonb(r) from reclamos r
join liquidaciones l on l.id = r.liquidacion_id join casos c on c.id = l.caso_id
where c.borrado_por is null;
