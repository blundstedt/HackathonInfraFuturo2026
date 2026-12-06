-- Los comprobantes son credenciales temporales de solo lectura. Se persiste solo su digest.
create table public.comprobantes (
  digest bytea primary key check (octet_length(digest) = 32),
  caso_id uuid not null references public.casos(id) on delete cascade,
  agricultor_id uuid not null references public.agricultores(id) on delete cascade,
  consentimiento_at timestamptz not null,
  expira_en timestamptz not null default (statement_timestamp() + interval '168 hours'),
  revocado_en timestamptz
);

alter table public.comprobantes enable row level security;
revoke all on table public.comprobantes from public, anon, authenticated, service_role;

create function public.comprobante_emitir(p_telefono text, p_clave text, p_digest text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  with creado as (
    insert into public.comprobantes (digest, caso_id, agricultor_id, consentimiento_at)
    select decode(p_digest, 'hex'), c.id, a.id, a.consentimiento_at
    from public.casos c
    join public.agricultores a on a.id = c.agricultor_id
    where c.id = public.expediente_resolver(p_telefono, p_clave)
      and a.consentimiento_at is not null
      and a.telefono ~ '^[+]?[1-9][0-9]{7,14}$'
    returning caso_id, expira_en
  )
  select jsonb_build_object('caso_id', caso_id, 'expira_en', expira_en)
  from creado;
$$;

create function public.comprobante_leer(p_digest text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select public.expediente_leer(t.caso_id)
  from public.comprobantes t
  join public.casos c on c.id = t.caso_id and c.agricultor_id = t.agricultor_id
  join public.agricultores a on a.id = t.agricultor_id
  where t.digest = decode(p_digest, 'hex')
    and t.revocado_en is null
    and t.expira_en > statement_timestamp()
    and a.consentimiento_at = t.consentimiento_at;
$$;

create function public.comprobante_revocar(p_digest text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.comprobantes
  set revocado_en = statement_timestamp()
  where digest = decode(p_digest, 'hex')
    and revocado_en is null;
$$;

revoke all on function public.comprobante_emitir(text, text, text),
  public.comprobante_leer(text), public.comprobante_revocar(text) from public, anon, authenticated;
grant execute on function public.comprobante_emitir(text, text, text),
  public.comprobante_leer(text), public.comprobante_revocar(text) to service_role;
