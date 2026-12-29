begin;
create schema pdi_ap;
revoke all on schema pdi_ap from public,anon,authenticated;
create table pdi_ap.targets(id bigint generated always as identity primary key,goal numeric(12,3) not null check(goal>0),actor uuid default auth.uid(),created timestamptz default now());
insert into pdi_ap.targets(goal) values(800);
create table pdi_ap.entries(day date primary key,done numeric(12,3) not null check(done>=0),loss numeric(12,3) not null check(loss>=0),goal numeric(12,3) not null,actor uuid default auth.uid(),created timestamptz default now());
create table pdi_ap.requests(id uuid primary key default gen_random_uuid(),day date references pdi_ap.entries not null,original_done numeric,original_loss numeric,done numeric(12,3) not null check(done>=0),loss numeric(12,3) not null check(loss>=0),reason text not null check(length(reason) between 1 and 500),actor uuid default auth.uid(),created timestamptz default now(),status text default 'Em análise',reviewer uuid,reviewed timestamptz);
create unique index ap_pending on pdi_ap.requests(day) where reviewed is null;
create function public.pdi_apontador_context() returns jsonb language sql stable security definer set search_path='' as $$
select jsonb_build_object('allowed',r is not null,'role',r) from (select (select case
when lower(u.email)='lucasperes@pdicde.com' then 'operator'
when lower(u.email) in ('daniellearaujo@pdicde.com','rodrigofreire@pdicde.com') then 'manager'
when p.is_master or p.role in ('diretor','diretoria','master') then 'view' end
from auth.users u join public.profiles p on p.id=u.id where u.id=auth.uid() and u.email_confirmed_at is not null) r) s
$$;
create function public.pdi_apontador(action text,payload jsonb,anchor date) returns jsonb language plpgsql security definer set search_path='' as $$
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
  if d is null or d not in(t,t-2,t-3) then raise exception 'Data bloqueada'; end if;
  if (payload->>'expected')::numeric is distinct from g then raise exception 'Meta alterada. Atualize antes de salvar.'; end if;
  insert into pdi_ap.entries(day,done,loss,goal) values(d,(payload->>'done')::numeric,(payload->>'loss')::numeric,g);
  a:=d;
 elsif action='request' and r='operator' then
  insert into pdi_ap.requests(day,original_done,original_loss,done,loss,reason)
  select day,done,loss,(payload->>'done')::numeric,(payload->>'loss')::numeric,btrim(payload->>'reason') from pdi_ap.entries where day=d and (done,loss)<>((payload->>'done')::numeric,(payload->>'loss')::numeric) for update;
  if not found then raise exception 'Informe uma alteração válida.'; end if;
 elsif action in ('approve','reject') and r='manager' then
  update pdi_ap.requests set reviewed=now(),reviewer=auth.uid(),status=case when action='approve' then 'Aprovado' else 'Recusado' end where id=(payload->>'id')::uuid and reviewed is null returning * into q;
  if not found then raise exception 'Solicitação indisponível'; end if;
  if action='approve' then update pdi_ap.entries set done=q.done,loss=q.loss where day=q.day; end if;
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
