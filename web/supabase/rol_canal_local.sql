-- Solo para una base de desarrollo dedicada, creada con un propietario sin LOGIN.
-- Requiere psql -v rol_canal=<cuenta limitada> y ejecutar como propietario después de 0001..0003.
-- El backend puede invocar las dos operaciones atómicas. El propietario ejecuta su SQL fijo.
revoke create on schema public from public;
alter function public.canal_leer_turno(text,text,text) security definer;
alter function public.canal_confirmar_turno(text,text,text,bigint,jsonb,jsonb) security definer;
grant usage on schema public to :"rol_canal";
grant execute on function public.canal_leer_turno(text,text,text),
  public.canal_confirmar_turno(text,text,text,bigint,jsonb,jsonb) to :"rol_canal";
