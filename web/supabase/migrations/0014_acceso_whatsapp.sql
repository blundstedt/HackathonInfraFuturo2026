-- El historial se abre con credenciales propias, independientes de Supabase Auth.
drop trigger if exists panel_proteger_clave_existente on auth.users;
drop trigger if exists panel_fijar_usuario on auth.users;

create table panel_identidad.enlaces_wa (
  digest bytea primary key check (octet_length(digest) = 32),
  agricultor_id uuid not null references public.agricultores(id) on delete cascade,
  telefono text not null,
  consentimiento_at timestamptz not null,
  expira_en timestamptz not null,
  canjeado_en timestamptz,
  revocado_en timestamptz
);
create table panel_identidad.sesiones_wa (
  id uuid primary key default gen_random_uuid(),
  digest bytea not null unique check (octet_length(digest) = 32),
  agricultor_id uuid not null references public.agricultores(id) on delete cascade,
  telefono text not null,
  consentimiento_at timestamptz not null,
  expira_en timestamptz not null,
  revocada_en timestamptz
);
create index enlaces_wa_agricultor on panel_identidad.enlaces_wa(agricultor_id);
create index sesiones_wa_agricultor on panel_identidad.sesiones_wa(agricultor_id);
alter table panel_identidad.enlaces_wa enable row level security;
alter table panel_identidad.sesiones_wa enable row level security;
revoke all on panel_identidad.enlaces_wa, panel_identidad.sesiones_wa
  from public, anon, authenticated, service_role;

create function panel_identidad.huella_wa(p_digest text)
returns bytea language sql immutable strict set search_path = '' as $$
  select case when p_digest ~ '^[0-9a-fA-F]{64}$' then decode(p_digest, 'hex') end;
$$;

create function panel_identidad.titular_wa(p_telefono text)
returns table(id uuid, consentimiento_at timestamptz)
language sql stable set search_path = '' as $$
  select a.id, a.consentimiento_at
  from panel_identidad.agricultores vinculo
  join public.agricultores a on a.id = vinculo.id
  where vinculo.telefono = p_telefono
    and a.telefono in (p_telefono, '+' || p_telefono)
    and a.consentimiento_at is not null
    and not exists (
      select from public.agricultores otro
      where otro.telefono in (p_telefono, '+' || p_telefono) and otro.id <> a.id
    );
$$;

create function panel_identidad.emitir_wa(p_telefono text, p_digest text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  numero text := panel_identidad.telefono_canonico(p_telefono);
  huella bytea := panel_identidad.huella_wa(p_digest);
begin
  if numero is null or huella is null then return false; end if;
  perform from public.agricultores a
  join panel_identidad.titular_wa(numero) titular on titular.id = a.id
  for share of a;
  if not found then return false; end if;
  insert into panel_identidad.enlaces_wa(digest, agricultor_id, telefono, consentimiento_at, expira_en)
  select huella, titular.id, numero, titular.consentimiento_at, clock_timestamp() + interval '5 minutes'
  from panel_identidad.titular_wa(numero) titular
  on conflict do nothing;
  return found;
end;
$$;

create function panel_identidad.canjear_wa(p_digest text, p_sesion_digest text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  huella bytea := panel_identidad.huella_wa(p_digest);
  huella_sesion bytea := panel_identidad.huella_wa(p_sesion_digest);
  enlace panel_identidad.enlaces_wa%rowtype;
  instante timestamptz;
begin
  if huella is null or huella_sesion is null or huella = huella_sesion then return false; end if;

  -- Tomar los locks en el mismo orden que el retiro de consentimiento.
  perform from public.agricultores a
  join panel_identidad.enlaces_wa e on e.agricultor_id = a.id
  where e.digest = huella and e.canjeado_en is null and e.revocado_en is null
  for share of a;
  if not found then return false; end if;

  select * into enlace from panel_identidad.enlaces_wa
  where digest = huella and canjeado_en is null and revocado_en is null
  for update;

  instante := clock_timestamp();
  if not found or enlace.expira_en <= instante then return false; end if;

  insert into panel_identidad.sesiones_wa(digest, agricultor_id, telefono, consentimiento_at, expira_en)
  select huella_sesion, titular.id, enlace.telefono, titular.consentimiento_at, instante + interval '24 hours'
  from panel_identidad.titular_wa(enlace.telefono) titular
  where titular.id = enlace.agricultor_id and titular.consentimiento_at = enlace.consentimiento_at
  on conflict do nothing;
  if not found then return false; end if;

  update panel_identidad.enlaces_wa set canjeado_en = instante where digest = huella;
  return true;
end;
$$;

-- Las consultas del panel reciben el UUID interno de una sesión. Conservamos el
-- nombre de la función para que expediente, listas y medios compartan el filtro.
create or replace function panel_identidad.agricultor_del_usuario(p_usuario uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select titular.id
  from panel_identidad.sesiones_wa sesion
  cross join lateral panel_identidad.titular_wa(sesion.telefono) titular
  where sesion.id = p_usuario
    and sesion.revocada_en is null and sesion.expira_en > statement_timestamp()
    and titular.id = sesion.agricultor_id and titular.consentimiento_at = sesion.consentimiento_at;
$$;

create function panel_identidad.resolver_wa(p_sesion_digest text)
returns uuid language sql stable security definer set search_path = '' as $$
  select sesion.id from panel_identidad.sesiones_wa sesion
  where sesion.digest = panel_identidad.huella_wa(p_sesion_digest)
    and panel_identidad.agricultor_del_usuario(sesion.id) is not null;
$$;

create function panel_identidad.salir_wa(p_sesion_digest text)
returns void language sql security definer set search_path = '' as $$
  update panel_identidad.sesiones_wa set revocada_en = clock_timestamp()
  where digest = panel_identidad.huella_wa(p_sesion_digest) and revocada_en is null;
$$;

create function panel_identidad.revocar_accesos_wa()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.consentimiento_at is distinct from new.consentimiento_at
    or panel_identidad.telefono_canonico(old.telefono) is distinct from panel_identidad.telefono_canonico(new.telefono) then
    update panel_identidad.enlaces_wa set revocado_en = clock_timestamp()
    where agricultor_id = old.id and canjeado_en is null and revocado_en is null;
    update panel_identidad.sesiones_wa set revocada_en = clock_timestamp()
    where agricultor_id = old.id and revocada_en is null;
  end if;
  return new;
end;
$$;

create trigger panel_revocar_accesos_wa after update of telefono, consentimiento_at on public.agricultores
for each row execute function panel_identidad.revocar_accesos_wa();

revoke all on function panel_identidad.huella_wa(text), panel_identidad.titular_wa(text),
  panel_identidad.emitir_wa(text,text), panel_identidad.canjear_wa(text,text),
  panel_identidad.resolver_wa(text), panel_identidad.salir_wa(text), panel_identidad.revocar_accesos_wa()
  from public, anon, authenticated, service_role;

grant execute on function panel_identidad.emitir_wa(text,text), panel_identidad.canjear_wa(text,text),
  panel_identidad.resolver_wa(text), panel_identidad.salir_wa(text) to service_role;

create function public.panel_wa_emitir(p_telefono text, p_digest text)
returns boolean language sql set search_path = '' as $$
  select panel_identidad.emitir_wa(p_telefono, p_digest);
$$;

create function public.panel_wa_canjear(p_digest text, p_sesion_digest text)
returns boolean language sql set search_path = '' as $$
  select panel_identidad.canjear_wa(p_digest, p_sesion_digest);
$$;

create function public.panel_wa_resolver(p_sesion_digest text)
returns uuid language sql stable set search_path = '' as $$
  select panel_identidad.resolver_wa(p_sesion_digest);
$$;

create function public.panel_wa_salir(p_sesion_digest text)
returns void language sql set search_path = '' as $$
  select panel_identidad.salir_wa(p_sesion_digest);
$$;

revoke all on function public.panel_wa_emitir(text,text), public.panel_wa_canjear(text,text),
  public.panel_wa_resolver(text), public.panel_wa_salir(text)
  from public, anon, authenticated;
grant execute on function public.panel_wa_emitir(text,text), public.panel_wa_canjear(text,text),
  public.panel_wa_resolver(text), public.panel_wa_salir(text) to service_role;
