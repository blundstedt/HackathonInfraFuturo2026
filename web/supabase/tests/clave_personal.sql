-- Ejecutar en una base de desarrollo con la migración 0013 aplicada.
begin;

insert into auth.users(id, role, phone, phone_confirmed_at, encrypted_password) values
  ('c0310000-0000-4000-8000-000000000001', 'authenticated', '12025550163', now(), ''),
  ('c0310000-0000-4000-8000-000000000002', 'authenticated', '12025550164', now(), null),
  ('c0310000-0000-4000-8000-000000000003', 'authenticated', '12025550165', null, 'clave-provisional');

set local role supabase_auth_admin;

update auth.users set phone_confirmed_at = now() where id = 'c0310000-0000-4000-8000-000000000003';
do $$
begin
  if (select encrypted_password from auth.users where id = 'c0310000-0000-4000-8000-000000000003') is distinct from '' then
    raise exception 'La contraseña previa sobrevivió a la primera confirmación del número';
  end if;
end $$;

update auth.users set encrypted_password = 'primera-clave' where id in (
  'c0310000-0000-4000-8000-000000000001', 'c0310000-0000-4000-8000-000000000002',
  'c0310000-0000-4000-8000-000000000003'
);
update auth.users set phone = null where id = 'c0310000-0000-4000-8000-000000000002';

do $$
begin
  begin
    update auth.users set encrypted_password = 'reemplazo-no-autorizado'
    where id = 'c0310000-0000-4000-8000-000000000001';
    raise exception 'GoTrue pudo reemplazar una contraseña existente';
  exception when insufficient_privilege then null;
  end;

  begin
    update auth.users set encrypted_password = ''
    where id = 'c0310000-0000-4000-8000-000000000002';
    raise exception 'Quitar el teléfono permitió vaciar la contraseña';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;

do $$
declare
  titular uuid := 'c0310000-0000-4000-8000-000000000001';
begin
  if has_table_privilege('service_role','panel_identidad.cambios_asistidos','insert')
     or has_table_privilege('authenticated','panel_identidad.cambios_asistidos','insert')
     or has_table_privilege('supabase_auth_admin','panel_identidad.cambios_asistidos','insert') then
    raise exception 'Un cliente o GoTrue puede autorizar su propio reemplazo';
  end if;

  insert into panel_identidad.cambios_asistidos(id, huella, transaccion)
  values(titular, sha256(convert_to('clave-de-otra-transaccion','UTF8')), '0'::xid8);
  begin
    update auth.users set encrypted_password = 'clave-de-otra-transaccion' where id = titular;
    raise exception 'Se aceptó una autorización de otra transacción';
  exception when insufficient_privilege then null;
  end;
  delete from panel_identidad.cambios_asistidos where id = titular;

  insert into panel_identidad.cambios_asistidos(id, huella)
  values(titular, sha256(convert_to('clave-de-asistencia','UTF8')));

  begin
    update auth.users set encrypted_password = 'otra-clave' where id = titular;
    raise exception 'Se aceptó una clave distinta de la autorizada';
  exception when insufficient_privilege then null;
  end;

  update auth.users set encrypted_password = 'clave-de-asistencia' where id = titular;

  if exists (select from panel_identidad.cambios_asistidos where id = titular)
    or (select encrypted_password from auth.users where id = titular) <> 'clave-de-asistencia' then
    raise exception 'La asistencia no consumió la autorización';
  end if;

  begin
    update auth.users set encrypted_password = 'segundo-intento' where id = titular;
    raise exception 'Se pudo volver a cambiar la contraseña después de la asistencia';
  exception when insufficient_privilege then null;
  end;
end $$;

rollback;
