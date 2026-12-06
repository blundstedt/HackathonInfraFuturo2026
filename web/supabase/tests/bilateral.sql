-- Contrato de la credencial pública y permisos de cada actor. Todos los datos son sintéticos.
begin;
insert into public.agricultores(id,telefono,consentimiento_at) values
  ('91422025-4b6f-4e01-bb0e-c3568e490126','+12025550126',now()),
  ('91422025-4b6f-4e01-bb0e-c3568e490127','+12025550127',now());
insert into public.comercial_sujetos(agricultor_id,migrado_en,habilitado,conteos)
  select id,now(),true,'{}' from public.agricultores where telefono in ('+12025550126','+12025550127');
insert into public.casos_v2(ambito,sujeto,agricultor_id,id,revision,datos,actualizado_en,creado_en,estado)
  select 'real',id::text,id,'trato',1,
    '{"id":"trato","revision":1,"estado":"acordado","producto":"zapallo","cantidadKg":{"valor":180},"acuerdos":[{"id":"a","version":1,"oferta":{"comprador":"Ensayo","precio":{"valor":250,"evidenciaId":"privado"},"unidad":"kg","fechaPago":"2026-12-20"}}],"notas":"privadas"}',
    now(),now(),'acordado' from public.agricultores where telefono='+12025550126';
set local role service_role;
do $$
declare
  s constant text:='91422025-4b6f-4e01-bb0e-c3568e490126';
  otro constant text:='91422025-4b6f-4e01-bb0e-c3568e490127';
  h constant text:=repeat('e',64);
  p constant jsonb:='{"tipo":"proponer","propuesta":"Otra fecha"}';
  r jsonb;
  d jsonb;
  f record;
begin
  for f in select oid from pg_proc where pronamespace='public'::regnamespace and proname like 'bilateral_%' loop
    assert not has_function_privilege('anon',f.oid,'execute') and not has_function_privilege('authenticated',f.oid,'execute');
    assert has_function_privilege('service_role',f.oid,'execute');
  end loop;
  assert not has_table_privilege('service_role',(select oid from pg_class where relname='bilateral' and relnamespace=(select oid from pg_namespace where nspname='comercial_privado')),'select');
  assert public.bilateral_emitir('simulador',s,'trato','a',1,array['precio'],h)->>'codigo'='not_found';
  assert public.bilateral_emitir('panel',otro,'trato','a',1,array['precio'],h)->>'codigo'='not_found';
  assert public.bilateral_emitir('panel',s,'trato','a',2,array['precio'],h)->>'codigo'='conflict';
  assert public.bilateral_emitir('panel',s,'trato','a',1,array['notas'],h)->>'codigo'='invalid';
  assert public.bilateral_emitir('panel',s,'trato','a',1,array['precio','precio'],h)->>'codigo'='invalid';
  r:=public.bilateral_emitir('panel',s,'trato','a',1,array['precio'],repeat('a',64));
  assert r->>'ok'='true';
  assert r=public.bilateral_emitir('panel',s,'trato','a',1,array['precio'],repeat('a',64));
  assert public.bilateral_emitir('whatsapp',s,'trato','a',1,array['producto','precio'],h)->>'ok'='true';
  assert public.bilateral_consultar(repeat('a',64))->>'codigo'='not_found';
  assert (public.bilateral_consultar(h)->'valor')-'expiraEn'='{"producto":"zapallo","precio":{"clp":250,"unidad":"kg"},"version":1}';
  assert public.bilateral_responder(h,'{"tipo":"aceptar","otro":"x"}')->>'codigo'='invalid';
  assert public.bilateral_respuesta('panel',s,'trato','a',1)->'valor'='null';
  r:=public.bilateral_responder(h,p);
  assert r->>'ok'='true' and r#>'{valor,decision}'=p;
  assert r=public.bilateral_responder(h,p);
  assert public.bilateral_responder(h,'{"tipo":"aceptar"}')->>'codigo'='conflict';
  assert public.bilateral_emitir('panel',s,'trato','a',1,array['precio'],repeat('a',64))->>'codigo'='conflict';
  assert public.bilateral_respuesta('panel',otro,'trato','a',1)->>'codigo'='not_found';
  assert public.bilateral_decidir('panel',otro,'trato','a',1,true)->>'codigo'='not_found';
  d:=public.bilateral_decidir('whatsapp',s,'trato','a',1,true);
  assert d#>>'{valor,aceptar}'='true' and d#>>'{valor,version}'='1';
  assert d=public.bilateral_decidir('panel',s,'trato','a',1,true);
  assert public.bilateral_decidir('panel',s,'trato','a',1,false)->>'codigo'='conflict';
  assert public.bilateral_respuesta('panel',s,'trato','a',1)#>'{valor,decisionAgricultor}'=d->'valor';
  assert public.bilateral_consultar(h)#>'{valor,respuesta}'=r->'valor';
end $$;
reset role;
do $$
declare
  s constant text:='91422025-4b6f-4e01-bb0e-c3568e490126';
  h constant text:=repeat('d',64);
begin
  assert (select datos#>>'{acuerdos,0,oferta,precio,valor}'='250' and revision=1 from public.casos_v2 where sujeto=s);
  update public.casos_v2 set datos=jsonb_set(datos,'{acuerdos}',(datos->'acuerdos')||'{"id":"a","version":2}'::jsonb) where sujeto=s;
  assert public.bilateral_consultar(repeat('e',64))->>'codigo'='not_found';
  assert public.bilateral_respuesta('panel',s,'trato','a',1)#>>'{valor,decisionAgricultor,aceptar}'='true';
  assert public.bilateral_emitir('panel',s,'trato','a',2,array['producto'],h)->>'ok'='true';
  update public.agricultores set consentimiento_at=null where id=s::uuid;
  assert public.bilateral_emitir('panel',s,'trato','a',2,array['producto'],h)->>'codigo'='not_found';
  update public.agricultores set consentimiento_at=now() where id=s::uuid;
  assert public.bilateral_consultar(h)->>'codigo'='not_found';
  assert public.bilateral_emitir('panel',s,'trato','a',2,array['producto'],h)->>'ok'='true';
  update comercial_privado.bilateral set expira_en=now()-interval '1 second' where digest=h;
  assert public.bilateral_consultar(h)->>'codigo'='not_found';
  perform public.bilateral_purgar();
  assert not exists(select from comercial_privado.bilateral where sujeto=s and version=2);
  assert public.bilateral_emitir('panel',s,'trato','a',2,array['producto'],h)->>'ok'='true';
  assert public.bilateral_responder(h,'{"tipo":"aceptar"}')->>'ok'='true';
  update comercial_privado.bilateral set expira_en=now()-interval '1 second' where digest=h;
  perform public.bilateral_purgar();
  assert exists(select from comercial_privado.bilateral where sujeto=s and version=2 and digest is null and respuesta is not null);
  delete from public.agricultores where id=s::uuid;
  assert not exists(select from comercial_privado.bilateral where sujeto=s);
end $$;
rollback;
