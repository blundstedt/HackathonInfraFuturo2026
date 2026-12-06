-- El expediente compartible se lee desde el historial relacional.
-- Copia solo campos escalares conocidos; los arreglos y objetos se proyectan aparte.
create function public.expediente_campos(p_datos jsonb, p_claves text[])
returns jsonb language sql immutable security invoker set search_path = public as $$
  select coalesce(jsonb_object_agg(clave, valor), '{}'::jsonb)
  from unnest(p_claves) as claves(clave)
  cross join lateral (select p_datos->clave as valor) as campo
  where jsonb_typeof(valor) in ('string', 'number', 'boolean');
$$;

create function public.expediente_leer(p_caso uuid)
returns jsonb language sql stable security invoker set search_path = public as $$
  with acuerdo as (
    select a.datos, coalesce(a.datos->'oferta', o.datos) as oferta,
           a.volumen_kg, a.version, a.created_at
    from acuerdos a
    join casos c on c.id = a.caso_id
    join agricultores ag on ag.id = c.agricultor_id
    left join ofertas o on o.id = a.oferta_id and o.caso_id = a.caso_id
    where a.caso_id = p_caso and ag.consentimiento_at is not null
    order by a.version desc, a.created_at desc nulls last, a.id desc
    limit 1
  ), liquidacion as (
    select id, datos
    from liquidaciones
    where caso_id = p_caso and confirmada
    order by created_at desc nulls last, id desc
    limit 1
  ), conciliacion as (
    select o.conciliacion as datos
    from observaciones o
    join liquidacion l on l.id = o.liquidacion_id
    where o.caso_id = p_caso
    order by o.version desc, o.created_at desc nulls last, o.id desc
    limit 1
  )
  select jsonb_build_object(
    'acuerdo', jsonb_build_object(
      'volumenKg', a.volumen_kg,
      'fecha', case when jsonb_typeof(a.datos->'fecha') = 'string' then a.datos->'fecha'
                    else to_jsonb(a.created_at) end,
      'version', a.version,
      'oferta', expediente_campos(a.oferta, array[
        'producto', 'modalidad', 'precioUnitario', 'kgPorCaja', 'retiraEnPredio',
        'fleteCargoAgricultor', 'pagaSoloAceptado', 'plazoPagoDias'
      ]) || jsonb_build_object(
        'comprador', expediente_campos(a.oferta->'comprador', array['nombre']),
        'cargosDeclarados', (
          select coalesce(jsonb_agg(expediente_campos(cargo, array[
            'concepto', 'montoFijo', 'montoPorKg'
          ]) order by posicion), '[]'::jsonb)
          from jsonb_array_elements(
            case when jsonb_typeof(a.oferta->'cargosDeclarados') = 'array' then a.oferta->'cargosDeclarados' end
          ) with ordinality as cargos(cargo, posicion)
          where jsonb_typeof(cargo) = 'object'
        )
      )
    ),
    'liquidacion', case when l.id is not null then
      expediente_campos(l.datos, array['fecha', 'kgRecibidos', 'kgRechazados', 'totalPagado']) ||
      jsonb_build_object(
        'confirmadaPorAgricultor', true,
        'lineas', (
          select coalesce(jsonb_agg(expediente_campos(linea, array[
            'concepto', 'cantidad', 'unidad', 'precioUnitario', 'monto'
          ]) order by posicion), '[]'::jsonb)
          from jsonb_array_elements(
            case when jsonb_typeof(l.datos->'lineas') = 'array' then l.datos->'lineas' end
          ) with ordinality as lineas(linea, posicion)
          where jsonb_typeof(linea) = 'object'
        )
      )
    end,
    'conciliacion', case when n.datos is not null then
      expediente_campos(n.datos, array['netoEsperado', 'netoPagado', 'impactoEnDecision']) ||
      jsonb_build_object(
        'observaciones', (
          select coalesce(jsonb_agg(expediente_campos(observacion, array[
            'tipo', 'concepto', 'esperado', 'encontrado', 'diferencia', 'lineaFuente', 'mensaje'
          ]) order by posicion), '[]'::jsonb)
          from jsonb_array_elements(
            case when jsonb_typeof(n.datos->'observaciones') = 'array' then n.datos->'observaciones' end
          ) with ordinality as observaciones(observacion, posicion)
          where jsonb_typeof(observacion) = 'object'
        )
      )
    end,
    'reclamo', case when r.id is not null then
      jsonb_build_object('concepto', r.concepto, 'monto', r.monto, 'texto', r.texto, 'recuperado', r.recuperado)
    end
  )
  from acuerdo a
  left join liquidacion l on true
  left join conciliacion n on true
  left join reclamos r on r.liquidacion_id = l.id;
$$;

create function public.expediente_resolver(p_telefono text, p_clave text)
returns uuid language sql stable security invoker set search_path = public as $$
  select c.id
  from casos c
  join agricultores a on a.id = c.agricultor_id
  where a.telefono = p_telefono and a.consentimiento_at is not null
    and c.clave_trato = p_clave
    and exists (select from acuerdos where caso_id = c.id);
$$;

revoke all on function public.expediente_campos(jsonb, text[]),
  public.expediente_leer(uuid), public.expediente_resolver(text, text)
  from public, anon, authenticated;
grant execute on function public.expediente_campos(jsonb, text[]),
  public.expediente_leer(uuid), public.expediente_resolver(text, text)
  to service_role;
