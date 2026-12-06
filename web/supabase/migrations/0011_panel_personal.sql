-- El vínculo se conserva aunque se borre la cuenta o cambie el número.
-- Una fila con id nulo bloquea un número que ya era ambiguo al migrar.
create schema panel_identidad;
revoke all on schema panel_identidad from public, anon, authenticated;
grant usage on schema panel_identidad to service_role;

create table panel_identidad.usuarios (
  telefono text primary key,
  id uuid unique
);
create table panel_identidad.agricultores (
  telefono text primary key,
  id uuid unique
);
alter table panel_identidad.usuarios enable row level security;
alter table panel_identidad.agricultores enable row level security;
revoke all on panel_identidad.usuarios, panel_identidad.agricultores
  from public, anon, authenticated, service_role;

create function panel_identidad.telefono_canonico(p_telefono text)
returns text language sql immutable strict set search_path = '' as $$
  select case when p_telefono ~ '^[+]?[1-9][0-9]{7,14}$' then ltrim(p_telefono, '+') end;
$$;

create function panel_identidad.fijar_usuario()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  numero text := panel_identidad.telefono_canonico(new.phone);
begin
  if numero is not null and new.phone_confirmed_at is not null and new.role = 'authenticated'
    and not new.is_anonymous and new.deleted_at is null then
    insert into panel_identidad.usuarios(telefono, id) values(numero, new.id)
    on conflict do nothing;
  end if;
  return new;
end;
$$;

create function panel_identidad.fijar_agricultor()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  numero text := panel_identidad.telefono_canonico(new.telefono);
begin
  if numero is not null then
    insert into panel_identidad.agricultores(telefono, id) values(numero, new.id)
    on conflict do nothing;
  end if;
  return new;
end;
$$;

revoke all on function panel_identidad.telefono_canonico(text), panel_identidad.fijar_usuario(),
  panel_identidad.fijar_agricultor() from public, anon, authenticated, service_role;

create trigger panel_fijar_usuario after insert or update of phone, phone_confirmed_at on auth.users
for each row execute function panel_identidad.fijar_usuario();

create trigger panel_fijar_agricultor after insert or update of telefono on public.agricultores
for each row execute function panel_identidad.fijar_agricultor();

with vigentes as (
  select id, panel_identidad.telefono_canonico(phone) as telefono,
    phone_confirmed_at is not null and role = 'authenticated' and not is_anonymous as verificado
  from auth.users
  where deleted_at is null
)
insert into panel_identidad.usuarios(telefono, id)
select telefono, case when count(*) = 1 then (array_agg(id))[1] end
from vigentes
where telefono is not null
group by telefono
having count(*) > 1 or bool_or(verificado);

with vigentes as (
  select id, panel_identidad.telefono_canonico(telefono) as telefono from public.agricultores
)
insert into panel_identidad.agricultores(telefono, id)
select telefono, case when count(*) = 1 then (array_agg(id))[1] end
from vigentes
where telefono is not null
group by telefono;

-- El API verifica la sesión con Supabase Auth y sólo el servidor puede resolver su UUID.
-- La vigencia y unicidad se comprueban en el mismo snapshot que los datos del panel.
create function panel_identidad.agricultor_del_usuario(p_usuario uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select a.id
  from panel_identidad.usuarios u
  join auth.users sesion on sesion.id = u.id
  join panel_identidad.agricultores titular on titular.telefono = u.telefono
  join public.agricultores a on a.id = titular.id
  where u.id = p_usuario
    and sesion.phone in (u.telefono, '+' || u.telefono)
    and sesion.phone_confirmed_at is not null
    and sesion.role = 'authenticated' and not sesion.is_anonymous and sesion.deleted_at is null
    and (sesion.banned_until is null or sesion.banned_until <= now())
    and a.telefono in (u.telefono, '+' || u.telefono)
    and a.consentimiento_at is not null
    and not exists (
      select from auth.users otro
      where otro.phone in (u.telefono, '+' || u.telefono)
        and otro.id <> sesion.id and otro.deleted_at is null
    )
    and not exists (
      select from public.agricultores otro
      where otro.telefono in (u.telefono, '+' || u.telefono) and otro.id <> a.id
    );
$$;

revoke all on function panel_identidad.agricultor_del_usuario(uuid) from public, anon, authenticated;
grant execute on function panel_identidad.agricultor_del_usuario(uuid) to service_role;

-- Se retiran las entradas del modelo de cartera anterior.
drop function public.panel_consultar(uuid, text, uuid, integer, bigint, text, date);
drop view public.panel_cartera_operativa;
revoke all on public.panel_carteras from service_role;

create function public.panel_personal_consultar(
  p_usuario uuid, p_recurso text, p_id uuid, p_limite integer, p_offset bigint,
  p_producto text, p_semana date
) returns jsonb language sql stable security invoker set search_path = public as $$
  with titular as (
    select id, nombre, telefono, comuna, consentimiento_at
    from agricultores where id = panel_identidad.agricultor_del_usuario(p_usuario)
  ), casos_visibles as (
    select c.id
    from casos c
    join titular a on a.id = c.agricultor_id
  ), cargos_visibles as (
    select x.* from panel_cargos x
    join liquidaciones l on l.id = x.liquidacion_id and l.caso_id = x.caso_id
    join casos_visibles c on c.id = x.caso_id
  )
  select case p_recurso
    when 'agricultores' then (
      select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]'::jsonb)
      from (select * from titular order by id limit p_limite offset p_offset) a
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
          left join mensajes m on e.tipo = 'mensaje' and m.id = e.id
          where e.agricultor_id = a.id
            and (m.caso_id is null or m.caso_id in (select id from casos_visibles))
          order by e.created_at, e.id limit p_limite offset p_offset
        ) e
      ))
      from titular a where a.id = p_id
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

revoke all on function public.panel_personal_consultar(uuid, text, uuid, integer, bigint, text, date)
  from public, anon, authenticated;
grant execute on function public.panel_personal_consultar(uuid, text, uuid, integer, bigint, text, date)
  to service_role;
