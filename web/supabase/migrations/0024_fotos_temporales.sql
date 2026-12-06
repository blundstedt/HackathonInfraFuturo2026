begin;

-- Una foto por titular mientras identifica el trato. La FK también elimina la
-- imagen cuando se revoca el permiso o cambia el número (trigger de 0017).
create table public.canal_v2_fotos_temporales (
  ambito text not null default 'real' check (ambito='real'),
  sujeto text primary key,
  referencia uuid not null default gen_random_uuid(),
  evento text not null,
  mime text not null check (mime in ('image/jpeg','image/png','image/webp')),
  contenido bytea not null check (octet_length(contenido) between 1 and 8388608),
  vence timestamptz not null,
  foreign key (ambito,sujeto) references public.canal_v2_memoria on delete cascade
);
create index canal_v2_fotos_vencimiento on public.canal_v2_fotos_temporales(vence);
alter table public.canal_v2_fotos_temporales enable row level security;
revoke all on public.canal_v2_fotos_temporales from public,anon,authenticated;
grant select,insert,update,delete on public.canal_v2_fotos_temporales to service_role;

create function public.canal_v2_fotos_purgar() returns void language sql set search_path='' as $$
  with vencidas as (
    select sujeto from public.canal_v2_fotos_temporales where vence<=statement_timestamp()
      order by vence limit 300 for update skip locked
  ) delete from public.canal_v2_fotos_temporales f using vencidas v where f.sujeto=v.sujeto;
$$;

-- La confirmación del turno retira la referencia solo después de guardar el
-- original definitivo o cancelar. Un proceso interrumpido puede repetir la lectura.
create function panel_identidad.canal_v2_foto_liberar() returns trigger language plpgsql security definer set search_path='' as $$
begin
  delete from public.canal_v2_fotos_temporales where sujeto=old.sujeto
    and referencia::text=old.datos#>>'{contexto,fotoPendiente,referencia}';
  return null;
end;
$$;
revoke all on function panel_identidad.canal_v2_foto_liberar() from public,anon,authenticated;
create trigger canal_v2_foto_liberar after update of datos on public.canal_v2_memoria
  for each row when (old.ambito='real' and old.datos#>>'{contexto,fotoPendiente,referencia}' is not null
    and old.datos#>>'{contexto,fotoPendiente,referencia}' is distinct from new.datos#>>'{contexto,fotoPendiente,referencia}')
  execute function panel_identidad.canal_v2_foto_liberar();

create function public.canal_v2_foto_guardar(p_sujeto text,p_evento text,p_mime text,p_base64 text)
returns uuid language plpgsql set search_path='' as $$
declare ref uuid;
begin
  if not panel_identidad.canal_v2_autorizado('real',p_sujeto)
    or p_mime not in ('image/jpeg','image/png','image/webp')
    or length(p_base64) not between 4 and 11184812 then return null; end if;
  perform from public.canal_v2_memoria where ambito='real' and sujeto=p_sujeto and evento=p_evento
    and lease_hasta>clock_timestamp() for share;
  if not found then return null; end if;
  perform public.canal_v2_fotos_purgar();
  insert into public.canal_v2_fotos_temporales(sujeto,evento,mime,contenido,vence)
    values(p_sujeto,p_evento,p_mime,decode(p_base64,'base64'),clock_timestamp()+interval '10 minutes')
    on conflict(sujeto) do nothing returning referencia into ref;
  if ref is null then
    select referencia into ref from public.canal_v2_fotos_temporales where sujeto=p_sujeto and evento=p_evento;
  end if;
  return ref;
end;
$$;

create function public.canal_v2_foto_leer(p_sujeto text,p_referencia uuid)
returns jsonb language plpgsql set search_path='' as $$
declare foto jsonb;
begin
  if not panel_identidad.canal_v2_autorizado('real',p_sujeto) then return null; end if;
  perform public.canal_v2_fotos_purgar();
  select jsonb_build_object('base64',replace(encode(contenido,'base64'),chr(10),''),'mimeType',mime)
    into foto from public.canal_v2_fotos_temporales where sujeto=p_sujeto and referencia=p_referencia and vence>clock_timestamp();
  return foto;
end;
$$;

revoke all on function public.canal_v2_foto_guardar(text,text,text,text),public.canal_v2_foto_leer(text,uuid),
  public.canal_v2_fotos_purgar() from public,anon,authenticated;
grant execute on function public.canal_v2_foto_guardar(text,text,text,text),public.canal_v2_foto_leer(text,uuid),
  public.canal_v2_fotos_purgar() to service_role;
commit;
