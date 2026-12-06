begin;

-- La revocación por WhatsApp usa la misma ficha que la sesión y el panel V1/V2.
create or replace function public.comercial_wa_retirar(p_telefono text)
returns boolean language plpgsql security definer set search_path='' as $$
declare identidad record;
begin
  select * into identidad from comercial_privado.identidad_whatsapp(p_telefono);
  if identidad.ambigua or identidad.titular is null then return false; end if;
  perform comercial_privado.bloquear_real(identidad.titular::text);
  select * into identidad from comercial_privado.identidad_whatsapp(p_telefono);
  if identidad.ambigua or identidad.titular is null then return false; end if;
  -- Los triggers de privacidad revocan sesiones y preferencias en esta transacción.
  update public.agricultores set consentimiento_at=null where id=identidad.titular and consentimiento_at is not null;
  return true;
end $$;

create or replace function public.comercial_wa_retiro_capacidad()
returns table(version integer) language sql stable security invoker set search_path='' as $$
  values (1)
$$;

create or replace function public.comercial_wa_elegibilidad(p_telefono text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  identidad record;
  sujeto public.comercial_sujetos%rowtype;
  ficha public.agricultores%rowtype;
begin
  select * into identidad from comercial_privado.identidad_whatsapp(p_telefono);
  if identidad.ambigua then return '{"estado":"pausado","motivo":"identidad_ambigua"}'::jsonb; end if;
  if identidad.titular is null then
    if exists(select 1 from public.bot_conversaciones b where b.telefono in (identidad.numero,'+'||identidad.numero)) then
      return '{"estado":"v1"}'::jsonb;
    end if;
    return '{"estado":"v1","nuevo":true}'::jsonb;
  end if;
  select * into ficha from public.agricultores where id=identidad.titular;
  select * into sujeto from public.comercial_sujetos where agricultor_id=identidad.titular;
  if sujeto.migrado_en is null then
    if ficha.consentimiento_at is null and ficha.privacidad_v1_generacion is not null then
      return '{"estado":"pausado","motivo":"sin_consentimiento","legacy":true}'::jsonb;
    end if;
    return '{"estado":"v1"}'::jsonb;
  end if;
  if not sujeto.habilitado then return '{"estado":"pausado","motivo":"bandera"}'::jsonb; end if;
  if sujeto.escritura_pausada then return '{"estado":"pausado","motivo":"escritura_pausada"}'::jsonb; end if;
  if ficha.consentimiento_at is null then return '{"estado":"pausado","motivo":"sin_consentimiento"}'::jsonb; end if;
  return jsonb_build_object('estado','v2','sujeto',identidad.titular);
end $$;

create or replace function public.comercial_wa_reaceptar_legacy(p_telefono text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  identidad record;
  ficha public.agricultores%rowtype;
begin
  select * into identidad from comercial_privado.identidad_whatsapp(p_telefono);
  if identidad.ambigua or identidad.titular is null then return false; end if;
  perform comercial_privado.bloquear_real(identidad.titular::text);
  select * into identidad from comercial_privado.identidad_whatsapp(p_telefono);
  if identidad.ambigua or identidad.titular is null or panel_identidad.canal_v2_migrado(identidad.titular) then return false; end if;
  select * into ficha from public.agricultores where id=identidad.titular;
  if ficha.privacidad_v1_generacion is null then return false; end if;
  if ficha.consentimiento_at is not null then return true; end if;

  update public.agricultores set consentimiento_at=clock_timestamp(),privacidad_v1_generacion=gen_random_uuid()
    where id=ficha.id returning * into ficha;
  insert into public.bot_conversaciones(telefono,estado,actualizado_en,privacidad_v1_generacion)
    values(ficha.telefono,jsonb_build_object('telefono',ficha.telefono,'estado','inicio','consentimiento',true,
      'rechazoSupuesto',0.04,'ofertas','[]'::jsonb,'historial','[]'::jsonb),
      clock_timestamp(),ficha.privacidad_v1_generacion)
    on conflict(telefono) do update set estado=excluded.estado,actualizado_en=excluded.actualizado_en,
      privacidad_v1_generacion=excluded.privacidad_v1_generacion;
  return true;
end $$;

-- Una diferencia de formato (+ o sin +) no abre un segundo camino para leer
-- memoria previa ni para guardar un turno bajo un consentimiento retirado.
create or replace function public.privacidad_v1_leer(p_telefono text)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'bloqueada',(i.numero is not null and i.ambigua) or coalesce(panel_identidad.canal_v2_migrado(a.id),false),
    'retirada',a.id is not null and a.consentimiento_at is null and a.privacidad_v1_generacion is not null,
    'generacion',a.privacidad_v1_generacion,
    'estado',case when not (i.numero is not null and i.ambigua)
        and not coalesce(panel_identidad.canal_v2_migrado(a.id),false)
        and not (a.consentimiento_at is null and a.privacidad_v1_generacion is not null)
        and a.privacidad_v1_generacion is not distinct from b.privacidad_v1_generacion
      then b.estado end
  )
  from comercial_privado.identidad_whatsapp(p_telefono) i
  left join public.agricultores a on a.id=i.titular or (i.numero is null and a.telefono=p_telefono)
  left join public.bot_conversaciones b on b.telefono=coalesce(a.telefono,p_telefono)
$$;

create or replace function public.privacidad_v1_guardar(p_telefono text,p_generacion uuid,p_estado jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare
  titular public.agricultores%rowtype;
  previa public.bot_conversaciones%rowtype;
  identidad record;
  limpia jsonb;
begin
  if jsonb_typeof(p_estado) is distinct from 'object' or p_estado->>'telefono' is distinct from p_telefono then return 'invalid'; end if;
  select * into identidad from comercial_privado.identidad_whatsapp(p_telefono);
  if identidad.numero is not null and identidad.ambigua then return 'bloqueada'; end if;
  select * into titular from public.agricultores a
    where a.id=identidad.titular or (identidad.numero is null and a.telefono=p_telefono) for no key update;
  if titular.id is not null and (panel_identidad.canal_v2_migrado(titular.id)
      or (titular.consentimiento_at is null and titular.privacidad_v1_generacion is not null)) then return 'bloqueada'; end if;
  p_telefono := coalesce(titular.telefono,p_telefono);
  p_estado := jsonb_set(p_estado,'{telefono}',to_jsonb(p_telefono));
  limpia := jsonb_build_object('telefono',p_telefono,'estado','consentir','rechazoSupuesto',0.04,'ofertas','[]'::jsonb,'historial','[]'::jsonb);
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

create or replace function panel_identidad.privacidad_v1_proteger_upsert()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if current_user='service_role' and exists(
    select 1 from public.agricultores a where a.privacidad_v1_generacion is not null
      and (a.telefono=new.telefono or (a.telefono ~ '^[+]?[1-9][0-9]{7,14}$'
        and new.telefono ~ '^[+]?[1-9][0-9]{7,14}$' and ltrim(a.telefono,'+')=ltrim(new.telefono,'+')))
  ) then raise exception 'La conversación requiere un sello de consentimiento vigente' using errcode='55000'; end if;
  return new;
end $$;

revoke all on function public.comercial_wa_retiro_capacidad(),public.comercial_wa_reaceptar_legacy(text)
  from public,anon,authenticated,service_role;
grant execute on function public.comercial_wa_retiro_capacidad(),public.comercial_wa_reaceptar_legacy(text) to service_role;

commit;
