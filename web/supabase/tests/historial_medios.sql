begin;
do $prueba$
declare
  titular uuid;
  ajeno uuid;
  usuario uuid;
  otro_usuario uuid;
  mensaje uuid;
  heredado uuid;
  caso_ajeno uuid;
  ruta text;
  eventos jsonb;
begin
  insert into public.agricultores(telefono, consentimiento_at) values ('56974030123', now()) returning id into titular;
  insert into public.agricultores(telefono, consentimiento_at) values ('56974030124', now()) returning id into ajeno;
  if not public.panel_wa_emitir('56974030123', repeat('41',32))
    or not public.panel_wa_emitir('56974030124', repeat('42',32))
    or not public.panel_wa_canjear(repeat('41',32), repeat('43',32))
    or not public.panel_wa_canjear(repeat('42',32), repeat('44',32)) then
    raise exception 'No se pudieron abrir las dos sesiones de WhatsApp';
  end if;
  usuario := public.panel_wa_resolver(repeat('43',32));
  otro_usuario := public.panel_wa_resolver(repeat('44',32));
  ruta := 'historial/' || titular || '/' || repeat('a', 64) || '.ogg';
  insert into public.mensajes(agricultor_id,direccion,tipo,media_path,contenido,detalle)
  values (titular,'entrante','audio',ruta,'Transcripción ficticia','{"url":"https://proveedor.invalid/privado"}')
  returning id into mensaje;
  insert into public.mensajes(agricultor_id,direccion,tipo,media_path,detalle)
  values (titular,'entrante','image','https://proveedor.invalid/privado','{"url":"https://proveedor.invalid/privado"}')
  returning id into heredado;

  if public.panel_personal_medio(usuario, mensaje) is distinct from ruta
    or public.panel_personal_medio(otro_usuario, mensaje) is not null
    or public.panel_personal_medio(usuario, heredado) is not null then
    raise exception 'La descarga debe autorizar al titular y ocultar objetos ajenos o heredados sin copia privada';
  end if;
  select public.panel_personal_consultar(usuario,'agricultor',titular,100,0,null,null)->'eventos' into eventos;
  if eventos::text like '%proveedor.invalid%' or eventos::text like '%historial/%'
    or not exists (select from jsonb_array_elements(eventos) e
      where e->>'id' = mensaje::text and e#>>'{datos,adjunto}' = 'true')
    or not exists (select from jsonb_array_elements(eventos) e
      where e->>'id' = heredado::text and e#>>'{datos,adjunto}' = 'false') then
    raise exception 'El historial sólo puede identificar adjuntos privados sin revelar sus rutas ni URLs del proveedor';
  end if;
  insert into public.casos(agricultor_id) values (ajeno) returning id into caso_ajeno;
  update public.mensajes set caso_id = caso_ajeno where id = mensaje;
  if public.panel_personal_medio(usuario, mensaje) is not null then
    raise exception 'No se puede leer un mensaje cuyo caso pertenezca a un tercero';
  end if;
  update public.mensajes set caso_id = null where id = mensaje;
  update public.agricultores set consentimiento_at = null where id = titular;
  if public.panel_personal_medio(usuario, mensaje) is not null then
    raise exception 'El retiro del consentimiento debe impedir la descarga';
  end if;
end;
$prueba$;
rollback;
