begin;

create table public.planes_temporada (
  id uuid primary key default gen_random_uuid(),
  titular uuid not null references public.comercial_sujetos(agricultor_id) on delete cascade,
  clave text not null check (length(clave) between 1 and 240),
  cultivo text not null check (length(cultivo) between 1 and 120),
  supuestos jsonb not null check (jsonb_typeof(supuestos)='object'),
  resultado jsonb not null check (jsonb_typeof(resultado)='object'),
  creado_en timestamptz not null default now(),
  unique(titular,clave)
);
alter table public.planes_temporada enable row level security;
revoke all on public.planes_temporada from public, anon, authenticated, service_role;

create function comercial_privado.plan_visible(p public.planes_temporada)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',p.id,'creadoEn',p.creado_en,'cultivo',p.cultivo,
    'supuestos',p.supuestos,'resultadoMotor',p.resultado);
$$;

create function public.temporada_guardar_plan(p_canal text,p_sujeto text,p_clave text,p_cultivo text,p_supuestos jsonb,p_resultado jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare guardado public.planes_temporada%rowtype;
begin
  perform comercial_privado.bloquear_real(p_sujeto);
  if p_canal not in ('whatsapp','panel') or public.comercial_habilitado(p_canal,p_sujeto) is not true then
    return comercial_privado.error('no_auth','Acceso no disponible.');
  end if;
  insert into public.planes_temporada(titular,clave,cultivo,supuestos,resultado)
    values(p_sujeto::uuid,p_clave,p_cultivo,p_supuestos,p_resultado)
    on conflict(titular,clave) do nothing returning * into guardado;
  if not found then
    select * into strict guardado from public.planes_temporada where titular=p_sujeto::uuid and clave=p_clave;
    if guardado.cultivo<>p_cultivo or guardado.supuestos<>p_supuestos then
      return comercial_privado.error('conflict','La clave pertenece a otro plan.');
    end if;
  end if;
  return jsonb_build_object('ok',true,'valor',comercial_privado.plan_visible(guardado));
end $$;

create function public.temporada_leer_plan(p_canal text,p_sujeto text,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare plan public.planes_temporada%rowtype;
begin
  if p_canal not in ('whatsapp','panel') or public.comercial_habilitado(p_canal,p_sujeto) is not true then
    return comercial_privado.error('no_auth','Acceso no disponible.');
  end if;
  select * into plan from public.planes_temporada where titular=p_sujeto::uuid and id=p_id;
  if not found then return comercial_privado.error('not_found','Plan no disponible.'); end if;
  return jsonb_build_object('ok',true,'valor',comercial_privado.plan_visible(plan));
end $$;

create function comercial_privado.retirar_planes()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  delete from public.planes_temporada where titular=new.id;
  return new;
end $$;
create trigger retirar_planes_temporada after update of consentimiento_at on public.agricultores
for each row when (old.consentimiento_at is not null and new.consentimiento_at is null)
execute function comercial_privado.retirar_planes();

create function public.temporada_listar(p_canal text,p_sujeto text,p_filtros jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare limite integer:=least(100,greatest(1,coalesce((p_filtros->>'limite')::integer,25)));
  desde text:=p_filtros->>'desde'; hasta text:=p_filtros->>'hasta'; pagina jsonb;
begin
  if p_canal not in ('whatsapp','panel') or public.comercial_habilitado(p_canal,p_sujeto) is not true then
    return comercial_privado.error('no_auth','Acceso no disponible.');
  end if;
  with seleccion as (
    select c.id,c.datos from public.casos_v2 c
    cross join lateral (
      select a from jsonb_array_elements(c.datos->'acuerdos') a
      where hasta is null or a->>'fecha'<=hasta
      order by (a->>'version')::integer desc limit 1
    ) vigente
    where c.ambito='real' and c.sujeto=p_sujeto and c.estado<>'borrador'
      and (p_filtros->>'cursor' is null or c.id collate "C" > (p_filtros->>'cursor') collate "C")
      and (p_filtros->>'producto' is null or lower(coalesce(vigente.a#>>'{oferta,producto}',c.datos->>'producto'))=lower(p_filtros->>'producto'))
      and (p_filtros->>'comprador' is null or lower(vigente.a#>>'{oferta,comprador}')=lower(p_filtros->>'comprador'))
      and ((desde is null and hasta is null) or exists (
        select 1 from jsonb_array_elements((c.datos->'acuerdos')||(c.datos->'entregas')||(c.datos->'liquidaciones')||(c.datos->'pagos')) m
        where m->>'fecha' is not null and (desde is null or m->>'fecha'>=desde) and (hasta is null or m->>'fecha'<=hasta)))
    order by c.id collate "C" limit limite+1
  ), filas as (
    select *,row_number() over(order by id collate "C") as n from seleccion
  )
  select jsonb_strip_nulls(jsonb_build_object(
    'casos',coalesce(jsonb_agg(datos order by n) filter(where n<=limite),'[]'::jsonb),
    'cursor',case when max(n)>limite then max(id) filter(where n=limite) end))
  into pagina from filas;
  return jsonb_build_object('ok',true,'valor',pagina);
end $$;

revoke all on function comercial_privado.plan_visible(public.planes_temporada),comercial_privado.retirar_planes(),
  public.temporada_guardar_plan(text,text,text,text,jsonb,jsonb),public.temporada_leer_plan(text,text,uuid),
  public.temporada_listar(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.temporada_guardar_plan(text,text,text,text,jsonb,jsonb),
  public.temporada_leer_plan(text,text,uuid),public.temporada_listar(text,text,jsonb) to service_role;
commit;
