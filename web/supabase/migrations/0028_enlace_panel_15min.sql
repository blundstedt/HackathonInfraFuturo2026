begin;
-- El enlace de "Mi historial" que llega por WhatsApp pasa de 5 a 15 minutos (sigue siendo de un solo uso).
create or replace function panel_identidad.emitir_wa(p_telefono text, p_digest text)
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
  select huella, titular.id, numero, titular.consentimiento_at, clock_timestamp() + interval '15 minutes'
  from panel_identidad.titular_wa(numero) titular
  on conflict do nothing;
  return found;
end;
$$;
commit;
