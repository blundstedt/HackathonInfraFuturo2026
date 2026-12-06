begin;
do $prueba$
declare
  uno uuid:=gen_random_uuid(); dos uuid:=gen_random_uuid(); clave text:='siembra-1';
  guardado jsonb; pagina jsonb; segunda jsonb; dato jsonb; n integer;
  base jsonb:='{"estado":"acordado","revision":1,"producto":"Pera","acuerdos":[{"version":1,"fecha":"2025-01-03","oferta":{"producto":"Pera","comprador":"Valle"}}],"ofertas":[],"entregas":[],"liquidaciones":[],"pagos":[{"fecha":"2026-04-04"}]}';
begin
  insert into public.agricultores(id,telefono,consentimiento_at) values(uno,'+19996660001',now()),(dos,'+19996660002',now());
  perform public.comercial_importar(uno,true),public.comercial_importar(dos,true);
  guardado:=public.temporada_guardar_plan('panel',uno::text,clave,'pera','{"hectareas":2}','{"estado":"faltan_datos"}');
  assert guardado->>'ok'='true';
  assert public.temporada_guardar_plan('whatsapp',uno::text,clave,'pera','{"hectareas":2}','{}')=guardado;
  assert public.temporada_guardar_plan('panel',uno::text,clave,'pera','{"hectareas":3}','{}')->>'codigo'='conflict';
  assert public.temporada_leer_plan('whatsapp',uno::text,(guardado#>>'{valor,id}')::uuid)=guardado;
  assert public.temporada_leer_plan('panel',dos::text,(guardado#>>'{valor,id}')::uuid)->>'codigo'='not_found';
  assert public.temporada_guardar_plan('simulador',uno::text,clave,'pera','{}','{}')->>'codigo'='no_auth';
  assert not has_function_privilege('anon','public.temporada_leer_plan(text,text,uuid)','EXECUTE');
  assert not has_table_privilege('authenticated','public.planes_temporada','SELECT');
  for n in 1..4 loop
    dato:=base||jsonb_build_object('id','caso-'||n);
    insert into public.casos_v2(ambito,sujeto,agricultor_id,id,revision,datos,actualizado_en,creado_en,estado)
    values('real',(case when n<4 then uno else dos end)::text,case when n<4 then uno else dos end,'caso-'||n,1,dato,'2027-01-01','2024-01-01','acordado');
  end loop;
  pagina:=public.temporada_listar('panel',uno::text,'{"producto":"pera","comprador":"Valle","desde":"2026-04-01","hasta":"2026-04-30","limite":2}');
  assert jsonb_array_length(pagina#>'{valor,casos}')=2 and pagina#>>'{valor,cursor}'='caso-2';
  segunda:=public.temporada_listar('whatsapp',uno::text,jsonb_build_object('cursor',pagina#>>'{valor,cursor}','limite',2));
  assert jsonb_array_length(segunda#>'{valor,casos}')=1 and segunda#>>'{valor,casos,0,id}'='caso-3' and not (segunda->'valor' ? 'cursor');
  assert jsonb_array_length(public.temporada_listar('panel',uno::text,'{"desde":"2027-01-01"}')#>'{valor,casos}')=0;
  assert jsonb_array_length(public.temporada_listar('panel',dos::text,'{}')#>'{valor,casos}')=1;
  update public.agricultores set consentimiento_at=null where id=uno;
  assert not exists(select from public.planes_temporada where titular=uno);
  assert public.temporada_leer_plan('panel',uno::text,(guardado#>>'{valor,id}')::uuid)->>'codigo'='no_auth';
end $prueba$;
rollback;
