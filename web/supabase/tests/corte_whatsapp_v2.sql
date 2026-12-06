begin;
do $prueba$
declare
  anterior uuid := gen_random_uuid();
  nuevo uuid;
  estado jsonb;
  telefono_anterior text := '+12025550201';
  telefono_nuevo text := '+12025550202';
  telefono_ambiguo text := '+12025550203';
  telefono_borrador text := '+12025550204';
  telefono_reservado text := '+12025550205';
begin
  if has_function_privilege('authenticated','public.comercial_wa_activar(text,boolean)','EXECUTE')
    or has_function_privilege('anon','public.comercial_wa_retirar(text)','EXECUTE')
    or has_function_privilege('anon','public.comercial_corte_panel(uuid)','EXECUTE')
  then raise exception 'El puente expone operaciones al cliente'; end if;

  insert into public.agricultores(id,telefono,consentimiento_at)
    values(anterior,telefono_anterior,now());
  if public.comercial_corte_panel(anterior) is distinct from 'legacy'
    or public.comercial_wa_elegibilidad(telefono_anterior)->>'estado' is distinct from 'v1'
    or public.comercial_wa_activar(telefono_anterior,false)->>'estado' is distinct from 'v1'
  then raise exception 'Cambió de canal antes de aceptar'; end if;
  estado := public.comercial_wa_activar(telefono_anterior,true);
  if estado->>'estado' is distinct from 'v2' or (estado->>'sujeto')::uuid is distinct from anterior
    or public.comercial_corte_panel(anterior) is distinct from 'v2'
  then raise exception 'El titular anterior no pasó a V2 al aceptar'; end if;

  if public.comercial_wa_elegibilidad(telefono_nuevo)->>'nuevo' is distinct from 'true'
    or public.comercial_wa_activar(telefono_nuevo,false)->>'estado' is distinct from 'v1'
    or exists(select 1 from public.agricultores where telefono=telefono_nuevo) then
    raise exception 'El alta deshabilitada escribió datos';
  end if;
  insert into public.bot_conversaciones(telefono,estado)
    values(ltrim(telefono_borrador,'+'),'{"estado":"esperando_trato","ofertas":[{"id":"pendiente"}]}');
  if public.comercial_wa_activar(telefono_borrador,false)->>'estado' is distinct from 'v1'
    or exists(select 1 from public.agricultores where telefono=telefono_borrador) then
    raise exception 'El alta ignoró un borrador V1 existente';
  end if;

  estado := public.comercial_wa_activar(telefono_borrador,true);
  if estado->>'estado' is distinct from 'v2' or exists(select 1 from public.bot_conversaciones where telefono=ltrim(telefono_borrador,'+')) then
    raise exception 'El alta con permiso conservó el borrador anterior';
  end if;

  estado := public.comercial_wa_activar(ltrim(telefono_nuevo,'+'),true);
  nuevo := (estado->>'sujeto')::uuid;
  if estado->>'estado' is distinct from 'v2' or nuevo is null
    or public.comercial_wa_activar(telefono_nuevo,true) is distinct from estado
    or public.comercial_corte_panel(nuevo) is distinct from 'v2'
    or public.canal_v2_resolver(telefono_nuevo) is distinct from nuevo then
    raise exception 'Alta y reintento no resolvieron el mismo titular: %',estado;
  end if;

  update public.comercial_sujetos set escritura_pausada=true where agricultor_id=nuevo;
  if public.comercial_wa_elegibilidad(telefono_nuevo)->>'motivo' is distinct from 'escritura_pausada'
    or public.comercial_wa_activar(telefono_nuevo,true)->>'estado' is distinct from 'pausado'
    or public.comercial_corte_panel(nuevo) is distinct from 'v2'
    or public.canal_v2_resolver(telefono_nuevo) is not null
    or public.canal_v2_reservar('real',nuevo::text,repeat('a',64)) is not null then
    raise exception 'La pausa abrió ruta V1 o permitió reservar un turno';
  end if;
  update public.comercial_sujetos set escritura_pausada=false,habilitado=false where agricultor_id=nuevo;
  if public.comercial_wa_elegibilidad(telefono_nuevo)->>'motivo' is distinct from 'bandera'
    or public.comercial_corte_panel(nuevo) is distinct from 'v2' then
    raise exception 'La bandera desactivada no conservó el corte';
  end if;
  if not public.comercial_wa_retirar(telefono_nuevo) then raise exception 'No se puede retirar con V2 pausado'; end if;
  update public.comercial_sujetos set habilitado=true where agricultor_id=nuevo;
  if public.comercial_wa_elegibilidad(telefono_nuevo)->>'motivo' is distinct from 'sin_consentimiento'
    or public.comercial_corte_panel(nuevo) is not null
    or public.canal_v2_resolver(telefono_nuevo) is not null then raise exception 'El retiro permitió acceso'; end if;
  if public.comercial_wa_activar(telefono_nuevo,false)->>'motivo' is distinct from 'sin_consentimiento'
    then raise exception 'Se renovó el permiso sin aceptación'; end if;
  estado := public.comercial_wa_activar(telefono_nuevo,true);
  if estado->>'estado' is distinct from 'v2' or (estado->>'sujeto')::uuid is distinct from nuevo then
    raise exception 'El consentimiento renovado creó otra identidad';
  end if;

  insert into public.agricultores(telefono,consentimiento_at)
    values(telefono_ambiguo,now()),(ltrim(telefono_ambiguo,'+'),now());
  insert into panel_identidad.agricultores(telefono,id) values(ltrim(telefono_reservado,'+'),null);
  if public.comercial_wa_elegibilidad(telefono_ambiguo)->>'motivo' is distinct from 'identidad_ambigua'
    or public.comercial_wa_activar(telefono_ambiguo,true)->>'motivo' is distinct from 'identidad_ambigua'
    or public.comercial_wa_activar(telefono_reservado,true)->>'motivo' is distinct from 'identidad_ambigua' then
    raise exception 'No se bloqueó una identidad ambigua o reservada';
  end if;
end $prueba$;
rollback;
