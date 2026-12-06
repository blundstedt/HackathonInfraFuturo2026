-- Ejecutar en una base de pruebas vacía con las migraciones aplicadas.
begin;
do $$
declare
  agricultor uuid;
  caso uuid;
  reservado uuid;
begin
  insert into agricultores(telefono, consentimiento_at)
    values ('+12025550100', now()) returning id into agricultor;
  insert into casos(agricultor_id, estado)
    values (agricultor, 'acordado') returning id into caso;
  perform canal_guardar_acuerdo(caso, jsonb_build_object('fecha',now()-interval '2 days',
    'volumenKg',100,'version',1,'oferta','{"comprador":{"nombre":"Ejemplo"},"plazoPagoDias":1}'::jsonb));
  if exists(select from reservar_recordatorio()) then
    raise exception 'Se reservó sin autorización de recordatorios';
  end if;
  update agricultores set recordatorios_autorizados_at=now() where id=agricultor;
  select caso_id into reservado from reservar_recordatorio();
  if reservado is distinct from caso then raise exception 'Falta la reserva autorizada'; end if;
  if exists(select from reservar_recordatorio()) then raise exception 'Reserva duplicada'; end if;
end $$;
rollback;
