-- psql -v ON_ERROR_STOP=1 -f prueba_canal.sql después de aplicar 0001..0003.
-- Datos efímeros. Ejecutar únicamente en una base de pruebas.
begin;
do $$
declare
  base jsonb := '{"consentimiento":true,"ofertas":[{"id":"B","comprador":{"nombre":"Demo"},"producto":"cebolla","precioUnitario":340}]}';
  oferta jsonb := base#>'{ofertas,0}';
  acuerdo jsonb := jsonb_build_object('oferta',oferta,'volumenKg',9000,'version',1);
  estado jsonb;
  respuesta jsonb;
  chat text := '999@lid';
  caso uuid;
  agricultor uuid;
begin
  assert canal_leer_turno('prueba',chat,'uno')='{"version":0}'::jsonb;
  respuesta := canal_confirmar_turno('prueba',chat,'uno',0,base,'{"texto":"aceptado"}');
  assert respuesta#>>'{respuesta,texto}'='aceptado';
  assert canal_confirmar_turno('prueba',chat,'uno',0,'{}','{"texto":"otra"}')=respuesta;
  assert canal_leer_turno('prueba',chat,'uno')=respuesta;
  assert canal_confirmar_turno('prueba',chat,'dos',0,base,'{}')='{"conflicto":true}'::jsonb;
  select caso_id,agricultor_id into strict caso,agricultor from canal_conversaciones where sesion='prueba' and canal_conversaciones.chat='999@lid';
  assert (select telefono is null and consentimiento_at is not null from agricultores where id=agricultor);
  assert (select count(*)=1 from ofertas where caso_id=caso);
  estado := base || jsonb_build_object('acuerdo',acuerdo);
  perform canal_confirmar_turno('prueba',chat,'dos',1,estado,'{"texto":"guardado"}');
  estado := estado || '{"liquidacion":{"confirmadaPorAgricultor":true,"totalPagado":2851200},"conciliacion":{"netoEsperado":2937600}}';
  perform canal_confirmar_turno('prueba',chat,'tres',2,estado,'{"texto":"conciliado"}');
  perform canal_confirmar_turno('prueba',chat,'cuatro',3,estado || '{"escenario":{"flete":250000}}','{"texto":"variante"}');
  assert (select count(*)=1 from acuerdos where caso_id=caso and datos=acuerdo);
  assert (select count(*)=1 from liquidaciones where caso_id=caso and confirmada);
  assert (select count(*)=1 from observaciones where caso_id=caso);
  assert (select count(*)=8 from mensajes where caso_id=caso);
  assert (select c.estado='revisado' from casos c where c.id=caso);
  assert (select id=caso from canal_caso_activo(agricultor));
  assert canal_leer_turno('otra',chat,'uno')='{"version":0}'::jsonb;
  assert canal_leer_turno('prueba','otro','uno')='{"version":0}'::jsonb;
  begin
    perform canal_confirmar_turno('prueba',chat,'fallido',4,estado || '{"acuerdo":{"version":2,"oferta":{}}}','{}');
    raise exception 'Debió fallar al faltar volumen';
  exception when not_null_violation then null;
  end;
  assert (select count(*)=1 from ofertas where caso_id=caso);
  assert (canal_leer_turno('prueba',chat,'fallido')->>'version')::int=4;
end;
$$;
rollback;
