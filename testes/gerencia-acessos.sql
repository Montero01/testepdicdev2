-- Não grava nem simula objetos em storage.objects. Testa RPCs e os predicados
-- RESTRICTIVE reais sobre registros hipotéticos; reservas têm rollback integral.
begin;
set local statement_timeout='45s';
set local lock_timeout='3s';
set local plpgsql.check_asserts=on;
select set_config('management_test.allowed',(select jsonb_agg(u.id order by u.id)::text from auth.users u join public.profiles p on p.id=u.id where lower(u.email)in('gabrielmonteiro@pdicde.com','kilzekrauss@pdicde.com','daniellearaujo@pdicde.com','rose@pdicde.com','deborafortes@pdicde.com')),true);
select set_config('management_test.others',(select jsonb_agg(p.id order by p.id)::text from public.profiles p where not exists(select 1 from pdi_management_test_private.allowed_users a where a.profile_id=p.id)),true);
select set_config('management_test.storage_before',(select md5(coalesce(jsonb_agg(to_jsonb(o)order by o.id)::text,'[]'))from storage.objects o),true);
select set_config('management_test.events_before',(select count(*)::text from pdi_management_test_private.file_events),true);
do $schema$
begin
 assert(select count(*)=5 from pdi_management_test_private.allowed_users);
 assert(select not public and file_size_limit=6291456 and versioning_status='DISABLED'from storage.buckets where id='pdi-gerencia-cartoes-teste'),'Bucket privado e sem versões históricas';
 assert exists(select 1 from pg_policies where schemaname='storage'and tablename='objects'and policyname='gerencia_test_object_guard'and permissive='RESTRICTIVE'and cmd='ALL'and roles='{public}');
 assert exists(select 1 from pg_policies where schemaname='storage'and tablename='objects'and policyname='gerencia_test_no_delete'and permissive='RESTRICTIVE'and cmd='DELETE');
 assert not has_function_privilege('anon','public.pdi_management_context()','EXECUTE');
 assert not has_function_privilege('anon','public.pdi_management_upload_begin(text)','EXECUTE');
 assert not has_function_privilege('anon','public.pdi_management_upload_finish(uuid,boolean)','EXECUTE');
 assert not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'and p.proname in('pdi_management_context','pdi_management_upload_begin','pdi_management_upload_finish')and p.prosecdef),'Wrappers públicos sem privilégio elevado';
end$schema$;
set local role authenticated;
do $access$
declare allowed_ids jsonb:=current_setting('management_test.allowed')::jsonb;other_ids jsonb:=current_setting('management_test.others')::jsonb;
 actor uuid;first_actor uuid:=(allowed_ids->>0)::uuid;second_actor uuid:=(allowed_ids->>1)::uuid;ctx jsonb;before_file jsonb;lease jsonb;meta jsonb;finished jsonb;bad jsonb;
 read_guard text;write_guard text;delete_guard text;permission boolean;
begin
 assert jsonb_array_length(allowed_ids)=5 and jsonb_array_length(other_ids)>0;
 select qual,with_check into read_guard,write_guard from pg_policies where schemaname='storage'and tablename='objects'and policyname='gerencia_test_object_guard';
 select qual into delete_guard from pg_policies where schemaname='storage'and tablename='objects'and policyname='gerencia_test_no_delete';
 for actor in select value::uuid from jsonb_array_elements_text(allowed_ids)loop
  perform set_config('request.jwt.claim.sub',actor::text,true);
  assert pdi_management_test_private.allowed();ctx:=public.pdi_management_context();
  assert(ctx->>'allowed')::boolean and ctx->>'bucket'='pdi-gerencia-cartoes-teste'and ctx->>'path'='previsao/atual.bin';
  execute 'select('||read_guard||')from(values($1::text,$2::text,$3::jsonb))as objects(bucket_id,name,user_metadata)'into permission using 'pdi-gerencia-cartoes-teste','previsao/atual.bin','{}'::jsonb;
  assert permission,'Os cinco acessam o mesmo caminho';
  execute 'select('||read_guard||')from(values($1::text,$2::text,$3::jsonb))as objects(bucket_id,name,user_metadata)'into permission using 'pdi-gerencia-cartoes-teste','outro-arquivo.xlsx','{}'::jsonb;
  assert not permission,'Nem autorizados criam segundo caminho';
  execute 'select('||delete_guard||')from(values($1::text))as objects(bucket_id)'into permission using 'pdi-gerencia-cartoes-teste';
  assert not permission,'Nenhum usuário exclui o original antes de substituir';
 end loop;
 for actor in select value::uuid from jsonb_array_elements_text(other_ids)loop
  perform set_config('request.jwt.claim.sub',actor::text,true);
  assert not pdi_management_test_private.allowed(),'Outros perfis, inclusive master/diretoria, não herdam acesso';
  assert public.pdi_management_context()='{"allowed":false}'::jsonb;
  execute 'select('||read_guard||')from(values($1::text,$2::text,$3::jsonb))as objects(bucket_id,name,user_metadata)'into permission using 'pdi-gerencia-cartoes-teste','previsao/atual.bin','{}'::jsonb;
  assert not permission,'Gate restritivo bloqueia mesmo as políticas globais permissivas';
  begin perform public.pdi_management_upload_begin(null);raise exception 'Usuário não autorizado reservou envio';exception when insufficient_privilege then null;end;
 end loop;
 perform set_config('request.jwt.claim.sub',first_actor::text,true);ctx:=public.pdi_management_context();before_file:=ctx->'file';
 lease:=public.pdi_management_upload_begin(ctx->'file'->>'revision');
 meta:=jsonb_build_object('original_name','Previsão.xls','file_size',1234,'sha256',repeat('a',64),'uploaded_by',first_actor,'upload_token',lease->>'token');
 assert pdi_management_test_private.upload_allowed(meta),'Metadados válidos autorizam o upload reservado';
 execute 'select('||write_guard||')from(values($1::text,$2::text,$3::jsonb))as objects(bucket_id,name,user_metadata)'into permission using 'pdi-gerencia-cartoes-teste','previsao/atual.bin',meta;
 assert permission;
 for bad in select value from jsonb_array_elements(jsonb_build_array(meta||'{"rows":[{"valor":123}]}'::jsonb,meta||'{"file_size":0}'::jsonb,meta||'{"file_size":6291457}'::jsonb,meta||'{"file_size":1.5}'::jsonb,meta||'{"sha256":"inválido"}'::jsonb,meta||'{"original_name":"teste.csv"}'::jsonb,meta||'{"original_name":"pasta/teste.xls"}'::jsonb,meta||jsonb_build_object('upload_token',gen_random_uuid()),meta||jsonb_build_object('uploaded_by',second_actor)))loop
  assert not pdi_management_test_private.upload_allowed(bad),'Metadados fora do contrato são recusados, inclusive linhas financeiras';
 end loop;
 perform set_config('request.jwt.claim.sub',second_actor::text,true);
 assert not pdi_management_test_private.upload_allowed(meta||jsonb_build_object('uploaded_by',second_actor));
 begin perform public.pdi_management_upload_begin(ctx->'file'->>'revision');raise exception 'Permitiu dois envios simultâneos';exception when serialization_failure then null;end;
 begin perform public.pdi_management_upload_finish((lease->>'token')::uuid,false);raise exception 'Outro usuário liberou a reserva';exception when serialization_failure then null;end;
 perform set_config('request.jwt.claim.sub',first_actor::text,true);
 finished:=public.pdi_management_upload_finish((lease->>'token')::uuid,false);
 assert not(finished->>'saved')::boolean and finished->'file'is not distinct from before_file,'Falha sem upload mantém o arquivo anterior';
 assert not pdi_management_test_private.upload_allowed(meta),'Token finalizado não autoriza reenvio';
 begin perform public.pdi_management_upload_begin('revisao-obsoleta');raise exception 'Aceitou substituir revisão obsoleta';exception when serialization_failure then null;end;
 begin perform pdi_management_test_private.file_info();raise exception 'Metadados privados acessíveis sem wrapper';exception when insufficient_privilege then null;end;
 begin insert into pdi_management_test_private.allowed_users(profile_id)values(gen_random_uuid());raise exception 'Usuário editou sua lista de autorização';exception when insufficient_privilege then null;end;
 execute 'select('||read_guard||')from(values($1::text,$2::text,$3::jsonb))as objects(bucket_id,name,user_metadata)'into permission using 'avatars','qualquer-arquivo','{}'::jsonb;
 assert permission,'O novo gate não altera buckets existentes';
end$access$;
set local role anon;
do $anon$
begin
 perform set_config('request.jwt.claim.sub','',true);
 assert not pdi_management_test_private.allowed();
 assert not pdi_management_test_private.upload_allowed('{}'::jsonb);
 begin perform public.pdi_management_context();raise exception 'Anônimo chamou contexto gerencial';exception when insufficient_privilege then null;end;
 begin perform public.pdi_management_upload_begin(null);raise exception 'Anônimo reservou upload';exception when insufficient_privilege then null;end;
end$anon$;
reset role;
do $unchanged$
begin
 assert(select md5(coalesce(jsonb_agg(to_jsonb(o)order by o.id)::text,'[]'))=current_setting('management_test.storage_before')from storage.objects o),'Nenhum objeto Storage alterado por SQL';
 assert(select count(*)::text=current_setting('management_test.events_before')from pdi_management_test_private.file_events),'Sem auditoria fictícia de arquivo';
end$unchanged$;
select 'PASS: cinco identidades, demais perfis/anon negados, gates RLS, caminho único, metadados, reserva/conflito/revisão e nenhum objeto modificado' as resultado;
rollback;
