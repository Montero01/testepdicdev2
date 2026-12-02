-- Integração real sob RLS; todos os lançamentos, ajustes legados e logs têm rollback.
begin;
set local statement_timeout='45s';
set local lock_timeout='3s';
set local plpgsql.check_asserts=on;
select set_config('log_order_test.operator',(select id::text from public.profiles where full_name='Gabriele Costa Lima'),true);
select set_config('log_order_test.admin',(select id::text from public.profiles where is_master and role='gerente'order by full_name limit 1),true);
select set_config('log_order_test.stock',(select id::text from public.profiles where full_name='Vitor Amaral'),true);
select set_config('log_order_test.denied',(select id::text from public.profiles where position='PCP'order by full_name limit 1),true);
select set_config('log_order_test.vehicle',(select id::text from public.pdi_logistics_vehicles where active and not is_deleted order by name limit 1),true);
select set_config('log_order_test.munck',(select id::text from public.pdi_logistics_vehicles where active and not is_deleted and lower(name)='munck'limit 1),true);
select set_config('log_order_test.person',(select id::text from public.pdi_logistics_people where active and not is_deleted and kind='driver'order by full_name limit 1),true);
select set_config('log_order_test.legacy',(select id::text from public.pdi_logistics_records where kind='movement'and origin_module='logistics'and active and not is_deleted and data->>'movement_type'='external'and nullif(btrim(coalesce(data->>'order_number','')),'')is null order by work_date,id limit 1),true);
set local role authenticated;
do $test$
declare operator_id uuid:=current_setting('log_order_test.operator')::uuid;admin_id uuid:=current_setting('log_order_test.admin')::uuid;
 stock_id uuid:=current_setting('log_order_test.stock')::uuid;denied_id uuid:=current_setting('log_order_test.denied')::uuid;
 vehicle uuid:=current_setting('log_order_test.vehicle')::uuid;munck uuid:=current_setting('log_order_test.munck')::uuid;
 person_id uuid:=current_setting('log_order_test.person')::uuid;legacy_id uuid:=current_setting('log_order_test.legacy')::uuid;
 external_id uuid:=gen_random_uuid();internal_id uuid:=gen_random_uuid();stock_record_id uuid:=gen_random_uuid();optional_id uuid:=gen_random_uuid();invoice_only_id uuid:=gen_random_uuid();
 today date:=pdi_performance_private.today_manaus();r jsonb;bad jsonb;data_external jsonb;data_internal jsonb;legacy record;
begin
 assert operator_id is not null and admin_id is not null and stock_id is not null and denied_id is not null and vehicle is not null and person_id is not null and munck is not null and legacy_id is not null,'Fixtures autorizadas disponíveis';
 perform set_config('request.jwt.claim.sub',operator_id::text,true);
 assert pdi_performance_private.can_operate_module('logistics')and pdi_performance_private.can_correct_module('logistics'),'Permissões da responsável pela Logística mantidas';
 data_external:=jsonb_build_object('movement_type','external','m2','2.000','km','3.500','fee',false,'collected_cents',0,'spent_cents',0,'notes','Teste temporário de pedido externo');
 begin
  perform public.pdi_logistics_save(gen_random_uuid(),'movement',today,vehicle,person_id,data_external);
  raise exception 'Aceitou nova entrega sem número de pedido';
 exception when invalid_parameter_value then null;end;
 for bad in select value from jsonb_array_elements('[null,"","   ",123,"ABC","12 34","123456789012345678901"]'::jsonb)loop
  begin
   perform public.pdi_logistics_save(gen_random_uuid(),'movement',today,vehicle,person_id,data_external||jsonb_build_object('order_number',bad));
   raise exception 'Aceitou número de pedido inválido: %',bad;
  exception when invalid_parameter_value then null;end;
 end loop;

 -- Os opcionais não alteram a obrigatoriedade do número do pedido.
 data_external:=data_external||jsonb_build_object('order_number','  00012345  ');
 r:=public.pdi_logistics_save(optional_id,'movement',today,vehicle,person_id,data_external);
 assert exists(select 1 from public.pdi_logistics_records where id=optional_id and not(data?'invoice_number')and not(data?'order_value_cents')),'Externas continuam aceitando opcionais ausentes';
 r:=public.pdi_logistics_save(optional_id,'movement',today,vehicle,person_id,data_external||jsonb_build_object('invoice_number','   ','order_value_cents',0),1,true,'Teste temporário do valor de pedido zero');
 assert exists(select 1 from public.pdi_logistics_records where id=optional_id and not(data?'invoice_number')and data->'order_value_cents'='0'::jsonb),'Valor zero é informado, não ausente';
 r:=public.pdi_logistics_save(optional_id,'movement',today,vehicle,person_id,data_external||jsonb_build_object('invoice_number',null,'order_value_cents',null),2,true,'Remoção autorizada dos campos opcionais');
 assert exists(select 1 from public.pdi_logistics_records where id=optional_id and not(data?'invoice_number')and not(data?'order_value_cents')),'Nulos removem os opcionais';
 r:=public.pdi_logistics_save(invoice_only_id,'movement',today,vehicle,person_id,data_external||jsonb_build_object('invoice_number','  00042  ','order_value_cents','  '));
 assert exists(select 1 from public.pdi_logistics_records where id=invoice_only_id and data->>'invoice_number'='00042'and not(data?'order_value_cents')),'Nota independente do valor, com zeros preservados';
 for bad in select value from jsonb_array_elements('[123,true,{},[],"ABC","12 34","123456789012345678901"]'::jsonb)loop
  begin
   perform public.pdi_logistics_save(gen_random_uuid(),'movement',today,vehicle,person_id,data_external||jsonb_build_object('invoice_number',bad));
   raise exception 'Aceitou nota fiscal inválida: %',bad;
  exception when invalid_parameter_value then null;end;
 end loop;
 for bad in select value from jsonb_array_elements('[-1,1.5,100000000000,"NaN","Infinity","-Infinity","não numérico",true,{},[]]'::jsonb)loop
  begin
   perform public.pdi_logistics_save(gen_random_uuid(),'movement',today,vehicle,person_id,data_external||jsonb_build_object('order_value_cents',bad));
   raise exception 'Aceitou valor de pedido inválido: %',bad;
  exception when invalid_parameter_value then null;end;
 end loop;
 data_external:=data_external||jsonb_build_object('invoice_number','  00042  ','order_value_cents','123450');
 r:=public.pdi_logistics_save(external_id,'movement',today,vehicle,person_id,data_external);
 assert not(r->>'already_saved')::boolean and(r->>'revision')::int=1;
 assert exists(select 1 from public.pdi_logistics_records where id=external_id and data->>'invoice_number'='00042'and data->'order_value_cents'='123450'::jsonb and(data->>'collected_cents')::numeric=0 and(data->>'spent_cents')::numeric=0),'Nota/valor normalizados sem alterar taxa e gasto';
 assert exists(select 1 from public.pdi_logistics_records where id=external_id and data->>'order_number'='00012345'and jsonb_typeof(data->'order_number')='string'and(data->>'m2')::numeric=2 and created_by=operator_id),'Número normalizado preserva zeros, área e autoria';
 r:=public.pdi_logistics_save(external_id,'movement',today,vehicle,person_id,data_external);
 assert(r->>'already_saved')::boolean,'Reenvio do mesmo rascunho é idempotente';
 assert(select count(*)=1 from public.pdi_logistics_records where id=external_id),'Reenvio não duplica';
 begin
  perform public.pdi_logistics_save(external_id,'movement',today,vehicle,person_id,data_external-'order_number',1,true,'Pedido registrado não pode ser removido');
  raise exception 'Permitiu retirar o pedido de uma externa';
 exception when invalid_parameter_value then null;end;
 begin
  perform public.pdi_logistics_save(external_id,'movement',today,vehicle,person_id,data_external||jsonb_build_object('order_number',' '),1,true,'Pedido não pode ser trocado por espaços');
  raise exception 'Permitiu apagar o pedido com espaços';
 exception when invalid_parameter_value then null;end;
 data_external:=data_external||jsonb_build_object('order_number','00067890');
 r:=public.pdi_logistics_save(external_id,'movement',today,vehicle,person_id,data_external,1,true,'Correção do número do pedido para conferência');
 assert(r->>'revision')::int=2;
 begin
  perform public.pdi_logistics_save(external_id,'movement',today,vehicle,person_id,data_external,1,true,'Revisão antiga precisa ser recusada');
  raise exception 'Aceitou revisão obsoleta';
 exception when serialization_failure then null;end;
 data_internal:=jsonb_set(data_external,'{movement_type}','"internal"');
 r:=public.pdi_logistics_save(internal_id,'movement',today,vehicle,person_id,data_internal);
 assert exists(select 1 from public.pdi_logistics_records where id=internal_id and not(data?'order_number')and not(data?'invoice_number')and not(data?'order_value_cents')),'Movimentação interna descarta os campos externos ocultos';
 begin
  perform public.pdi_logistics_save(internal_id,'movement',today,vehicle,person_id,(data_internal-'order_number')||jsonb_build_object('movement_type','external'),1,true,'Conversão para entrega externa exige pedido');
  raise exception 'Convertida interna sem pedido';
 exception when invalid_parameter_value then null;end;
 r:=public.pdi_logistics_save(internal_id,'movement',today,vehicle,person_id,data_external,1,true,'Conversão para entrega externa com pedido');
 assert(r->>'revision')::int=2;
 r:=public.pdi_logistics_save(internal_id,'movement',today,vehicle,person_id,data_internal,2,true,'Retorno para movimentação interna remove o pedido');
 assert(r->>'revision')::int=3;
 assert exists(select 1 from public.pdi_logistics_records where id=internal_id and not(data?'order_number'));
 -- Ajustes em registro real antigo ficam restritos a esta transação e são revertidos.
 select legacy_row.id,legacy_row.work_date,legacy_row.vehicle_id,legacy_row.person_id,legacy_row.data,legacy_row.revision into legacy from public.pdi_logistics_records legacy_row where legacy_row.id=legacy_id;
 r:=public.pdi_logistics_save(legacy.id,'movement',legacy.work_date,legacy.vehicle_id,legacy.person_id,legacy.data||jsonb_build_object('notes','Conferência temporária de registro legado'),legacy.revision,true,'Ajuste legado sem atribuir pedido desconhecido');
 assert exists(select 1 from public.pdi_logistics_records where id=legacy.id and not(data?'order_number')),'Externa legada sem pedido aceita ajuste';
 r:=public.pdi_logistics_save(legacy.id,'movement',legacy.work_date,legacy.vehicle_id,legacy.person_id,legacy.data,legacy.revision+1,false,'Anulação temporária de registro externo legado');
 assert exists(select 1 from public.pdi_logistics_records where id=legacy.id and not active and not(data?'order_number')),'Externa legada sem pedido aceita anulação';
 perform set_config('request.jwt.claim.sub',stock_id::text,true);
 assert pdi_performance_private.stock_operator(),'Permissão Estoque/Vitor preservada';
 perform public.pdi_stock_save(stock_record_id,munck,'1.000','0.000','Teste temporário da movimentação de Estoque',today);
 assert exists(select 1 from public.pdi_logistics_records where id=stock_record_id and origin_module='stock'and data->>'movement_type'='internal'and not(data?'order_number')and not(data?'invoice_number')and not(data?'order_value_cents')),'Vitor continua sem campos obrigatórios da entrega no Estoque';
 perform set_config('request.jwt.claim.sub',denied_id::text,true);
 begin
  perform public.pdi_logistics_save(gen_random_uuid(),'movement',today,vehicle,person_id,data_external);
  raise exception 'PCP sem permissão lançou entrega logística';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 assert exists(select 1 from public.pdi_performance_events where actor_id=operator_id and after_data->>'id'=external_id::text and after_data->'data'->>'order_number'='00012345'and action='INSERT_PDI_LOGISTICS_RECORDS'),'Criação do pedido consta no log com autor';
 assert exists(select 1 from public.pdi_performance_events where actor_id=operator_id and after_data->>'id'=external_id::text and before_data->'data'->>'order_number'='00012345'and after_data->'data'->>'order_number'='00067890'and action='UPDATE_PDI_LOGISTICS_RECORDS'),'Ajuste mantém antes/depois no log';

 assert exists(select 1 from public.pdi_performance_events where actor_id=operator_id and after_data->>'id'=external_id::text and after_data->'data'->>'invoice_number'='00042'and after_data->'data'->'order_value_cents'='123450'::jsonb),'Nota e valor constam na auditoria com autoria';
 assert exists(select 1 from public.pdi_performance_events where actor_id=operator_id and after_data->>'id'=optional_id::text and before_data->'data'->'order_value_cents'='0'::jsonb and not((after_data->'data')?'order_value_cents')),'Remoção de valor zero fica registrada antes/depois';
 r:=public.pdi_performance_export('logistics',today,today);
 assert exists(select 1 from jsonb_array_elements(r->'rows')x where x->'data'->>'id'=external_id::text and x->'data'->'data'->>'order_number'='00067890'and x->'data'->'data'->>'invoice_number'='00042'and x->'data'->'data'->'order_value_cents'='123450'::jsonb),'Exportação genérica inclui pedido sem tabela paralela';
end$test$;
select 'PASS: nota/valor opcionais, zero e ausente distintos, texto/zeros, valores inválidos, reenvio, correção/remoção, pedido obrigatório, legado, internas/estoque, RLS, auditoria e CSV' as resultado;
rollback;
