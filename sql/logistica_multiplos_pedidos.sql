-- Logística: vários pedidos na mesma movimentação externa.
-- Canonicaliza apenas novos envios/ajustes; preserva integralmente registros históricos.
CREATE OR REPLACE FUNCTION pdi_performance_private.guard_logistics_record()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare j jsonb:=new.data;orders_input jsonb;orders_canonical jsonb:='[]'::jsonb;order_item jsonb;order_clean jsonb;order_code text;seen_orders text[]:='{}'::text[];v public.pdi_logistics_vehicles%rowtype;p public.pdi_logistics_people%rowtype;keys text[];n numeric;x numeric;expected int;worked int;pause int:=0;seq int[];a int;b int;prev int;offset_day int:=0;start_min int;end_min int;end_day date;begin
 if tg_op='INSERT'and new.is_deleted then raise exception 'Não é permitido inserir registro excluído.'using errcode='42501';end if;
 if tg_op='UPDATE'and pdi_performance_private.soft_delete_guard(to_jsonb(old),to_jsonb(new))then new.updated_by:=auth.uid();new.updated_at:=clock_timestamp();new.revision:=old.revision+1;return new;end if;
 

 if new.kind in('fuel_budget','stock_waste')then
 if new.kind='fuel_budget'and not pdi_performance_private.performance_manager()then raise exception 'Orçamento restrito à gerência e Diretoria.'using errcode='42501';end if;
 if new.kind='stock_waste'and not pdi_performance_private.stock_waste_supervisor()then raise exception 'Desperdício restrito ao Jackson.'using errcode='42501';end if;
 if new.vehicle_id is not null or new.person_id is not null or new.work_date is null or not isfinite(new.work_date)or jsonb_typeof(j)is distinct from'object'then raise exception 'Registro inválido.'using errcode='22023';end if;
 if tg_op='UPDATE'then
 if row(new.id,new.kind,new.origin_module,new.created_by,new.created_at)is distinct from row(old.id,old.kind,old.origin_module,old.created_by,old.created_at)then raise exception 'Origem do registro não pode mudar.'using errcode='22023';end if;
 if length(btrim(coalesce(new.reason,'')))not between 10 and 300 then raise exception 'Justifique o ajuste em 10 a 300 caracteres.'using errcode='22023';end if;
 new.revision:=old.revision+1;
 else new.created_by:=auth.uid();new.created_at:=clock_timestamp();new.revision:=1;new.active:=true;new.reason:=null;end if;
 if new.kind='fuel_budget'then
 if new.origin_module<>'logistics'or new.work_date<>date_trunc('month',new.work_date)::date or exists(select 1 from jsonb_object_keys(j)k where k<>'budget_cents')then raise exception 'Orçamento mensal inválido.'using errcode='22023';end if;
 n:=pdi_performance_private.log_number(j,'budget_cents',0,99999999999,0);new.data:=jsonb_build_object('budget_cents',n);
 else
 if new.origin_module<>'stock'or exists(select 1 from jsonb_object_keys(j)k where k not in('stock_entry','m2_wasted','reason'))or length(btrim(coalesce(j->>'reason','')))not between 10 and 300 then raise exception 'Informe a causa da quebra em 10 a 300 caracteres.'using errcode='22023';end if;
 n:=pdi_performance_private.log_number(j,'m2_wasted',0,999999999.999,3);
 if not exists(select 1 from public.pdi_logistics_records r where r.id=(j->>'stock_entry')::uuid and r.kind='movement'and r.origin_module='stock'and r.active and not r.is_deleted and r.work_date=new.work_date and(r.data->>'m2')::numeric>=n)then raise exception 'Desperdício deve pertencer a uma movimentação e não superar a área movimentada.'using errcode='22023';end if;
 new.data:=jsonb_build_object('stock_entry',(j->>'stock_entry')::uuid,'m2_wasted',n,'reason',btrim(j->>'reason'));end if;
 new.updated_by:=auth.uid();new.updated_at:=clock_timestamp();return new;
 end if;
  if auth.uid()is null then raise exception 'Autenticação necessária.'using errcode='42501';end if;
 if tg_op='INSERT'then if not(pdi_performance_private.can_operate_module('logistics')or(new.origin_module='stock'and pdi_performance_private.stock_operator()))then raise exception 'Coleta restrita à Logística e supervisão autorizada.'using errcode='42501';end if;new.created_by:=auth.uid();new.created_at:=clock_timestamp();new.revision:=1;new.active:=true;
 else
 if not pdi_performance_private.can_correct_module('logistics')then raise exception 'Ajustes operacionais restritos à supervisão de Logística.'using errcode='42501';end if;
 if row(new.id,new.kind,new.created_at,new.created_by)is distinct from row(old.id,old.kind,old.created_at,old.created_by)then raise exception 'Origem e tipo do registro não podem mudar.'using errcode='22023';end if;
 if length(btrim(coalesce(new.reason,'')))<10 or length(new.reason)>300 then raise exception 'Justifique o ajuste em 10 a 300 caracteres.'using errcode='22023';end if;new.revision:=old.revision+1;end if;
 if tg_op='UPDATE'and new.origin_module is distinct from old.origin_module then raise exception 'A origem do registro não pode mudar.'using errcode='22023';end if;
 if new.origin_module='stock'then
 if tg_op='INSERT'and not pdi_performance_private.stock_operator()then raise exception 'Origem Estoque restrita ao Vitor autorizado.'using errcode='42501';end if;
 if new.kind<>'movement'or new.person_id is not null or coalesce(j->>'movement_type','')<>'internal'or j->>'fee'is distinct from'false'or coalesce(j->>'collected_cents','')<>'0'or coalesce(j->>'spent_cents','')<>'0'then raise exception 'Estoque registra somente movimentação interna do dia, sem taxa ou valores financeiros.'using errcode='22023';end if;end if;
 if new.work_date is null or not isfinite(new.work_date)or(new.kind<>'schedule'and new.work_date>pdi_performance_private.today_manaus())then raise exception 'Data inválida para registro realizado.'using errcode='22023';end if;
 if jsonb_typeof(j)is distinct from'object'or length(coalesce(j->>'notes',''))>1000 then raise exception 'Dados ou observação inválidos.'using errcode='22023';end if;
 if new.kind<>'attendance'then
 select id,name,plate,model,brand,model_year,acquired_on,active,notes,revision,created_at,created_by,updated_at,updated_by,null::text into v from public.pdi_logistics_vehicles where id=new.vehicle_id;
 if v.id is null or(not v.active and(tg_op='INSERT'or new.vehicle_id is distinct from old.vehicle_id))then raise exception 'Selecione um veículo ativo.'using errcode='22023';end if;
 else if new.vehicle_id is not null then raise exception 'Jornada não utiliza veículo.'using errcode='22023';end if;end if;
 if new.kind in('movement','replacement','attendance','fuel')and new.origin_module<>'stock'then
 select id,full_name,kind,profile_id,expected_minutes,active,notes,revision,created_at,created_by,updated_at,updated_by,null::text into p from public.pdi_logistics_people where id=new.person_id;
 if p.id is null or(not p.active and(tg_op='INSERT'or new.person_id is distinct from old.person_id))then raise exception 'Selecione um colaborador ativo.'using errcode='22023';end if;
 if new.kind in('movement','replacement')and p.kind not in('driver','other')and(tg_op='INSERT'or new.person_id is distinct from old.person_id)then raise exception 'Selecione um motorista ou colaborador de outro setor.'using errcode='22023';end if;
 if new.kind='attendance'and p.kind not in('driver','helper')and(tg_op='INSERT'or new.person_id is distinct from old.person_id)then raise exception 'Controle de ponto exclusivo de motoristas e ajudantes da Logística.'using errcode='22023';end if;
 elsif new.person_id is not null then raise exception 'Este registro não utiliza colaborador.'using errcode='22023';end if;
 case new.kind
 when'movement'then keys:=array['movement_type','orders','order_number','invoice_number','order_value_cents','m2','km','fee','collected_cents','spent_cents','notes'];
 when'replacement'then keys:=array['sector','other_reason','m2','km','notes'];
 when'attendance'then keys:=array['entry','lunch_out','lunch_in','exit','notes','expected_minutes','worked_minutes','balance_minutes','next_day'];
 when'maintenance'then keys:=array['maintenance_type','service','cost_cents','end_date','notes'];
 when'schedule'then keys:=array['maintenance_type','estimated_cents','status','service','notes'];
 when'fuel'then keys:=array['liters','cost_cents','notes'];
 else raise exception 'Tipo de registro inválido.'using errcode='22023';end case;
 if exists(select 1 from jsonb_object_keys(j)k where not(k=any(keys)))then raise exception 'Campo não permitido para este processo.'using errcode='22023';end if;
 if new.kind in('movement','replacement')then
 n:=pdi_performance_private.log_number(j,'m2',0,999999999.999,3);x:=pdi_performance_private.log_number(j,'km',0,999999999.999,3);j:=j||jsonb_build_object('m2',n,'km',x);
 if new.kind='movement'then
 if new.origin_module='stock'and exists(select 1 from public.pdi_logistics_records r where r.kind='stock_waste'and r.active and not r.is_deleted and r.data->>'stock_entry'=new.id::text and(r.data->>'m2_wasted')::numeric>(j->>'m2')::numeric)then raise exception 'Área movimentada não pode ser menor que o desperdício registrado.'using errcode='22023';end if;
 if coalesce(j->>'movement_type','')not in('internal','external')or jsonb_typeof(j->'fee')is distinct from'boolean'then raise exception 'Informe tipo de movimentação e se há taxa.'using errcode='22023';end if;

 -- Um movimento externo pode transportar vários pedidos, sem multiplicar a viagem.
 if j->>'movement_type'='external'then
  if j?'orders'then
   if jsonb_typeof(j->'orders')is distinct from'array'then raise exception 'Informe uma lista de pedidos para a movimentação externa.'using errcode='22023';end if;
   orders_input:=j->'orders';
  elsif nullif(btrim(coalesce(j->>'order_number','')),'')is not null then
   -- Compatibilidade com clientes de pedido único, sem reduzir uma lista já cadastrada.
   if tg_op='UPDATE'and(case when jsonb_typeof(old.data->'orders')='array'then jsonb_array_length(old.data->'orders')else 0 end)>1 then
    raise exception 'Este lançamento possui vários pedidos. Atualize a página e ajuste a lista completa.'using errcode='22023';
   end if;
   orders_input:=jsonb_build_array(jsonb_build_object('order_number',j->'order_number','invoice_number',j->'invoice_number','order_value_cents',j->'order_value_cents'));
  else
   if tg_op='INSERT'or old.data->>'movement_type'is distinct from'external'or nullif(btrim(coalesce(old.data->>'order_number','')),'')is not null
    or(case when jsonb_typeof(old.data->'orders')='array'then jsonb_array_length(old.data->'orders')else 0 end)>0 then
    raise exception 'Informe ao menos um pedido para a movimentação externa.'using errcode='22023';
   end if;
   -- Externa histórica sem pedido: não inventa identidade para nota ou valor já informados.
   j:=j-'order_number';
   if nullif(btrim(coalesce(j->>'invoice_number','')),'')is null then j:=j-'invoice_number';
   else
    if jsonb_typeof(j->'invoice_number')is distinct from'string'or btrim(j->>'invoice_number')!~'^[0-9]{1,20}$'then
     raise exception 'O número da nota fiscal deve conter de 1 a 20 dígitos, em texto.'using errcode='22023';
    end if;j:=j||jsonb_build_object('invoice_number',btrim(j->>'invoice_number'));
   end if;
   if nullif(btrim(coalesce(j->>'order_value_cents','')),'')is null then j:=j-'order_value_cents';
   else n:=pdi_performance_private.log_number(j,'order_value_cents',0,99999999999,0);j:=j||jsonb_build_object('order_value_cents',n);end if;
  end if;
  if orders_input is not null then
   if jsonb_array_length(orders_input)not between 1 and 200 then raise exception 'Informe de 1 a 200 pedidos por movimentação externa.'using errcode='22023';end if;
   for order_item in select value from jsonb_array_elements(orders_input)loop
    if jsonb_typeof(order_item)is distinct from'object'then raise exception 'Cada pedido deve informar número, nota fiscal opcional e valor opcional.'using errcode='22023';end if;
    if exists(select 1 from jsonb_object_keys(order_item)k where k not in('order_number','invoice_number','order_value_cents'))then raise exception 'Campo não permitido no pedido da movimentação.'using errcode='22023';end if;
    order_code:=btrim(coalesce(order_item->>'order_number',''));
    if jsonb_typeof(order_item->'order_number')is distinct from'string'or order_code!~'^[0-9]{1,20}$'then
     raise exception 'Cada pedido deve conter de 1 a 20 dígitos, em texto.'using errcode='22023';
    end if;
    if order_code=any(seen_orders)then raise exception 'Há pedidos repetidos na movimentação: %.',order_code using errcode='22023';end if;
    seen_orders:=array_append(seen_orders,order_code);
    order_clean:=jsonb_build_object('order_number',order_code);
    if nullif(btrim(coalesce(order_item->>'invoice_number','')),'')is not null then
     if jsonb_typeof(order_item->'invoice_number')is distinct from'string'or btrim(order_item->>'invoice_number')!~'^[0-9]{1,20}$'then
      raise exception 'O número da nota fiscal deve conter de 1 a 20 dígitos, em texto.'using errcode='22023';
     end if;order_clean:=order_clean||jsonb_build_object('invoice_number',btrim(order_item->>'invoice_number'));
    end if;
    if nullif(btrim(coalesce(order_item->>'order_value_cents','')),'')is not null then
     n:=pdi_performance_private.log_number(order_item,'order_value_cents',0,99999999999,0);
     order_clean:=order_clean||jsonb_build_object('order_value_cents',n);
    end if;
    orders_canonical:=orders_canonical||jsonb_build_array(order_clean);
   end loop;
   -- A lista é a única fonte para pedidos/notas/valores de um lançamento identificado.
   j:=(j-array['order_number','invoice_number','order_value_cents'])||jsonb_build_object('orders',orders_canonical);
  end if;
 else
  -- Internas e Estoque não carregam campos ocultos da entrega externa.
  j:=j-array['orders','order_number','invoice_number','order_value_cents'];
 end if;
 n:=pdi_performance_private.log_number(j,'collected_cents',0,99999999999,0);x:=pdi_performance_private.log_number(j,'spent_cents',0,99999999999,0);
 if not(j->>'fee')::boolean and n<>0 then raise exception 'Sem taxa, o arrecadado deve ser zero.'using errcode='22023';end if;j:=j||jsonb_build_object('collected_cents',n,'spent_cents',x);
 else
 if coalesce(j->>'sector','')not in('comercial','producao','transporte','almoxarifado','outros')or length(coalesce(j->>'other_reason',''))>150 or(j->>'sector'='outros'and length(btrim(coalesce(j->>'other_reason','')))<3)then raise exception 'Informe o setor; para Outros, detalhe em até 150 caracteres.'using errcode='22023';end if;
 end if;
 elsif new.kind='attendance'then
 a:=pdi_performance_private.log_number(j,'entry',0,1439,0)::int;b:=pdi_performance_private.log_number(j,'exit',0,1439,0)::int;
 if(j->>'lunch_out'is null)is distinct from(j->>'lunch_in'is null)then raise exception 'Preencha os dois horários de almoço ou nenhum.'using errcode='22023';end if;
 if j->>'lunch_out'is null then seq:=array[a,b];else seq:=array[a,pdi_performance_private.log_number(j,'lunch_out',0,1439,0)::int,pdi_performance_private.log_number(j,'lunch_in',0,1439,0)::int,b];end if;
 prev:=a;start_min:=a;for a in 2..cardinality(seq)loop
 n:=seq[a]+offset_day*1440;if n<prev then offset_day:=offset_day+1;n:=seq[a]+offset_day*1440;end if;
 if offset_day>1 or n-start_min>1440 then raise exception 'Horários fora de ordem ou jornada superior a 24 horas.'using errcode='22023';end if;
 if cardinality(seq)=4 and a=3 then pause:=n-prev;end if;prev:=n::int;end loop;end_min:=prev;worked:=end_min-start_min-pause;
 if tg_op='UPDATE'and new.person_id=old.person_id then expected:=(old.data->>'expected_minutes')::int;else expected:=p.expected_minutes;end if;
 j:=jsonb_build_object('entry',seq[1],'lunch_out',case when cardinality(seq)=4 then seq[2]else null end,'lunch_in',case when cardinality(seq)=4 then seq[3]else null end,'exit',seq[cardinality(seq)],'expected_minutes',expected,'worked_minutes',worked,'balance_minutes',worked-expected,'next_day',offset_day=1,'notes',coalesce(j->>'notes',''));
 elsif new.kind in('maintenance','schedule')then
 if coalesce(j->>'maintenance_type','')not in('corrective','preventive')or length(coalesce(j->>'service',''))>500 then raise exception 'Informe o tipo e um serviço de até 500 caracteres.'using errcode='22023';end if;
 if new.kind='maintenance'then
 if length(btrim(coalesce(j->>'service','')))=0 then raise exception 'Informe o serviço realizado.'using errcode='22023';end if;
 n:=pdi_performance_private.log_number(j,'cost_cents',0,99999999999,0);j:=j||jsonb_build_object('cost_cents',n);
 if nullif(j->>'end_date','')is not null then begin end_day:=(j->>'end_date')::date;exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Data final inválida.'using errcode='22023';end;
 if not isfinite(end_day)or end_day<new.work_date or end_day>pdi_performance_private.today_manaus()then raise exception 'A data final deve ser entre o início e hoje.'using errcode='22023';end if;end if;j:=j||jsonb_build_object('end_date',end_day);
 else n:=pdi_performance_private.log_number(j,'estimated_cents',0,99999999999,0);if coalesce(j->>'status','')not in('planned','completed')or(j->>'status'='completed'and new.work_date>pdi_performance_private.today_manaus())then raise exception 'Informe a situação do cronograma.'using errcode='22023';end if;j:=j||jsonb_build_object('estimated_cents',n);end if;
 elsif new.kind='fuel'then n:=pdi_performance_private.log_number(j,'liters',0.001,999999.999,3);x:=pdi_performance_private.log_number(j,'cost_cents',0,99999999999,0);j:=j||jsonb_build_object('liters',n,'cost_cents',x);
 end if;
 new.data:=j||jsonb_build_object('notes',coalesce(j->>'notes',''));
 if tg_op='INSERT'or new.vehicle_id is distinct from old.vehicle_id then new.vehicle_name_snapshot:=v.name;new.plate_snapshot:=v.plate;else new.vehicle_name_snapshot:=old.vehicle_name_snapshot;new.plate_snapshot:=old.plate_snapshot;end if;
 if tg_op='INSERT'or new.person_id is distinct from old.person_id then new.person_name_snapshot:=case when new.origin_module='stock'then(select full_name from public.profiles where id=auth.uid())else p.full_name end;else new.person_name_snapshot:=old.person_name_snapshot;end if;
 if tg_op='UPDATE'and row(new.work_date,new.vehicle_id,new.person_id,new.data,new.active)is not distinct from row(old.work_date,old.vehicle_id,old.person_id,old.data,old.active)then raise exception 'Não há alteração no registro.'using errcode='22023';end if;
 if tg_op='INSERT'then new.reason:=null;end if;new.updated_at:=clock_timestamp();new.updated_by:=auth.uid();return new;end $function$;

notify pgrst,'reload schema';
