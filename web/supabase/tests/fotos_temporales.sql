begin;
insert into public.agricultores(id,telefono,consentimiento_at) values
  ('10000000-0000-4000-8000-000000000011','+12025550161',now()),
  ('10000000-0000-4000-8000-000000000012','+12025550162',now());
insert into public.comercial_sujetos(agricultor_id,migrado_en,habilitado,conteos)
  select id,now(),true,'{}' from public.agricultores where telefono in ('+12025550161','+12025550162');
insert into public.canal_v2_memoria(ambito,sujeto,lease,lease_hasta,evento)
  select 'real',id::text,gen_random_uuid(),now()+interval '1 minute',repeat('b',64)
  from public.agricultores where telefono in ('+12025550161','+12025550162');

set local role service_role;
do $$
declare a constant text:='10000000-0000-4000-8000-000000000011';
declare b constant text:='10000000-0000-4000-8000-000000000012';
declare ref uuid;
begin
  ref:=public.canal_v2_foto_guardar(a,repeat('b',64),'image/jpeg','/9j/AA==');
  if ref is null or public.canal_v2_foto_guardar(a,repeat('b',64),'image/jpeg','/9j/AA==') is distinct from ref
    or public.canal_v2_foto_leer(a,ref)->>'base64' is distinct from '/9j/AA=='
    or public.canal_v2_foto_leer(b,ref) is not null
    or public.canal_v2_foto_guardar(a,repeat('a',64),'image/jpeg','/9j/AA==') is not null
    then raise exception 'Falló la autorización o idempotencia de la foto temporal'; end if;
  update public.canal_v2_fotos_temporales set vence=now()-interval '1 second' where sujeto=a;
  if public.canal_v2_foto_leer(a,ref) is not null then raise exception 'La foto vencida sigue accesible'; end if;
  if exists(select from public.canal_v2_fotos_temporales where sujeto=a) then raise exception 'La purga conservó los bytes'; end if;
  perform public.canal_v2_foto_guardar(a,repeat('b',64),'image/jpeg','/9j/AA==');
end $$;
reset role;
update public.agricultores set consentimiento_at=null where telefono='+12025550161';
do $$
begin
  if exists(select from public.canal_v2_fotos_temporales where sujeto='10000000-0000-4000-8000-000000000011')
    or has_function_privilege('authenticated','public.canal_v2_foto_leer(text,uuid)','execute')
    or has_table_privilege('anon','public.canal_v2_fotos_temporales','select')
    then raise exception 'La revocación o los permisos dejaron expuesta una foto'; end if;
end $$;
rollback;
