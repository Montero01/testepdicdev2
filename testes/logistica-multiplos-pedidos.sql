-- Integração sob RLS; lançamentos, ajustes de legado e logs são revertidos integralmente.
begin;
set local statement_timeout='45s';
set local lock_timeout='3s';
set local plpgsql.check_asserts=on;
select set_config('log_multi.operator',(select id::text from public.profiles where full_name='Gabriele Costa Lima'),true);
select set_config('log_multi.admin',(select id::text from public.profiles where is_master and role='gerente'order by full_name limit 1),true);
select set_config('log_multi.stock',(select id::text from public.profiles where full_name='Vitor Amaral'),true);
select set_config('log_multi.denied',(select id::text from public.profiles where position='PCP'order by full_name limit 1),true);
select set_config('log_multi.vehicle',(select id::text from public.pdi_logistics_vehicles where active and not is_deleted order by name limit 1),true);
select set_config('log_multi.munck',(select id::text from public.pdi_logistics_vehicles where active and not is_deleted and lower(name)='munck'limit 1),true);
select set_config('log_multi.person',(select id::text from public.pdi_logistics_people where active and not is_deleted and kind='driver'order by full_name limit 1),true);
select set_config('log_multi.legacy',(select id::text from public.pdi_logistics_records where kind='movement'and origin_module='logistics'and active and not is_deleted and data->>'movement_type'='external'and not(data?'orders')and nullif(btrim(coalesce(data->>'order_number','')),'')is null order by work_date,id limit 1),true);
set local role authenticated;
do $test$
declare operator_id uuid:=current_setting('log_multi.operator')::uuid;admin_id uuid:=current_setting('log_multi.admin')::uuid;
 stock_id uuid:=current_setting('log_multi.stock')::uuid;denied_id uuid:=current_setting('log_multi.denied')::uuid;
 vehicle uuid:=current_setting('log_multi.vehicle')::uuid;munck uuid:=current_setting('log_multi.munck')::uuid;
 person_id uuid:=current_setting('log_multi.person')::uuid;legacy_id uuid:=current_setting('log_multi.legacy')::uuid;
 multi_id uuid:=gen_random_uuid();flat_id uuid:=gen_random_uuid();stock_record_id uuid:=gen_random_uuid();invalid_id uuid;
 today date:=pdi_performance_private.today_manaus();r jsonb;bad jsonb;base jsonb;payload jsonb;order_list jsonb;expected_list jsonb;too_many jsonb;legacy record;
begin
 assert operator_id is not null and admin_id is not null and stock_id is not null and denied_id is not null and vehicle is not null and person_id is not null and munck is not null and legacy_id is not null,'Fixtures autorizadas disponíveis';
 perform set_config('request.jwt.claim.sub',operator_id::text,true);
 assert pdi_performance_private.can_operate_module('logistics')and pdi_performance_private.can_correct_module('logistics');
 base:=jsonb_build_object('movement_type','external','m2','2.000','km','3.500','fee',true,'collected_cents','500','spent_cents','100','notes','Teste temporário de vários pedidos');
 order_list:='[{"order_number":" 00012345 ","invoice_number":" 00042 ","order_value_cents":"123450"},{"order_number":"00012346","invoice_number":null,"order_value_cents":0}]'::jsonb;
 expected_list:='[{"order_number":"00012345","invoice_number":"00042","order_value_cents":123450},{"order_number":"00012346","order_value_cents":0}]'::jsonb;
 payload:=base||jsonb_build_object('orders',order_list,'order_number','999','invoice_number','999','order_value_cents',999);
 r:=public.pdi_logistics_save(multi_id,'movement',today,vehicle,person_id,payload);
 assert not(r->>'already_saved')::boolean and(r->>'revision')::int=1;
 assert exists(select 1 from public.pdi_logistics_records where id=multi_id and data->'orders'=expected_list and not(data?'order_number')and not(data?'invoice_number')and not(data?'order_value_cents')and(data->>'collected_cents')::numeric=500 and(data->>'spent_cents')::numeric=100 and(data->>'m2')::numeric=2 and created_by=operator_id),'Dois pedidos em uma viagem, zeros/tipos canônicos, sem duplicação flat ou alteração de taxa/gasto';
 r:=public.pdi_logistics_save(multi_id,'movement',today,vehicle,person_id,payload);
 assert(r->>'already_saved')::boolean and(select count(*)=1 from public.pdi_logistics_records where id=multi_id),'Mesmo rascunho normaliza e reenvia sem duplicar';
 for bad in select value from jsonb_array_elements('[null,{},"pedido",[],["1"],[1],[null],[{}],[{"order_number":1}],[{"order_number":""}],[{"order_number":"ABC"}],[{"order_number":"123456789012345678901"}],[{"order_number":"001"},{"order_number":" 001 "}],[{"order_number":"1","extra":true}],[{"order_number":"1","invoice_number":123}],[{"order_number":"1","invoice_number":"ABC"}],[{"order_number":"1","order_value_cents":-1}],[{"order_number":"1","order_value_cents":1.5}],[{"order_number":"1","order_value_cents":100000000000}],[{"order_number":"1","order_value_cents":"NaN"}],[{"order_number":"1","order_value_cents":true}]]'::jsonb)loop
  invalid_id:=gen_random_uuid();
  begin
   perform public.pdi_logistics_save(invalid_id,'movement',today,vehicle,person_id,base||jsonb_build_object('orders',bad));
   raise exception 'Aceitou lista de pedidos inválida: %',bad;
  exception when invalid_parameter_value then null;end;
  assert not exists(select 1 from public.pdi_logistics_records where id=invalid_id),'Pedido inválido não deixa lançamento parcial';
 end loop;
 select jsonb_agg(jsonb_build_object('order_number',g.i::text))into too_many from generate_series(1,201)as g(i);
 begin perform public.pdi_logistics_save(gen_random_uuid(),'movement',today,vehicle,person_id,base||jsonb_build_object('orders',too_many));raise exception 'Aceitou mais de 200 pedidos';exception when invalid_parameter_value then null;end;
 begin perform public.pdi_logistics_save(gen_random_uuid(),'movement',today,vehicle,person_id,base);raise exception 'Aceitou externa nova sem pedido';exception when invalid_parameter_value then null;end;
 begin perform public.pdi_logistics_save(multi_id,'movement',today,vehicle,person_id,base,1,true,'Não deve permitir remover todos os pedidos');raise exception 'Removeu todos os pedidos';exception when invalid_parameter_value then null;end;
 begin perform public.pdi_logistics_save(multi_id,'movement',today,vehicle,person_id,base||jsonb_build_object('order_number','1'),1,true,'Cliente antigo não pode reduzir uma lista');raise exception 'Cliente flat apagou lista múltipla';exception when invalid_parameter_value then null;end;
 begin perform public.pdi_logistics_save(multi_id,'movement',today,vehicle,person_id,payload,1,true,null);raise exception 'Ajustou sem justificativa';exception when invalid_parameter_value then null;end;
 -- Acrescentar pedido e remover opcionais de outro mantém a lista completa na revisão.
 order_list:='[{"order_number":"00012345","invoice_number":"00042","order_value_cents":123450},{"order_number":"00012346","invoice_number":" ","order_value_cents":null},{"order_number":"00012347"}]'::jsonb;
 payload:=base||jsonb_build_object('orders',order_list);
 r:=public.pdi_logistics_save(multi_id,'movement',today,vehicle,person_id,payload,1,true,'Inclusão de terceiro pedido e correção de opcionais');
 assert(r->>'revision')::int=2;
 assert exists(select 1 from public.pdi_logistics_records where id=multi_id and jsonb_array_length(data->'orders')=3 and not((data->'orders'->1)?'order_value_cents')and not((data->'orders'->1)?'invoice_number')and not((data->'orders'->2)?'order_value_cents')),'Lista cresce com opcionais ausentes distintos de zero';
 begin perform public.pdi_logistics_save(multi_id,'movement',today,vehicle,person_id,payload,1,true,'Revisão obsoleta deve ser recusada');raise exception 'Aceitou revisão antiga';exception when serialization_failure then null;end;
 -- Cliente antigo de pedido único continua aceito, mas saída fica canônica.
 r:=public.pdi_logistics_save(flat_id,'movement',today,vehicle,person_id,base||jsonb_build_object('order_number',' 000987 ','invoice_number',' 0001 ','order_value_cents','0'));
 assert exists(select 1 from public.pdi_logistics_records where id=flat_id and data->'orders'='[{"order_number":"000987","invoice_number":"0001","order_value_cents":0}]'::jsonb and not(data?'order_number')),'Envio flat vira lista única sem perder zeros';
 -- Legado sem identificação de pedido conserva nota/valor sem inventar pedido.
 select old_row.id,old_row.work_date,old_row.vehicle_id,old_row.person_id,old_row.data,old_row.revision into legacy from public.pdi_logistics_records old_row where old_row.id=legacy_id;
 r:=public.pdi_logistics_save(legacy.id,'movement',legacy.work_date,legacy.vehicle_id,legacy.person_id,legacy.data||jsonb_build_object('notes','Teste temporário de legado sem pedido','invoice_number','00077','order_value_cents',1500),legacy.revision,true,'Legado preserva nota e valor sem pedido inventado');
 assert exists(select 1 from public.pdi_logistics_records where id=legacy.id and not(data?'orders')and not(data?'order_number')and data->>'invoice_number'='00077'and(data->>'order_value_cents')::numeric=1500),'Sem migração fictícia de legado desconhecido';
 r:=public.pdi_logistics_save(legacy.id,'movement',legacy.work_date,legacy.vehicle_id,legacy.person_id,legacy.data||jsonb_build_object('invoice_number','00077','order_value_cents',1500),legacy.revision+1,false,'Anulação temporária de legado permanece possível');
 assert exists(select 1 from public.pdi_logistics_records where id=legacy.id and not active and not(data?'orders'));
 -- Converter para interna apaga somente os dados externos; a volta exige pedidos.
 r:=public.pdi_logistics_save(flat_id,'movement',today,vehicle,person_id,payload||jsonb_build_object('movement_type','internal','order_number','1','invoice_number','2','order_value_cents',3),1,true,'Conversão temporária para movimentação interna');
 assert exists(select 1 from public.pdi_logistics_records where id=flat_id and not(data?'orders')and not(data?'order_number')and not(data?'invoice_number')and not(data?'order_value_cents'));
 begin perform public.pdi_logistics_save(flat_id,'movement',today,vehicle,person_id,base,2,true,'Retorno para externa exige lista de pedidos');raise exception 'Convertida externa sem pedido';exception when invalid_parameter_value then null;end;
 perform set_config('request.jwt.claim.sub',stock_id::text,true);
 insert into public.pdi_logistics_records(id,kind,origin_module,work_date,vehicle_id,person_id,data)
 values(stock_record_id,'movement','stock',today,munck,null,jsonb_build_object('movement_type','internal','m2','1.000','km','0.000','fee',false,'collected_cents',0,'spent_cents',0,'notes','Teste temporário de estoque','orders',order_list,'order_number','1','invoice_number','2','order_value_cents',3));
 assert exists(select 1 from public.pdi_logistics_records where id=stock_record_id and origin_module='stock'and not(data?'orders')and not(data?'order_number')and not(data?'invoice_number')and not(data?'order_value_cents')),'Estoque continua interno e descarta todos os campos de pedidos';
 perform set_config('request.jwt.claim.sub',denied_id::text,true);
 begin perform public.pdi_logistics_save(gen_random_uuid(),'movement',today,vehicle,person_id,payload);raise exception 'PCP sem acesso lançou movimento';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 assert exists(select 1 from public.pdi_performance_events where actor_id=operator_id and after_data->>'id'=multi_id::text and after_data->'data'->'orders'=expected_list and action='INSERT_PDI_LOGISTICS_RECORDS'),'Lista completa e autoria na auditoria de criação';
 assert exists(select 1 from public.pdi_performance_events where actor_id=operator_id and after_data->>'id'=multi_id::text and jsonb_array_length(before_data->'data'->'orders')=2 and jsonb_array_length(after_data->'data'->'orders')=3 and action='UPDATE_PDI_LOGISTICS_RECORDS'),'Auditoria guarda antes/depois da lista';
 r:=public.pdi_performance_export('logistics',today,today);
 assert exists(select 1 from jsonb_array_elements(r->'rows')x where x->'data'->>'id'=multi_id::text and jsonb_array_length(x->'data'->'data'->'orders')=3 and x->'data'->'data'->'orders'->0->>'invoice_number'='00042'),'CSV genérico contém todos os pedidos/notas/valores';
end$test$;
select 'PASS: vários pedidos por viagem, normalização/dedupe/limites, opcionais/zero, compatibilidade flat e legado, reenvio, revisão, internas/estoque, RLS, auditoria e CSV' as resultado;
rollback;
