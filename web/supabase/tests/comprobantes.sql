-- Aplicar las migraciones y ejecutar en PostgreSQL con los roles de Supabase.
begin;

do $$
declare
  telefono_a constant text := '+56900000001';
  telefono_b constant text := '+56900000002';
  clave constant text := 'trato-de-prueba';
  vigente constant text := repeat('81', 32);
  vencido constant text := repeat('82', 32);
  revocado constant text := repeat('83', 32);
  desconocido constant text := repeat('84', 32);
  otro_caso constant text := repeat('85', 32);
  id_agricultor_b uuid;
  id_caso uuid;
  emision jsonb;
  expediente jsonb;
  rol text;
begin
  foreach rol in array array['anon', 'authenticated'] loop
    if has_function_privilege(rol, 'public.comprobante_emitir(text,text,text)', 'execute')
      or has_function_privilege(rol, 'public.comprobante_leer(text)', 'execute')
      or has_function_privilege(rol, 'public.comprobante_revocar(text)', 'execute')
      or has_table_privilege(rol, 'public.comprobantes', 'select, insert, update, delete') then
      raise exception 'Un rol público tiene permisos sobre el comprobante';
    end if;
  end loop;

  if not has_function_privilege('service_role', 'public.comprobante_emitir(text,text,text)', 'execute')
    or not has_function_privilege('service_role', 'public.comprobante_leer(text)', 'execute')
    or not has_function_privilege('service_role', 'public.comprobante_revocar(text)', 'execute')
    or has_table_privilege('service_role', 'public.comprobantes', 'select, insert, update, delete') then
    raise exception 'El servidor debe tener solo acceso vía funciones';
  end if;

  insert into public.bot_conversaciones (telefono, estado)
  values (
    telefono_a,
    jsonb_build_object('consentimiento', true, 'acuerdo', jsonb_build_object(
      'casoId', clave, 'fecha', '2026-12-01', 'volumenKg', 9000, 'version', 1,
      'oferta', jsonb_build_object(
        'producto', 'cebolla', 'modalidad', 'por_kilo', 'precioUnitario', 340,
        'comprador', jsonb_build_object('nombre', 'Comprador ficticio')
      )
    ))
  );
  insert into public.agricultores (telefono, consentimiento_at)
  values (telefono_b, statement_timestamp()) returning id into id_agricultor_b;

  insert into public.bot_conversaciones (telefono, estado)
  select 'demo-acordao-prueba', estado from public.bot_conversaciones where telefono = telefono_a;
  if public.expediente_resolver('demo-acordao-prueba', clave) is null
    or public.comprobante_emitir('demo-acordao-prueba', clave, desconocido) is not null then
    raise exception 'Las sesiones de demostración no pueden emitir comprobantes';
  end if;

  id_caso := public.expediente_resolver(telefono_a, clave);
  if id_caso is null then
    raise exception 'El caso ficticio debe proyectarse desde el estado del bot';
  end if;

  if public.comprobante_emitir(telefono_b, clave, otro_caso) is not null
    or public.comprobante_leer(otro_caso) is not null then
    raise exception 'Un teléfono ajeno no puede emitir para este caso';
  end if;

  emision := public.comprobante_emitir(telefono_a, clave, vigente);
  if (emision->>'caso_id')::uuid is distinct from id_caso
    or (emision->>'expira_en')::timestamptz is distinct from statement_timestamp() + interval '168 hours' then
    raise exception 'La emisión debe corresponder al caso correcto y durar siete días';
  end if;

  expediente := public.comprobante_leer(vigente);
  if expediente is null
    or expediente is distinct from public.expediente_leer(id_caso)
    or expediente #>> '{acuerdo,oferta,comprador,nombre}' is distinct from 'Comprador ficticio' then
    raise exception 'El comprobante debe devolver las secciones del expediente autorizado';
  end if;

  perform public.comprobante_emitir(telefono_a, clave, vencido);
  update public.comprobantes set expira_en = statement_timestamp() where digest = decode(vencido, 'hex');
  perform public.comprobante_emitir(telefono_a, clave, revocado);
  perform public.comprobante_revocar(revocado);
  perform public.comprobante_revocar(revocado);

  if public.comprobante_leer(vencido) is not null
    or public.comprobante_leer(revocado) is not null
    or public.comprobante_leer(desconocido) is not null
    or public.comprobante_leer(vigente) is null then
    raise exception 'Solo deben leerse comprobantes vigentes y sin revocar';
  end if;

  update public.agricultores set consentimiento_at = null where telefono = telefono_a;
  if public.comprobante_leer(vigente) is not null
    or public.comprobante_emitir(telefono_a, clave, desconocido) is not null then
    raise exception 'Sin consentimiento no se puede emitir ni leer';
  end if;

  update public.agricultores set consentimiento_at = statement_timestamp() + interval '1 second'
    where telefono = telefono_a;
  if public.comprobante_leer(vigente) is not null then
    raise exception 'Un consentimiento nuevo no reactiva comprobantes anteriores';
  end if;
  update public.agricultores set telefono = ltrim(telefono_a, '+') where telefono = telefono_a;
  if public.comprobante_emitir(ltrim(telefono_a, '+'), clave, desconocido) is null then
    raise exception 'Un número internacional sin + puede emitir para su propio caso';
  end if;

  update public.casos set agricultor_id = id_agricultor_b where id = id_caso;
  if public.comprobante_leer(desconocido) is not null then
    raise exception 'Un comprobante emitido para otro dueño no se puede leer';
  end if;
end;
$$;

rollback;
