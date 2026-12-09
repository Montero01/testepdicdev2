-- Revisão de categorias pelo master sem conceder correção de áreas/pedidos.
create or replace function pdi_performance_private.can_classify_pcp_errors()
returns boolean language sql stable security invoker set search_path=pg_catalog as $$
 select auth.uid()is not null and pdi_access_private.allowed('pcp_m2')and(
  pdi_performance_private.can_correct_module('pcp_m2')or(
   pdi_performance_private.can_view_module('pcp_m2')and exists(select 1 from public.profiles p where p.id=auth.uid()and p.is_master)))
$$;
revoke all on function pdi_performance_private.can_classify_pcp_errors()from public,anon;
grant execute on function pdi_performance_private.can_classify_pcp_errors()to authenticated;

create or replace function pdi_performance_private.classify_pcp_error(p_id uuid,p_revision integer,p_error_type text,p_description text,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare d public.pdi_pcp_daily%rowtype;result jsonb;
begin
 if not pdi_performance_private.can_classify_pcp_errors()then raise exception 'Classificação restrita ao master e à gestão de Produção autorizados.'using errcode='42501';end if;
 if length(btrim(coalesce(p_reason,'')))not between 10 and 300 then raise exception 'Justifique a classificação em 10 a 300 caracteres.'using errcode='22023';end if;
 select *into d from public.pdi_pcp_daily where id=p_id and not is_deleted and entry_kind='service'for update;
 if not found then raise exception 'Atendimento não encontrado.'using errcode='22023';end if;
 if p_revision is null or d.revision<>p_revision then raise exception 'O atendimento mudou. Atualize os dados antes de classificar.'using errcode='40001';end if;
 update public.pdi_pcp_daily set error_type=nullif(btrim(p_error_type),''),error_description=nullif(btrim(p_description),''),edit_reason=btrim(p_reason)where id=p_id
 returning jsonb_build_object('id',id,'revision',revision)into result;
 return result;
end$$;
revoke all on function pdi_performance_private.classify_pcp_error(uuid,integer,text,text,text)from public,anon;
grant execute on function pdi_performance_private.classify_pcp_error(uuid,integer,text,text,text)to authenticated;

create or replace function public.pdi_pcp_error_classify(p_id uuid,p_revision integer,p_error_type text,p_description text,p_reason text)
returns jsonb language sql security invoker set search_path=pg_catalog as $$
 select pdi_performance_private.classify_pcp_error(p_id,p_revision,p_error_type,p_description,p_reason)
$$;
revoke all on function public.pdi_pcp_error_classify(uuid,integer,text,text,text)from public,anon;
grant execute on function public.pdi_pcp_error_classify(uuid,integer,text,text,text)to authenticated;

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
     if not pdi_performance_private.can_classify_pcp_errors()or new.entry_kind<>'service'or
      (to_jsonb(new)-array['error_type','error_description','edit_reason','revision','updated_at','updated_by'])is distinct from
      (to_jsonb(old)-array['error_type','error_description','edit_reason','revision','updated_at','updated_by'])then
      raise exception 'Seu acesso permite classificar o erro, sem alterar áreas, pedido ou vendedor.'using errcode='42501';
     end if;
   end if;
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

CREATE OR REPLACE FUNCTION public.pdi_desempenho_context()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
 declare people jsonb;sellers jsonb;today_totals jsonb; manage boolean:=pdi_performance_private.can_view_module('pcp_m2');correction boolean:=pdi_performance_private.can_correct_module('pcp_m2');a public.profiles%rowtype;begin
 if auth.uid() is null then raise exception 'Autenticação necessária.' using errcode='42501';end if;
 select * into a from public.profiles where id=auth.uid();
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name,'sector',p.sector)order by p.full_name),'[]')into people from public.profiles p where (lower(btrim(coalesce(p.position,'')))='pcp'or pdi_access_private.mode('pcp_m2',p.id)='collect') and(p.id=auth.uid() or manage);
 if pdi_access_private.allowed('pcp_m2')and(manage or pdi_performance_private.can_collect_module('pcp_m2'))then
 select coalesce(jsonb_agg(to_jsonb(s)),'[]')into sellers from pdi_performance_private.pcp_sellers()s;
 else sellers:='[]';end if;
 select jsonb_build_object('entry_count',count(*),'service_count',count(*)filter(where entry_kind='service'),'total_saved',coalesce(sum(m2_saved),0)::text,'total_analyzed',case when count(*)filter(where m2_analyzed is null)>0 then null else coalesce(sum(m2_analyzed),0)::text end)into today_totals
 from public.pdi_pcp_daily where pcp_id=auth.uid()and work_date=pdi_performance_private.today_manaus()and not is_deleted;
 return jsonb_build_object('can_classify_errors',pdi_performance_private.can_classify_pcp_errors(),'sellers',sellers,'own_today',today_totals,'today',pdi_performance_private.today_manaus(),'can_manage',manage,'can_correct',correction,'can_collect',pdi_performance_private.can_collect_module('pcp_m2'),'dashboard_only',manage and not correction,'can_view_logs',pdi_performance_private.can_audit_module('pcp_m2'),'global_access',pdi_performance_private.is_indicator_admin(),'pcps',people,'position',a.position,'is_pcp',lower(btrim(coalesce(a.position,'')))='pcp'or coalesce(pdi_access_private.mode('pcp_m2')='collect',false),'is_cashier',pdi_performance_private.is_cash_position(a.position));end $function$;

notify pgrst,'reload schema';
