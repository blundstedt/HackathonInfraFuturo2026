begin;
set local role service_role;
do $$
declare grupo text; umbral integer; v_clave text;
begin
  foreach grupo in array array['lectura','escritura','confirmacion'] loop
    v_clave := encode(sha256(convert_to('prueba-'||grupo,'UTF8')),'hex');
    umbral := case grupo when 'lectura' then 180 when 'escritura' then 40 else 60 end;
    for i in 1..umbral loop
      if not public.panel_reservar_cuota(v_clave,grupo) then raise exception 'Cuota prematura %',grupo; end if;
    end loop;
    if public.panel_reservar_cuota(v_clave,grupo) then raise exception 'Cuota excedida %',grupo; end if;
    update public.chat_limite set ventana_inicio=statement_timestamp()-interval '11 minutes' where chat_limite.clave=v_clave;
    if not public.panel_reservar_cuota(v_clave,grupo) then raise exception 'Ventana no liberada'; end if;
  end loop;
end $$;
rollback;
