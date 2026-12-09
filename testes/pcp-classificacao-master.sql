-- Fixtures, classificações e logs de teste são revertidos integralmente.
begin;
set local statement_timeout='45s';
set local plpgsql.check_asserts=on;
select set_config('pcp_classify.pcp',(select id::text from public.profiles where lower(btrim(position))='pcp'order by id limit 1),true);
select set_config('pcp_classify.master',(select id::text from public.profiles where lower(email)='gabrielmonteiro@pdicde.com'and is_master),true);
select set_config('pcp_classify.seller',(select id::text from public.profiles where position='Consultor(a) de Vendas'order by id limit 1),true);
set local role authenticated;
do $test$
declare item uuid:=gen_random_uuid();r jsonb;ctx jsonb;before_data jsonb;after_data jsonb;
 p uuid:=current_setting('pcp_classify.pcp')::uuid;master_id uuid:=current_setting('pcp_classify.master')::uuid;
begin
 assert p is not null and master_id is not null;
 perform set_config('request.jwt.claim.sub',p::text,true);
 insert into public.pdi_pcp_daily(id,pcp_id,work_date,seller_id,order_numbers,m2_analyzed,m2_saved,error_description)
 values(item,p,pdi_performance_private.today_manaus(),current_setting('pcp_classify.seller')::uuid,array['998888771122'],10,1,'Descrição original');
 assert not(public.pdi_desempenho_context()->>'can_classify_errors')::boolean,'PCP não ganha correção posterior';
 begin
  perform public.pdi_pcp_error_classify(item,1,'color_wrong','Alteração sem acesso','Teste de permissão do colaborador');
  raise exception 'PCP alterou classificação posterior';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',master_id::text,true);
 ctx:=public.pdi_desempenho_context();
 assert(ctx->>'can_classify_errors')::boolean and not(ctx->>'can_correct')::boolean,'Master pode classificar sem ganhar correção operacional';
 select jsonb_build_object('pcp',pcp_id,'date',work_date,'seller',seller_id,'orders',order_numbers,'analyzed',m2_analyzed,'saved',m2_saved,'created_at',created_at,'created_by',created_by)into before_data from public.pdi_pcp_daily where id=item;
 begin
  update public.pdi_pcp_daily set m2_saved=2,edit_reason='Tentativa de correção operacional'where id=item;
  assert not found,'Update operacional segue negado por RLS';
 exception when insufficient_privilege then null;end;
 r:=public.pdi_pcp_error_classify(item,1,'color_wrong','Cor conferida com o pedido','Revisão individual solicitada pelo master');
 assert(r->>'revision')::int=2;
 select jsonb_build_object('pcp',pcp_id,'date',work_date,'seller',seller_id,'orders',order_numbers,'analyzed',m2_analyzed,'saved',m2_saved,'created_at',created_at,'created_by',created_by)into after_data from public.pdi_pcp_daily where id=item;
 assert before_data=after_data,'RPC mantém dados operacionais e origem';
 assert exists(select 1 from public.pdi_performance_audit a where a.entry_id=item and a.action='UPDATE'and a.actor_id=master_id and a.before_data->>'error_type'is null and a.after_data->>'error_type'='color_wrong'),'Auditoria identifica o master';
 begin
  perform public.pdi_pcp_error_classify(item,1,'thickness_wrong',null,'Teste de revisão desatualizada');
  raise exception 'Revisão obsoleta aceita';
 exception when serialization_failure then null;end;
 begin
  perform public.pdi_pcp_error_classify(item,2,'other',null,'Teste de categoria antiga rejeitada');
  raise exception 'Categoria antiga aceita';
 exception when invalid_parameter_value then null;end;
 begin
  perform public.pdi_pcp_error_classify(item,2,'color_wrong',repeat('a',1001),'Teste de descrição excessiva');
  raise exception 'Descrição excessiva aceita';
 exception when invalid_parameter_value then null;end;
 begin
  perform public.pdi_pcp_error_classify(item,2,null,null,'curta');
  raise exception 'Justificativa curta aceita';
 exception when invalid_parameter_value then null;end;
 r:=public.pdi_pcp_error_classify(item,2,null,'Retorno para revisar','Retorno explícito a Não atribuído');
 assert(r->>'revision')::int=3;
 assert exists(select 1 from public.pdi_pcp_daily where id=item and error_type is null and m2_saved=1 and error_description='Retorno para revisar');
 perform set_config('request.jwt.claim.sub','',true);
 begin
  perform public.pdi_pcp_error_classify(item,3,'color_wrong',null,'Teste sem sessão autenticada');
  raise exception 'Requisição sem sessão aceita';
 exception when insufficient_privilege then null;end;
end$test$;
rollback;
