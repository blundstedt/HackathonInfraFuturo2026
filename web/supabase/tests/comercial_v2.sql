-- Ejecutar después de aplicar las migraciones 0001 a 0016 a una base local.
begin;
do $prueba$
<<prueba>>
declare
  titular uuid := gen_random_uuid();
  ajeno uuid := gen_random_uuid();
  caso_id uuid := gen_random_uuid();
  oferta_id uuid := gen_random_uuid();
  liquidacion_id uuid := gen_random_uuid();
  mensaje uuid := gen_random_uuid();
  mensaje_ajeno uuid := gen_random_uuid();
  mensaje_medio uuid := gen_random_uuid();
  aviso text := 'Audio de prueba';
  sujeto text := titular::text;
  id text := caso_id::text;
  digest text := repeat('a',64);
  digest_expirado text := repeat('b',64);
  digest_revocado text := repeat('c',64);
  huella_medio text := repeat('d',64);
  ruta_medio text := 'historial/'||sujeto||'/'||huella_medio||'.ogg';
  oferta jsonb := '{"comprador":{"nombre":"Comprador de prueba"},"modalidad":"por_kilo","precioUnitario":100,"fleteCargoAgricultor":0,"pagaSoloAceptado":false,"cargosDeclarados":[]}';
  cambio jsonb := '{"tipo":"archivar"}';
  anterior jsonb;
  siguiente jsonb;
  primero jsonb;
  resultado jsonb;
  resumen jsonb;
  nuevo jsonb;
  ahora timestamptz := clock_timestamp();
begin
  if has_table_privilege('anon','public.casos_v2','SELECT')
    or has_table_privilege('authenticated','public.comercial_confirmaciones','SELECT')
    or has_table_privilege('service_role','public.casos_v2','UPDATE')
    or has_function_privilege('anon','public.comercial_leer(text,text,text)','EXECUTE')
    or has_function_privilege('authenticated','public.comercial_guardar(text,text,bigint,jsonb,text,jsonb,jsonb,text)','EXECUTE')
    or not has_function_privilege('service_role','public.comercial_guardar(text,text,bigint,jsonb,text,jsonb,jsonb,text)','EXECUTE') then
    raise exception 'Grants V2 incorrectos';
  end if;
  insert into public.agricultores(id,telefono,consentimiento_at)
    values(titular,'+12025550174',ahora),(ajeno,'+12025550175',ahora);
  insert into public.casos(id,agricultor_id,estado,clave_trato) values(caso_id,titular,'revisado','v2-prueba');
  insert into public.ofertas(id,caso_id,datos) values(oferta_id,caso_id,oferta);
  insert into public.acuerdos(caso_id,oferta_id,volumen_kg,version,datos)
    values(caso_id,oferta_id,100,1,jsonb_build_object('oferta',oferta));
  insert into public.liquidaciones(id,caso_id,confirmada,datos)
    values(liquidacion_id,caso_id,true,'{"kgRecibidos":100,"kgRechazados":0,"totalPagado":9000,"lineas":[{"concepto":"Venta prueba","monto":10000},{"concepto":"Embalaje","monto":-1000}]}');
  insert into public.observaciones(caso_id,liquidacion_id,conciliacion) values(caso_id,liquidacion_id,'{"observaciones":[]}');
  insert into public.reclamos(liquidacion_id,concepto,monto,recuperado) values(liquidacion_id,'Embalaje',1000,100);
  insert into public.mensajes(id,agricultor_id,caso_id,direccion,tipo,contenido)
    values(mensaje,titular,caso_id,'entrante','text',aviso),(mensaje_ajeno,ajeno,null,'entrante','text',aviso);
  insert into public.mensajes(id,agricultor_id,caso_id,direccion,tipo,media_path)
    values(mensaje_medio,titular,caso_id,'entrante','audio',ruta_medio);
  if to_regclass('storage.objects') is not null then
    execute 'insert into storage.objects(bucket_id,name) values($1,$2)' using 'medios',ruta_medio;
    if public.comercial_evidencia_verificada(titular,mensaje_medio,huella_medio) then
      raise exception 'Un nombre legacy no prueba los bytes';
    end if;
    update public.mensajes set detalle=jsonb_build_object('archivo',jsonb_build_object(
      'sha256',huella_medio,'bytes',42,'tipoMime','audio/ogg')) where public.mensajes.id=mensaje_medio;
    if not public.comercial_evidencia_verificada(titular,mensaje_medio,huella_medio)
      or public.comercial_evidencia_verificada(ajeno,mensaje_medio,huella_medio) then
      raise exception 'La evidencia media no verifica correctamente al titular';
    end if;
  end if;
  if not public.comercial_evidencia_verificada(titular,mensaje,encode(sha256(convert_to(aviso,'UTF8')),'hex'))
    or public.comercial_evidencia_verificada(titular,mensaje_ajeno,encode(sha256(convert_to(aviso,'UTF8')),'hex')) then
    raise exception 'Evidencia de texto omitida o cruzada';
  end if;
  if public.comercial_habilitado('panel',sujeto) then raise exception 'Activado por defecto'; end if;
  if not public.panel_wa_emitir('+12025550174',repeat('71',32)) then raise exception 'No se pudo emitir acceso'; end if;
  if not public.panel_wa_canjear(repeat('71',32),repeat('72',32)) then raise exception 'No se pudo canjear acceso'; end if;
  if public.comercial_actor_panel(repeat('72',32)) is distinct from titular then
    raise exception 'Panel no resuelve al UUID canónico';
  end if;

  resumen := public.comercial_importar(titular,false);
  if resumen->'conteos' is distinct from '{"casos":1,"ofertas":1,"acuerdos":1,"liquidaciones":1,"diferencias":1,"pagos":0,"evidencias":2,"revisiones":1}'::jsonb
    or (resumen->>'migrado')::boolean or public.comercial_habilitado('panel',sujeto)
  then raise exception 'Preparación de importación inválida: %',resumen; end if;
  if resumen is distinct from public.comercial_importar(titular,false) then raise exception 'Preparación no idempotente'; end if;
  insert into public.bot_conversaciones(telefono,estado) values('+12025550174','{"estado":"esperando_trato","ofertas":[{"comprador":{"nombre":"Sin proyectar"}}]}');
  if public.comercial_importar(titular,true)->>'codigo' is distinct from 'conflict' then
    raise exception 'El corte ocultó una conversación comercial no proyectada';
  end if;
  update public.bot_conversaciones set estado='{}' where telefono='+12025550174';
  resumen := public.comercial_importar(titular,true);
  if not (resumen->>'migrado')::boolean or resumen is distinct from public.comercial_importar(titular,true)
    or not public.comercial_habilitado('panel',sujeto) or not public.comercial_habilitado('whatsapp',sujeto)
  then raise exception 'Corte de importación no idempotente'; end if;
  perform public.comercial_importar(ajeno,true);
  anterior := public.comercial_leer('panel',sujeto,id);
  if anterior is null or anterior#>>'{pagos,0,id}' is not null or (anterior#>>'{liquidaciones,0,totalLiquidado}')::integer<>9000
    or anterior#>>'{diferencias,0,recuperado}' is not null
    or public.comercial_leer('panel',ajeno::text,id) is not null or public.comercial_leer('simulador',sujeto,id) is not null
  then raise exception 'Conversión inválida o lectura cruzada'; end if;
  if jsonb_array_length(public.comercial_listar('panel',sujeto,'{}')->'casos')<>1
    or jsonb_array_length(public.comercial_listar('panel',ajeno::text,'{}')->'casos')<>0
  then raise exception 'Listado cruzado'; end if;
  begin
    update public.bot_conversaciones set estado='{"ensayo":true}' where telefono='+12025550174';
    raise exception 'La proyección V1 sigue habilitada';
  exception when sqlstate '55000' then null;
  end;
  begin
    update public.liquidaciones set confirmada=false where public.liquidaciones.id=liquidacion_id;
    raise exception 'La mutación V1 directa sigue habilitada';
  exception when sqlstate '55000' then null;
  end;

  if (public.comercial_preparar('panel',sujeto,id,1,cambio,digest,'Archivar')->>'ok')::boolean is distinct from true
    or public.comercial_leer_confirmacion('panel',ajeno::text,digest) is not null
    or public.comercial_leer_confirmacion('whatsapp',sujeto,digest) is not null
    or public.comercial_leer_confirmacion('simulador',sujeto,digest) is not null
  then raise exception 'Confirmación no aislada'; end if;
  perform public.comercial_preparar('panel',sujeto,id,1,cambio,digest_expirado,'Archivar');
  update public.comercial_confirmaciones set expira_en=clock_timestamp()-interval '2 days' where comercial_confirmaciones.digest=digest_expirado;
  siguiente := anterior||'{"revision":2,"estado":"archivado"}';
  resultado := public.comercial_guardar('panel',sujeto,1,siguiente,'expirado',
    jsonb_build_object('tipo','confirmar','huella',digest_expirado),cambio,digest_expirado);
  if resultado->>'codigo' is distinct from 'needs_confirmation'
    or public.comercial_leer_confirmacion('panel',sujeto,digest_expirado) is not null then raise exception 'Token vencido aceptado'; end if;
  if public.comercial_purgar_confirmaciones()<>1 or public.comercial_leer_confirmacion('panel',sujeto,digest) is null then
    raise exception 'Purga de confirmaciones modificó filas activas';
  end if;

  update public.comercial_sujetos set escritura_pausada=true where agricultor_id=titular;
  if public.comercial_leer('panel',sujeto,id) is null or
     public.comercial_guardar('panel',sujeto,1,siguiente,'pausado',jsonb_build_object('tipo','confirmar','huella',digest),cambio,digest)->>'codigo' is distinct from 'unavailable'
  then raise exception 'La pausa debe proteger escritura y mantener lectura'; end if;
  update public.comercial_sujetos set escritura_pausada=false where agricultor_id=titular;
  resultado := public.comercial_guardar('panel',sujeto,1,siguiente,'payload',jsonb_build_object('tipo','confirmar','huella',digest),
    '{"tipo":"recordatorio","activo":false,"fecha":"2026-12-06"}',digest);
  if resultado->>'codigo' is distinct from 'needs_confirmation' then raise exception 'El token no vincula el cambio: %',resultado; end if;
  resultado := public.comercial_guardar('whatsapp',sujeto,1,siguiente,'canal-distinto',jsonb_build_object('tipo','confirmar','huella',digest),cambio,digest);
  if resultado->>'codigo' is distinct from 'needs_confirmation' then raise exception 'El token no vincula el canal: %',resultado; end if;
  primero := public.comercial_guardar('panel',sujeto,1,siguiente,'archive',jsonb_build_object('tipo','confirmar','huella',digest),cambio,digest);
  if primero->>'ok' is distinct from 'true' or primero#>>'{caso,estado}' is distinct from 'archivado'
    or public.comercial_leer_confirmacion('panel',sujeto,digest) is not null then raise exception 'No se efectuó el archivo: %',primero; end if;
  resultado := public.comercial_guardar('whatsapp',sujeto,1,siguiente,'archive',jsonb_build_object('tipo','confirmar','huella',digest),cambio,digest);
  if resultado is distinct from primero then raise exception 'El reintento no devuelve el resultado guardado'; end if;
  resultado := public.comercial_guardar('panel',sujeto,1,siguiente,'archive','{"tipo":"confirmar","huella":"distinta"}',cambio,digest);
  if resultado->>'codigo' is distinct from 'conflict'
    or (select count(*) from public.comercial_versiones where public.comercial_versiones.caso_id=id and public.comercial_versiones.sujeto=titular::text)<>2
    or not exists(select 1 from public.comercial_versiones v where v.caso_id=id and v.sujeto=titular::text and v.cambio=prueba.cambio)
  then raise exception 'Idempotencia CAS o historial inconsistentes: %',resultado; end if;

  nuevo := '{"id":"nuevo","revision":1,"estado":"borrador","ofertas":[],"acuerdos":[],"entregas":[],"liquidaciones":[],"pagos":[],"diferencias":[],"evidencias":[]}';
  resultado := public.comercial_guardar('panel',sujeto,0,nuevo,'nuevo','{"tipo":"crear"}',null,null);
  if resultado->>'ok' is distinct from 'true' then raise exception 'Alta real inválida: %',resultado; end if;
  resultado := public.comercial_guardar('simulador',sujeto,0,nuevo,'nuevo','{"tipo":"crear"}',null,null);
  if resultado->>'ok' is distinct from 'true' then raise exception 'Alta simulador inválida: %',resultado; end if;
  perform public.comercial_preparar('panel',sujeto,'nuevo',1,cambio,digest_revocado,'Archivar');
  update public.agricultores set consentimiento_at=null where public.agricultores.id=titular;
  if public.comercial_actor_panel(repeat('72',32)) is not null or public.comercial_leer('panel',sujeto,'nuevo') is not null
    or public.comercial_leer_confirmacion('panel',sujeto,digest_revocado) is not null
    or public.comercial_leer('simulador',sujeto,'nuevo') is null then raise exception 'Consentimiento o namespace cruzado'; end if;
  update public.agricultores set consentimiento_at=clock_timestamp() where public.agricultores.id=titular;
  if public.comercial_leer_confirmacion('panel',sujeto,digest_revocado) is not null then raise exception 'Consentimiento nuevo revivió token anterior'; end if;
end $prueba$;
rollback;
