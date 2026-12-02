-- Testes reais sob RLS. Fixtures temporárias e logs são integralmente revertidos.
begin;
set local statement_timeout='45s';
set local lock_timeout='3s';
set local plpgsql.check_asserts=on;
select set_config('pcp_test.pcp',(select p.id::text from public.profiles p where lower(btrim(p.position))='pcp'
 and not exists(select 1 from public.pdi_pcp_daily d where d.pcp_id=p.id and d.work_date=pdi_performance_private.today_manaus()and not d.is_deleted)
 and not exists(select 1 from public.pdi_pcp_waste w where w.pcp_id=p.id and w.work_date=pdi_performance_private.today_manaus()and not w.is_deleted)
 order by p.full_name limit 1),true);
select set_config('pcp_test.other_pcp',(select p.id::text from public.profiles p where lower(btrim(p.position))='pcp'and p.id::text<>current_setting('pcp_test.pcp')order by p.full_name limit 1),true);
select set_config('pcp_test.rod',(select id::text from public.profiles where full_name='Rodrigo F. L. Campos'),true);
select set_config('pcp_test.other_supervisor',(select id::text from public.profiles where role='supervisor'and full_name<>'Rodrigo F. L. Campos'order by full_name limit 1),true);
select set_config('pcp_test.admin',(select id::text from public.profiles where is_master order by full_name limit 1),true);
select set_config('pcp_test.seller',(select id::text from public.profiles where position='Consultor(a) de Vendas'order by full_name limit 1),true);
select set_config('pcp_test.seller2',(select id::text from public.profiles where position='Consultor(a) de Vendas'and id::text<>current_setting('pcp_test.seller')order by full_name limit 1),true);
set local role authenticated;
do $test$
declare pcp uuid:=current_setting('pcp_test.pcp')::uuid;other_pcp uuid:=current_setting('pcp_test.other_pcp')::uuid;
 rod uuid:=current_setting('pcp_test.rod')::uuid;admin_id uuid:=current_setting('pcp_test.admin')::uuid;
 other_supervisor uuid:=current_setting('pcp_test.other_supervisor')::uuid;
 seller uuid:=current_setting('pcp_test.seller')::uuid;seller2 uuid:=current_setting('pcp_test.seller2')::uuid;
 first_id uuid:=gen_random_uuid();second_id uuid:=gen_random_uuid();other_id uuid:=gen_random_uuid();waste_id uuid:=gen_random_uuid();
 today date:=pdi_performance_private.today_manaus();r jsonb;dash jsonb;ctx jsonb;n int;
begin
 assert pcp is not null and other_pcp is not null and rod is not null and admin_id is not null and seller is not null and seller2 is not null,'Fixtures autorizadas disponíveis';
 perform set_config('request.jwt.claim.sub',rod::text,true);
 assert pdi_performance_private.can_record_pcp_waste(),'Supervisão Rodrigo preservada';
 r:=public.pdi_pcp_waste_save(pcp,today,7,waste_id,null,'Reposições do teste de atendimento por pedido');
 assert r->>'entry_id'is null,'Desperdício permanece independente de atendimento';
 r:=public.pdi_pcp_waste_save(pcp,today,7,waste_id,null,'Reposições do teste de atendimento por pedido');
 assert(r->>'already_saved')::boolean,'Reenvio do desperdício é idempotente';
 perform set_config('request.jwt.claim.sub',pcp::text,true);
 ctx:=public.pdi_desempenho_context();
 assert jsonb_array_length(ctx->'sellers')>1,'Seletor de consultores disponível sob RLS do PCP';
 assert exists(select 1 from jsonb_array_elements(ctx->'sellers')s where s->>'id'=seller::text);
 assert not exists(select 1 from jsonb_array_elements(ctx->'sellers')s where s->>'id'=pcp::text),'Seletor não inclui cargos não vendedores';
 insert into public.pdi_pcp_daily(id,pcp_id,work_date,m2_analyzed,m2_saved,order_numbers,seller_id)
 values(first_id,pcp,today,2,1,array['990000001'],seller);
 assert exists(select 1 from public.pdi_pcp_daily where id=first_id and entry_kind='service'and seller_name_snapshot is not null and created_by=pcp);
 assert exists(select 1 from pdi_performance_private.pcp_day_totals(today,today,pcp)where not complete and m2_analyzed=2 and m2_wasted=7),'Primeiro atendimento parcial não fica bloqueado pelo desperdício prévio';
 insert into public.pdi_pcp_daily(id,pcp_id,work_date,m2_analyzed,m2_saved,order_numbers,seller_id)
 values(second_id,pcp,today,10,2,array['990000002'],seller2);
 ctx:=public.pdi_desempenho_context();
 assert(ctx->'own_today'->>'entry_count')::int=2 and(ctx->'own_today'->>'total_saved')::numeric=3 and(ctx->'own_today'->>'total_analyzed')::numeric=12,'Totais próprios sem limite de um lançamento/dia';
 assert exists(select 1 from pdi_performance_private.pcp_day_totals(today,today,pcp)where complete and entry_count=2 and service_count=2 and m2_wasted=7),'Desperdício não duplica por atendimento';
 begin
  insert into public.pdi_pcp_daily(id,pcp_id,work_date,m2_analyzed,m2_saved,order_numbers,seller_id)values(first_id,pcp,today,2,1,array['990000001'],seller);
  raise exception 'Aceitou o mesmo identificador duas vezes';
 exception when unique_violation then null;end;
 begin
  insert into public.pdi_pcp_daily(pcp_id,m2_analyzed,m2_saved,order_numbers,seller_id)values(pcp,2,1,array['990000003'],pcp);
  raise exception 'Aceitou vendedor que não é consultor';
 exception when invalid_parameter_value then null;end;
 begin
  insert into public.pdi_pcp_daily(pcp_id,m2_analyzed,m2_saved,order_numbers,seller_id)values(pcp,2,1,array['990000003'],null);
  raise exception 'Aceitou vendedor vazio';
 exception when invalid_parameter_value then null;end;
 begin
  insert into public.pdi_pcp_daily(pcp_id,m2_analyzed,m2_saved,order_numbers,seller_id)values(pcp,2,1,array['990000003','990000004'],seller);
  raise exception 'Aceitou vários pedidos por atendimento';
 exception when invalid_parameter_value then null;end;
 begin
  insert into public.pdi_pcp_daily(pcp_id,m2_analyzed,m2_saved,order_numbers,seller_id)values(pcp,2,3,array['990000003'],seller);
  raise exception 'Aceitou salvo superior ao analisado';
 exception when invalid_parameter_value then null;end;
 begin
  insert into public.pdi_pcp_daily(pcp_id,m2_analyzed,m2_saved,order_numbers,entry_kind)values(pcp,2,1,array['990000003'],'legacy_daily');
  raise exception 'Permitiu falsificar lançamento legado';
 exception when invalid_parameter_value then null;end;
 begin
  insert into public.pdi_pcp_daily(pcp_id,work_date,m2_analyzed,m2_saved,order_numbers,seller_id)values(pcp,today-1,2,1,array['990000003'],seller);
  raise exception 'Permitiu data retroativa ao PCP';
 exception when insufficient_privilege then null;end;
 begin
  insert into public.pdi_pcp_daily(pcp_id,m2_analyzed,m2_saved,order_numbers,seller_id)values(other_pcp,2,1,array['990000003'],seller);
  raise exception 'Permitiu lançar por outro PCP';
 exception when insufficient_privilege then null;end;
 update public.pdi_pcp_daily set m2_saved=0,edit_reason='PCP não pode corrigir seu próprio atendimento'where id=first_id;
 get diagnostics n=row_count;assert n=0,'RLS impede correções pelo próprio PCP';
 begin perform public.pdi_pcp_waste_save(pcp,today,6,waste_id,1,'PCP não pode registrar desperdício');raise exception 'Aceitou desperdício pelo PCP';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',other_pcp::text,true);
 insert into public.pdi_pcp_daily(id,pcp_id,m2_analyzed,m2_saved,order_numbers,seller_id)values(other_id,other_pcp,5,1,array['990000005'],seller);
 assert not exists(select 1 from public.pdi_pcp_daily where id=first_id),'Outro PCP não enxerga o atendimento';
 perform set_config('request.jwt.claim.sub',rod::text,true);
 dash:=public.pdi_pcp_dashboard(today,today,pcp);
 assert(dash->>'entry_count')::int=2 and(dash->>'day_count')::int=1;
 assert(dash->>'total_wasted')::numeric=7 and(dash->>'total_analyzed')::numeric=12 and(dash->>'total_m2')::numeric=3;
 assert(dash->>'utilization_percent')::numeric=41.67 and(dash->>'pending_count')::int=0;
 assert jsonb_array_length(public.pdi_pcp_waste_entries(today,today,pcp,0)->'rows')=1,'Histórico de desperdício é uma linha por dia';
 update public.pdi_pcp_daily set seller_id=seller2,edit_reason='Correção do consultor vinculado ao pedido'where id=first_id and revision=1;
 get diagnostics n=row_count;assert n=1,'Rodrigo corrige vendedor com justificativa';
 assert exists(select 1 from public.pdi_pcp_daily where id=first_id and revision=2 and updated_by=rod and seller_id=seller2);
 begin perform public.pdi_delete_performance('pcp_m2','daily',first_id,'Supervisão não exclui atendimento de teste');raise exception 'Supervisor excluiu atendimento';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',other_supervisor::text,true);
 assert not pdi_performance_private.can_record_pcp_waste(),'Outro supervisor de Produção não registra desperdício PCP';
 begin perform public.pdi_pcp_waste_save(pcp,today,6,waste_id,1,'Outro supervisor não deve registrar desperdício PCP');raise exception 'Outro supervisor lançou desperdício';exception when insufficient_privilege then null;end;
 update public.pdi_pcp_daily set m2_saved=0,edit_reason='Outro supervisor não pode corrigir atendimento PCP'where id=first_id;
 get diagnostics n=row_count;assert n=0,'Outro supervisor não corrige PCP';
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 assert exists(select 1 from public.pdi_performance_audit where entry_id=first_id and actor_id=pcp and action='INSERT'and after_data->>'seller_id'=seller::text),'Criação auditada com vendedor';
 assert exists(select 1 from public.pdi_performance_audit where entry_id=first_id and actor_id=rod and action='UPDATE'and after_data->>'seller_id'=seller2::text),'Ajuste auditado com autor e vendedor';
 r:=public.pdi_performance_export('pcp_m2',today,today,pcp);
 assert exists(select 1 from jsonb_array_elements(r->'rows')x where x->'data'->>'id'=first_id::text and x->'data'->>'seller_id'=seller2::text),'CSV contém vendedor e tipo de lançamento';
 perform public.pdi_delete_performance('pcp_m2','daily',first_id,'Anulação temporária de atendimento para teste');
 assert not exists(select 1 from public.pdi_pcp_daily where id=first_id),'Exclusão oculta o atendimento';
 assert exists(select 1 from public.pdi_pcp_waste where id=waste_id and m2_wasted=7),'Exclusão de atendimento preserva desperdício diário';
 dash:=public.pdi_pcp_dashboard(today,today,pcp);
 assert(dash->>'entry_count')::int=1 and(dash->>'total_analyzed')::numeric=10 and(dash->>'total_m2')::numeric=2 and(dash->>'total_wasted')::numeric=7;
 perform public.pdi_delete_performance('pcp_m2','daily',second_id,'Anulação temporária do segundo atendimento');
 dash:=public.pdi_pcp_dashboard(today,today,pcp);
 assert(dash->>'entry_count')::int=0 and(dash->>'pending_count')::int=1 and(dash->>'total_wasted')::numeric=7 and dash->>'utilization_percent'is null,'Desperdício sem atendimento permanece pendente';
end$test$;
-- Criar apenas fixture legada confiável para conferir compatibilidade de ajustes.
reset role;
do $fixture$
declare pcp uuid:=current_setting('pcp_test.pcp')::uuid;k uuid:=gen_random_uuid();begin
 assert not exists(select 1 from public.pdi_pcp_daily where pcp_id=pcp and work_date='2020-01-02'),'Dia reservado ao teste legado';
 perform set_config('request.jwt.claim.sub',pcp::text,true);
 insert into public.pdi_pcp_daily(id,pcp_id,work_date,m2_analyzed,m2_saved,order_numbers,entry_kind)
 values(k,pcp,'2020-01-02',10,1,array['990000010','990000011'],'legacy_daily');
 perform set_config('pcp_test.legacy',k::text,true);
end$fixture$;
set local role authenticated;
do $legacy$
declare k uuid:=current_setting('pcp_test.legacy')::uuid;pcp uuid:=current_setting('pcp_test.pcp')::uuid;
 rod uuid:=current_setting('pcp_test.rod')::uuid;n int;r jsonb;begin
 perform set_config('request.jwt.claim.sub',rod::text,true);
 update public.pdi_pcp_daily set m2_saved=2,edit_reason='Correção de valor legado sem inventar vendedor'where id=k and revision=1;
 get diagnostics n=row_count;assert n=1;
 assert exists(select 1 from public.pdi_pcp_daily where id=k and entry_kind='legacy_daily'and seller_id is null and seller_name_snapshot is null and cardinality(order_numbers)=2 and revision=2),'Legado mantém múltiplos pedidos e vendedor desconhecido';
 r:=public.pdi_pcp_waste_save(pcp,'2020-01-02',3,gen_random_uuid(),null,'Conferência do teste histórico');
 r:=public.pdi_pcp_dashboard('2020-01-02','2020-01-02',pcp);
 assert(r->>'entry_count')::int=1 and(r->>'total_wasted')::numeric=3 and(r->>'utilization_percent')::numeric=70,'Legado segue presente no dashboard';
end$legacy$;
select 'PASS: atendimentos múltiplos, vendedores dinâmicos, RLS, autorizações, incremental, somas diárias, logs, CSV e exclusão independente' as resultado;
rollback;
