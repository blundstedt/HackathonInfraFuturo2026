begin;
do $prueba$
declare
  persona uuid := gen_random_uuid();
  ajena uuid := gen_random_uuid();
  legado uuid := gen_random_uuid();
  numero text := '+12025550178';
  alias text := '12025550178';
  visitante text := '+12025550179';
  enlace text := repeat('82',32);
  sesion text := repeat('83',32);
  anterior jsonb;
begin
  if has_function_privilege('anon','public.comercial_wa_retiro_capacidad()','EXECUTE')
    or has_function_privilege('authenticated','public.comercial_wa_reaceptar_legacy(text)','EXECUTE')
    or (select version from public.comercial_wa_retiro_capacidad()) is distinct from 1 then
    raise exception 'Exposición o versión inesperada del puente legado';
  end if;
  insert into public.agricultores(id,telefono,consentimiento_at,recordatorios_autorizados_at)
    values(persona,numero,now(),now()),(ajena,visitante,now(),null);
  insert into public.casos(id,agricultor_id) values(legado,persona);
  anterior := jsonb_build_object('telefono',numero,'estado','acordado','consentimiento',true,'ofertas','[]'::jsonb,
    'historial','[]'::jsonb,'ultimaRespuesta',jsonb_build_array('Privado'));
  insert into public.bot_conversaciones(telefono,estado) values(numero,anterior);
  if not public.panel_wa_emitir(numero,enlace) then raise exception 'Error en enlace previo'; end if;
  if not public.panel_wa_canjear(enlace,sesion) then raise exception 'Error en sesión previa'; end if;
  if public.comercial_actor_panel(sesion) is distinct from persona
    or public.privacidad_v1_leer(alias)->'estado' is distinct from anterior
    or public.comercial_corte_panel(persona) is distinct from 'legacy'
  then raise exception 'Falta acceso V1 previo al retiro'; end if;

  if not public.comercial_wa_retirar(alias) then raise exception 'No retiró con formato alternativo'; end if;
  if public.comercial_actor_panel(sesion) is not null or public.comercial_corte_panel(persona) is not null
    or public.comercial_wa_activar(numero,false) is distinct from '{"estado":"v1","nuevo":true}'::jsonb
    or public.canal_v2_resolver(numero) is not null
    or public.privacidad_v1_leer(numero)->>'retirada' is distinct from 'true'
    or public.privacidad_v1_leer(alias)->>'retirada' is distinct from 'true'
    or public.privacidad_v1_leer(numero)->>'estado' is not null
    or public.privacidad_v1_leer(alias)->>'estado' is not null
    or public.privacidad_v1_guardar(alias,null,anterior||jsonb_build_object('telefono',alias)) is distinct from 'bloqueada'
    or not exists(select 1 from public.casos where id=legado and agricultor_id=persona)
    or exists(select 1 from public.agricultores where id=persona and recordatorios_autorizados_at is not null)
    or public.comercial_corte_panel(ajena) is distinct from 'legacy'
  then raise exception 'El retiro no bloqueó accesos o alteró otro historial'; end if;

  if not public.comercial_wa_reaceptar_legacy(alias) then raise exception 'Reaceptación legítima rechazada'; end if;
  if public.comercial_actor_panel(sesion) is not null
    or public.comercial_wa_elegibilidad(alias)->>'estado' is distinct from 'v1'
    or public.privacidad_v1_leer(alias)#>>'{estado,consentimiento}' is distinct from 'true'
    or public.privacidad_v1_leer(numero)#>>'{estado,estado}' is distinct from 'inicio'
    or public.privacidad_v1_leer(alias)#>>'{estado,ultimaRespuesta}' is not null
    or public.privacidad_v1_guardar(alias,null,anterior||jsonb_build_object('telefono',alias)) is distinct from 'conflict'
    or exists(select 1 from public.comercial_sujetos where agricultor_id=persona)
  then raise exception 'Reaceptar no restauró un inicio limpio o reactivó credenciales viejas'; end if;
end $prueba$;
rollback;
