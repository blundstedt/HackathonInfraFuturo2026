begin;

-- Resolución sin consentimiento: solo detecta el corte o una identidad
-- ambigua. Los RPC de negocio conservan sus propias comprobaciones de acceso.
create or replace function comercial_privado.identidad_whatsapp(p_telefono text)
returns table(numero text,titular uuid,ambigua boolean)
language plpgsql stable set search_path='' as $$
declare
  coincidencias bigint;
  vinculo uuid;
begin
  numero := panel_identidad.telefono_canonico(p_telefono);
  if numero is null then ambigua := true; return next; return; end if;

  select count(*),min(a.id::text)::uuid into coincidencias,titular from public.agricultores a
    where a.telefono in (numero,'+'||numero);
  select v.id into vinculo from panel_identidad.agricultores v where v.telefono=numero;
  ambigua := coincidencias>1 or (found and (vinculo is null or vinculo is distinct from titular))
    or (coincidencias=1 and vinculo is null);
  return next;
end $$;

create or replace function public.comercial_corte_panel(p_sujeto uuid) returns text
language sql stable security definer set search_path='' as $$
  select case when s.migrado_en is null then 'legacy' else 'v2' end
  from public.agricultores a left join public.comercial_sujetos s on s.agricultor_id=a.id
  where a.id=p_sujeto and a.consentimiento_at is not null
    and exists(select 1 from panel_identidad.titular_wa(panel_identidad.telefono_canonico(a.telefono)) t where t.id=a.id)
$$;

create or replace function public.comercial_wa_elegibilidad(p_telefono text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  identidad record;
  sujeto public.comercial_sujetos%rowtype;
begin
  select * into identidad from comercial_privado.identidad_whatsapp(p_telefono);
  if identidad.ambigua then return '{"estado":"pausado","motivo":"identidad_ambigua"}'::jsonb; end if;
  if identidad.titular is null then return '{"estado":"v1","nuevo":true}'::jsonb; end if;
  select * into sujeto from public.comercial_sujetos where agricultor_id=identidad.titular;
  if sujeto.migrado_en is null then return '{"estado":"v1"}'::jsonb; end if;
  if not sujeto.habilitado then return '{"estado":"pausado","motivo":"bandera"}'::jsonb; end if;
  if sujeto.escritura_pausada then return '{"estado":"pausado","motivo":"escritura_pausada"}'::jsonb; end if;
  if not exists(select 1 from public.agricultores a where a.id=identidad.titular and a.consentimiento_at is not null) then
    return '{"estado":"pausado","motivo":"sin_consentimiento"}'::jsonb;
  end if;
  return jsonb_build_object('estado','v2','sujeto',identidad.titular);
end $$;

-- Invocar solo tras una aceptación explícita recibida de un remitente verificado.
-- Un titular anterior únicamente puede pasar mediante comercial_importar.
create or replace function public.comercial_wa_activar(p_telefono text,p_permitir_nuevo boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_numero text := panel_identidad.telefono_canonico(p_telefono);
  identidad record;
  corte jsonb;
  candidato uuid;
  migracion jsonb;
begin
  if v_numero is null then return '{"estado":"pausado","motivo":"identidad_ambigua"}'::jsonb; end if;
  perform pg_advisory_xact_lock(hashtextextended('comercial-wa:'||v_numero,0));
  select * into identidad from comercial_privado.identidad_whatsapp(p_telefono);
  corte := public.comercial_wa_elegibilidad(p_telefono);
  if corte->>'motivo'='sin_consentimiento' then
    perform comercial_privado.bloquear_real(identidad.titular::text);
    corte := public.comercial_wa_elegibilidad(p_telefono);
    if corte->>'motivo' is distinct from 'sin_consentimiento' then return corte; end if;
    update public.agricultores set consentimiento_at=clock_timestamp() where id=identidad.titular and consentimiento_at is null;
    return public.comercial_wa_elegibilidad(p_telefono);
  end if;
  if corte->>'estado' is distinct from 'v1' or identidad.titular is not null or p_permitir_nuevo is distinct from true then
    return corte;
  end if;
  if exists(select 1 from public.bot_conversaciones b where b.telefono in (v_numero,'+'||v_numero)) then
    return '{"estado":"v1"}'::jsonb;
  end if;

  insert into public.agricultores(telefono,consentimiento_at)
    values('+'||v_numero,clock_timestamp()) on conflict(telefono) do nothing returning id into candidato;
  if candidato is null then return public.comercial_wa_elegibilidad(p_telefono); end if;
  select * into identidad from comercial_privado.identidad_whatsapp(p_telefono);
  if identidad.ambigua or identidad.titular is distinct from candidato then
    raise exception 'Identidad comercial ambigua' using errcode='PZ020';
  end if;
  migracion := public.comercial_importar(candidato,true);
  if migracion->>'migrado' is distinct from 'true' then
    raise exception 'Identidad comercial no migrable' using errcode='PZ021';
  end if;
  return public.comercial_wa_elegibilidad(p_telefono);
exception
  when sqlstate 'PZ020' then return '{"estado":"pausado","motivo":"identidad_ambigua"}'::jsonb;
  when sqlstate 'PZ021' then return '{"estado":"v1"}'::jsonb;
end $$;

create or replace function public.comercial_wa_retirar(p_telefono text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  identidad record;
begin
  select * into identidad from comercial_privado.identidad_whatsapp(p_telefono);
  if identidad.ambigua or identidad.titular is null then return false; end if;
  perform comercial_privado.bloquear_real(identidad.titular::text);
  select * into identidad from comercial_privado.identidad_whatsapp(p_telefono);
  if identidad.ambigua or not exists(select 1 from public.comercial_sujetos s
    where s.agricultor_id=identidad.titular and s.migrado_en is not null) then return false; end if;
  -- Los triggers de 0018 revocan el acceso y las preferencias en la misma transacción.
  update public.agricultores set consentimiento_at=null where id=identidad.titular and consentimiento_at is not null;
  return true;
end $$;

revoke all on function comercial_privado.identidad_whatsapp(text) from public,anon,authenticated,service_role;
revoke all on function public.comercial_corte_panel(uuid),public.comercial_wa_elegibilidad(text),
  public.comercial_wa_activar(text,boolean),public.comercial_wa_retirar(text) from public,anon,authenticated,service_role;
grant execute on function public.comercial_corte_panel(uuid),public.comercial_wa_elegibilidad(text),
  public.comercial_wa_activar(text,boolean),public.comercial_wa_retirar(text) to service_role;

commit;
