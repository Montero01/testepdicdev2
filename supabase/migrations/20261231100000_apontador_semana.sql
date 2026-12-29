begin;
-- Uma inclusão pendente ainda não possui fechamento.
alter table pdi_ap.requests drop constraint requests_day_fkey;
alter table pdi_ap.requests add constraint ap_original_pair check ((original_done is null)=(original_loss is null));
create or replace function public.pdi_apontador(action text,payload jsonb,anchor date) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 r text:=public.pdi_apontador_context()->>'role';
 t date:=pdi_performance_private.today_manaus();
 a date:=least(coalesce(anchor,t),t);
 w date;
 d date:=nullif(payload->>'day','')::date;
 g numeric;
 q pdi_ap.requests;
begin
 if r is null then raise exception 'Sem acesso'; end if;
 select goal into g from pdi_ap.targets order by id desc limit 1;
 if action='goal' and r='manager' then
  insert into pdi_ap.targets(goal) values((payload->>'goal')::numeric) returning goal into g;
 elsif action='create' and r='operator' then
  if d is null or not isfinite(d) or d>t or d between t-7 and t-1 then raise exception 'Data bloqueada'; end if;
  if (payload->>'expected')::numeric is distinct from g then raise exception 'Meta alterada. Atualize antes de salvar.'; end if;
  update pdi_ap.requests set reviewed=now(),status='Substituído por lançamento manual'
   where day=d and reviewed is null and original_done is null;
  insert into pdi_ap.entries(day,done,loss,goal) values(d,(payload->>'done')::numeric,(payload->>'loss')::numeric,g);
  a:=d;
 elsif action='missing' and r='operator' then
  if d is null or d not between t-7 and t-1 then raise exception 'Selecione um dos sete dias anteriores.'; end if;
  if exists(select 1 from pdi_ap.entries where day=d) then raise exception 'Dia já lançado. Solicite ajuste no fechamento da semana.'; end if;
  insert into pdi_ap.requests(day,done,loss,reason)
   values(d,(payload->>'done')::numeric,(payload->>'loss')::numeric,btrim(payload->>'reason'));
  a:=d;
 elsif action='request' and r='operator' then
  insert into pdi_ap.requests(day,original_done,original_loss,done,loss,reason)
  select day,done,loss,(payload->>'done')::numeric,(payload->>'loss')::numeric,btrim(payload->>'reason') from pdi_ap.entries where day=d and (done,loss)<>((payload->>'done')::numeric,(payload->>'loss')::numeric) for update;
  if not found then raise exception 'Informe uma alteração válida.'; end if;
 elsif action in ('approve','reject') and r='manager' then
  update pdi_ap.requests set reviewed=now(),reviewer=auth.uid(),status=case when action='approve' then 'Aprovado' else 'Recusado' end where id=(payload->>'id')::uuid and reviewed is null returning * into q;
  if not found then raise exception 'Solicitação indisponível'; end if;
  if action='approve' and q.original_done is null then
   insert into pdi_ap.entries(day,done,loss,goal,actor) values(q.day,q.done,q.loss,g,q.actor);
  elsif action='approve' then update pdi_ap.entries set done=q.done,loss=q.loss where day=q.day; end if;
  a:=q.day;
 elsif action is distinct from 'read' then raise exception 'Ação não autorizada';
 end if;
 w:=a-(extract(isodow from a)::int-1);
 return jsonb_build_object('today',t,'anchor',a,'role',r,'goal',g,
 'month',(select coalesce(sum(loss),0) from pdi_ap.entries where date_trunc('month',day::timestamp)=date_trunc('month',a::timestamp)),
 'queue',(select coalesce(jsonb_agg(x),'[]') from (select id,day,done,loss,original_done,original_loss,reason from pdi_ap.requests where reviewed is null and r<>'view' order by created)x),
 'days',(select jsonb_agg(jsonb_build_object('day',w+i,'done',e.done,'loss',e.loss,'goal',e.goal,
 'saved',(select coalesce(sum(m2_saved),0) from public.pdi_pcp_daily where work_date=w+i and not is_deleted),
 'pending',s.status='Em análise','status',s.status) order by i)
 from generate_series(0,6)i left join pdi_ap.entries e on e.day=w+i
 left join lateral(select status from pdi_ap.requests where day=w+i order by created desc limit 1)s on true));
exception when unique_violation then raise exception 'Já existe lançamento ou ajuste pendente nessa data.';
end $$;
revoke all on function public.pdi_apontador_context(),public.pdi_apontador(text,jsonb,date) from public,anon;
grant execute on function public.pdi_apontador_context(),public.pdi_apontador(text,jsonb,date) to authenticated;
commit;
