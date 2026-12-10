-- Validação real com RLS; todos os registros e logs de teste são revertidos.
begin;
set local statement_timeout='45s';
set local lock_timeout='3s';
set local plpgsql.check_asserts=on;
select set_config('import_test.master',(select id::text from public.profiles where lower(email)='gabrielmonteiro@pdicde.com'and is_master),true);
select set_config('import_test.employee',(select id::text from public.profiles where lower(btrim(position))='pcp'order by id limit 1),true);
set local role authenticated;
do $test$
declare c public.pdi_sales_campaigns%rowtype;d public.pdi_sales_daily%rowtype;
 r jsonb;fresh jsonb;stale jsonb;batch jsonb;created_row public.pdi_sales_daily%rowtype;
 total_before bigint;orders_before numeric;master_id uuid:=current_setting('import_test.master')::uuid;
begin
 perform set_config('request.jwt.claim.sub',master_id::text,true);
 assert pdi_performance_private.sales_manage(),'Master autorizado à importação';
 select *into strict c from public.pdi_sales_campaigns order by created_at desc limit 1;
 select *into strict d from public.pdi_sales_daily where campaign_id=c.id and not deleted and work_date>'2020-01-05'and pdi_performance_private.sales_participant(seller_id)order by id limit 1;
 select count(*),coalesce(sum((data->>'salesQty')::numeric)filter(where not deleted),0)into total_before,orders_before from public.pdi_sales_daily;
 assert not exists(select 1 from public.pdi_sales_daily where campaign_id=c.id and seller_id=d.seller_id and work_date in('2010-01-01','2010-01-02')),'Datas reservadas livres';
 -- Conflito de campanha sai imediatamente com um erro de aplicação, sem 40001.
 begin
  perform public.pdi_sales_import(c.id,-1,'qa-conflito.xls',repeat('a',64),'[{}]'::jsonb,'Teste de prévia com campanha desatualizada');
  raise exception 'Campanha desatualizada foi aceita';
 exception when sqlstate 'PT409' then null;end;
 begin
  perform public.pdi_sales_import(gen_random_uuid(),1,'qa-conflito.xls',repeat('a',64),'[{}]'::jsonb,'Teste de campanha não encontrada');
  raise exception 'Campanha ausente foi aceita';
 exception when sqlstate 'PT409' then null;end;
 stale:=jsonb_build_object('seller',d.seller_id,'date',d.work_date,'expected_id',d.id,'expected_revision',-1,
  'orders',jsonb_build_array('99999998888877777003'),
  'metrics',jsonb_build_object('salesQty',1,'salesValue',10000,'salesArea',1000,'fullQty',0,'fullValue',0));
 begin
  perform public.pdi_sales_import(c.id,c.revision,'qa-conflito.xls',repeat('a',64),jsonb_build_array(stale),'Teste de lançamento alterado depois da prévia');
  raise exception 'Revisão de lançamento desatualizada foi aceita';
 exception when sqlstate 'PT409' then null;end;
 assert(select count(*)=total_before from public.pdi_sales_daily),'Conflitos não gravam lançamentos';
 assert(select coalesce(sum((data->>'salesQty')::numeric),0)=orders_before from public.pdi_sales_daily where not deleted),'Conflitos não alteram vendas';
 -- Uma prévia atual continua importando exatamente uma vez, com auditoria.
 fresh:=jsonb_build_object('seller',d.seller_id,'date','2010-01-01','expected_id',null,'expected_revision',null,
  'orders',jsonb_build_array('99999998888877777001'),
  'metrics',jsonb_build_object('salesQty',1,'salesValue',10000,'salesArea',1000,'fullQty',0,'fullValue',0));
 r:=public.pdi_sales_import(c.id,c.revision,'qa-conflito.xls',repeat('a',64),jsonb_build_array(fresh),'Teste de importação com prévia válida');
 assert(r->>'created')::int=1 and(r->>'updated')::int=0;
 select *into strict created_row from public.pdi_sales_daily where campaign_id=c.id and seller_id=d.seller_id and work_date='2010-01-01';
 assert(created_row.data->>'salesQty')::int=1 and(created_row.data->>'salesValue')::int=10000;
 assert jsonb_typeof(created_row.data->'bitrix')='null'and jsonb_typeof(created_row.data->'habitatValue')='null','Campos manuais permanecem pendentes';
 begin
  perform public.pdi_sales_import(c.id,c.revision,'qa-conflito.xls',repeat('a',64),jsonb_build_array(fresh),'Teste de reenvio com prévia antiga');
  raise exception 'Reenvio com prévia antiga foi aceito';
 exception when sqlstate 'PT409' then null;end;
 fresh:=fresh||jsonb_build_object('expected_id',created_row.id,'expected_revision',created_row.revision);
 r:=public.pdi_sales_import(c.id,c.revision,'qa-conflito.xls',repeat('a',64),jsonb_build_array(fresh),'Teste de nova leitura sem somar vendas');
 assert(r->>'unchanged')::int=1 and(r->>'created')::int=0 and(r->>'updated')::int=0,'Nova leitura não duplica valores';
 -- Um conflito no fim do lote reverte também as primeiras linhas e seus logs.
 batch:=jsonb_build_array((fresh||jsonb_build_object('date','2010-01-02','expected_id',null,'expected_revision',null,'orders',jsonb_build_array('99999998888877777002'))),stale);
 begin
  perform public.pdi_sales_import(c.id,c.revision,'qa-conflito.xls',repeat('b',64),batch,'Teste de atomicidade do lote com conflito');
  raise exception 'Lote parcialmente inválido foi aceito';
 exception when sqlstate 'PT409' then null;end;
 assert not exists(select 1 from public.pdi_sales_daily where campaign_id=c.id and seller_id=d.seller_id and work_date='2010-01-02'),'Nenhuma importação parcial';
 assert(select count(*)=total_before+1 from public.pdi_sales_daily);
 assert(select coalesce(sum((data->>'salesQty')::numeric),0)=orders_before+1 from public.pdi_sales_daily where not deleted);
 perform set_config('request.jwt.claim.sub',current_setting('import_test.employee'),true);
 begin
  perform public.pdi_sales_import(c.id,c.revision,'qa-conflito.xls',repeat('a',64),jsonb_build_array(fresh),'Tentativa de importação sem autorização');
  raise exception 'Colaborador não autorizado importou';
 exception when insufficient_privilege then null;end;
end$test$;
rollback;
