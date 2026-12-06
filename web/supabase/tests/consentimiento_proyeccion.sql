-- Ejecutar con rol administrador en una base de pruebas que aplique 0018.
begin;

create function pg_temp.guardar_legacy(numero text, datos jsonb)
returns void language plpgsql as $$
declare sello uuid := (public.privacidad_v1_leer(numero)->>'generacion')::uuid;
begin
  if public.privacidad_v1_guardar(numero,sello,datos || jsonb_build_object('telefono',numero)) is distinct from 'ok' then
    raise exception 'No se pudo guardar la conversación legada autorizada';
  end if;
end $$;

-- Simula un estado guardado antes de que 0005 proyectara agricultores.
alter table bot_conversaciones disable trigger bot_estado_panel;
insert into bot_conversaciones(telefono,estado) values('+12025550173',
  '{"estado":"acordado","consentimiento":true,"historial":[],"acuerdo":{"casoId":"trato-anterior-a-proyeccion","version":1,"volumenKg":10,"oferta":{"producto":"cebolla"}}}');
alter table bot_conversaciones enable trigger bot_estado_panel;
set local role service_role;

do $$
declare
  tel constant text := '+12025550171';
  otro_tel constant text := '+12025550172';
  usuario uuid;
  clave constant text := 'proyeccion-clave-original';
  huella constant text := repeat('a1',32);
  huella_reconsentida constant text := repeat('a2',32);
  huella_otro constant text := repeat('a3',32);
  huella_nueva constant text := repeat('a4',32);
  inicio constant jsonb := '{"estado":"inicio","consentimiento":true,"historial":[]}'::jsonb;
  preguntar constant jsonb := '{"estado":"consentir","consentimiento":false,"historial":[]}'::jsonb;
  lectura constant jsonb := '{"kgRecibidos":100,"kgRechazados":0,"totalPagado":90,"lineas":[]}'::jsonb;
  revision constant jsonb := '{"netoEsperado":100,"netoPagado":90,"observaciones":[{"tipo":"cargo_no_acordado","concepto":"embalaje","diferencia":10}]}'::jsonb;
  acuerdo jsonb;
  negociado jsonb;
  persona uuid;
  otra_persona uuid;
  caso uuid;
  otro_caso uuid;
  caso_nuevo uuid;
  pago_pendiente uuid;
  pago_anterior uuid;
  fecha_previa timestamptz;
  fecha_nueva timestamptz;
  detalle jsonb;
begin
  update bot_conversaciones set estado = estado where telefono = '+12025550173';
  if expediente_resolver('+12025550173','trato-anterior-a-proyeccion') is null then
    raise exception 'Falta proyectar una conversación histórica sin fila de agricultor';
  end if;

  acuerdo := jsonb_build_object('casoId',clave,'version',1,'volumenKg',100,
    'fecha',now()-interval '7 days',
    'oferta','{"comprador":{"nombre":"Comprador proyección"},"producto":"cebolla","plazoPagoDias":1}'::jsonb);
  negociado := inicio || jsonb_build_object('estado','acordado','acuerdo',acuerdo);

  insert into bot_conversaciones(telefono,estado) values(tel,preguntar);
  if exists(select 1 from agricultores where telefono = tel) then
    raise exception 'El bot proyectó datos antes de obtener consentimiento';
  end if;
  insert into bot_conversaciones(telefono,estado) values(tel,inicio)
    on conflict (telefono) do update set estado = excluded.estado;
  update bot_conversaciones set estado = jsonb_set(negociado,'{historial}','null') where telefono = tel;
  insert into bot_conversaciones(telefono,estado) values(otro_tel,negociado);

  select id, consentimiento_at into strict persona, fecha_previa from agricultores where telefono = tel;
  select id into strict otra_persona from agricultores where telefono = otro_tel;
  caso := expediente_resolver(tel,clave);
  otro_caso := expediente_resolver(otro_tel,clave);
  if fecha_previa is null or caso is null or otro_caso is null or caso = otro_caso then
    raise exception 'Faltan tratos iniciales independientes';
  end if;
  if comprobante_emitir(tel,clave,huella) is null or comprobante_emitir(otro_tel,clave,huella_otro) is null then
    raise exception 'Faltan comprobantes iniciales independientes';
  end if;
  if not panel_wa_emitir(tel, repeat('b1',32)) or not panel_wa_canjear(repeat('b1',32), repeat('b2',32)) then
    raise exception 'Falta sesión inicial de WhatsApp';
  end if;
  usuario := panel_wa_resolver(repeat('b2',32));
  update agricultores set recordatorios_autorizados_at = now() where id = persona;

  update agricultores set consentimiento_at = null where id = persona;
  if public.privacidad_v1_guardar(tel,null,negociado || jsonb_build_object('telefono',tel)) is distinct from 'bloqueada'
    or public.privacidad_v1_guardar(tel,null,jsonb_set(negociado,'{acuerdo,version}','2') ||
      jsonb_build_object('telefono',tel)) is distinct from 'bloqueada'
    or public.privacidad_v1_guardar(tel,null,jsonb_set(negociado,'{acuerdo,casoId}','"clave-durante-retiro"') ||
      jsonb_build_object('telefono',tel)) is distinct from 'bloqueada' then
    raise exception 'La escritura legada siguió habilitada después del retiro';
  end if;
  if (select consentimiento_at from agricultores where id = persona) is not null
    or exists(select 1 from casos c where c.agricultor_id = persona and c.clave_trato = 'clave-durante-retiro')
    or (select count(*) from acuerdos where caso_id = caso) is distinct from 1::bigint
    or expediente_resolver(tel,clave) is not null
    or comprobante_leer(huella) is not null
    or panel_personal_consultar(usuario,'agricultor',persona,100,0,null,null) is not null
    or exists(select from reservar_recordatorio()) then
    raise exception 'Una actualización rutinaria saltó el retiro de consentimiento';
  end if;
  if comprobante_leer(huella_otro) is null or expediente_resolver(otro_tel,clave) is distinct from otro_caso then
    raise exception 'Se afectó a otro agricultor durante el retiro';
  end if;

  if public.privacidad_v1_guardar(tel,null,inicio || jsonb_build_object('telefono',tel)) is distinct from 'bloqueada' then
    raise exception 'Una actualización de conversación equivale a aceptar el aviso de consentimiento';
  end if;
  -- Representa un consentimiento nuevo y verificado fuera de la memoria V1.
  update agricultores set consentimiento_at = clock_timestamp() where id = persona;
  select consentimiento_at into fecha_nueva from agricultores where id = persona;
  if fecha_nueva is null or fecha_nueva = fecha_previa or comprobante_leer(huella) is not null
    or expediente_resolver(tel,clave) is distinct from caso then
    raise exception 'El consentimiento nuevo debe reabrir el historial con credenciales nuevas';
  end if;
  -- Aun al restaurar manualmente la marca anterior, el digest original queda revocado.
  update agricultores set consentimiento_at = fecha_previa where id = persona;
  if comprobante_leer(huella) is not null then raise exception 'Se reactivó un comprobante revocado'; end if;
  update agricultores set consentimiento_at = fecha_nueva where id = persona;
  if comprobante_emitir(tel,clave,huella_reconsentida) is null
    or panel_wa_resolver(repeat('b2',32)) is not null
    or not panel_wa_emitir(tel, repeat('b3',32))
    or not panel_wa_canjear(repeat('b3',32), repeat('b4',32)) then
    raise exception 'El consentimiento nuevo requiere nuevas credenciales';
  end if;
  usuario := panel_wa_resolver(repeat('b4',32));

  perform pg_temp.guardar_legacy(tel,negociado || jsonb_build_object('estado','confirmando_borrado'));
  perform pg_temp.guardar_legacy(tel,negociado);
  if expediente_resolver(tel,clave) is distinct from caso then raise exception 'El No borró el trato'; end if;
  perform pg_temp.guardar_legacy(tel,negociado || jsonb_build_object('estado','confirmando_borrado'));
  perform pg_temp.guardar_legacy(tel,preguntar);
  if expediente_resolver(tel,clave) is distinct from caso then raise exception 'Un reinicio borró el trato'; end if;
  perform pg_temp.guardar_legacy(tel,negociado);

  perform pg_temp.guardar_legacy(tel,negociado || jsonb_build_object(
    'estado','confirmando_liquidacion','lecturaPendiente',lectura));
  perform pg_temp.guardar_legacy(tel,negociado || jsonb_build_object(
    'estado','confirmando_cargo','lecturaPendiente',lectura));
  select id into strict pago_pendiente from liquidaciones where caso_id = caso and confirmada;
  detalle := expediente_leer(caso);
  if detalle#>>'{liquidacion,totalPagado}' is distinct from '90'
    or detalle->'conciliacion' is distinct from 'null'::jsonb
    or detalle->'reclamo' is distinct from 'null'::jsonb
    or (select estado from casos where id = caso) is distinct from 'liquidado'
    or exists(select from reservar_recordatorio()) then
    raise exception 'El pago debe figurar como confirmado, sin conciliación ni recordatorio';
  end if;

  insert into liquidaciones(caso_id,datos,confirmada,created_at)
    values(caso,'{"totalPagado":80,"lineas":[]}',true,now()-interval '1 day') returning id into pago_anterior;
  perform pg_temp.guardar_legacy(tel,public.privacidad_v1_leer(tel)->'estado');
  perform pg_temp.guardar_legacy(tel,negociado || jsonb_build_object(
    'estado','confirmando_liquidacion','lecturaPendiente',lectura));
  perform pg_temp.guardar_legacy(tel,negociado || jsonb_build_object(
    'estado','confirmando_cargo','lecturaPendiente',lectura));
  if (select count(*) from liquidaciones where caso_id = caso) is distinct from 2::bigint then
    raise exception 'El guardado repetido duplicó la liquidación pendiente';
  end if;
  perform pg_temp.guardar_legacy(tel,negociado || jsonb_build_object(
    'estado','ofreciendo_reclamo','ultimaConciliacion',revision,'historial','[{}]'::jsonb,
    'reclamoPendiente','{"concepto":"embalaje","monto":10}'::jsonb));
  if not exists(select 1 from observaciones where liquidacion_id = pago_pendiente)
    or exists(select 1 from observaciones where liquidacion_id = pago_anterior)
    or (select count(*) from liquidaciones where caso_id = caso) is distinct from 2::bigint
    or panel_personal_consultar(usuario,'metricas',null,100,0,null,null)->>'cobros_detectados' is distinct from '1' then
    raise exception 'La revisión cerrada no publicó liquidación y hallazgo';
  end if;
  insert into mensajes(agricultor_id,caso_id,direccion,tipo,contenido) values
    (persona,caso,'saliente','texto','mensaje del caso borrado'),
    (persona,null,'entrante','texto','mensaje de conversación general'),
    (otra_persona,otro_caso,'saliente','texto','mensaje de otro agricultor');

  perform pg_temp.guardar_legacy(tel,jsonb_set(public.privacidad_v1_leer(tel)->'estado','{estado}','"confirmando_borrado"'));
  perform pg_temp.guardar_legacy(tel,inicio);
  if expediente_leer(caso) is not null or expediente_resolver(tel,clave) is not null
    or comprobante_leer(huella_reconsentida) is not null
    or comprobante_emitir(tel,clave,repeat('a5',32)) is not null
    or panel_personal_consultar(usuario,'expediente',caso,100,0,null,null) is not null
    or panel_personal_consultar(usuario,'cargos',null,100,0,null,null) is distinct from '[]'::jsonb
    or panel_personal_consultar(usuario,'metricas',null,100,0,null,null) is distinct from
      '{"tratos_registrados":0,"cobros_detectados":0,"total_recuperado":0}'::jsonb
    or exists(select from reservar_recordatorio()) then
    raise exception 'El trato borrado sigue visible o elegible para recordatorios';
  end if;

  detalle := panel_personal_consultar(usuario,'agricultor',persona,100,0,null,null);
  if jsonb_array_length(detalle->'eventos') is distinct from 1
    or detalle#>>'{eventos,0,datos,contenido}' is distinct from 'mensaje de conversación general'
    or expediente_resolver(otro_tel,clave) is distinct from otro_caso
    or comprobante_leer(huella_otro) is null then
    raise exception 'El borrado debe limitarse al caso confirmado';
  end if;

  perform pg_temp.guardar_legacy(tel,negociado);
  perform pg_temp.guardar_legacy(tel,negociado);
  if exists(select 1 from bot_conversaciones where telefono = tel and estado ? 'acuerdo')
    or expediente_resolver(tel,clave) is not null then
    raise exception 'Un reintento reactivó el estado borrado';
  end if;

  perform pg_temp.guardar_legacy(tel,jsonb_set(negociado,'{acuerdo,casoId}','"proyeccion-nuevo-trato"'));
  caso_nuevo := expediente_resolver(tel,'proyeccion-nuevo-trato');
  if caso_nuevo is null or caso_nuevo = caso
    or comprobante_emitir(tel,'proyeccion-nuevo-trato',huella_nueva) is null then
    raise exception 'El nuevo trato no tiene credencial';
  end if;
  if comprobante_leer(huella_nueva) is null or comprobante_leer(huella_reconsentida) is not null then
    raise exception 'Un trato nuevo debe abrir sin recuperar el enlace del borrado';
  end if;
end $$;

rollback;
