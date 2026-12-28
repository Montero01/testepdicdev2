-- Dados privados. A função pública valida a sessão e devolve só o recorte autorizado.
create schema cde_kpi;
revoke all on schema cde_kpi from public,anon,authenticated;
create table cde_kpi.catalog(
 id int primary key, sector text not null, title text not null,
 definition text not null check(length(trim(definition)) between 1 and 3000), frequency text
);
insert into cde_kpi.catalog values
(1,'Contas a Receber','Fluxo de Caixa','Capacidade financeira da empresa','Diário/Mensal'),
(2,'Contas a Receber','Inadimplência','Quanto das vendas está em atraso','Semanal/Mensal'),
(3,'Contas a Receber','Prazo Médio de Recebimento – PMR','Tempo para transformar vendas em caixa','Mensal'),
(4,'Contas a Receber','Prazo Médio de Pagamento – PMP','Tempo médio para pagar fornecedores','Mensal'),
(5,'Contas a Receber','Geração de Caixa','Entrada x saída efetiva','Mensal'),
(6,'Contas a Receber','% Recebimento no prazo','Eficiência da cobrança','Semanal/Mensal'),
(7,'Contas a Receber','Saldo de cliente final','Controle dos saldos de clientes finais','Semanal'),
(8,'Contas a Receber','Reposições','Controle de reposições','Semanal'),
(9,'Contas a Receber','Conciliação Bancarias','Controle de entrega e saida de caixa','Diário/Mensal'),
(10,'Contas a Receber','Diferenças de conciliação','Qualidade dos registros','Diário/Mensal'),
(11,'Contas a Pagar','% Pagamentos no prazo','Disciplina financeira','Semanal/Mensal'),
(12,'Contas a Pagar','Juros e multas','Custo dos atrasos','Mensal'),
(13,'Contas a Pagar','Pagamentos emergenciais','Falhas de planejamento','Mensal'),
(14,'Contas a Pagar','Despesas Administrativas','Controle dos gastos administrativos','Mensal'),
(15,'Contas a Pagar','Contas sem documentação','Qualidade do processo','Semanal'),
(16,'Compras','Economia obtida','Resultado das negociações','Mensal'),
(17,'Compras','Compras emergenciais','Falha de planejamento','Mensal'),
(18,'Compras','Compras fora do planejamento','Desvio do processo','Mensal'),
(19,'Compras','Prazo médio de entrega','Desempenho dos fornecedores','Mensal'),
(20,'Fiscal','NF com erro','Qualidade fiscal','Mensal'),
(21,'Fiscal','NF rejeitada','Problemas de emissão','Mensal'),
(22,'Fiscal','Obrigações acessorias','Compliance fiscal','Mensal'),
(23,'Fiscal','Divergências fiscais','Risco fiscal','Mensal'),
(24,'Fiscal','Controle de PIN','Risco fiscal','Mensal'),
(25,'RH','Custo da folha','Peso da mão de obra','Mensal'),
(26,'RH','Absenteísmo','Ausências','Mensal'),
(27,'RH','Turnover','Rotatividade','Mensal'),
(28,'RH','Horas extras','Eficiência da jornada','Mensal'),
(29,'Almoxarifado','Estoque minimo chapas','Lista de acompanhamento do estoque de chapas','Semanal'),
(30,'Almoxarifado','Curva ABC de ferragens','Lista dos principais itens para compra e reposição','Mensal'),
(31,'Almoxarifado','Curva ABC de perfis','Lista dos principais itens para compra e reposição','Mensal'),
(32,'Almoxarifado','Curva ABC de acessorios','Lista dos principais itens para compra e reposição','Mensal'),
(33,'Almoxarifado','Curva ABC de insimos','Lista dos principais itens para compra e reposição','Mensal'),
(34,'Almoxarifado','Controle do produto pronta entrega','Entrada e saida de box, porta e janela','Semanal'),
(35,'Almoxarifado','Chapas com avaria','Relatório das chapas avariadas','Mensal'),
(36,'Almoxarifado','Vidro morto','Relatório e controle de entrada e saída do vidro morto','Mensal'),
(37,'Logistica','NF de entrega','Registro do volume de notas entregues','Mensal'),
(38,'Logistica','KM rodados','Registro de Km rodados','Mensal'),
(39,'Logistica','Consumo combustivel','Registro de consumo de combustivel em R$','Mensal'),
(40,'Logistica','Manutenções','Registro de manutenções','Mensal'),
(41,'Logistica','Taxas de entrega','Arrecadação das taxas de entrega','Mensal'),
(42,'Logistica','Taxa de porto','Pagamento de taxas','Mensal'),
(43,'Produção vidro','Produzido','Relatório produzido','Mensal'),
(44,'Produção vidro','Perda fábrica','Relatório de perdas da fábrica','Mensal'),
(45,'Produção vidro','Perda operacional por setor','Relatório de perdas por setor','Mensal'),
(46,'Produção vidro','Quebras por setor','Relatório de quebras por setor','Mensal'),
(47,'Produção vidro','Aproveitamento de lâmina','% de aproveitamento de lâminas','Mensal'),
(48,'Produção vidro','Salvo PCP','m² salvo pelos PCP´s','Mensal'),
(49,'Produção vidro','% Retrabalhos gerados para o PCP','% salvo pelos PCP´s','Mensal'),
(50,'Produção esquadrias','Produzido Kg','Relatório de produzido','Mensal'),
(51,'Produção esquadrias','Produzido M²','Relatório de produzido','Mensal'),
(52,'Produção esquadrias','Perda fábrica','Relátório de perda de fabricação','Mensal'),
(53,'Produção esquadrias','Pedaceira','Relátório de material para reciclagem','Mensal'),
(54,'Produção esquadrias','Produzido x Instalado','% produzido x instalado','Mensal'),
(55,'Produção esquadrias','Instalado em M²','Relatório de material instalado em obra M²','Mensal'),
(56,'Manutenção','MTBF (Tempo Médio Entre Falhas)','Quanto tempo um equipamento opera bem entre uma quebra e outra','Mensal'),
(57,'Manutenção','MTTR (Tempo Médio para Reparo)','Média de tempo gasto para diagnosticar, acionar, consertar e liberar a máquina após uma falha.','Mensal'),
(58,'Manutenção','Custo de Manutenção','(CMF / Custo por Ativo ou Unidade)','Mensal'),
(59,'Comercial','Taxa de conversão','% de orçamentos/leads que viram pedido fechado','Mensal'),
(60,'Comercial','Ticket médio','Valor médio por pedido ou por cliente','Mensal'),
(61,'Comercial','Margem de lucro','Sobras reais após custos diretos na negociação','Mensal');
create table cde_kpi.team(
 agent uuid primary key references public.profiles(id) on delete cascade, sector text not null
);
create table cde_kpi.assignment(
 indicator int references cde_kpi.catalog, agent uuid references public.profiles(id) on delete cascade,
 can_write boolean not null, primary key(indicator,agent)
);
create table cde_kpi.goal(
 indicator int references cde_kpi.catalog, period date check(extract(day from period)=1),
 target numeric(20,6) not null check(target>=0 and target<'NaN'),
 dir text not null check(dir in ('min','max')), unit text not null check(length(trim(unit)) between 1 and 15),
 check(dir='max' or target>0), primary key(indicator,period)
);
create table cde_kpi.entry(
 id bigint generated always as identity primary key, indicator int, period date,
 foreign key(indicator,period) references cde_kpi.goal,
 amount numeric(20,6) not null check(amount>=0 and amount<'NaN'),
 target numeric not null, dir text not null, actor uuid not null, author text not null,
 created timestamptz default now()
);
create index entry_by_goal on cde_kpi.entry(indicator,period,id);
revoke all on all tables in schema cde_kpi from public,anon,authenticated;

create function public.cde_indicadores(p_period date, p_action text default 'read', p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid();
 manager boolean;
 actor_name text;
 k int := (p_data->>'id')::int;
 g cde_kpi.goal;
begin
 select coalesce(p.is_master,false) or lower(trim(p.role::text)) in ('master','diretor','diretoria','gerente'),p.full_name
 into manager,actor_name from public.profiles p where p.id=uid;
 if not found or p_period is null or extract(day from p_period)<>1 then raise exception 'Perfil ou competência inválida'; end if;
 manager := coalesce(manager,false);
 if p_action='entry' then
   select * into strict g from cde_kpi.goal where indicator=k and period=p_period for update;
   if not manager and not exists(select from cde_kpi.assignment where indicator=k and agent=uid and can_write)
   then raise exception 'Lançamento não autorizado'; end if;
   if g.target is distinct from (p_data->>'target')::numeric or g.dir is distinct from p_data->>'dir' or g.unit is distinct from p_data->>'unit'
   then raise exception 'A meta mudou. Atualize os indicadores.'; end if;
   insert into cde_kpi.entry(indicator,period,amount,target,dir,actor,author)
   values(k,p_period,(p_data->>'value')::numeric,g.target,g.dir,uid,coalesce(actor_name,'Usuário'));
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
     insert into cde_kpi.goal values(k,p_period,(p_data->>'target')::numeric,p_data->>'dir',p_data->>'unit')
     on conflict(indicator,period) do update set target=excluded.target,dir=excluded.dir,unit=excluded.unit
     where cde_kpi.goal.unit=excluded.unit or not exists(select from cde_kpi.entry where indicator=k and period=p_period);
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
 'goal',(select jsonb_build_object('target',m.target,'dir',m.dir,'unit',m.unit,
 'history',coalesce((select jsonb_agg(jsonb_build_object('value',e.amount,'target',e.target,'dir',e.dir,'by',e.author,'date',to_char(e.created at time zone 'America/Manaus','DD/MM/YYYY HH24:MI')) order by e.id)
 from cde_kpi.entry e where e.indicator=c.id and e.period=p_period),'[]'::jsonb))
 from cde_kpi.goal m where m.indicator=c.id and m.period=p_period)) order by c.id)
 from cde_kpi.catalog c where manager or exists(select from cde_kpi.team where agent=uid and sector=c.sector)
 or exists(select from cde_kpi.assignment where agent=uid and indicator=c.id)));
end $$;
revoke all on function public.cde_indicadores(date,text,jsonb) from public,anon;
grant execute on function public.cde_indicadores(date,text,jsonb) to authenticated;
