-- Nada fuera de la transacción de asistencia puede consumir el permiso.
create table panel_identidad.cambios_asistidos (
  id uuid primary key references auth.users(id) on delete cascade,
  huella bytea not null check (octet_length(huella) = 32),
  transaccion xid8 not null default pg_current_xact_id()
);
alter table panel_identidad.cambios_asistidos enable row level security;
revoke all on panel_identidad.cambios_asistidos from public, anon, authenticated, service_role;


-- GoTrue guarda una contraseña temporal al crear la cuenta por OTP. Al confirmar
-- por primera vez un teléfono se descarta ese hash antes de fijar su vínculo.
create function panel_identidad.proteger_clave_existente()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ya_vinculado boolean := exists (select from panel_identidad.usuarios where id = old.id);
begin
  if old.phone_confirmed_at is null and new.phone_confirmed_at is not null
    and old.email_confirmed_at is null and not ya_vinculado
    and panel_identidad.telefono_canonico(old.phone) = panel_identidad.telefono_canonico(new.phone) then
    new.encrypted_password := '';
    return new;
  end if;

  if nullif(old.encrypted_password, '') is not null
    and old.encrypted_password is distinct from new.encrypted_password
    and (nullif(old.phone, '') is not null or nullif(new.phone, '') is not null or ya_vinculado) then
    delete from panel_identidad.cambios_asistidos
    where id = old.id and transaccion = pg_current_xact_id()
      and huella = sha256(convert_to(new.encrypted_password, 'UTF8'));

    if not found then
      raise exception using
        errcode = '42501',
        message = 'Una contraseña existente requiere recuperación asistida';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function panel_identidad.proteger_clave_existente()
  from public, anon, authenticated, service_role;

create trigger panel_proteger_clave_existente before update of encrypted_password, phone_confirmed_at on auth.users
for each row execute function panel_identidad.proteger_clave_existente();
