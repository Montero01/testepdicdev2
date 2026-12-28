-- As metas existentes e seus lançamentos continuam mensais.
alter table cde_kpi.entry drop constraint entry_indicator_period_fkey;
alter table cde_kpi.goal drop constraint goal_period_check, drop constraint goal_pkey;
alter table cde_kpi.goal add column cycle text not null default 'month',
 add constraint valid_cycle check (cycle in ('day','week','month','quarter','half')),
 add primary key(indicator,period,cycle);
alter table cde_kpi.entry add column cycle text not null default 'month',
 add foreign key(indicator,period,cycle) references cde_kpi.goal(indicator,period,cycle);
create or replace function public.cde_indicadores(p_period date, p_action text default 'read', p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid();
 manager boolean;
 actor_name text;
 k int := (p_data->>'id')::int;
 g cde_kpi.goal;
 cadence text := coalesce(p_data->>'cycle','month');
 prior_date date;
begin
 select coalesce(p.is_master,false) or lower(trim(p.role::text)) in ('master','diretor','diretoria','gerente'),p.full_name
 into manager,actor_name from public.profiles p where p.id=uid;
 if not found or p_period is null or not isfinite(p_period) then raise exception 'Perfil ou competência inválida'; end if;
 case cadence
 when 'day' then prior_date := p_period-1;
 when 'week' then
   p_period := date_trunc('week',p_period::timestamp)::date;
   prior_date := p_period-7;
 when 'month','quarter','half' then
   p_period := date_trunc(case when cadence='half' then 'quarter' else cadence end,p_period::timestamp)::date;
   if cadence='half' and extract(month from p_period) in (4,10) then p_period := p_period - interval '3 months'; end if;
   prior_date := p_period - make_interval(months=>case cadence when 'month' then 1 when 'quarter' then 3 else 6 end);
 else raise exception 'Frequência inválida';
 end case;
 manager := coalesce(manager,false);
 if p_action='entry' then
   select * into strict g from cde_kpi.goal where indicator=k and period=p_period and cycle=cadence for update;
   if not manager and not exists(select from cde_kpi.assignment where indicator=k and agent=uid and can_write)
   then raise exception 'Lançamento não autorizado'; end if;
   if g.target is distinct from (p_data->>'target')::numeric or g.dir is distinct from p_data->>'dir' or g.unit is distinct from p_data->>'unit'
   then raise exception 'A meta mudou. Atualize os indicadores.'; end if;
   insert into cde_kpi.entry(indicator,period,amount,target,dir,actor,author,cycle)
   values(k,p_period,(p_data->>'value')::numeric,g.target,g.dir,uid,coalesce(actor_name,'Usuário'),cadence);
 elsif p_action<>'read' then
   if not manager then raise exception 'Acesso restrito à gestão'; end if;
   case p_action
   when 'team' then
     if p_data->>'sector' is null then delete from cde_kpi.team where agent=(p_data->>'agent')::uuid;
     else
       if not exists(select from cde_kpi.catalog where sector=p_data->>'sector') then raise exception 'Setor inválido'; end if;
       insert into cde_kpi.team values((p_data->>'agent')::uuid,p_data->>'sector')
       on conflict(agent) do update set sector=excluded.sector;
     end if;
   when 'links' then
     perform 1 from cde_kpi.catalog where id=k for update;
     delete from cde_kpi.assignment where indicator=k;
     insert into cde_kpi.assignment select k,agent,can_write from jsonb_to_recordset(p_data->'agents') x(agent uuid,can_write boolean);
   when 'rules' then
     update cde_kpi.catalog c set definition=x.definition from jsonb_to_recordset(p_data->'rules') x(id int,definition text) where c.id=x.id;
   when 'goal' then
     insert into cde_kpi.goal values(k,p_period,(p_data->>'target')::numeric,p_data->>'dir',p_data->>'unit',cadence)
     on conflict(indicator,period,cycle) do update set target=excluded.target,dir=excluded.dir,unit=excluded.unit
     where cde_kpi.goal.unit=excluded.unit or not exists(select from cde_kpi.entry where indicator=k and period=p_period and cycle=cadence);
     if not found then raise exception 'Unidade bloqueada após lançamento'; end if;
   else raise exception 'Ação inválida';
   end case;
 end if;
 return jsonb_build_object('manager',manager,'home',(select sector from cde_kpi.team where agent=uid),
 'people',case when manager then (select jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name,'sector',t.sector,'department',p.sector) order by p.full_name,p.id)
 from public.profiles p left join cde_kpi.team t on t.agent=p.id) end,
 'items',(select jsonb_agg(to_jsonb(c)||jsonb_build_object(
 'writable',manager or exists(select from cde_kpi.assignment where agent=uid and indicator=c.id and can_write),
 'agents',(select jsonb_agg(jsonb_build_object('name',p.full_name,'agent',case when manager then a.agent end,'can_write',manager and a.can_write))
 from cde_kpi.assignment a join public.profiles p on p.id=a.agent where a.indicator=c.id),
 'previous',(select jsonb_build_object('target',m.target,'dir',m.dir,'unit',m.unit,'value',e.amount)
 from cde_kpi.goal m join cde_kpi.entry e using(indicator,period,cycle)
 where indicator=c.id and period=prior_date and cycle=cadence order by e.id desc limit 1),
 'goal',(select jsonb_build_object('target',m.target,'dir',m.dir,'unit',m.unit,
 'history',coalesce((select jsonb_agg(jsonb_build_object('value',e.amount,'target',e.target,'dir',e.dir,'by',e.author,'date',to_char(e.created at time zone 'America/Manaus','DD/MM/YYYY HH24:MI')) order by e.id)
 from cde_kpi.entry e where e.indicator=c.id and e.period=p_period and cycle=cadence),'[]'::jsonb))
 from cde_kpi.goal m where m.indicator=c.id and m.period=p_period and cycle=cadence)) order by c.id)
 from cde_kpi.catalog c where manager or exists(select from cde_kpi.team where agent=uid and sector=c.sector)
 or exists(select from cde_kpi.assignment where agent=uid and indicator=c.id)));
end $$;
revoke all on function public.cde_indicadores(date,text,jsonb) from public,anon;
grant execute on function public.cde_indicadores(date,text,jsonb) to authenticated;
