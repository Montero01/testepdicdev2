-- Conflitos de versão são erros de aplicação HTTP 409 (PT409).
-- 40001 fica reservado a falhas reais de serialização do PostgreSQL.
-- Preserva assinaturas, validações, privilégios e lógica de gravação.


CREATE OR REPLACE FUNCTION pdi_performance_private.sales_import(p_campaign uuid, p_campaign_revision integer, p_file_name text, p_file_hash text, p_rows jsonb, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare c public.pdi_sales_campaigns%rowtype;r jsonb;g jsonb;oldrow public.pdi_sales_daily%rowtype;newrow public.pdi_sales_daily%rowtype;metrics jsonb;dataj jsonb;sourcej jsonb;k text;n numeric;d date;sid uuid;created integer:=0;updated integer:=0;unchanged integer:=0;total_count integer:=0;batch uuid:=gen_random_uuid();begin
if not pdi_performance_private.sales_manage()then raise exception 'Importação restrita à coordenação, gerência e Diretoria.'using errcode='42501';end if;
if p_file_name is null or length(p_file_name)not between 1 and 200 or p_file_hash is null or p_file_hash!~'^[a-f0-9]{64}$'or p_reason is null or length(btrim(p_reason))not between 10 and 300 or p_rows is null or jsonb_typeof(p_rows)<>'array'then raise exception 'Arquivo, justificativa ou lote inválido.'using errcode='22023';end if;
if jsonb_array_length(p_rows)not between 1 and 2000 then raise exception 'Importe de 1 a 2.000 lançamentos diários por vez.'using errcode='22023';end if;
select *into c from public.pdi_sales_campaigns where id=p_campaign for update;if c.id is null or c.revision is distinct from p_campaign_revision then raise exception 'Prévia desatualizada. Leia a planilha novamente e gere uma nova prévia antes de importar.'using errcode='PT409';end if;
if c.start_date is null then raise exception 'Configure as datas da campanha antes de importar.'using errcode='22023';end if;
if(select count(*)from jsonb_array_elements(p_rows)x)<>(select count(distinct(x->>'seller',x->>'date'))from jsonb_array_elements(p_rows)x)then raise exception 'Participante e data repetidos no lote.'using errcode='22023';end if;
if exists(select 1 from jsonb_array_elements(p_rows)x where jsonb_typeof(x->'orders')is distinct from 'array')then raise exception 'Rastreio dos pedidos inválido.'using errcode='22023';end if;
if(select count(*)from jsonb_array_elements(p_rows)x cross join lateral jsonb_array_elements_text(x->'orders')o)<>(select count(distinct o.value)from jsonb_array_elements(p_rows)x cross join lateral jsonb_array_elements_text(x->'orders')o)then raise exception 'Pedido repetido entre os lançamentos do lote.'using errcode='22023';end if;
for r in select value from jsonb_array_elements(p_rows)order by value->>'seller',value->>'date'loop
sid:=(r->>'seller')::uuid;d:=(r->>'date')::date;if sid is null or d is null or not pdi_performance_private.sales_participant(sid)or d<'2000-01-01'::date or d>pdi_performance_private.today_manaus()then raise exception 'Participante ou data inválida para o histórico.'using errcode='22023';end if;
metrics:=r->'metrics';if jsonb_typeof(metrics)is distinct from 'object'or(select count(*)from jsonb_object_keys(metrics))<>5 then raise exception 'Matriz de indicadores importados inválida.'using errcode='22023';end if;
foreach k in array ARRAY['salesQty','salesValue','salesArea','fullQty','fullValue']loop if jsonb_typeof(metrics->k)is distinct from 'number'then raise exception 'Indicador numérico obrigatório: %',k using errcode='22023';end if;n:=(metrics->>k)::numeric;if n<0 or n>1000000000000 or n<>trunc(n)then raise exception 'Indicador fora do limite: %',k using errcode='22023';end if;end loop;
if(metrics->>'salesQty')::numeric<1 or(metrics->>'fullQty')::numeric>(metrics->>'salesQty')::numeric or(metrics->>'fullValue')::numeric>(metrics->>'salesValue')::numeric or(metrics->>'fullQty')::numeric=0 and(metrics->>'fullValue')::numeric>0 or jsonb_array_length(r->'orders')<>(metrics->>'salesQty')::numeric or jsonb_array_length(r->'orders')>50000 then raise exception 'Quantidade, valor ou rastreio de pedidos inconsistente.'using errcode='22023';end if;
if exists(select 1 from jsonb_array_elements_text(r->'orders')o where o.value!~'^[0-9]{1,20}$')then raise exception 'Número de pedido inválido.'using errcode='22023';end if;
if exists(select 1 from public.pdi_sales_daily x where x.campaign_id=p_campaign and not x.deleted and(x.seller_id<>sid or x.work_date<>d)and(x.import_source->'orders')?|array(select jsonb_array_elements_text(r->'orders')))then raise exception 'Há pedidos já vinculados a outro vendedor ou data. Revise o vínculo antes de importar.'using errcode='22023';end if;
select *into oldrow from public.pdi_sales_daily where campaign_id=p_campaign and seller_id=sid and work_date=d and not deleted for update;
if oldrow.id is not null and(oldrow.id::text is distinct from r->>'expected_id'or oldrow.revision is distinct from(r->>'expected_revision')::integer)or oldrow.id is null and r->>'expected_id'is not null then raise exception 'Prévia desatualizada: há lançamentos alterados. Leia a planilha novamente e gere uma nova prévia.'using errcode='PT409';end if;
sourcej:=jsonb_build_object('file_name',p_file_name,'file_sha256',p_file_hash,'orders',r->'orders','metrics',metrics);
if oldrow.id is not null and oldrow.data@>metrics and oldrow.import_source is not distinct from sourcej then unchanged:=unchanged+1;continue;end if;
if oldrow.id is null then
dataj:='{"habitatValue":null,"habitatArea":null,"laminatedValue":null,"laminatedArea":null,"quotesQty":null,"quotesValue":null,"errorsQty":null,"errorsValue":null,"errorsArea":null,"customers":null,"bitrix":null,"notes":""}'::jsonb||metrics;
insert into public.pdi_sales_daily(campaign_id,seller_id,work_date,data,created_by,updated_by,import_source)values(p_campaign,sid,d,dataj,auth.uid(),auth.uid(),sourcej)returning *into newrow;created:=created+1;
else
dataj:=oldrow.data||metrics;
if(dataj->>'habitatValue')::numeric>(dataj->>'salesValue')::numeric or(dataj->>'laminatedValue')::numeric>(dataj->>'salesValue')::numeric or(dataj->>'habitatArea')::numeric>(dataj->>'salesArea')::numeric or(dataj->>'laminatedArea')::numeric>(dataj->>'salesArea')::numeric then raise exception 'As vendas importadas ficaram abaixo dos valores manuais de Habitat/Laminado. Revise antes de importar.'using errcode='22023';end if;
update public.pdi_sales_daily set data=dataj,revision=revision+1,updated_at=clock_timestamp(),updated_by=auth.uid(),import_source=sourcej where id=oldrow.id returning *into newrow;updated:=updated+1;end if;
perform pdi_performance_private.record_event('sales_campaign','importacoes',case when oldrow.id is null then'SALES_XLS_CREATED'else'SALES_XLS_UPDATED'end,sid,case when oldrow.id is null then null else to_jsonb(oldrow)end,to_jsonb(newrow)||jsonb_build_object('import_batch',batch),p_reason);total_count:=total_count+(metrics->>'salesQty')::integer;
end loop;
perform pdi_performance_private.record_event('sales_campaign','importacoes','SALES_XLS_IMPORTED',auth.uid(),null,jsonb_build_object('batch',batch,'file_name',p_file_name,'file_sha256',p_file_hash,'created',created,'updated',updated,'unchanged',unchanged,'orders_changed',total_count),p_reason);
return jsonb_build_object('batch',batch,'created',created,'updated',updated,'unchanged',unchanged);end $function$;

CREATE OR REPLACE FUNCTION pdi_performance_private.sales_save(p_id uuid, p_campaign uuid, p_seller uuid, p_date date, p_data jsonb, p_revision integer, p_campaign_revision integer, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare c public.pdi_sales_campaigns%rowtype;oldrow public.pdi_sales_daily%rowtype;newrow public.pdi_sales_daily%rowtype;k text;n numeric;customer jsonb;begin
if not pdi_performance_private.sales_access()or not pdi_performance_private.sales_participant(p_seller)or(not pdi_performance_private.sales_manage()and p_seller is distinct from auth.uid())then raise exception 'Participante fora do seu acesso.'using errcode='42501';end if;
select *into c from public.pdi_sales_campaigns where id=p_campaign for share;
if c.id is null or c.revision is distinct from p_campaign_revision then raise exception 'A campanha mudou. Atualize os dados.'using errcode='PT409';end if;
if c.start_date is null or p_date is null or p_date<'2000-01-01'::date or p_date>pdi_performance_private.today_manaus()then raise exception 'Configure a campanha e use uma data válida, até hoje; o histórico pode anteceder a campanha.'using errcode='22023';end if;
if p_data is null or jsonb_typeof(p_data)<>'object'then raise exception 'Indicadores inválidos.'using errcode='22023';end if;
if exists(select 1 from jsonb_object_keys(p_data) as x(k) where not(x.k=any(ARRAY['salesQty','salesValue','salesArea','habitatValue','habitatArea','laminatedValue','laminatedArea','quotesQty','quotesValue','errorsQty','errorsValue','errorsArea','fullQty','fullValue','bitrix','customers','notes'])))then raise exception 'Campo não reconhecido.'using errcode='22023';end if;
foreach k in array ARRAY['salesQty','salesValue','salesArea','habitatValue','habitatArea','laminatedValue','laminatedArea','quotesQty','quotesValue','errorsQty','errorsValue','errorsArea','fullQty','fullValue']loop
if jsonb_typeof(p_data->k)is distinct from 'number'then raise exception 'Indicador obrigatório: %',k using errcode='22023';end if;n:=(p_data->>k)::numeric;
if n<0 or n>1000000000000 or n<>trunc(n)then raise exception 'Valor inválido: %',k using errcode='22023';end if;end loop;
if jsonb_typeof(p_data->'bitrix')is distinct from 'boolean'or jsonb_typeof(p_data->'customers')is distinct from 'array'or jsonb_typeof(p_data->'notes')is distinct from 'string'or length(p_data->>'notes')>500 then raise exception 'Revise Bitrix, clientes e observações.'using errcode='22023';end if;
if jsonb_array_length(p_data->'customers')>500 then raise exception 'Limite de 500 novos clientes por dia.'using errcode='22023';end if;
for customer in select value from jsonb_array_elements(p_data->'customers')loop
if jsonb_typeof(customer)<>'object'or jsonb_typeof(customer->'name')is distinct from 'string'or length(btrim(customer->>'name'))not between 1 and 150 or jsonb_typeof(customer->'reference')is distinct from 'string'or length(customer->>'reference')>80 then raise exception 'Identificação do cliente inválida.'using errcode='22023';end if;end loop;
if(p_data->>'salesQty')::numeric=0 and((p_data->>'salesValue')::numeric>0 or(p_data->>'salesArea')::numeric>0)or(p_data->>'quotesQty')::numeric=0 and(p_data->>'quotesValue')::numeric>0 or(p_data->>'fullQty')::numeric=0 and(p_data->>'fullValue')::numeric>0 then raise exception 'Informe as quantidades correspondentes aos valores.'using errcode='22023';end if;
foreach k in array ARRAY['habitatValue','laminatedValue','fullValue']loop if(p_data->>k)::numeric>(p_data->>'salesValue')::numeric then raise exception 'Valor parcial excede vendas totais.'using errcode='22023';end if;end loop;
foreach k in array ARRAY['habitatArea','laminatedArea']loop if(p_data->>k)::numeric>(p_data->>'salesArea')::numeric then raise exception 'Área parcial excede área total.'using errcode='22023';end if;end loop;
if(p_data->>'fullQty')::numeric>(p_data->>'salesQty')::numeric then raise exception 'Quantidade sem desconto excede vendas totais.'using errcode='22023';end if;
select *into oldrow from public.pdi_sales_daily where id=p_id for update;
if oldrow.id is null then
if p_revision is not null then raise exception 'Registro indisponível.'using errcode='PT409';end if;
insert into public.pdi_sales_daily(id,campaign_id,seller_id,work_date,data,created_by,updated_by)values(p_id,p_campaign,p_seller,p_date,p_data,auth.uid(),auth.uid())returning *into newrow;
else
if not pdi_performance_private.sales_manage()and(oldrow.seller_id is distinct from auth.uid()or exists(select 1 from jsonb_each(p_data)e where oldrow.data->e.key is distinct from e.value and jsonb_typeof(oldrow.data->e.key)is distinct from 'null'))then raise exception 'Você pode apenas complementar os indicadores pendentes do próprio lançamento.'using errcode='42501';end if;
if oldrow.deleted or oldrow.revision is distinct from p_revision then raise exception 'O lançamento mudou. Atualize antes de ajustar.'using errcode='PT409';end if;
if oldrow.campaign_id<>p_campaign or oldrow.seller_id<>p_seller or oldrow.work_date<>p_date then raise exception 'Participante e data não podem ser alterados; exclua e registre novamente.'using errcode='22023';end if;
if length(btrim(coalesce(p_reason,'')))not between 10 and 300 then raise exception 'Justifique o ajuste em 10 a 300 caracteres.'using errcode='22023';end if;
update public.pdi_sales_daily set data=p_data,revision=revision+1,updated_at=clock_timestamp(),updated_by=auth.uid()where id=p_id returning *into newrow;end if;
perform pdi_performance_private.record_event('sales_campaign','lancamentos',case when oldrow.id is null then'SALES_CREATED'else'SALES_UPDATED'end,p_seller,case when oldrow.id is null then null else to_jsonb(oldrow)end,to_jsonb(newrow),p_reason);return jsonb_build_object('id',newrow.id,'revision',newrow.revision);
exception when unique_violation then raise exception 'Já existe lançamento deste participante neste dia.'using errcode='23505';end $function$;

CREATE OR REPLACE FUNCTION pdi_performance_private.sales_rules(p_id uuid, p_name text, p_start date, p_end date, p_rules jsonb, p_revision integer, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare c public.pdi_sales_campaigns%rowtype;k text;r jsonb;n numeric;begin
if not pdi_performance_private.sales_manage()then raise exception 'Configuração restrita à coordenação e gestão.'using errcode='42501';end if;
if p_start is null or p_end is null or p_start>p_end or length(btrim(p_name))not between 1 and 100 or p_rules is null or jsonb_typeof(p_rules)<>'object' or length(btrim(coalesce(p_reason,'')))not between 10 and 300 then raise exception 'Confira as datas, nome, regras e justificativa (10 a 300 caracteres).'using errcode='22023';end if;
select *into c from public.pdi_sales_campaigns where id=p_id for update;if c.id is null or c.revision is distinct from p_revision then raise exception 'A configuração mudou. Atualize os dados.'using errcode='PT409';end if;
for k,r in select key,value from jsonb_each(p_rules)loop
if not(k=any(ARRAY['salesQty','salesValue','salesArea','habitatValue','habitatArea','laminatedValue','laminatedArea','quotesQty','quotesValue','errorsQty','errorsValue','errorsArea','fullQty','fullValue','conversion','ticket','customers']))or jsonb_typeof(r)<>'object' or jsonb_typeof(r->'enabled')is distinct from 'boolean' then raise exception 'Regra inválida.'using errcode='22023';end if;
if(r->>'enabled')::boolean then
if jsonb_typeof(r->'target')is distinct from 'number'or jsonb_typeof(r->'points')is distinct from 'number'then raise exception 'Meta e pontos devem ser números.'using errcode='22023';end if;
if(r->>'target')::numeric<=0 or(r->>'target')::numeric>1000000000000 or(r->>'points')::numeric<0 or(r->>'points')::numeric>1000000 then raise exception 'Meta ou pontos fora do limite.'using errcode='22023';end if;end if;end loop;
update public.pdi_sales_campaigns set name=btrim(p_name),start_date=p_start,end_date=p_end,rules=p_rules,revision=revision+1,updated_at=clock_timestamp(),updated_by=auth.uid()where id=p_id;
perform pdi_performance_private.record_event('sales_campaign','campanha','SALES_RULES_UPDATED',null,to_jsonb(c),(select to_jsonb(x)from public.pdi_sales_campaigns x where id=p_id),p_reason);return jsonb_build_object('ok',true);end $function$;

CREATE OR REPLACE FUNCTION pdi_performance_private.sales_delete(p_id uuid, p_revision integer, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$declare r public.pdi_sales_daily%rowtype;begin
if not pdi_performance_private.sales_manage()then raise exception 'Exclusão restrita à coordenação e gestão.'using errcode='42501';end if;
if length(btrim(coalesce(p_reason,'')))not between 10 and 300 then raise exception 'Justifique a exclusão em 10 a 300 caracteres.'using errcode='22023';end if;
select *into r from public.pdi_sales_daily where id=p_id for update;if r.id is null or r.deleted or r.revision is distinct from p_revision then raise exception 'O lançamento mudou. Atualize os dados.'using errcode='PT409';end if;
update public.pdi_sales_daily set deleted=true,revision=revision+1,updated_at=clock_timestamp(),updated_by=auth.uid()where id=p_id;
perform pdi_performance_private.record_event('sales_campaign','lancamentos','SALES_DELETED',r.seller_id,to_jsonb(r),(select to_jsonb(x)from public.pdi_sales_daily x where id=p_id),p_reason);return jsonb_build_object('ok',true);end $function$;

CREATE OR REPLACE FUNCTION pdi_performance_private.sales_targets_save(p_campaign uuid, p_seller uuid, p_month date, p_targets bigint[], p_verified text[], p_revision integer, p_campaign_revision integer, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare oldrow public.pdi_sales_targets%rowtype;newrow public.pdi_sales_targets%rowtype;c public.pdi_sales_campaigns%rowtype;t bigint;prev bigint:=0;m text;begin
if not pdi_performance_private.sales_manage()then raise exception 'Metas individuais restritas à gestão autorizada do Comercial.'using errcode='42501';end if;
select *into c from public.pdi_sales_campaigns where id=p_campaign for update;if c.id is null or c.revision is distinct from p_campaign_revision then raise exception 'A campanha mudou. Atualize os dados.'using errcode='PT409';end if;
if p_seller is null or not pdi_performance_private.sales_participant(p_seller)or p_month is null or p_month<>date_trunc('month',p_month)::date or p_month<date_trunc('month',(c.evaluation_settings->>'criteria_start')::date)::date or p_targets is null or cardinality(p_targets)>3 or coalesce(array_ndims(p_targets),1)<>1 or p_verified is null or cardinality(p_verified)>6 or coalesce(array_ndims(p_verified),1)<>1 or length(btrim(coalesce(p_reason,'')))not between 10 and 300 then raise exception 'Revise participante, mês, metas e justificativa.'using errcode='22023';end if;
foreach t in array p_targets loop if t is null or t<=prev or t>1000000000000 then raise exception 'Use até três metas positivas em ordem crescente.'using errcode='22023';end if;prev:=t;end loop;
foreach m in array p_verified loop if m is null or m not in(select to_char(p_month-(i||' months')::interval,'YYYY-MM')from generate_series(1,6)i)then raise exception 'Confirme somente os seis meses anteriores ao mês avaliado.'using errcode='22023';end if;end loop;
if cardinality(p_verified)<>(select count(distinct x)from unnest(p_verified)x)then raise exception 'Mês histórico repetido.'using errcode='22023';end if;
select *into oldrow from public.pdi_sales_targets where campaign_id=p_campaign and seller_id=p_seller and target_month=p_month for update;
if oldrow.campaign_id is null then if p_revision is not null then raise exception 'As metas mudaram. Atualize.'using errcode='PT409';end if;insert into public.pdi_sales_targets(campaign_id,seller_id,target_month,targets_cents,verified_months,created_by,updated_by)values(p_campaign,p_seller,p_month,p_targets,p_verified,auth.uid(),auth.uid())returning *into newrow;
else if oldrow.revision is distinct from p_revision then raise exception 'As metas mudaram. Atualize.'using errcode='PT409';end if;update public.pdi_sales_targets set targets_cents=p_targets,verified_months=p_verified,revision=revision+1,updated_at=clock_timestamp(),updated_by=auth.uid()where campaign_id=p_campaign and seller_id=p_seller and target_month=p_month returning *into newrow;end if;
perform pdi_performance_private.record_event('sales_campaign','metas_individuais','SALES_TARGETS_UPDATED',p_seller,case when oldrow.campaign_id is null then null else to_jsonb(oldrow)end,to_jsonb(newrow),p_reason);return jsonb_build_object('ok',true,'revision',newrow.revision);end $function$;

CREATE OR REPLACE FUNCTION pdi_performance_private.sales_evaluation_settings(p_campaign uuid, p_revision integer, p_scope text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$declare c public.pdi_sales_campaigns%rowtype;begin
if not pdi_performance_private.sales_manage()then raise exception 'Configuração restrita à gestão do Comercial.'using errcode='42501';end if;
if p_scope is null or p_scope not in('month','campaign')or length(btrim(coalesce(p_reason,'')))not between 10 and 300 then raise exception 'Escopo ou justificativa inválidos.'using errcode='22023';end if;
select *into c from public.pdi_sales_campaigns where id=p_campaign for update;if c.id is null or c.revision is distinct from p_revision then raise exception 'A campanha mudou. Atualize.'using errcode='PT409';end if;
update public.pdi_sales_campaigns set evaluation_settings=jsonb_set(evaluation_settings,'{sales_scope}',to_jsonb(p_scope)),revision=revision+1,updated_at=clock_timestamp(),updated_by=auth.uid()where id=p_campaign;
perform pdi_performance_private.record_event('sales_campaign','configuracao','SALES_EVALUATION_SETTINGS_UPDATED',null,c.evaluation_settings,(select evaluation_settings from public.pdi_sales_campaigns where id=p_campaign),p_reason);return jsonb_build_object('ok',true);end $function$;

CREATE OR REPLACE FUNCTION public.pdi_logistics_save(p_id uuid, p_kind text, p_day date, p_vehicle uuid, p_person uuid, p_data jsonb, p_revision integer DEFAULT NULL::integer, p_active boolean DEFAULT true, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$declare r record;begin
 perform pdi_access_private.assert_allowed('logistics',true);

 if p_revision is null then
 begin insert into public.pdi_logistics_records(id,kind,work_date,vehicle_id,person_id,data)values(p_id,p_kind,p_day,p_vehicle,p_person,p_data)returning id,revision into r;
 exception when unique_violation then
 select id,revision into r from public.pdi_logistics_records where id=p_id and created_by=auth.uid()and kind=p_kind;
 if r.id is null then raise exception 'Já existe um apontamento de jornada para esse colaborador/dia ou identificação duplicada.'using errcode='23505';end if;
 return jsonb_build_object('id',r.id,'revision',r.revision,'already_saved',true);end;
 else
 update public.pdi_logistics_records set work_date=p_day,vehicle_id=p_vehicle,person_id=p_person,data=p_data,active=p_active,reason=p_reason where id=p_id and kind=p_kind and revision=p_revision returning id,revision into r;
 if r.id is null then raise exception 'Registro alterado por outra pessoa ou fora do seu acesso. Atualize antes de ajustar.'using errcode='PT409';end if;end if;
 return jsonb_build_object('id',r.id,'revision',r.revision,'already_saved',false);end $function$;

CREATE OR REPLACE FUNCTION pdi_performance_private.save_pcp_waste(p_pcp_id uuid, p_day date, p_m2_wasted numeric, p_id uuid, p_revision integer, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare d public.pdi_pcp_daily%rowtype;w public.pdi_pcp_waste%rowtype;result jsonb;begin
 perform pdi_access_private.assert_allowed('pcp_m2',true);
 if not pdi_performance_private.can_record_pcp_waste()then raise exception 'Desperdício restrito à supervisão e gerência autorizada de Produção.'using errcode='42501';end if;
 if p_pcp_id is null or p_day is null or not isfinite(p_day)or p_day<'2020-01-01'or p_day>pdi_performance_private.today_manaus()then raise exception 'Selecione o PCP e uma data válida até hoje.'using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('pcp-waste:'||p_pcp_id::text||':'||p_day::text,0));
 if p_id is not null then select *into w from public.pdi_pcp_waste where id=p_id and not is_deleted for update;end if;
 if w.id is null then select *into w from public.pdi_pcp_waste where pcp_id=p_pcp_id and work_date=p_day and not is_deleted for update;end if;
 if w.id is not null then
 if p_revision is null and w.id=p_id and w.pcp_id=p_pcp_id and w.work_date=p_day and w.m2_wasted=p_m2_wasted then return to_jsonb(w)||jsonb_build_object('already_saved',true);end if;
 if w.revision is distinct from p_revision or w.id is distinct from p_id then raise exception 'Já existe desperdício para este PCP/dia ou o registro mudou. Atualize e abra os ajustes.'using errcode='PT409';end if;
 if w.pcp_id<>p_pcp_id or w.work_date<>p_day then raise exception 'PCP e data do registro não podem ser alterados.'using errcode='22023';end if;
 update public.pdi_pcp_waste set m2_wasted=p_m2_wasted,reason=p_reason where id=w.id and revision=p_revision returning to_jsonb(pdi_pcp_waste.*)into result;
 else
 if p_revision is not null then raise exception 'O desperdício não está mais disponível. Atualize a página.'using errcode='PT409';end if;
 -- Novas conferências são independentes dos atendimentos; não escolher uma linha arbitrária.
 insert into public.pdi_pcp_waste(id,entry_id,pcp_id,work_date,m2_wasted,reason,notes)values(coalesce(p_id,gen_random_uuid()),null,p_pcp_id,p_day,p_m2_wasted,p_reason,coalesce(p_reason,''))returning to_jsonb(pdi_pcp_waste.*)into result;
 end if;return result;
end$function$;

CREATE OR REPLACE FUNCTION pdi_performance_private.classify_pcp_error(p_id uuid, p_revision integer, p_error_type text, p_description text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare d public.pdi_pcp_daily%rowtype;result jsonb;
begin
 if not pdi_performance_private.can_classify_pcp_errors()then raise exception 'Classificação restrita ao master e à gestão de Produção autorizados.'using errcode='42501';end if;
 if length(btrim(coalesce(p_reason,'')))not between 10 and 300 then raise exception 'Justifique a classificação em 10 a 300 caracteres.'using errcode='22023';end if;
 select *into d from public.pdi_pcp_daily where id=p_id and not is_deleted and entry_kind='service'for update;
 if not found then raise exception 'Atendimento não encontrado.'using errcode='22023';end if;
 if p_revision is null or d.revision<>p_revision then raise exception 'O atendimento mudou. Atualize os dados antes de classificar.'using errcode='PT409';end if;
 update public.pdi_pcp_daily set error_type=nullif(btrim(p_error_type),''),error_description=nullif(btrim(p_description),''),edit_reason=btrim(p_reason)where id=p_id
 returning jsonb_build_object('id',id,'revision',revision)into result;
 return result;
end$function$;

notify pgrst,'reload schema';

