-- El bot antiguo (V1) queda apagado en WhatsApp: todo número pasa al agente con IA (V2).
-- Un número con historia en V1 ya no se queda ahí: se le pide el permiso como a uno nuevo y,
-- al aceptar, se migra a V2. Lo que quedó a medias en el chat antiguo (ofertas sin guardar,
-- revisiones abiertas) se descarta, porque ese chat ya no existe; los tratos guardados se importan.
begin;

create or replace function public.comercial_wa_elegibilidad(p_telefono text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  identidad record;
  sujeto public.comercial_sujetos%rowtype;
  ficha public.agricultores%rowtype;
begin
  select * into identidad from comercial_privado.identidad_whatsapp(p_telefono);
  if identidad.ambigua then return '{"estado":"pausado","motivo":"identidad_ambigua"}'::jsonb; end if;
  if identidad.titular is null then return '{"estado":"v1","nuevo":true}'::jsonb; end if;
  select * into ficha from public.agricultores where id=identidad.titular;
  select * into sujeto from public.comercial_sujetos where agricultor_id=identidad.titular;
  if sujeto.migrado_en is null then return '{"estado":"v1","nuevo":true}'::jsonb; end if;
  if not sujeto.habilitado then return '{"estado":"pausado","motivo":"bandera"}'::jsonb; end if;
  if sujeto.escritura_pausada then return '{"estado":"pausado","motivo":"escritura_pausada"}'::jsonb; end if;
  if ficha.consentimiento_at is null then return '{"estado":"pausado","motivo":"sin_consentimiento"}'::jsonb; end if;
  return jsonb_build_object('estado','v2','sujeto',identidad.titular);
end $$;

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
  corte := public.comercial_wa_elegibilidad(p_telefono);
  if p_permitir_nuevo is distinct from true or corte->>'estado'='v2'
     or corte->>'motivo' in ('identidad_ambigua','bandera','escritura_pausada') then
    return corte;
  end if;
  select * into identidad from comercial_privado.identidad_whatsapp(p_telefono);
  if identidad.titular is null then
    delete from public.bot_conversaciones where telefono in (v_numero,'+'||v_numero);
    insert into public.agricultores(telefono,consentimiento_at)
      values('+'||v_numero,clock_timestamp()) on conflict(telefono) do nothing returning id into candidato;
    if candidato is null then return public.comercial_wa_elegibilidad(p_telefono); end if;
    select * into identidad from comercial_privado.identidad_whatsapp(p_telefono);
    if identidad.ambigua or identidad.titular is distinct from candidato then
      raise exception 'Identidad comercial ambigua' using errcode='PZ020';
    end if;
  else
    candidato := identidad.titular;
    perform comercial_privado.bloquear_real(candidato::text);
    update public.agricultores set consentimiento_at=coalesce(consentimiento_at,clock_timestamp()) where id=candidato;
    update public.bot_conversaciones set estado=jsonb_build_object('telefono',telefono,'estado','inicio',
        'consentimiento',true,'ofertas','[]'::jsonb,'historial','[]'::jsonb),actualizado_en=clock_timestamp()
      where telefono in (v_numero,'+'||v_numero);
    update public.canal_conversaciones set estado='{}'::jsonb where agricultor_id=candidato;
  end if;
  migracion := public.comercial_importar(candidato,true);
  if migracion->>'migrado' is distinct from 'true' then
    raise exception 'Identidad comercial no migrable' using errcode='PZ021';
  end if;
  return public.comercial_wa_elegibilidad(p_telefono);
exception
  when sqlstate 'PZ020' then return '{"estado":"pausado","motivo":"identidad_ambigua"}'::jsonb;
  when sqlstate 'PZ021' then return '{"estado":"pausado","motivo":"bandera"}'::jsonb;
end $$;

revoke all on function public.comercial_wa_elegibilidad(text),public.comercial_wa_activar(text,boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.comercial_wa_elegibilidad(text),public.comercial_wa_activar(text,boolean) to service_role;

commit;
