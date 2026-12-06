begin;
-- Cuotas de diez minutos por titular y tipo de acción. El simulador conserva su contador.
create or replace function public.panel_reservar_cuota(p_clave text, p_grupo text)
returns boolean language sql volatile security invoker set search_path = '' as $$
  with reserva as (
    insert into public.chat_limite as limite (clave, ventana_inicio, usos)
    select p_clave, statement_timestamp(), 1 where p_grupo in ('lectura','escritura','confirmacion')
    on conflict (clave) do update
    set ventana_inicio = case
          when limite.ventana_inicio <= statement_timestamp() - interval '10 minutes'
            then statement_timestamp() else limite.ventana_inicio end,
        usos = case
          when limite.ventana_inicio <= statement_timestamp() - interval '10 minutes'
            then 1 else limite.usos + 1 end
    where limite.ventana_inicio <= statement_timestamp() - interval '10 minutes'
       or limite.usos < case p_grupo when 'lectura' then 180 when 'escritura' then 40 else 60 end
    returning 1
  )
  select exists (select from reserva);
$$;

revoke all on function public.panel_reservar_cuota(text,text) from public, anon, authenticated;
grant execute on function public.panel_reservar_cuota(text,text) to service_role;

-- Selección por fecha comercial. El resumen recorre una clave de orden inmutable.
create or replace function public.comercial_listar(p_canal text,p_sujeto text,p_consulta jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  limite integer := least(100,greatest(1,coalesce((p_consulta->>'limite')::integer,25)));
  desde date := (p_consulta->>'desde')::date;
  hasta date := (p_consulta->>'hasta')::date;
  cursor_datos jsonb := (p_consulta->>'cursor')::jsonb;
  ultimo timestamptz := (cursor_datos->>0)::timestamptz;
  ultimo_id text := cursor_datos->>1;
  resultado jsonb;
begin
  if not coalesce(public.comercial_habilitado(p_canal,p_sujeto),false) then return '{"casos":[]}'::jsonb; end if;
  with pagina as (
    select c.datos,orden.clave as actualizado_en,c.id
    from public.casos_v2 c
    cross join lateral (select case when p_consulta->>'tipo' in ('resumen','compradores') then c.creado_en else c.actualizado_en end as clave,
      coalesce((c.datos #>> '{acuerdos,0,fecha}')::date, (c.creado_en at time zone 'America/Santiago')::date) as fecha_venta) orden
    where (c.ambito,c.sujeto)=(comercial_privado.ambito(p_canal),p_sujeto)
      and (ultimo is null or (orden.clave,c.id)<(ultimo,ultimo_id))
      and (desde is null and hasta is null or
        ((desde is null or orden.fecha_venta >= desde) and (hasta is null or orden.fecha_venta <= hasta)) or
        (p_consulta->>'tipo' in ('resumen','pendientes') and exists (
          select from jsonb_array_elements((c.datos->'acuerdos') || (c.datos->'pagos') || (c.datos->'liquidaciones') || (c.datos->'entregas')) mov
          where mov->>'fecha' is not null and (desde is null or (mov->>'fecha')::date >= desde)
            and (hasta is null or (mov->>'fecha')::date <= hasta))))
      and (p_consulta->>'producto' is null or lower(c.datos->>'producto')=lower(p_consulta->>'producto'))
      and (p_consulta->>'comprador' is null or exists (
        select 1 from jsonb_array_elements(c.datos->'ofertas') oferta
        where lower(oferta->>'comprador')=lower(p_consulta->>'comprador')
        union all
        select 1 from jsonb_array_elements(c.datos->'acuerdos') acuerdo
        where lower(acuerdo#>>'{oferta,comprador}')=lower(p_consulta->>'comprador')))
    order by orden.clave desc,c.id desc limit limite+1
  ), numerada as (
    select *,row_number() over(order by actualizado_en desc,id desc) n from pagina
  )
  select jsonb_strip_nulls(jsonb_build_object(
    'casos', coalesce(jsonb_agg(datos order by n) filter(where n<=limite),'[]'::jsonb),
    'cursor',case when max(n)>limite then max(jsonb_build_array(actualizado_en,id)::text) filter(where n=limite) end
  )) into resultado from numerada;
  return resultado;
end $$;

-- Sonda de solo lectura sin contenido de conversaciones ni identificadores de titulares.
create function public.comercial_capacidades() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'cuotas', to_regclass('public.chat_limite') is not null and to_regprocedure('public.panel_reservar_cuota(text,text)') is not null,
    'corte', to_regprocedure('public.comercial_wa_retiro_capacidad()') is not null,
    'cola', to_regprocedure('public.canal_v2_encolar(text,text,jsonb)') is not null,
    'memoria', to_regclass('public.canal_v2_memoria') is not null,
    'salidas', to_regclass('public.canal_v2_outbox') is not null,
    'storagePrivado', exists(select 1 from storage.buckets where id='medios' and public is false)
  );
$$;
revoke all on function public.comercial_capacidades() from public,anon,authenticated;
grant execute on function public.comercial_capacidades() to service_role;
commit;
