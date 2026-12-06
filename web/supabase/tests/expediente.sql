-- Ejecutar después de las migraciones en una base de pruebas.
begin;

do $$
declare
  telefono text := 'prueba-expediente-' || gen_random_uuid();
  clave text := 'trato-' || gen_random_uuid();
  estado jsonb := '{
    "consentimiento": true,
    "historial": [],
    "acuerdo": {
      "id": "privado", "transcripcion": "privada", "volumenKg": 100, "version": 1,
      "fecha": "2026-12-04T12:00:00Z",
      "oferta": {
        "id": "privado", "comprador": {"nombre": "Valle Sur", "rut": "privado", "telefono": "privado"},
        "producto": "cebolla", "modalidad": "por_kilo", "precioUnitario": 340, "retiraEnPredio": false,
        "fleteCargoAgricultor": 0, "pagaSoloAceptado": true, "plazoPagoDias": 7,
        "cargosDeclarados": [{"concepto": "flete", "montoFijo": 0, "telefono": "privado"}],
        "kgPorCaja": {"identificadorInterno": "privado"}, "desconocido": "privado"
      }
    }
  }';
  lectura jsonb := '{
    "id": "privado", "casoId": "privado", "compradorRut": "privado", "fecha": "2026-12-05",
    "kgRecibidos": 100, "kgRechazados": 0, "totalPagado": 33000,
    "lineas": [
      {"concepto": "venta", "cantidad": 100, "unidad": "kg", "precioUnitario": 340, "monto": 34000, "id": "privado"},
      {"concepto": "embalaje", "monto": -1000, "desconocido": "privado"}
    ]
  }';
  revision jsonb := '{
    "netoEsperado": 34000, "netoPagado": 33000, "impactoEnDecision": "La otra oferta era mejor",
    "telefono": "privado",
    "observaciones": [
      {"tipo": "coincide", "concepto": "kilos", "esperado": 100, "encontrado": 100, "mensaje": "Coincide", "id": "privado"},
      {"tipo": "cargo_no_acordado", "concepto": "embalaje", "diferencia": 1000, "lineaFuente": 1, "mensaje": "Revisar", "rut": "privado"}
    ]
  }';
  agricultor uuid;
  caso uuid;
  antigua uuid;
  actual uuid;
  expediente jsonb;
begin
  if has_function_privilege('anon', 'public.expediente_leer(uuid)', 'EXECUTE')
      or has_function_privilege('authenticated', 'public.expediente_leer(uuid)', 'EXECUTE')
      or has_function_privilege('anon', 'public.expediente_resolver(text,text)', 'EXECUTE')
      or has_function_privilege('authenticated', 'public.expediente_resolver(text,text)', 'EXECUTE') then
    raise exception 'Las funciones del expediente deben ser privadas';
  end if;
  if expediente_leer(gen_random_uuid()) is not null then
    raise exception 'Un caso inexistente no debe producir un expediente';
  end if;

  estado := jsonb_set(estado, '{acuerdo,casoId}', to_jsonb(clave));
  insert into bot_conversaciones(telefono, estado) values(telefono, estado);
  caso := expediente_resolver(telefono, clave);
  if caso is null or expediente_resolver(telefono || '-otro', clave) is not null
      or expediente_resolver(telefono, clave || '-otro') is not null then
    raise exception 'El caso debe resolverse solo para el agricultor y la clave correctos';
  end if;
  select c.agricultor_id into strict agricultor from casos c where c.id = caso;
  expediente := expediente_leer(caso);
  if expediente is null or expediente->'liquidacion' is distinct from 'null'::jsonb
      or expediente->'conciliacion' is distinct from 'null'::jsonb or expediente->'reclamo' is distinct from 'null'::jsonb then
    raise exception 'Un acuerdo sin liquidación confirmada solo muestra el acuerdo';
  end if;

  -- La versión mayor prevalece incluso si una versión anterior tiene fecha de inserción posterior.
  perform canal_guardar_acuerdo(caso, jsonb_set(jsonb_set(estado->'acuerdo', '{version}', '2'), '{volumenKg}', '110'));
  update acuerdos set created_at = now() + interval '1 day' where caso_id = caso and version = 1;
  insert into liquidaciones(caso_id, datos, confirmada, created_at)
  values(caso, lectura, true, now() - interval '1 day') returning id into antigua;
  insert into liquidaciones(caso_id, datos, confirmada, created_at)
  values(caso, lectura, true, now()) returning id into actual;
  insert into liquidaciones(caso_id, datos, confirmada, created_at)
  values(caso, lectura || '{"totalPagado": 1}', false, now() + interval '1 day');
  insert into observaciones(caso_id, liquidacion_id, version, conciliacion, created_at)
  values
    (caso, antigua, 4, '{"netoEsperado": 1}', now()),
    (caso, actual, 1, '{"netoEsperado": 1}', now() + interval '1 day'),
    (caso, actual, 2, revision, now());
  insert into reclamos(liquidacion_id, concepto, monto, texto, recuperado)
  values(antigua, 'flete', 1, null, 0), (actual, 'embalaje', 1000, 'Solicito revisar', 200);

  set local role service_role;
  expediente := expediente_leer(expediente_resolver(telefono, clave));
  reset role;
  if expediente is distinct from '{
    "acuerdo": {
      "volumenKg": 110, "version": 2, "fecha": "2026-12-04T12:00:00Z",
      "oferta": {
        "comprador": {"nombre": "Valle Sur"}, "producto": "cebolla", "modalidad": "por_kilo",
        "precioUnitario": 340, "retiraEnPredio": false, "fleteCargoAgricultor": 0,
        "pagaSoloAceptado": true, "plazoPagoDias": 7, "cargosDeclarados": [{"concepto": "flete", "montoFijo": 0}]
      }
    },
    "liquidacion": {
      "confirmadaPorAgricultor": true, "fecha": "2026-12-05",
      "kgRecibidos": 100, "kgRechazados": 0, "totalPagado": 33000,
      "lineas": [
        {"concepto": "venta", "cantidad": 100, "unidad": "kg", "precioUnitario": 340, "monto": 34000},
        {"concepto": "embalaje", "monto": -1000}
      ]
    },
    "conciliacion": {
      "netoEsperado": 34000, "netoPagado": 33000, "impactoEnDecision": "La otra oferta era mejor",
      "observaciones": [
        {"tipo": "coincide", "concepto": "kilos", "esperado": 100, "encontrado": 100, "mensaje": "Coincide"},
        {"tipo": "cargo_no_acordado", "concepto": "embalaje", "diferencia": 1000, "lineaFuente": 1, "mensaje": "Revisar"}
      ]
    },
    "reclamo": {"concepto": "embalaje", "monto": 1000, "texto": "Solicito revisar", "recuperado": 200}
  }'::jsonb then
    raise exception 'El expediente debe conservar las versiones vigentes y solo los campos compartibles: %', expediente;
  end if;

  update acuerdos set datos = null where caso_id = caso and version = 2;
  if expediente_leer(caso)#>>'{acuerdo,oferta,comprador,nombre}' is distinct from 'Valle Sur' then
    raise exception 'Un acuerdo histórico sin instantánea conserva la oferta relacional';
  end if;

  update agricultores set consentimiento_at = null where id = agricultor;
  if expediente_resolver(telefono, clave) is not null or expediente_leer(caso) is not null then
    raise exception 'El consentimiento es obligatorio';
  end if;
end;
$$;

rollback;
