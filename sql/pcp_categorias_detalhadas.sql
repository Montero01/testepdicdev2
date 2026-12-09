-- Categorias detalhadas do PCP. NULL = Não atribuído; 'none' = Sem erro identificado.
-- Reinicialização solicitada pelo Gabriel: preserva os campos operacionais e audita as categorias anteriores.
lock table public.pdi_pcp_daily in share row exclusive mode;
do $reset$
declare actor uuid;previous_actor text:=current_setting('request.jwt.claim.sub',true);
 before_snapshot jsonb;after_snapshot jsonb;affected_ids uuid[];changed int;logged int;
begin
 select id into strict actor from public.profiles where lower(email)='gabrielmonteiro@pdicde.com'and is_master;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 select jsonb_agg(to_jsonb(d)-array['error_type','revision','updated_at','updated_by','edit_reason']order by d.id),
 array_agg(d.id)filter(where d.error_type is not null)into before_snapshot,affected_ids from public.pdi_pcp_daily d;
 update public.pdi_pcp_daily set error_type=null,
 edit_reason='Reclassificação solicitada por Gabriel Monteiro: categorias detalhadas de erro; deixar Não atribuído para revisão individual.'
 where error_type is not null;
 get diagnostics changed=row_count;
 select jsonb_agg(to_jsonb(d)-array['error_type','revision','updated_at','updated_by','edit_reason']order by d.id)
 into after_snapshot from public.pdi_pcp_daily d;
 if before_snapshot is distinct from after_snapshot then raise exception 'A redefinição alterou informações além da classificação e metadados de revisão.';end if;
 select count(*)into logged from public.pdi_performance_audit a join public.pdi_pcp_daily d on d.id=a.entry_id
 where d.id=any(affected_ids)and a.action='UPDATE'and a.actor_id=actor
 and a.before_data->>'error_type'is not null and a.after_data->>'error_type'is null
 and a.after_data->>'updated_at'=to_jsonb(d)->>'updated_at';
 if logged<>changed then raise exception 'Auditoria incompleta da reclassificação: % de %.',logged,changed;end if;
 if exists(select 1 from public.pdi_pcp_daily where error_type is not null)then raise exception 'Há registros com classificação remanescente.';end if;
 perform set_config('request.jwt.claim.sub',coalesce(previous_actor,''),true);
end$reset$;

alter table public.pdi_pcp_daily drop constraint pdi_pcp_error_type_check;
alter table public.pdi_pcp_daily add constraint pdi_pcp_error_type_check check(error_type in('none','attachment_missing_info','attachment_illegible','color_wrong','thickness_wrong','attachment_missing','finishing_missing','incorrect_dimensions','commercial_project_typo','existing_project_unassigned'));

CREATE OR REPLACE FUNCTION pdi_performance_private.guard_daily_entry()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare p public.profiles%rowtype; uid uuid:=auth.uid();
 caller_role text:=coalesce(current_setting('role',true),'none');
 trusted boolean; count_orders integer;seller_name text;
begin
 if tg_op='INSERT'and new.is_deleted then raise exception 'Não é permitido inserir registro excluído.'using errcode='42501';end if;
 if tg_op='UPDATE'and pdi_performance_private.soft_delete_guard(to_jsonb(old),to_jsonb(new))then new.updated_by:=auth.uid();new.updated_at:=clock_timestamp();new.revision:=old.revision+1;return new;end if;
 
 trusted:=caller_role='service_role' or (caller_role in ('none','postgres') and session_user in ('postgres','supabase_admin'));
 if tg_op='DELETE' then
   if not trusted then raise exception 'Lançamentos não podem ser excluídos pelo aplicativo.' using errcode='42501'; end if;
   return old;
 end if;
 if uid is null and not trusted then raise exception 'Autenticação necessária.' using errcode='42501'; end if;
 -- O tipo numeric do banco preserva milésimos de m². NaN/infinito são recusados explicitamente.
 perform pg_advisory_xact_lock(hashtextextended('pcp-waste:'||new.pcp_id::text||':'||new.work_date::text,0));
 if new.m2_saved is null or new.m2_saved::text in ('NaN','Infinity','-Infinity') or new.m2_saved<0 or new.m2_saved>=1000000000 or scale(new.m2_saved)>3 then
   raise exception 'Informe uma quantidade válida de m², com até 3 casas decimais.' using errcode='22023';
 end if;
 if new.m2_analyzed is null or new.m2_analyzed::text in('NaN','Infinity','-Infinity') or new.m2_analyzed<0 or new.m2_analyzed>=1000000000 or scale(new.m2_analyzed)>3 then
 raise exception 'Informe os m² analisados, com até 3 casas decimais.' using errcode='22023';end if;
 if new.m2_saved>new.m2_analyzed then raise exception 'Os m² salvos não podem superar os analisados.' using errcode='22023';end if;
 -- O dia pode estar incompleto durante os atendimentos. Desperdício é validado no total diário dos indicadores.
 if new.order_numbers is null or array_ndims(new.order_numbers)>1 then
   raise exception 'Lista de pedidos inválida.' using errcode='22023';
 end if;
 count_orders:=cardinality(new.order_numbers);
 if count_orders>200 or exists(select 1 from unnest(new.order_numbers) o where o is null or o !~ '^[0-9]{1,20}$')
   or count_orders<>(select count(distinct o) from unnest(new.order_numbers) o) then
   raise exception 'Use até 200 números de pedidos distintos, somente dígitos, com até 20 caracteres cada.' using errcode='22023';
 end if;
 if (new.m2_saved>0 or new.m2_analyzed>0) and count_orders=0 then raise exception 'Informe os pedidos relacionados aos m² salvos.' using errcode='22023'; end if;
 new.error_description:=nullif(btrim(new.error_description),'');
 if length(new.error_description)>1000 then raise exception 'A descrição deve ter até 1.000 caracteres.'using errcode='22023';end if;
 if new.error_type is not null and new.error_type not in('none','attachment_missing_info','attachment_illegible','color_wrong','thickness_wrong','attachment_missing','finishing_missing','incorrect_dimensions','commercial_project_typo','existing_project_unassigned')then raise exception 'As categorias de erro foram atualizadas. Atualize a página e selecione uma opção válida.'using errcode='22023';end if;
 if new.entry_kind='legacy_daily'and(new.error_type is not null or new.error_description is not null)then raise exception 'O registro diário anterior não permite atribuir um erro a vários pedidos.'using errcode='22023';end if;
 if tg_op='INSERT' then
   if not trusted and new.entry_kind is distinct from 'service'then raise exception 'Novos lançamentos devem registrar um atendimento.'using errcode='22023';end if;
   select * into p from public.profiles where id=new.pcp_id;
   if p.id is null or(lower(btrim(coalesce(p.position,'')))<>'pcp'and pdi_access_private.mode('pcp_m2',new.pcp_id)is distinct from'collect') then
     raise exception 'O colaborador precisa ter position PCP.' using errcode='42501'; end if;
   if not trusted and not pdi_performance_private.can_collect_module('pcp_m2') then raise exception 'Gerência e Diretoria possuem acesso somente de consulta.' using errcode='42501'; end if;
   if not trusted and (new.pcp_id<>uid or new.work_date is distinct from pdi_performance_private.today_manaus()) then
     raise exception 'O PCP registra somente o próprio resultado de hoje.' using errcode='42501'; end if;
   new.pcp_name_snapshot:=coalesce(p.full_name,'PCP'); new.sector_snapshot:=p.sector;
   new.created_at:=clock_timestamp(); new.created_by:=uid;
   new.revision:=1; new.edit_reason:=null;
 else
   if new.id is distinct from old.id or new.pcp_id is distinct from old.pcp_id or new.work_date is distinct from old.work_date
     or new.created_at is distinct from old.created_at or new.created_by is distinct from old.created_by
     or new.entry_kind is distinct from old.entry_kind
     or new.pcp_name_snapshot is distinct from old.pcp_name_snapshot or new.sector_snapshot is distinct from old.sector_snapshot then
     raise exception 'A identidade, data e origem do lançamento não podem ser alteradas.' using errcode='22023'; end if;
   if not trusted and not pdi_performance_private.can_correct_module('pcp_m2') then
     raise exception 'Somente a supervisão do setor pode corrigir o lançamento.' using errcode='42501'; end if;
   if length(btrim(coalesce(new.edit_reason,'')))<10 or length(new.edit_reason)>300 then
     raise exception 'Informe uma justificativa de 10 a 300 caracteres.' using errcode='22023'; end if;
   if new.m2_saved=old.m2_saved and new.order_numbers=old.order_numbers and new.m2_analyzed is not distinct from old.m2_analyzed and new.seller_id is not distinct from old.seller_id and new.error_type is not distinct from old.error_type and new.error_description is not distinct from old.error_description then
     raise exception 'Não há alteração nos m², pedido, vendedor, erro ou descrição.' using errcode='22023'; end if;
   new.revision:=old.revision+1;
 end if;
 if new.entry_kind='service'then
  if cardinality(new.order_numbers)<>1 then raise exception 'Informe somente um número de pedido por atendimento.'using errcode='22023';end if;
  if new.seller_id is null then raise exception 'Selecione o consultor de vendas responsável pelo pedido.'using errcode='22023';end if;
  if tg_op='INSERT'or new.seller_id is distinct from old.seller_id then
   select s.name into seller_name from pdi_performance_private.pcp_sellers()s where s.id=new.seller_id;
   if seller_name is null then raise exception 'Selecione um Consultor(a) de Vendas cadastrado em profiles.'using errcode='22023';end if;
   new.seller_name_snapshot:=seller_name;
  else new.seller_name_snapshot:=old.seller_name_snapshot;end if;
 elsif new.entry_kind='legacy_daily'then
  if new.seller_id is not null or new.seller_name_snapshot is not null then raise exception 'Lançamentos históricos mantêm o agrupamento original, sem atribuição retroativa de vendedor.'using errcode='22023';end if;
 else raise exception 'Tipo de lançamento inválido.'using errcode='22023';end if;
 new.updated_at:=clock_timestamp(); new.updated_by:=uid;
 return new;
end $function$;

CREATE OR REPLACE FUNCTION pdi_performance_private.pcp_seller_metrics(p_start date, p_end date, p_pcp uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
declare result jsonb;
begin
 perform pdi_access_private.assert_allowed('pcp_m2',false);
 if auth.uid()is null or not pdi_performance_private.can_view_module('pcp_m2')then raise exception 'Indicadores restritos à gestão autorizada de Produção.'using errcode='42501';end if;
 if p_start is null or p_end is null or not isfinite(p_start)or not isfinite(p_end)or p_start>p_end then raise exception 'Período inválido.'using errcode='22023';end if;
 with f as materialized(
  select d.id,d.pcp_id,d.seller_id,d.seller_name_snapshot,d.work_date,d.updated_at,d.m2_analyzed,d.m2_saved,d.error_type,d.error_type in('attachment_missing_info','attachment_illegible','color_wrong','thickness_wrong','attachment_missing','finishing_missing','incorrect_dimensions','commercial_project_typo','existing_project_unassigned') has_error,
   coalesce(nullif(ltrim(d.order_numbers[1],'0'),''),'0') order_key
  from public.pdi_pcp_daily d where not d.is_deleted and d.entry_kind='service'
   and d.work_date between p_start and p_end and(p_pcp is null or d.pcp_id=p_pcp)
 ),g as(
  select seller_id,(array_agg(seller_name_snapshot order by updated_at desc,id))[1]name,
   count(*)reviews,count(distinct order_key)orders,count(distinct work_date)active_days,
   count(*)filter(where error_type is not null)classified_count,count(*)filter(where error_type is null)unclassified_count,
   count(*)filter(where has_error)error_count,coalesce(sum(m2_saved)filter(where has_error),0)error_saved_m2,
   sum(m2_analyzed)analyzed,sum(m2_saved)saved
  from f group by seller_id
 ),t as(select seller_id,error_type,count(*)n from f where has_error group by seller_id,error_type),
 main as(select seller_id,jsonb_agg(error_type order by error_type)types from(
  select t.*,max(n)over(partition by seller_id)max_n from t)x where n=max_n group by seller_id),
 sd as(select seller_id,work_date,count(*)reviews,count(*)filter(where has_error)error_count,
  count(*)filter(where error_type is null)unclassified_count,sum(m2_analyzed)analyzed,sum(m2_saved)saved,
  coalesce(sum(m2_saved)filter(where has_error),0)error_saved_m2 from f group by seller_id,work_date),
 daily as(select work_date,count(*)reviews,count(*)filter(where has_error)error_count,
  count(*)filter(where error_type is null)unclassified_count,sum(m2_analyzed)analyzed,sum(m2_saved)saved,
  coalesce(sum(m2_saved)filter(where has_error),0)error_saved_m2 from f group by work_date),
 kinds as(select unnest(array['attachment_missing_info','attachment_illegible','color_wrong','thickness_wrong','attachment_missing','finishing_missing','incorrect_dimensions','commercial_project_typo','existing_project_unassigned'])error_type)
 select jsonb_build_object(
  'ranking',coalesce((select jsonb_agg(jsonb_build_object('seller_id',g.seller_id,'name',g.name,
   'reviews',reviews,'orders',orders,'active_days',active_days,'classified_count',classified_count,'unclassified_count',unclassified_count,
   'error_count',error_count,'error_saved_m2',error_saved_m2::text,'analyzed',analyzed::text,'saved',saved::text,
   'main_error_types',coalesce(main.types,'[]'::jsonb),
   'avg_reviews',round(reviews::numeric/nullif(active_days,0),3)::text,
   'avg_errors',round(error_count::numeric/nullif(active_days,0),3)::text,
   'avg_analyzed',round(analyzed/nullif(active_days,0),3)::text,
   'avg_saved',round(saved/nullif(active_days,0),3)::text,
   'avg_error_saved_m2',round(error_saved_m2/nullif(active_days,0),3)::text,
   'error_rate_percent',round(error_count*100.0/nullif(classified_count,0),2)::text
  )order by reviews desc,g.name,g.seller_id)from g left join main using(seller_id)),'[]'::jsonb),
  'errors_by_type',coalesce((select jsonb_agg(jsonb_build_object('error_type',k.error_type,
   'count',(select count(*)from f where f.error_type=k.error_type),
   'saved_m2',(select coalesce(sum(m2_saved),0)::text from f where f.error_type=k.error_type))order by k.error_type)from kinds k),'[]'::jsonb),
  'daily',coalesce((select jsonb_agg(jsonb_build_object('date',work_date,'reviews',reviews,'error_count',error_count,
   'unclassified_count',unclassified_count,'analyzed',analyzed::text,'saved',saved::text,'error_saved_m2',error_saved_m2::text)order by work_date)from daily),'[]'::jsonb),
  'seller_daily',coalesce((select jsonb_agg(jsonb_build_object('seller_id',sd.seller_id,'name',g.name,'date',sd.work_date,
   'reviews',sd.reviews,'error_count',sd.error_count,'unclassified_count',sd.unclassified_count,
   'analyzed',sd.analyzed::text,'saved',sd.saved::text,'error_saved_m2',sd.error_saved_m2::text)order by sd.work_date desc,g.name,sd.seller_id)
   from sd join g using(seller_id)),'[]'::jsonb),
  'summary',jsonb_build_object('reviews',(select count(*)from f),'error_count',(select count(*)from f where has_error),
   'error_saved_m2',(select coalesce(sum(m2_saved)filter(where has_error),0)::text from f),
   'unclassified_count',(select count(*)from f where error_type is null),'active_days',(select count(distinct work_date)from f),
   'legacy_count',(select count(*)from public.pdi_pcp_daily where not is_deleted and entry_kind='legacy_daily'
    and work_date between p_start and p_end and(p_pcp is null or pcp_id=p_pcp)))
 )into result;
 return result;
end$function$;

notify pgrst,'reload schema';
