-- PostgreSQL local con 0001–0019 y storage.objects.metadata jsonb.
begin;
do $prueba$
declare
  titular uuid := gen_random_uuid();
  ajeno uuid := gen_random_uuid();
  caso_legacy uuid := gen_random_uuid();
  mensaje_legacy uuid := gen_random_uuid();
  sujeto text := titular::text;
  archivado text := 'original-v2-prueba';
  alterno text := 'otro-caso-prueba';
  contenido text := 'Original comercial sintético';
  huella text := encode(sha256(convert_to(contenido,'UTF8')),'hex');
  longitud integer := octet_length(convert_to(contenido,'UTF8'));
  ruta text;
  evidencia jsonb;
  actual jsonb;
  previo jsonb;
  cambio jsonb;
  comando jsonb;
  efecto jsonb;
  nuevo jsonb := '{"revision":1,"estado":"borrador","ofertas":[],"acuerdos":[],"entregas":[],"liquidaciones":[],"pagos":[],"diferencias":[],"evidencias":[]}';
  dig_1 text := repeat('a',64);
  dig_2 text := repeat('b',64);
  dig_3 text := repeat('c',64);
  dig_4 text := repeat('d',64);
begin
  if has_table_privilege('anon','public.comercial_originales','SELECT')
    or has_table_privilege('service_role','public.comercial_originales','INSERT')
    or has_function_privilege('authenticated','public.comercial_original_leer(text,text,text,text)','EXECUTE') then
    raise exception 'Los originales permiten acceso directo';
  end if;
  insert into public.agricultores(id,telefono,consentimiento_at)
    values(titular,'+12025550176',now()),(ajeno,'+12025550177',now());
  insert into public.casos(id,agricultor_id) values(caso_legacy,titular);
  insert into public.mensajes(id,agricultor_id,caso_id,direccion,tipo,contenido)
    values(mensaje_legacy,titular,caso_legacy,'entrante','text',contenido);
  perform public.comercial_importar(titular,true);
  perform public.comercial_importar(ajeno,true);

  efecto := public.comercial_guardar('panel',sujeto,0,nuevo||jsonb_build_object('id',archivado),'crear-original','{"tipo":"crear"}',null,null);
  previo := efecto->'caso';
  if previo is null then raise exception 'No se pudo crear caso titular: %',efecto; end if;
  efecto := public.comercial_guardar('panel',sujeto,0,nuevo||jsonb_build_object('id',alterno),'crear-alterno','{"tipo":"crear"}',null,null);
  actual := efecto->'caso';
  if actual is null then raise exception 'No se pudo crear caso alterno: %',efecto; end if;
  perform public.comercial_guardar('simulador',sujeto,0,nuevo||jsonb_build_object('id',archivado),'crear-original','{"tipo":"crear"}',null,null);
  perform public.comercial_guardar('panel',ajeno::text,0,nuevo||jsonb_build_object('id',archivado),'crear-original','{"tipo":"crear"}',null,null);

  ruta := public.comercial_original_destino('panel',sujeto,archivado,huella,'text/plain',longitud);
  if ruta is null or ruta=public.comercial_original_destino('simulador',sujeto,archivado,huella,'text/plain',longitud)
    or ruta=public.comercial_original_destino('panel',ajeno::text,archivado,huella,'text/plain',longitud)
    or ruta=public.comercial_original_destino('panel',sujeto,alterno,huella,'text/plain',longitud)
    or public.comercial_original_destino('panel',sujeto,'caso-no-existe',huella,'text/plain',longitud) is not null
    or public.comercial_original_destino('panel',sujeto,archivado,huella,'text/html',longitud) is not null
  then raise exception 'El destino no aísla namespace, caso y tipo'; end if;
  update storage.buckets set public=true where id='medios';
  if public.comercial_original_destino('panel',sujeto,archivado,huella,'text/plain',longitud) is not null then
    raise exception 'Se autorizó subir a un bucket público';
  end if;
  update storage.buckets set public=false where id='medios';
  insert into storage.objects(bucket_id,name,metadata) values('medios',ruta,jsonb_build_object('mimetype','text/plain','size',longitud));
  if public.comercial_original_registrar('panel',sujeto,archivado,huella,'text/plain',longitud+1) is not null
    or public.comercial_original_registrar('panel',sujeto,alterno,huella,'text/plain',longitud) is not null
  then raise exception 'Registro de un objeto ajeno o con metadata falsa'; end if;
  evidencia := public.comercial_original_registrar('panel',sujeto,archivado,huella,'text/plain',longitud);
  if evidencia is null or evidencia is distinct from public.comercial_original_registrar('whatsapp',sujeto,archivado,huella,'text/plain',longitud)
    or evidencia ? 'ruta' or evidencia->>'mensajeId' is distinct from evidencia->>'id'
    or public.comercial_original_leer('panel',sujeto,archivado,evidencia->>'id') is not null
  then raise exception 'Registro no idempotente, público o visible antes de adjuntarse'; end if;

  cambio := jsonb_build_object('tipo','adjuntar_evidencia','evidencia',evidencia);
  perform public.comercial_preparar('panel',sujeto,alterno,1,cambio,dig_1,'Adjuntar a otro caso');
  efecto := public.comercial_guardar('panel',sujeto,1,actual||jsonb_build_object('revision',2,'evidencias',jsonb_build_array(evidencia)),
    'evidencia-cruzada',jsonb_build_object('tipo','confirmar','huella',dig_1),cambio,dig_1);
  if efecto->>'codigo' is distinct from 'invalid' then raise exception 'Adjuntar entre casos propios fue aceptado: %',efecto; end if;

  actual := public.comercial_leer('panel',sujeto,caso_legacy::text);
  if public.comercial_original_leer('panel',sujeto,caso_legacy::text,mensaje_legacy::text)->>'texto' is distinct from contenido then
    raise exception 'Falló la lectura del texto legacy verificado';
  end if;
  cambio := jsonb_build_object('tipo','adjuntar_evidencia','evidencia',actual#>'{evidencias,0}');
  perform public.comercial_preparar('panel',sujeto,alterno,1,cambio,dig_2,'Adjuntar evidencia legacy ajena');
  efecto := public.comercial_guardar('panel',sujeto,1,public.comercial_leer('panel',sujeto,alterno)
    ||jsonb_build_object('revision',2,'evidencias',actual->'evidencias'),
    'legacy-cruzada',jsonb_build_object('tipo','confirmar','huella',dig_2),cambio,dig_2);
  if efecto->>'codigo' is distinct from 'invalid' then raise exception 'Evidencia legacy cruzada aceptada: %',efecto; end if;

  cambio := jsonb_build_object('tipo','adjuntar_evidencia','evidencia',evidencia);
  perform public.comercial_preparar('panel',sujeto,archivado,1,cambio,dig_3,'Adjuntar original');
  efecto := public.comercial_guardar('panel',sujeto,1,previo||jsonb_build_object('revision',2,'evidencias',jsonb_build_array(evidencia)),
    'adjuntar-evidencia',jsonb_build_object('tipo','confirmar','huella',dig_3),cambio,dig_3);
  if efecto->>'ok' is distinct from 'true' then raise exception 'Original válido rechazado: %',efecto; end if;
  previo := efecto->'caso';
  if public.comercial_original_leer('panel',sujeto,archivado,evidencia->>'id')->>'ruta' is distinct from ruta
    or public.comercial_original_leer('panel',ajeno::text,archivado,evidencia->>'id') is not null
    or public.comercial_original_leer('simulador',sujeto,archivado,evidencia->>'id') is not null
    or public.comercial_original_leer('panel',sujeto,alterno,evidencia->>'id') is not null
  then raise exception 'La lectura permite otra identidad o perdió el original'; end if;

  cambio := jsonb_build_object('tipo','guardar_pago','pago',jsonb_build_object(
    'id','pago-1','monto',1000,'fecha','2026-12-06','estado','documentado','evidenciaIds',jsonb_build_array(evidencia->>'id')));
  perform public.comercial_preparar('panel',sujeto,archivado,2,cambio,dig_4,'Registrar pago acreditado');
  comando := previo||jsonb_build_object('revision',3,'pagos',jsonb_build_array(cambio->'pago'));
  delete from storage.objects where bucket_id='medios' and name=ruta;
  if public.comercial_original_leer('panel',sujeto,archivado,evidencia->>'id') is not null then raise exception 'El objeto ausente sigue disponible'; end if;
  efecto := public.comercial_guardar('panel',sujeto,2,comando,'pago-original',
    jsonb_build_object('tipo','confirmar','huella',dig_4),cambio,dig_4);
  if efecto->>'codigo' is distinct from 'invalid' then raise exception 'Pago sin original aceptado: %',efecto; end if;

  insert into storage.objects(bucket_id,name,metadata) values('medios',ruta,jsonb_build_object('mimetype','text/plain','size',longitud));
  efecto := public.comercial_guardar('panel',sujeto,2,comando,'pago-original',
    jsonb_build_object('tipo','confirmar','huella',dig_4),cambio,dig_4);
  if efecto->>'ok' is distinct from 'true' then raise exception 'No se acreditó con original disponible: %',efecto; end if;

  update public.comercial_sujetos set escritura_pausada=true where agricultor_id=titular;
  if public.comercial_original_leer('panel',sujeto,archivado,evidencia->>'id') is null
    or public.comercial_original_destino('panel',sujeto,archivado,huella,'text/plain',longitud) is not null then
    raise exception 'La pausa de escritura no respeta los originales';
  end if;
  update public.agricultores set consentimiento_at=null where id=titular;
  if public.comercial_original_leer('panel',sujeto,archivado,evidencia->>'id') is not null
    or public.comercial_original_registrar('panel',sujeto,archivado,huella,'text/plain',longitud) is not null
  then raise exception 'Original accesible después del retiro de consentimiento'; end if;
end $prueba$;
rollback;
