-- El historial usa el bucket privado medios, creado por 0003.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    if not exists (select 1 from storage.buckets where id = 'medios' and not public) then
      raise exception 'El historial necesita el bucket privado medios';
    end if;
  end if;
end;
$$;

create or replace function public.panel_es_adjunto(p_agricultor uuid, p_ruta text)
returns boolean language sql immutable strict set search_path = '' as $$
  select p_ruta like ('historial/' || p_agricultor::text || '/%')
    and pg_catalog.split_part(p_ruta, '/', 3) ~ '^[0-9a-f]{64}\.(aac|amr|m4a|mp3|ogg|wav|webm|jpg|png|webp)$'
    and pg_catalog.split_part(p_ruta, '/', 4) = ''
    and p_ruta !~ '/$';
$$;

revoke all on function public.panel_es_adjunto(uuid, text) from public, anon, authenticated;
grant execute on function public.panel_es_adjunto(uuid, text) to service_role;

create or replace view public.panel_eventos with (security_invoker = true) as
select m.agricultor_id,m.id,m.created_at,'mensaje'::text tipo,
       jsonb_build_object(
         'direccion',m.direccion,'tipo',m.tipo,'contenido',m.contenido,
         'adjunto', m.direccion = 'entrante' and coalesce(public.panel_es_adjunto(m.agricultor_id,m.media_path), false),
         'interpretacion', m.detalle->>'interpretacion',
         'estado', m.detalle->>'estado'
       ) datos
from public.mensajes m
where not exists(select 1 from public.casos c where c.id = m.caso_id and c.borrado_por is not null)
union all
select c.agricultor_id,a.id,a.created_at,'trato',a.datos from public.acuerdos a join public.casos c on c.id = a.caso_id
where c.borrado_por is null
union all
select c.agricultor_id,l.id,l.created_at,'liquidacion',l.datos from public.liquidaciones l join public.casos c on c.id = l.caso_id
where c.borrado_por is null
union all
select c.agricultor_id,r.id,r.created_at,'reclamo',to_jsonb(r) from public.reclamos r
join public.liquidaciones l on l.id = r.liquidacion_id join public.casos c on c.id = l.caso_id
where c.borrado_por is null;

create or replace function public.panel_personal_medio(p_usuario uuid, p_mensaje uuid)
returns text language sql stable security invoker set search_path = '' as $$
  select m.media_path
  from public.mensajes m
  where m.id = p_mensaje
    and m.direccion = 'entrante'
    and m.agricultor_id = panel_identidad.agricultor_del_usuario(p_usuario)
    and public.panel_es_adjunto(m.agricultor_id, m.media_path)
    and (
      m.caso_id is null
      or exists (
        select 1 from public.casos c
        where c.id = m.caso_id and c.agricultor_id = m.agricultor_id and c.borrado_por is null
      )
    );
$$;

revoke all on function public.panel_personal_medio(uuid, uuid) from public, anon, authenticated;
grant execute on function public.panel_personal_medio(uuid, uuid) to service_role;
