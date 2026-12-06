create table public.panel_carteras (
  asesor_id uuid not null references auth.users(id) on delete cascade,
  agricultor_id uuid not null references public.agricultores(id) on delete cascade,
  primary key (asesor_id, agricultor_id)
);
create index panel_carteras_agricultor on public.panel_carteras(agricultor_id);
alter table public.panel_carteras enable row level security;
revoke all on public.panel_carteras from public, anon, authenticated;
grant select, insert, delete on public.panel_carteras to service_role;

-- La seed y el simulador usan identificadores que no son teléfonos.
create view public.panel_cartera_operativa with (security_invoker = true) as
select m.asesor_id, a.id, a.nombre, a.telefono, a.comuna, a.consentimiento_at
from public.panel_carteras m
join public.agricultores a on a.id = m.agricultor_id
where a.consentimiento_at is not null and a.telefono ~ '^[+]?[1-9][0-9]{7,14}$';

revoke all on public.panel_cartera_operativa from public, anon, authenticated;
grant select on public.panel_cartera_operativa to service_role;

-- El filtro de cartera y la lectura de cada recurso comparten el snapshot de esta consulta.
create function public.panel_consultar(
  p_asesor uuid, p_recurso text, p_id uuid, p_limite integer, p_offset bigint,
  p_producto text, p_semana date
) returns jsonb language sql stable security invoker set search_path = public as $$
  with cartera as (
    select id, nombre, telefono, comuna, consentimiento_at
    from panel_cartera_operativa
    where asesor_id = p_asesor
  ), casos_visibles as (
    select c.id
    from casos c
    join cartera a on a.id = c.agricultor_id
  ), cargos_visibles as (
    select x.* from panel_cargos x
    join liquidaciones l on l.id = x.liquidacion_id and l.caso_id = x.caso_id
    join casos_visibles c on c.id = x.caso_id
  )
  select case p_recurso
    when 'agricultores' then (
      select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]'::jsonb)
      from (select * from cartera order by id limit p_limite offset p_offset) a
    )
    when 'agricultor' then (
      select jsonb_build_object('agricultor', to_jsonb(a), 'eventos', (
        select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at, e.id), '[]'::jsonb)
        from (
          select e.id, e.agricultor_id, e.created_at, e.tipo,
            case when e.tipo = 'trato' then e.datos || jsonb_build_object('casoId', t.caso_id)
                 when e.tipo = 'liquidacion' then e.datos || jsonb_build_object('casoId', l.caso_id)
                 else e.datos end datos
          from panel_eventos e
          left join acuerdos t on e.tipo = 'trato' and t.id = e.id
          left join liquidaciones l on e.tipo = 'liquidacion' and l.id = e.id
          where e.agricultor_id = a.id
          order by e.created_at, e.id limit p_limite offset p_offset
        ) e
      ))
      from cartera a where a.id = p_id
    )
    when 'tratos' then (
      select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc, t.id), '[]'::jsonb)
      from (
        select t.id, t.caso_id, t.datos || jsonb_build_object('casoId', t.caso_id) as datos,
          t.volumen_kg, t.created_at
        from acuerdos t join casos_visibles c on c.id = t.caso_id
        order by t.created_at desc, t.id limit p_limite offset p_offset
      ) t
    )
    when 'liquidaciones' then (
      select coalesce(jsonb_agg(to_jsonb(l) order by l.created_at desc, l.id), '[]'::jsonb)
      from (
        select l.id, l.caso_id, l.datos || jsonb_build_object('casoId', l.caso_id) as datos,
          l.confirmada, l.created_at
        from liquidaciones l join casos_visibles c on c.id = l.caso_id
        order by l.created_at desc, l.id limit p_limite offset p_offset
      ) l
    )
    when 'cargos' then (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.observacion_id, x.dato), '[]'::jsonb)
      from (
        select * from cargos_visibles x
        order by x.created_at desc, x.observacion_id, x.dato limit p_limite offset p_offset
      ) x
    )
    when 'reclamos' then (
      select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc, r.id), '[]'::jsonb)
      from (
        select r.* from reclamos r
        join liquidaciones l on l.id = r.liquidacion_id
        join casos_visibles c on c.id = l.caso_id
        order by r.created_at desc, r.id limit p_limite offset p_offset
      ) r
    )
    when 'metricas' then jsonb_build_object(
      'tratos_registrados', (
        select count(distinct t.caso_id) from acuerdos t join casos_visibles c on c.id = t.caso_id
      ),
      'cobros_detectados', (
        select count(*) from cargos_visibles
      ),
      'total_recuperado', (
        select coalesce(sum(r.recuperado), 0) from reclamos r
        join liquidaciones l on l.id = r.liquidacion_id
        join casos_visibles c on c.id = l.caso_id
      )
    )
    when 'precios' then (
      select coalesce(jsonb_agg(to_jsonb(p) order by p.semana desc, p.producto, p.mercado, p.unidad), '[]'::jsonb)
      from (
        select * from panel_precios
        where (p_producto is null or producto = p_producto)
          and (p_semana is null or semana = p_semana)
        order by semana desc, producto, mercado, unidad limit p_limite offset p_offset
      ) p
    )
    when 'expediente' then (
      select expediente_leer(c.id) || jsonb_build_object('caso_id', c.id)
      from casos_visibles c where c.id = p_id
    )
  end;
$$;

revoke all on function public.panel_consultar(uuid, text, uuid, integer, bigint, text, date)
  from public, anon, authenticated;
grant execute on function public.panel_consultar(uuid, text, uuid, integer, bigint, text, date)
  to service_role;
