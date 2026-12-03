/* Gerência CDE: a planilha original é a fonte dos indicadores. */
(() => {
 'use strict';
 const PAGE=50;
 const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const money=v=>{if(v===null||v===undefined)return'—';const n=BigInt(String(v)),a=n<0n?-n:n;return`${n<0n?'−':''}R$ ${new Intl.NumberFormat('pt-BR').format(a/100n)},${String(a%100n).padStart(2,'0')}`;};
 const num=v=>new Intl.NumberFormat('pt-BR').format(Number(v||0));
 const day=s=>/^\d{4}-\d{2}-\d{2}$/.test(s||'')?s.split('-').reverse().join('/'):'—';
 const monthName=s=>/^\d{4}-\d{2}$/.test(s||'')?new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(s+'-15T12:00:00Z')):s;
 const timestamp=s=>s?new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Manaus'}).format(new Date(s)):'—';
 const today=()=>{const p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Manaus',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());return['year','month','day'].map(k=>p.find(x=>x.type===k).value).join('-');};
 function mount({db,host,viewer,alive=()=>host.isConnected,notify=()=>{}}){
  let disposed=false,busy=false,epoch=0,ctx=null,report=null,savedReport=null,local=false,candidate=null,file=null,page=0,notice='',isError=false;
  let filters={start:'',end:'',customer:'',bank:'',card:'',query:''};
  const valid=()=>!disposed&&alive();
  const C=()=>window.CDECardForecast;
  const storage=()=>window.CDEManagementFile;
  const button=(label,action,key,secondary=true)=>{const b=el('button',`button ${secondary?'secondary':'primary'}`,label);b.type='button';if(key)b.dataset.managementAction=key;b.addEventListener('click',()=>{if(!busy&&valid())Promise.resolve().then(()=>{if(busy||!valid())return;return action();}).catch(e=>problem(e));});return b;};
  function status(text,error=false){notice=text||'';isError=error;if(!valid())return;const n=host.querySelector('.management-status');if(n){n.textContent=notice;n.classList.toggle('form-error',error);}}
  function problem(error){if(error?.code==='ACCESS_DENIED'||error?.code==='42501'){report=savedReport=null;candidate=file=null;local=false;ctx={allowed:false};render();}status(error?.message||'Não foi possível concluir. Tente novamente.',true);}
  function lock(value){busy=value;if(!valid())return;host.setAttribute('aria-busy',String(value));host.querySelectorAll('input,select,button').forEach(n=>n.disabled=value||n.dataset.fixedDisabled==='true');}
  function card(title,description){const n=el('section','card'),heading=el('div','card-heading');heading.append(el('h2','',title));if(description)heading.append(el('p','muted',description));n.append(heading);return n;}
  function metric(label,value,hint=''){const n=el('article','stat-card');n.append(el('span','stat-label',label),el('strong','stat-value',value),el('span','stat-hint',hint));return n;}
  function field(form,label,key,value='',type='text',choices=null){const wrap=el('div','field'),l=el('label','',label),n=el(type==='select'?'select':'input');n.id='gerencia-'+key;n.name=key;l.htmlFor=n.id;if(type!=='select')n.type=type;for(const[v,text]of choices||[]){const o=el('option','',text);o.value=v;n.append(o);}n.value=value??'';wrap.append(l,n);form.append(wrap);return n;}
  function reportRange(value=report){const starts=[value.bounds.start,value.declaredRange?.start].filter(Boolean).sort(),ends=[value.bounds.end,value.declaredRange?.end].filter(Boolean).sort();return{start:starts[0],end:ends.at(-1)};}
  function initializeRange(reset=false){if(!report)return;if(reset||!filters.start||!filters.end){filters={...reportRange(),customer:'',bank:'',card:'',query:''};page=0;}}
  function monthRange(offset=0){const base=new Date((ctx?.today||today())+'T12:00:00Z'),start=new Date(Date.UTC(base.getUTCFullYear(),base.getUTCMonth()+offset,1,12)),end=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0,12));return[start.toISOString().slice(0,10),end.toISOString().slice(0,10)];}
  function render(){
   if(!valid())return;host.replaceChildren();host.classList.add('management-panel','logistics');
   const heading=el('header','view-heading'),copy=el('div');copy.append(el('p','eyebrow','GERÊNCIA'),el('h1','','Previsão de Recebimento'),el('p','muted','Parcela Cartões'));heading.append(copy);if(ctx?.allowed)heading.append(button('Atualizar arquivo',()=>load(true),'reload'));host.append(heading);
   const state=el('p','management-status');state.setAttribute('role','status');state.setAttribute('aria-live','polite');state.textContent=notice;state.classList.toggle('form-error',isError);host.append(state);
   if(!ctx?.allowed){host.append(card('Acesso restrito','Este painel está disponível somente às contas autorizadas.'));return;}
   renderFile();if(candidate)renderCandidate();
   if(!report){host.append(card('Nenhuma previsão disponível','Selecione a planilha para analisar os recebimentos.'));return;}
   initializeRange();
   if(local){const banner=el('div','management-local');banner.append(el('strong','','Visualização de teste'),el('span','',`${report.fileName} · Visualização apenas nesta sessão.`));if(savedReport)banner.append(button('Voltar à planilha armazenada',()=>{report=savedReport;local=false;initializeRange(true);render();},'restore-saved'));host.append(banner);}
   renderFilters();const analysis=C().analyze(report,filters);renderMetrics(analysis);renderMonthly(analysis);renderCharts(analysis);renderRankings(analysis);renderRows(analysis);
   if(report.warnings?.length){const details=el('details','card management-warnings');details.append(el('summary','','Conferências da planilha'));const list=el('ul');for(const warning of report.warnings)list.append(el('li','',warning));details.append(list);host.append(details);}
  }
  function renderFile(){
   const c=card('Planilha de recebimentos'),meta=ctx.file;
   const row=el('div','management-file-meta');if(meta)row.append(el('strong','',meta.original_name||'Planilha atual'),el('span','muted',`${num(meta.size)} bytes · Atualizada em ${timestamp(meta.updated_at)}${meta.updated_by_name?' · '+meta.updated_by_name:''}`));else row.append(el('p','muted','Nenhuma planilha armazenada.'));
   c.append(row);const controls=el('div','management-file-controls'),wrap=el('div','field'),label=el('label','','Arquivo Excel'),input=el('input');input.id='gerencia-file';input.type='file';input.accept='.xls,.xlsx';label.htmlFor=input.id;
   input.addEventListener('change',()=>{file=input.files?.[0]||null;candidate=null;const preview=host.querySelector('.management-upload-preview');preview?.remove();status(file?'Arquivo selecionado. Analise os dados antes de substituir a planilha.':'');});wrap.append(label,input);controls.append(wrap,button('Analisar arquivo',()=>analyzeFile(),'test-file',false));c.append(controls,el('p','muted','A substituição troca a previsão inteira. Os lançamentos da planilha anterior não são acumulados.'));host.append(c);
  }
  function renderCandidate(){
   const preview=card('Conferir arquivo selecionado');preview.classList.add('management-upload-preview');const stats=C().analyze(candidate.report,{}),grid=el('div','stats-grid');grid.append(metric('Arquivo',candidate.file.name),metric('Parcelas',num(stats.totals.installments)),metric('Líquido previsto',money(stats.totals.netCents)),metric('Período',`${day(reportRange(candidate.report).start)} a ${day(reportRange(candidate.report).end)}`));preview.append(grid);
   const actions=el('div','management-actions');actions.append(button('Testar nesta sessão',()=>{report=candidate.report;local=true;initializeRange(true);render();status('Arquivo carregado para teste nesta sessão.');},'use-preview'),button('Substituir planilha',()=>replaceFile(),'confirm-replace',false),button('Cancelar',()=>{candidate=null;render();},'cancel-preview'));preview.append(actions);host.append(preview);
  }
  async function analyzeFile(){
   if(busy||!valid())return;const selected=file;if(!selected){status('Selecione uma planilha .xls ou .xlsx.',true);return;}
   if(!/\.(xls|xlsx)$/i.test(selected.name)||!selected.size||selected.size>(ctx.max_bytes||6291456)){status('Use um arquivo .xls ou .xlsx de até 6 MB.',true);return;}
   const ticket=++epoch;lock(true);status('Lendo e conferindo a planilha…');try{const buffer=await selected.arrayBuffer();if(!valid()||ticket!==epoch)return;const parsed=C().parse(buffer,selected.name);if(!valid()||ticket!==epoch)return;candidate={file:selected,report:parsed};render();status('Confira o período e os totais. Você pode testar o arquivo ou substituir a previsão armazenada.');}catch(error){if(valid()&&ticket===epoch)problem(error);}finally{if(valid()&&ticket===epoch)lock(false);}
  }
  async function replaceFile(){
   if(busy||!valid()||!candidate)return;const selected=candidate,ticket=++epoch;lock(true);status('Substituindo a planilha…');try{const metadata=await storage().replace(db,selected.file,{expectedRevision:ctx.file?.revision??null,validated:true});if(!valid()||ticket!==epoch)return;ctx={...ctx,file:metadata};savedReport=selected.report;report=savedReport;local=false;candidate=null;file=null;initializeRange(true);render();status('Planilha substituída. A previsão foi atualizada com este arquivo.');notify('Previsão de recebimentos atualizada.');}catch(error){if(valid()&&ticket===epoch)problem(error);}finally{if(valid()&&ticket===epoch)lock(false);}
  }
  function renderFilters(){
   const c=card('Filtros da previsão'),form=el('form','management-filter-grid'),start=field(form,'De','start',filters.start,'date'),end=field(form,'Até','end',filters.end,'date');start.required=end.required=true;
   const calendar=reportRange(),months=[],firstMonth=calendar.start.slice(0,7),lastMonth=calendar.end.slice(0,7);let cursor=firstMonth;
   for(let i=0;i<240&&cursor<=lastMonth;i++){months.push([cursor,monthName(cursor)]);const d=new Date(cursor+'-15T12:00:00Z');cursor=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1,12)).toISOString().slice(0,7);}
   const fullMonthEnd=new Date(Date.UTC(Number(filters.start.slice(0,4)),Number(filters.start.slice(5,7)),0,12)).toISOString().slice(0,10),selectedMonth=filters.start.endsWith('-01')&&filters.end===fullMonthEnd?filters.start.slice(0,7):'',month=field(form,'Mês da previsão','month',selectedMonth,'select',[['','Período personalizado'],...months]);
   month.addEventListener('change',()=>{if(!month.value)return;start.value=month.value+'-01';end.value=new Date(Date.UTC(Number(month.value.slice(0,4)),Number(month.value.slice(5,7)),0,12)).toISOString().slice(0,10);});for(const input of[start,end])input.addEventListener('input',()=>{month.value='';});
   const customer=field(form,'Cliente','customer',filters.customer,'select',[['','Todos os clientes'],...(report.options.customers||[]).map(v=>[v,v])]),bank=field(form,'Banco / conta','bank',filters.bank,'select',[['','Todos'],...(report.options.banks||[]).map(v=>[v,v])]),cardType=field(form,'Cartão','card',filters.card,'select',[['','Todos'],...(report.options.cards||[]).map(v=>[v,v])]),query=field(form,'Pesquisar referência ou cliente','query',filters.query,'search');query.placeholder='Digite uma referência ou nome';const apply=el('button','button primary','Consultar');apply.type='submit';form.append(apply);
   form.addEventListener('submit',event=>{event.preventDefault();if(busy)return;if(!/^\d{4}-\d{2}-\d{2}$/.test(start.value)||!/^\d{4}-\d{2}-\d{2}$/.test(end.value)||start.value>end.value){status('Escolha um período válido, com a data inicial anterior ou igual à final.',true);return;}filters={start:start.value,end:end.value,customer:customer.value,bank:bank.value,card:cardType.value,query:query.value.trim()};page=0;render();});c.append(form);
   const quick=el('div','management-actions management-quick-filters'),range=(from,to)=>{filters={...filters,start:from,end:to};page=0;render();};quick.append(button('Hoje',()=>range(ctx.today||today(),ctx.today||today()),'today'),button('Este mês',()=>range(...monthRange()),'this-month'),button('Próximo mês',()=>range(...monthRange(1)),'next-month'),button('Mês anterior',()=>range(...monthRange(-1)),'previous-month'),button('Todo o período',()=>range(reportRange().start,reportRange().end),'all-dates'));c.append(quick);host.append(c);
  }
  function renderMetrics(analysis){
   const t=analysis.totals,grid=el('div','stats-grid management-metrics');grid.append(metric('Líquido previsto a receber',money(t.netCents),'Após as taxas informadas'),metric('Pedidos identificados',num(t.orders),'Referências de obra no recorte'),metric('Parcelas previstas',num(t.installments),'Cada parcela corresponde a uma linha'),metric('Valor bruto das parcelas',money(t.grossCents)),metric('Taxas informadas',money(t.feeCents)),metric('Período selecionado',`${day(filters.start)} a ${day(filters.end)}`));host.append(grid);
   if(Number(t.unreferencedInstallments||0)||Number(t.unidentifiedInstallments||0)||Number(t.otherReferences||0))host.append(el('p','management-reference-note muted',`${num(t.unidentifiedInstallments)} parcela(s) sem pedido identificado, incluindo ${num(t.unreferencedInstallments)} sem referência. Esses valores permanecem na previsão, com identificação separada dos pedidos.`));
  }
  function renderMonthly(analysis){
   const c=el('details','card management-monthly');c.append(el('summary','','Previsão por mês'));const grid=el('div','management-month-grid');for(const m of analysis.monthly){const n=metric(monthName(m.month),money(m.netCents),`${num(m.installments)} parcela(s) · ${num(m.orders)} pedido(s)`);const choose=button('Consultar mês',()=>{filters={...filters,start:m.month+'-01',end:new Date(Date.UTC(Number(m.month.slice(0,4)),Number(m.month.slice(5,7)),0,12)).toISOString().slice(0,10)};page=0;render();},'select-month');n.append(choose);grid.append(n);}if(!analysis.monthly.length)grid.append(el('p','empty-state','Nenhuma parcela no período selecionado.'));c.append(grid);host.append(c);
  }
  function renderCharts(analysis){if(window.CDECharts?.management)window.CDECharts.management(host,analysis,`${day(filters.start)} a ${day(filters.end)}`);}
  function renderRankings(analysis){
   const section=el('details','card management-rankings');section.append(el('summary','','Maiores recebimentos previstos'));const grid=el('div','management-rankings-grid');
   for(const[title,rows]of[['Por cliente',analysis.topCustomers],['Por pedido',analysis.topOrders]]){const panel=el('section');panel.append(el('h3','',title));const list=el('ol','management-ranking-list');for(const r of rows.slice(0,10)){const item=el('li'),label=el('div');label.append(el('strong','',r.name),el('span','muted',`${r.customer&&r.customer!==r.name?r.customer+' · ':''}${num(r.installments)} parcela(s)`));item.append(label,el('strong','',money(r.netCents)));list.append(item);}if(!rows.length)panel.append(el('p','empty-state','Sem valores neste recorte.'));panel.append(list);grid.append(panel);}section.append(grid);
   if(report.hasPaymentDates&&analysis.topPayers?.length){
    const panel=el('section','management-punctuality');panel.append(el('h3','','Pontualidade dos pagamentos'),el('p','muted','Somente parcelas com data prevista e data efetiva informadas.'));
    const list=el('ol','management-ranking-list');for(const r of analysis.topPayers.slice(0,10)){const item=el('li'),p=r.punctuality;item.append(el('strong','',r.name),el('p','muted',`${num(p.paidInstallments)} pagamento(s) com data efetiva · ${num(p.onTimePercent)}% no prazo · Atraso médio: ${num(p.averageDelayDays)} dia(s)`));list.append(item);}panel.append(list);section.append(panel);
   }else section.append(el('p','muted',report.hasPaymentDates?'Sem parcelas com datas efetivas suficientes para avaliar a pontualidade.':'Ranking por valor previsto a receber. A planilha não informa datas efetivas de pagamento para avaliar pontualidade.'));
   host.append(section);
  }
  function renderRows(analysis){
   const c=card('Parcelas da previsão',`${num(analysis.rows.length)} parcela(s) no recorte.`),wrap=el('div','management-table-scroll');wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label','Relação de parcelas, com rolagem horizontal');const table=el('table','management-table');table.append(el('caption','sr-only','Parcelas previstas para recebimento'));const head=el('thead'),hr=el('tr');for(const label of['Recebimento previsto','Referência','Cliente','Parcela','Líquido','Taxa','Bruto','Banco / conta','Cartão']){const th=el('th','',label);th.scope='col';hr.append(th);}head.append(hr);const body=el('tbody');for(const row of analysis.rows.slice(page*PAGE,(page+1)*PAGE)){const tr=el('tr');for(const value of[day(row.dueDate),row.reference||'Sem referência',row.customer,row.installment??'—',money(row.netCents),money(row.feeCents),money(row.grossCents),row.bank,row.card])tr.append(el('td','',value));body.append(tr);}table.append(head,body);wrap.append(table);c.append(wrap);if(!analysis.rows.length)c.append(el('p','empty-state','Nenhuma parcela corresponde aos filtros.'));const pages=el('nav','audit-pager');pages.setAttribute('aria-label','Páginas da previsão');const prev=button('Anterior',()=>{page--;render();},'previous-page'),next=button('Próxima',()=>{page++;render();},'next-page');prev.disabled=page===0;prev.dataset.fixedDisabled=String(prev.disabled);next.disabled=(page+1)*PAGE>=analysis.rows.length;next.dataset.fixedDisabled=String(next.disabled);pages.append(prev,el('span','muted',`Página ${page+1} de ${Math.max(1,Math.ceil(analysis.rows.length/PAGE))}`),next);c.append(pages);host.append(c);
  }
  async function load(reset=false){
   const ticket=++epoch;lock(true);try{const context=await storage().context(db);if(!valid()||ticket!==epoch)return;ctx=context;if(!ctx.allowed){report=savedReport=null;candidate=file=null;render();return;}
    const current=await storage().read(db);if(!valid()||ticket!==epoch)return;if(current){const buffer=await current.file.arrayBuffer();if(!valid()||ticket!==epoch)return;const parsed=C().parse(buffer,current.metadata?.original_name||ctx.file?.original_name||'previsao.xls');if(!valid()||ticket!==epoch)return;savedReport=parsed;report=parsed;ctx.file=current.metadata||ctx.file;}else{report=savedReport=null;ctx.file=null;}
    local=false;candidate=file=null;initializeRange(reset);render();status('');
   }catch(error){if(valid()&&ticket===epoch){if(!ctx){host.replaceChildren(el('h1','','Gerência'));const s=el('p','management-status form-error');s.setAttribute('role','status');host.append(s,button('Tentar novamente',()=>load(),'retry'));}else if(error?.code!=='ACCESS_DENIED'&&error?.code!=='42501')render();problem(error);}}finally{if(valid()&&ticket===epoch)lock(false);}
  }
  host.classList.add('management-panel','logistics');host.replaceChildren(el('p','muted','Carregando a previsão de recebimentos…'));load();
  return{isBusy:()=>busy,destroy(){disposed=true;epoch++;report=savedReport=null;candidate=file=ctx=null;filters={start:'',end:'',customer:'',bank:'',card:'',query:''};host.replaceChildren();host.classList.remove('management-panel','logistics');}};
 }
 window.CDEManagementPanel=Object.freeze({mount});
})();
