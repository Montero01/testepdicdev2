-- Executar sob postgres. Nenhum lançamento ou evento de teste permanece.
begin;
set local statement_timeout='45s';
set local lock_timeout='3s';
set local plpgsql.check_asserts=on;
select set_config('pcp_errors.pcp',(select id::text from public.profiles where lower(btrim(position))='pcp'order by id limit 1),true);
select set_config('pcp_errors.pcp2',(select id::text from public.profiles where lower(btrim(position))='pcp'and id::text<>current_setting('pcp_errors.pcp')order by id limit 1),true);
select set_config('pcp_errors.seller',(select id::text from public.profiles where position='Consultor(a) de Vendas'order by id limit 1),true);
select set_config('pcp_errors.seller2',(select id::text from public.profiles where position='Consultor(a) de Vendas'and id::text<>current_setting('pcp_errors.seller')order by id limit 1),true);
select set_config('pcp_errors.admin',(select id::text from public.profiles where is_master order by id limit 1),true);
select set_config('pcp_errors.rod',(select id::text from public.profiles where full_name='Rodrigo F. L. Campos'),true);
select set_config('pcp_errors.id',gen_random_uuid()::text,true);
-- Datas históricas reservadas apenas dentro desta transação de teste.
do $test$
declare p uuid:=current_setting('pcp_errors.pcp')::uuid;p2 uuid:=current_setting('pcp_errors.pcp2')::uuid;
 s uuid:=current_setting('pcp_errors.seller')::uuid;s2 uuid:=current_setting('pcp_errors.seller2')::uuid;
 item uuid:=current_setting('pcp_errors.id')::uuid;
begin
 assert p is not null and p2 is not null and s is not null and s2 is not null;
 assert not exists(select 1 from public.pdi_pcp_daily where work_date between '2020-01-02'and'2020-01-03'),'Datas de teste sem dados reais';
 perform set_config('request.jwt.claim.sub',p::text,true);
 insert into public.pdi_pcp_daily(id,pcp_id,work_date,seller_id,order_numbers,m2_analyzed,m2_saved,error_type,error_description)
 values(item,p,'2020-01-02',s,array['998888770001'],10,2,'incorrect_dimensions','Medida corrigida antes do corte');
 insert into public.pdi_pcp_daily(pcp_id,work_date,seller_id,order_numbers,m2_analyzed,m2_saved,error_type)
 values(p,'2020-01-02',s,array['998888770002'],10,3,'color_wrong'),
 (p,'2020-01-02',s,array['998888770001'],10,4,'incorrect_dimensions'),
 (p2,'2020-01-03',s,array['998888770001'],10,2,'thickness_wrong'),
 (p,'2020-01-02',s,array['998888770003'],20,5,'none'),
 (p,'2020-01-02',s,array['998888770004'],5,1,null),
 (p,'2020-01-02',s2,array['998888770005'],2,0,'attachment_missing_info');
 -- Mesmo pedido/dia/vendedor/áreas, entre PCPs: o índice garante o mérito inicial.
 begin
  insert into public.pdi_pcp_daily(pcp_id,work_date,seller_id,order_numbers,m2_analyzed,m2_saved,error_type)
  values(p2,'2020-01-02',s,array['998888770001'],10,2,'color_wrong');
  raise exception 'Aceitou duplicata entre PCPs';
 exception when unique_violation then null;end;
 begin
  insert into public.pdi_pcp_daily(pcp_id,work_date,seller_id,order_numbers,m2_analyzed,m2_saved)
  values(p2,'2020-01-02',s,array['00998888770001'],10,2);
  raise exception 'Aceitou duplicata com zeros à esquerda';
 exception when unique_violation then null;end;
 begin
  insert into public.pdi_pcp_daily(pcp_id,work_date,seller_id,order_numbers,m2_analyzed,m2_saved,error_type)
  values(p,'2020-01-02',s,array['998888770006'],10,2,'invalid');
  raise exception 'Aceitou tipo inválido';
 exception when invalid_parameter_value then null;end;
 begin
  insert into public.pdi_pcp_daily(pcp_id,work_date,seller_id,order_numbers,m2_analyzed,m2_saved,error_description)
  values(p,'2020-01-02',s,array['998888770006'],10,2,repeat('x',1001));
  raise exception 'Aceitou descrição excessiva';
 exception when invalid_parameter_value then null;end;
end$test$;
set local role authenticated;
do $test$
declare p uuid:=current_setting('pcp_errors.pcp')::uuid;s uuid:=current_setting('pcp_errors.seller')::uuid;
 item uuid:=current_setting('pcp_errors.id')::uuid;r jsonb;a jsonb;d jsonb;before_count bigint;
begin
 perform set_config('request.jwt.claim.sub',p::text,true);
 assert exists(select 1 from public.pdi_pcp_daily where id=item and error_type='incorrect_dimensions'and error_description='Medida corrigida antes do corte'),'PCP lê os novos campos próprios';
 begin
  perform pdi_performance_private.pcp_seller_metrics('2020-01-02','2020-01-03',null);
  raise exception 'PCP acessou indicadores de vendedores';
 exception when insufficient_privilege then null;end;
 begin
  update public.pdi_pcp_daily set error_description='Alteração do próprio PCP',edit_reason='Alteração do próprio PCP'where id=item;
  -- RLS pode recusar por erro ou filtrar a linha, ambos impedem a edição.
  assert not found,'PCP não corrige o registro';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',current_setting('pcp_errors.admin'),true);
 d:=public.pdi_pcp_dashboard('2020-01-02','2020-01-03',null);r:=d->'seller_metrics';
 assert(r->'summary'->>'reviews')::int=7 and(r->'summary'->>'error_count')::int=5;
 assert(r->'summary'->>'error_saved_m2')::numeric=11,'Erros em m² usam somente salvo com erro selecionado';
 assert(r->'summary'->>'unclassified_count')::int=1,'Histórico desconhecido não vira erro';
 select x into a from jsonb_array_elements(r->'ranking')x where x->>'seller_id'=s::text;
 assert(a->>'reviews')::int=6 and(a->>'orders')::int=4 and(a->>'active_days')::int=2;
 assert(a->>'analyzed')::numeric=65 and(a->>'saved')::numeric=17;
 assert(a->>'avg_reviews')::numeric=3 and(a->>'avg_errors')::numeric=2;
 assert(a->>'avg_analyzed')::numeric=32.5 and(a->>'avg_saved')::numeric=8.5;
 assert(a->>'avg_error_saved_m2')::numeric=5.5 and a->'main_error_types'='["incorrect_dimensions"]'::jsonb;
 assert(a->>'error_rate_percent')::numeric=80,'Sem classificação não entra no denominador da taxa';
 assert jsonb_array_length(r->'seller_daily')=3 and jsonb_array_length(r->'daily')=2;
 assert(d->>'total_m2')::numeric=17 and(d->>'entry_count')::int=7,'Indicadores originais preservados';
 d:=public.pdi_pcp_dashboard('2020-01-02','2020-01-03',p);r:=d->'seller_metrics';
 assert(r->'summary'->>'reviews')::int=6 and(r->'summary'->>'error_saved_m2')::numeric=9,'Filtro de PCP afeta também vendedores';
 d:=public.pdi_pcp_dashboard('2020-01-03','2020-01-03',null);r:=d->'seller_metrics';
 assert(r->'summary'->>'reviews')::int=1 and(r->'summary'->>'error_saved_m2')::numeric=2,'Filtro de datas aplicado';
 r:=public.pdi_performance_export('pcp_m2','2020-01-02','2020-01-03',null,null,null,false);
 assert exists(select 1 from jsonb_array_elements(r->'rows')x where x->'data'->>'id'=item::text and x->'data'->>'error_type'='incorrect_dimensions'and x->'data'->>'error_description'='Medida corrigida antes do corte'),'CSV inclui tipo e descrição';
 perform set_config('request.jwt.claim.sub',current_setting('pcp_errors.rod'),true);
 update public.pdi_pcp_daily set error_description='Conferida medida corrigida',edit_reason='Complemento da descrição para auditoria'where id=item;
 assert found,'Rodrigo consegue complementar somente a descrição';
 perform set_config('request.jwt.claim.sub',current_setting('pcp_errors.admin'),true);
 assert exists(select 1 from public.pdi_performance_audit where entry_id=item and action='UPDATE'and actor_id=current_setting('pcp_errors.rod')::uuid and before_data->>'error_description'='Medida corrigida antes do corte'and after_data->>'error_description'='Conferida medida corrigida'),'Auditoria preserva autor, antes e depois';
 perform set_config('request.jwt.claim.sub',current_setting('pcp_errors.rod'),true);
 -- Correção também não pode colidir com o atendimento creditado primeiro.
 begin
  update public.pdi_pcp_daily set m2_saved=2,edit_reason='Teste de duplicidade em correção'where work_date='2020-01-02'and seller_id=s and order_numbers=array['998888770001']and m2_saved=4;
  raise exception 'Correção aceitou duplicata';
 exception when unique_violation then null;end;
 -- Empate de categoria: ambos os principais erros devem aparecer.
 update public.pdi_pcp_daily set error_type='color_wrong',edit_reason='Teste de empate entre categorias'where work_date='2020-01-03'and seller_id=s;
 r:=pdi_performance_private.pcp_seller_metrics('2020-01-02','2020-01-03',null);
 select x into a from jsonb_array_elements(r->'ranking')x where x->>'seller_id'=s::text;
 assert a->'main_error_types'='["color_wrong", "incorrect_dimensions"]'::jsonb,'Empate preserva ambas as categorias';
 -- Exclusão gerencial preserva auditoria e sai dos indicadores, sem tocar desperdício.
 perform set_config('request.jwt.claim.sub',current_setting('pcp_errors.admin'),true);
 perform pdi_performance_private.delete_performance('pcp_m2','daily',item,'Exclusão de teste preservando o histórico');
 r:=pdi_performance_private.pcp_seller_metrics('2020-01-02','2020-01-03',null);
 assert(r->'summary'->>'reviews')::int=6,'Item excluído deixa os rankings';
 assert exists(select 1 from public.pdi_performance_audit where entry_id=item and after_data->>'is_deleted'='true'),'Registro excluído permanece no log';
end$test$;
-- Todas as nove categorias são aceitas sob o perfil real de PCP; as antigas são recusadas.
do $categories$
declare p uuid:=current_setting('pcp_errors.pcp')::uuid;s uuid:=current_setting('pcp_errors.seller')::uuid;
 category text;i int:=0;item uuid;unassigned_id uuid;
begin
 perform set_config('request.jwt.claim.sub',p::text,true);
 foreach category in array array['attachment_missing_info','attachment_illegible','color_wrong','thickness_wrong','attachment_missing','finishing_missing','incorrect_dimensions','commercial_project_typo','existing_project_unassigned']loop
  i:=i+1;item:=gen_random_uuid();
  insert into public.pdi_pcp_daily(id,pcp_id,work_date,seller_id,order_numbers,m2_analyzed,m2_saved,error_type)
  values(item,p,pdi_performance_private.today_manaus(),s,array['9988887799'||lpad(i::text,2,'0')],1,0,category);
  assert exists(select 1 from public.pdi_pcp_daily where id=item and error_type=category),'Categoria aceita no atendimento';
 end loop;
 unassigned_id:=gen_random_uuid();
 insert into public.pdi_pcp_daily(id,pcp_id,work_date,seller_id,order_numbers,m2_analyzed,m2_saved)
 values(unassigned_id,p,pdi_performance_private.today_manaus(),s,array['998888779999'],1,0);
 assert exists(select 1 from public.pdi_pcp_daily where id=unassigned_id and error_type is null),'Novo atendimento pode ficar Não atribuído';
 foreach category in array array['measurement','color','thickness','other']loop
  begin
   insert into public.pdi_pcp_daily(pcp_id,work_date,seller_id,order_numbers,m2_analyzed,m2_saved,error_type)
   values(p,pdi_performance_private.today_manaus(),s,array['998888779998'],1,0,category);
   raise exception 'Categoria antiga foi aceita: %',category;
  exception when invalid_parameter_value then null;end;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('pcp_errors.rod'),true);
 update public.pdi_pcp_daily set error_type=null,edit_reason='Retorno de categoria para Não atribuído'where id=item;
 assert found,'Supervisão pode devolver uma classificação a Não atribuído';
 assert exists(select 1 from public.pdi_pcp_daily where id=item and error_type is null);
end$categories$;
rollback;
