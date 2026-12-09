/* PDI CDE — módulo adicional. Não contém chaves nem substitui o app.js. */
(() => {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const PAGE = 30;
  const moduleURL = document.currentScript?.src || document.baseURI;
  let cashLoading = null;
  const $ = (s, n = document) => n.querySelector(s);
  const fmt = n => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 }).format(Number(n));
  const day = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') ? s.split('-').reverse().join('/') : '—';
  const time = s => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Manaus' }).format(new Date(s));
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function icon(name = 'chart') {
    const svg = document.createElementNS(NS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: '20', height: '20', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'aria-hidden': 'true', focusable: 'false', class: 'pdi-perf-icon' })) svg.setAttribute(k, v);
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', ({chart:'M4 20V10m8 10V4m8 16v-7M2 22h20',refresh:'M20 8a8 8 0 1 0 0 8M20 3v5h-5',wallet:'M3 7h17v13H3zM3 7V4h15v3M15 12h5v4h-5z',check:'m5 12 4 4L19 6',calendar:'M4 5h16v16H4zM8 2v6m8-6v6M4 10h16',plus:'M12 4v16M4 12h16'})[name] || 'M4 20V10m8 10V4m8 16v-7M2 22h20'); svg.append(p); return svg;
  }
  function button(text, action, secondary = false) {
    const b = el('button', secondary ? 'pdi-perf-secondary' : '', text); b.type = 'button';
    b.addEventListener('click', action); return b;
  }
  function field(form, label, kind, name, value = '') {
    const wrap = el('div', 'pdi-perf-field');
    const id = `pdi-perf-${name}`;
    const l = el('label', '', label); l.htmlFor = id;
    const input = el(kind === 'textarea' ? 'textarea' : 'input'); input.id = id; input.name = name;
    if (kind !== 'textarea') input.type = kind;
    input.value = value; wrap.append(l, input); form.append(wrap); return input;
  }
  function heading({title, description, badge, refresh: reload}) {
    const head = el('header','pdi-perf-heading');
    const content = el('div','pdi-perf-heading-copy');
    content.append(el('p','pdi-perf-eyebrow','CDE · DESEMPENHO'),el('h1','',title),el('p','pdi-perf-muted',description));
    const actions = el('div','pdi-perf-heading-actions');
    actions.append(el('span','pdi-perf-access-badge',badge));
    const update = button('Atualizar dados',reload,true); update.prepend(icon('refresh')); actions.append(update);
    head.append(content,actions); return head;
  }
  function periods(today) {
    const [year,month] = today.split('-').map(Number);
    const before = new Date(Date.UTC(year,month-2,1)).toISOString().slice(0,10);
    const end = new Date(Date.UTC(year,month-1,0)).toISOString().slice(0,10);
    return [['Hoje',today,today],['Este mês',today.slice(0,8)+'01',today],['Mês anterior',before,end]];
  }
  function periodButtons(today,apply,range=null) {
    const nav=el('div','pdi-perf-periods');nav.setAttribute('role','group');nav.setAttribute('aria-label','Períodos rápidos');
    let selected=false;
    for (const [label,start,end] of periods(today)) {
      const b=button(label,()=>apply(start,end),true);const match=!selected&&range?.start===start&&range?.end===end;b.setAttribute('aria-pressed',String(match));if(match)selected=true;nav.append(b);
    }
    return nav;
  }
  function parseM2(raw) {
    const value = String(raw).trim();
    if (!/^\d{1,9}([.,]\d{1,3})?$/.test(value)) throw new Error('Informe os m² sem separador de milhar, com até 3 casas decimais. Ex.: 12,350.');
    return value.replace(',', '.');
  }
  function parseOrders(raw, m2) {
    const items = String(raw).trim().split(/[\s,;]+/).filter(Boolean);
    if (items.length > 200 || items.some(x => !/^\d{1,20}$/.test(x))) throw new Error('Informe até 200 pedidos, somente números, com até 20 dígitos cada. Separe por vírgula, espaço ou linha.');
    if (new Set(items).size !== items.length) throw new Error('Há pedidos repetidos na lista. Remova as repetições.');
    if (Number(m2) > 0 && !items.length) throw new Error('Informe os pedidos que correspondem aos m² salvos.');
    return items;
  }
  function parseOrder(raw) {
    const order = String(raw).trim();
    if (!/^\d{1,20}$/.test(order)) throw new Error('Informe o número de um pedido, com até 20 dígitos. Registre cada atendimento separadamente.');
    return [order];
  }
  function sellerField(form, name, value = '', snapshot = '') {
    const wrap = el('div', 'pdi-perf-field'), select = el('select'), label = el('label', '', 'Vendedor responsável');
    select.id = `pdi-perf-${name}`; select.name = name; select.required = true; label.htmlFor = select.id;
    const empty = el('option', '', 'Selecione o Consultor de Vendas'); empty.value = ''; select.append(empty);
    for (const seller of context.sellers || []) { const option = el('option', '', seller.name); option.value = seller.id; select.append(option); }
    if (value && !(context.sellers || []).some(seller => seller.id === value)) {
      const previous = el('option', '', `${snapshot || 'Vendedor registrado'} · cadastro anterior`); previous.value = value; select.append(previous);
    }
    select.value = value; wrap.append(label, select); form.append(wrap); return select;
  }
  const errorTypes = Object.freeze({none:'Sem erro identificado','attachment_missing_info':'Anexo Faltando Informações','attachment_illegible':'Anexo Ilegível','color_wrong':'Cor Errada','thickness_wrong':'Espessura Errada','attachment_missing':'Faltando Anexo','finishing_missing':'Faltando Beneficiamento','incorrect_dimensions':'Medidas Incorretas','commercial_project_typo':'Projeto Errado (Digitação Comercial)','existing_project_unassigned':'Projeto Existente no Sistema e Não Atribuído'});
  const errorLabel = value => errorTypes[value] || 'Não atribuído';
  function errorFields(form,prefix,row={}) {
    const wrap=el('div','pdi-perf-field'),label=el('label','','Erro identificado'),select=el('select');
    select.id=`pdi-perf-${prefix}-error`;select.name=`${prefix}-error`;select.required=false;label.htmlFor=select.id;
    const empty=el('option','','Não atribuído');empty.value='';select.append(empty);
    for(const[value,text]of Object.entries(errorTypes)){const option=el('option','',text);option.value=value;select.append(option);}
    select.value=row.error_type||'';wrap.append(label,select);form.append(wrap);
    const description=field(form,'Descrição da análise ou correção (opcional)','textarea',`${prefix}-description`,row.error_description||'');description.maxLength=1000;description.rows=3;description.placeholder='Descreva o que foi identificado e o que foi corrigido.';
    return {select,description};
  }
  function errorValues(type,raw) {
    const description=String(raw||'').trim();
    if(type&&!Object.hasOwn(errorTypes,type))throw new Error('Selecione o resultado da análise no campo Erro identificado.');
    if(description.length>1000)throw new Error('A descrição deve ter até 1.000 caracteres.');
    return {error_type:type||null,error_description:description||null};
  }
  function message(error) {
    if (error?.code === '23505') return 'Já existe um atendimento com o mesmo pedido, vendedor e m² neste dia. O primeiro registro mantém o mérito. Valores diferentes podem ser registrados em outro atendimento.';
    if (error?.code === '42501') return 'Seu perfil não tem permissão para esta operação. Atualize a tela ou procure a gestão.';
    if (error?.code === '22023') return error.message;
    if (error instanceof Error) return error.message;
    return 'Não foi possível concluir a operação. Verifique a conexão e tente novamente.';
  }
  let db, user, profile, root, menu, mountMode, context, cashController;
  let activeModule = 'pcp';
  const isCashPosition = value => ['opdecaixa','opcaixa','operadordecaixa','operadoradecaixa','caixa'].includes(String(value || '').trim().toLowerCase().replace(/[.\s]+/g, ''));
  let epoch = 0, request = 0, busy = false, subscription;
  let wasteData={rows:[],count:0},wastePage=0,ownWasteToday=null,wasteDraft=crypto.randomUUID(),entryDraft=crypto.randomUUID();
  let recordAdjustments=null;let page = 0, logPage = 0, rankPage = 0, dashboard = null, rows = [], count = 0, editId = null;
  let filters = { pcp: '', start: '', end: '' };
  function current(e) { return e === epoch && !!user; }
  function status(text, error = false) {
    const box = root && $('.pdi-perf-status', root);
    if (box) { box.textContent = text; box.classList.toggle('is-error', error); }
  }
  function lock(value) {
    busy = value;
    if (root) { root.setAttribute('aria-busy', String(value)); root.querySelectorAll('button,input,textarea,select').forEach(n => { n.disabled = value || n.dataset.fixedDisabled === 'true'; }); }
    if (menu) menu.disabled = value;
  }
  function reset() {
    cashController?.destroy(); cashController = null;
    epoch++; request++; busy = false; context = null; dashboard = null; rows = []; wasteData={rows:[],count:0};ownWasteToday=null;wasteDraft=crypto.randomUUID();entryDraft=crypto.randomUUID();editId = null;
    root?.remove(); menu?.remove(); root = menu = null;
    const nav = $('#pdi-perf-employee-nav'); nav?.remove();
    const base = $('#pdi-perf-employee-base'); if (base) base.hidden = false;
    if (mountMode === 'management' && $('#tab-overview')?.classList.contains('hidden') && typeof window.switchTab === 'function') window.switchTab('overview');
    user = profile = null;
  }
  function mount() {
    const staff = profile.is_master === true || ['master', 'diretor', 'diretoria', 'gerente', 'supervisor'].includes(String(profile.role).trim().toLowerCase());
    const pcp = String(profile.position || '').trim().toLowerCase() === 'pcp';
    if (!staff && !pcp && !isCashPosition(profile.position)) return;
    mountMode = staff ? 'management' : 'employee';
    root = el('section', 'pdi-perf'); root.setAttribute('aria-label', 'Desempenho'); root.hidden = true;
    root.append(el('p', 'pdi-perf-status', 'Abra Desempenho para carregar os dados.'));
    $('.pdi-perf-status', root).setAttribute('role', 'status');
    if (staff) {
      const host = $('#management-view'); const tabs = $('.tabs', host);
      if (!host || !tabs) return;
      root.id = 'tab-desempenho'; root.classList.add('tab-content', 'hidden'); root.hidden = false;
      menu = button('Desempenho', open); menu.className = 'tab-btn pdi-perf-menu'; menu.dataset.tab = 'desempenho'; menu.prepend(icon());
      tabs.classList.add('pdi-perf-tabs'); tabs.append(menu); host.append(root);
    } else {
      const host = $('#employee-view'); if (!host) return;
      let base = $('#pdi-perf-employee-base');
      if (!base) {
        base = el('div'); base.id = 'pdi-perf-employee-base';
        [...host.children].filter(n => !n.classList.contains('header')).forEach(n => base.append(n)); host.append(base);
      }
      const nav = el('nav', 'pdi-perf-nav'); nav.id = 'pdi-perf-employee-nav'; nav.setAttribute('aria-label', 'Área do colaborador');
      const home = button('Meu PDI', () => { if (busy || cashController?.isBusy()) return; base.hidden = false; root.hidden = true; home.setAttribute('aria-current', 'page'); menu.removeAttribute('aria-current'); }, true);
      home.setAttribute('aria-current', 'page'); menu = button('Desempenho', () => { home.removeAttribute('aria-current'); menu.setAttribute('aria-current', 'page'); open(); }, true); menu.prepend(icon());
      nav.append(home, menu); host.insertBefore(nav, base); host.append(root);
    }
  }
  async function open() {
    if (busy || cashController?.isBusy()) return;
    if (mountMode === 'management') {
      if (typeof window.switchTab !== 'function') { status('Não foi possível localizar a navegação do PDI.', true); return; }
      window.switchTab('desempenho');
    } else { $('#pdi-perf-employee-base').hidden = true; root.hidden = false; }
    await refresh();
  }
  async function openModule(name) {
    if (!['pcp','cash'].includes(name) || !window.CDEModelData.modules.some(m=>m.page_key===name) || !user || busy || cashController?.isBusy()) return false;
    const own = isCashPosition(profile.position) ? 'cash' : 'pcp';
    if (mountMode !== 'management' && name !== own) return false;
    if (activeModule !== name) { cashController?.destroy(); cashController = null; activeModule = name; request++; }
    await open(); return true;
  }
  function moduleNavigation() {
    const nav = el('nav', 'pdi-perf-module-nav'); nav.setAttribute('aria-label', 'Módulos de desempenho');
    if (mountMode !== 'management') { nav.hidden = true; return nav; }
    for (const [key,label] of [['pcp','PCP'],['cash','Caixa']].filter(([key])=>window.CDEModelData.modules.some(m=>m.page_key===key))) {
      const b = button(label, () => {
        if (busy || cashController?.isBusy() || activeModule === key) return;
        cashController?.destroy(); cashController = null; activeModule = key; request++;
        refresh();
      }, true);
      b.prepend(icon(key === 'cash' ? 'wallet' : 'chart'));
      if (activeModule === key) b.setAttribute('aria-current', 'page'); nav.append(b);
    }
    return nav;
  }
  async function loadCashCode() {
    if (window.CDECaixa) return;
    if (!cashLoading) cashLoading = new Promise((resolve,reject) => {
      const script = document.createElement('script'); script.src = new URL('desempenho-caixa.js', moduleURL).href;
      let settled = false;
      const finish = error => { if (settled) return; settled = true; clearTimeout(timer); script.onload = script.onerror = null;
        if (error) { script.remove(); cashLoading = null; reject(error); } else resolve(); };
      const timer = setTimeout(() => finish(new Error('Não foi possível carregar o módulo Caixa. Confira se desempenho-caixa.js foi publicado junto do PDI.')),15000);
      script.onload = () => finish(window.CDECaixa ? null : new Error('Módulo Caixa indisponível. Atualize os arquivos.'));
      script.onerror = () => finish(new Error('Publique desempenho-caixa.js na mesma pasta do PDI e tente novamente.'));
      document.head.append(script);
    });
    await cashLoading;
  }
  async function refreshCash(notice) {
    const e = epoch, r = ++request; lock(true);
    try {
      await loadCashCode(); if (!current(e) || r !== request) return;
      if (!cashController) cashController = window.CDECaixa.create({db,user,profile,root,navigation:moduleNavigation,isCurrent:() => current(e) && activeModule === 'cash'});
      await cashController.refresh(notice);
    } catch (error) {
      if (current(e) && r === request) root.replaceChildren(moduleNavigation(),el('p','pdi-perf-status is-error',message(error)),button('Tentar novamente',()=>refresh(),true));
    } finally { if (current(e) && r === request) lock(false); }
  }
  function filterQuery(q, audit = false) {
    if (filters.pcp) q = q.eq('pcp_id', filters.pcp);
    if (audit) {
      q = q.gte('occurred_at', `${filters.start}T00:00:00-04:00`);
      const next = new Date(`${filters.end}T12:00:00Z`); next.setUTCDate(next.getUTCDate() + 1);
      return q.lt('occurred_at', `${next.toISOString().slice(0, 10)}T00:00:00-04:00`);
    }
    return q.gte('work_date', filters.start).lte('work_date', filters.end);
  }
  async function refresh(notice = '') {
    if (activeModule === 'cash') return refreshCash(notice);
    const e = epoch; const r = ++request; lock(true);
    try {
      const result = await db.rpc('pdi_desempenho_context');
      if (!current(e) || r !== request) return;
      if (result.error) throw result.error;
      context = result.data;
      if (!context || (!context.is_pcp && !context.can_manage)) { root.replaceChildren(el('p', 'pdi-perf-status', 'Não há formulário de desempenho configurado para seu cargo.')); return; }
      if (!filters.start) filters.start = context.today.slice(0, 8) + '01';
      if (!filters.end) filters.end = context.today;
      const q = filterQuery(db.from('pdi_pcp_daily').select('id,pcp_id,work_date,m2_saved,order_numbers,m2_analyzed,entry_kind,seller_id,seller_name_snapshot,error_type,error_description,pcp_name_snapshot,sector_snapshot,revision,created_at,created_by,updated_at,updated_by', { count: 'exact' }))
        .order('work_date', { ascending: false }).order('created_at', { ascending: false }).order('id', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
      const dashboardQuery = context.can_manage
        ? db.rpc('pdi_pcp_dashboard', { p_start_date: filters.start, p_end_date: filters.end, p_pcp_id: filters.pcp || null })
        : Promise.resolve({ data: null });
      const todayWasteQuery=context.is_pcp?db.from('pdi_pcp_waste').select('id,entry_id,m2_wasted').eq('pcp_id',user.id).eq('work_date',context.today).maybeSingle():Promise.resolve({data:null});
      const [list, summary, wasted, ownWaste] = await Promise.all([q, dashboardQuery,db.rpc('pdi_pcp_waste_entries',{p_start_date:filters.start,p_end_date:filters.end,p_pcp_id:filters.pcp||null,p_offset:wastePage*PAGE}),todayWasteQuery]);
      if (!current(e) || r !== request) return;
      if (list.error) throw list.error;
      if(wasted.error)throw wasted.error;wasteData={rows:wasted.data?.rows||[],count:wasted.data?.count||0};
      rows = list.data || []; count = list.count || 0; editId = null;ownWasteToday=ownWaste.error?null:ownWaste.data;
      dashboard = summary.error ? null : summary.data;
      render(context.own_today, notice, summary.error);
    } catch (error) { if (current(e) && r === request) {
      // Não exibe números antigos como se correspondessem a um novo filtro.
      root.replaceChildren(el('p', 'pdi-perf-status is-error', message(error)), button('Tentar novamente', () => refresh(), true));
    } }
    finally { if (current(e) && r === request) lock(false); }
  }
  function card(title, collapsible = false) {
    const n = el(collapsible ? 'details' : 'section', 'pdi-perf-card');
    const h = el(collapsible ? 'summary' : 'h2', '', title); n.append(h); root.append(n); return n;
  }
  function render(today, notice, dashboardError) {
    root.replaceChildren();
    root.append(heading({title:'PCP',description:'Análise de pedidos e área recuperada em produção',badge:context.can_classify_errors&&!context.can_correct?'Revisão de categorias':context.dashboard_only?'Somente consulta':context.can_correct?'Supervisão':'Atendimentos diários',refresh:()=>refresh()}));
    const msg = el('p', 'pdi-perf-status', notice); msg.setAttribute('role', 'status'); msg.setAttribute('aria-live', 'polite'); root.append(msg);
    if (context.can_collect && context.is_pcp) {
      const c = card(`Novo atendimento · ${day(context.today)}`); c.classList.add('pdi-perf-entry-card');c.dataset.sectorPane='entry';
      c.append(el('p', 'pdi-perf-muted', 'Registre um pedido por atendimento. Os valores são somados ao resultado do dia.'));
      const totals = el('dl', 'pdi-perf-metrics pdi-perf-today-summary');
      for (const [label, value] of [['Atendimentos hoje',fmt(today?.service_count || 0)],['M² analisados hoje',today?.total_analyzed===null?'Pendente':fmt(today?.total_analyzed || 0)],['M² salvos hoje',fmt(today?.total_saved || 0)]]) {
        const metric = el('div', 'pdi-perf-metric'); metric.append(el('dt', '', label),el('dd', '', value)); totals.append(metric);
      }
      c.append(totals);
      if (Number(today?.entry_count || 0) > Number(today?.service_count || 0)) c.append(el('p', 'pdi-perf-muted', 'O total de hoje também inclui o registro diário anterior. Informe apenas os novos atendimentos para não repetir valores.'));
      if(ownWasteToday?.m2_wasted!==null&&ownWasteToday?.m2_wasted!==undefined)c.append(el('p','pdi-perf-muted',`Desperdício informado pela supervisão para hoje: ${fmt(ownWasteToday.m2_wasted)} m². O aproveitamento é calculado sobre o total diário.`));
      const form = el('form', 'pdi-perf-form pdi-perf-pcp-form');
      const order = field(form, 'Número do pedido analisado', 'text', 'create-order'); order.inputMode = 'numeric'; order.required = true; order.maxLength = 20; order.pattern = '[0-9]{1,20}'; order.placeholder = 'Ex.: 001234';
      const seller = sellerField(form, 'create-seller');
      const analyzed=field(form,'M² analisados neste atendimento','text','create-analyzed');analyzed.inputMode='decimal';analyzed.required=true;analyzed.maxLength=13;analyzed.placeholder='Ex.: 100,000';
      const m2 = field(form, 'M² salvos neste atendimento', 'text', 'create-m2'); m2.inputMode = 'decimal'; m2.required = true; m2.maxLength = 13; m2.placeholder = 'Ex.: 12,350 ou 0';
      if (!(context.sellers || []).length) form.append(el('p', 'pdi-perf-muted', 'Nenhum Consultor de Vendas disponível. Solicite à gestão a conferência dos cargos cadastrados.'));
      const error=errorFields(form,'create');
      const save = el('button', '', 'Registrar atendimento'); save.type = 'submit'; form.append(save);
      form.addEventListener('submit', event => { event.preventDefault(); createEntry(m2.value, order.value,analyzed.value,seller.value,error.select.value,error.description.value); }); c.append(form);
    }
    const manageEpoch=epoch,manageRoot=root;recordAdjustments=window.CDEManagement.recordActions({db,module:'pcp_m2',refresh:()=>{page=wastePage=0;return refresh();},alive:()=>current(manageEpoch)&&manageRoot.isConnected,isBusy:()=>busy});
    const filterHost = context.can_manage ? card('Filtros') : card('Lançamentos do período', true);
    const exportEpoch=epoch,exportRoot=root;if(context.can_manage)root.append(window.CDEFiles.toolbar({db,module:'pcp_m2',filters:()=>({p_start:filters.start,p_end:filters.end,p_subject:filters.pcp||null}),alive:()=>current(exportEpoch)&&exportRoot.isConnected,isBusy:()=>busy}));
    const filter = el('form', 'pdi-perf-filters');
    if (context.can_manage) {
      const wrap = el('div', 'pdi-perf-field'); const label = el('label', '', 'PCP'); label.htmlFor = 'pdi-perf-pcp';
      const select = el('select'); select.id = 'pdi-perf-pcp';
      const all = el('option', '', 'Todos os PCPs do meu acesso'); all.value = ''; select.append(all);
      (context.pcps || []).forEach(p => { const o = el('option', '', `${p.name} · ${p.sector || 'Sem setor'}`); o.value = p.id; select.append(o); });
      select.value = filters.pcp; wrap.append(label, select); filter.append(wrap);
    }
    const start = field(filter, 'De', 'date', 'start', filters.start); start.required = true;
    const end = field(filter, 'Até', 'date', 'end', filters.end); end.required = true;
    const apply = el('button', '', 'Consultar'); apply.type = 'submit'; filter.append(apply);
    const applyFilters = () => { if (busy || cashController?.isBusy()) return;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start.value) || !/^\d{4}-\d{2}-\d{2}$/.test(end.value) || start.value > end.value) { status('Selecione um período válido: a data inicial deve ser anterior ou igual à final.', true); return; }
      filters = { start: start.value, end: end.value, pcp: $('#pdi-perf-pcp', filter)?.value || '' }; page = logPage = rankPage = wastePage = 0;
      refresh().then(() => { const h = root && $('[data-sector-pane="history"]', root); if (h) h.open = true; });
    };
    filter.addEventListener('submit',event=>{event.preventDefault();applyFilters();});
    filterHost.append(periodButtons(context.today,(from,to)=>{if(busy)return;start.value=from;end.value=to;applyFilters();},filters));
    filterHost.classList.add('pdi-perf-filter-card');if(context.can_manage)filterHost.dataset.sectorCommon='filters';else filterHost.dataset.sectorPane='history';
    filterHost.append(filter);
    if (context.can_manage){renderPcpDashboard(dashboardError);renderWasteManagement();}
    if (context.can_view_logs) {
      const logs = card('Log de auditoria · acesso gerencial', true); logs.id = 'pdi-perf-audit';logs.dataset.sectorPane='audit';
      logs.append(el('p', 'pdi-perf-muted', 'Pesquisa mensal de eventos e arquivos CSV dos meses anteriores. Horários de Manaus.'));
      const body = el('div', 'pdi-perf-audit-body'); logs.append(body);
      logs.addEventListener('toggle', () => { if (logs.open && !logs.dataset.loaded) loadLogs(body, logs); });
    }
    const history = context.can_manage ? card('Lançamentos do período', true) : filterHost;history.dataset.sectorPane='history';
    history.append(el('p', 'pdi-perf-muted', `${count} registro(s) no período. Os novos registros identificam cada atendimento; os lançamentos diários anteriores foram preservados.`));
    if (!rows.length) history.append(el('p', 'pdi-perf-empty', 'Nenhum lançamento encontrado neste período.'));
    rows.forEach(row => history.append(record(row)));
    history.append(pager(page, count, n => { page = n; refresh().then(() => { const h = root && $('[data-sector-pane="history"]', root); if (h) h.open = true; }); }));
    if(!context.can_manage){
      const daily=el('details','pcp-daily');daily.append(el('summary','','Totais diários e desperdício'));
      if(!wasteData.rows.length)daily.append(el('p','pdi-perf-empty','Nenhum total diário encontrado neste período.'));
      for(const row of wasteData.rows){
        const item=el('article','pdi-perf-daily-total pdi-perf-record');
        const complete=row.complete===true&&Number(row.m2_analyzed)>0;
        item.append(el('h3','',day(row.work_date)),el('p','',`Analisado: ${areaValue(row.m2_analyzed)} · Salvo: ${areaValue(row.m2_saved)} · Desperdício: ${areaValue(row.m2_wasted)}`),el('p','pdi-perf-muted',`Aproveitamento: ${complete?percent((Number(row.m2_analyzed)-Number(row.m2_wasted))/Number(row.m2_analyzed)*100):'Pendente de conferência'} · ${row.entry_count||0} lançamento(s)`));
        daily.append(item);
      }
      daily.append(pager(wastePage,wasteData.count,n=>{wastePage=n;refresh().then(()=>{const h=root&&$('[data-sector-pane="history"]',root);if(h){h.open=true;const d=$('.pcp-daily',h);if(d)d.open=true;}});}));history.append(daily);
    }
    if (context.can_correct) history.append(el('p', 'pdi-perf-muted', 'Abra “Ajustes” no lançamento existente. Não há cadastro em nome de outro PCP nesta etapa.'));window.CDECharts.organize(root,{key:'pcp',canManage:context.can_manage});


  }
  const areaUnits=value=>{const[w,f='']=String(value).split('.');return BigInt(w)*1000n+BigInt((f+'000').slice(0,3));};
  const areaValue=value=>value===null||value===undefined?'Não informado':`${fmt(value)} m²`;
  const percent=value=>value===null||value===undefined?'—':`${fmt(value)}%`;
  function renderSellerDashboard(host){
    const data=dashboard?.seller_metrics;if(!data)return;
    const section=el('details','pdi-perf-card pcp-sellers');section.dataset.sectorPane='overview';section.append(el('summary','','Desempenho comercial de vendas · análises e erros'));
    const summary=data.summary||{},metrics=el('dl','pdi-perf-metrics');
    for(const[label,value]of[['Atendimentos analisados',fmt(summary.reviews||0)],['Erros identificados',fmt(summary.error_count||0)],['M² salvos em atendimentos com erro',areaValue(summary.error_saved_m2||0)],['Dias com análise',fmt(summary.active_days||0)]]){const box=el('div','pdi-perf-metric');box.append(el('dt','',label),el('dd','',value));metrics.append(box);}section.append(metrics);
    section.append(el('p','pdi-perf-muted','Cada atendimento com erro selecionado conta como um erro. A área de erros corresponde aos m² salvos nesses atendimentos. Mais análises não significa, por si só, mais erros.'));
    if(summary.unclassified_count||summary.legacy_count)section.append(el('p','pdi-perf-muted',`${fmt(summary.unclassified_count||0)} atendimento(s) não atribuído(s). ${fmt(summary.legacy_count||0)} registro(s) diário(s) anterior(es) sem vínculo individual com vendedor. Não entram como erros identificados.`));
    window.CDECharts.pcpSellers(section,data,`${day(filters.start)} a ${day(filters.end)}`);
    const grid=el('div','pcp-ranking-grid');
    for(const[title,key,area]of[['Vendedores mais repetidos · atendimentos','reviews',false],['Mais erros · quantidade','error_count',false],['Mais erros · m² salvos','error_saved_m2',true],['Mais m² analisados','analyzed',true],['Mais m² salvos','saved',true]]){
      const box=el('details','pcp-ranking-card');box.append(el('summary','',title));const list=el('ol','pdi-perf-ranking-list');
      const rows=[...(data.ranking||[])].filter(r=>Number(r[key])>0).sort((a,b)=>Number(b[key])-Number(a[key])||a.name.localeCompare(b.name));
      if(!rows.length)box.append(el('p','pdi-perf-empty','Nenhum resultado neste período.'));
      let place=0,last=null;for(const row of rows){if(Number(row[key])!==last)place++;last=Number(row[key]);const item=el('li','pdi-perf-rank-row'),heading=el('div','pdi-perf-rank-heading');heading.append(el('span','pdi-perf-place',`${place}º`),el('strong','pdi-perf-rank-name',row.name),el('strong','pdi-perf-rank-total',area?areaValue(row[key]):fmt(row[key])));const types=(row.main_error_types||[]).map(errorLabel);item.append(heading,el('p','pdi-perf-muted',`Principal erro: ${types.length?types.join(' / '):'Sem erro atribuído'}${types.length>1?' (empate)':''} · ${fmt(row.orders)} pedido(s) distinto(s)`));list.append(item);}box.append(list);grid.append(box);
    }section.append(grid);
    function detailsTable(title,rows,columns){const details=el('details','pcp-daily'),wrap=el('div','pcp-seller-table-scroll'),table=el('table',`pcp-seller-table${columns.length<=3?' is-compact':''}`),head=el('thead'),line=el('tr'),body=el('tbody');table.append(el('caption','sr-only',title));for(const[label]of columns){const th=el('th','',label);th.scope='col';line.append(th);}head.append(line);for(const row of rows){const tr=el('tr');for(const[,format]of columns)tr.append(el('td','',format(row)));body.append(tr);}table.append(head,body);wrap.setAttribute('tabindex','0');wrap.setAttribute('role','region');wrap.setAttribute('aria-label',title);wrap.append(table);details.append(el('summary','',title));if(rows.length)details.append(wrap);else details.append(el('p','pdi-perf-empty','Nenhum resultado neste período.'));return details;}
    section.append(detailsTable('Ranking dos tipos de erro',[...(data.errors_by_type||[])].filter(r=>Number(r.count)>0).sort((a,b)=>Number(b.count)-Number(a.count)||errorLabel(a.error_type).localeCompare(errorLabel(b.error_type))),[['Tipo de erro',r=>errorLabel(r.error_type)],['Quantidade de erros',r=>fmt(r.count)],['M² salvos nos atendimentos',r=>areaValue(r.saved_m2)]]));
    section.append(detailsTable('Médias por vendedor · dias com análise',data.ranking||[],[['Vendedor',r=>r.name],['Dias com análise',r=>fmt(r.active_days)],['Atendimentos/dia',r=>fmt(r.avg_reviews)],['Erros/dia',r=>fmt(r.avg_errors)],['M² analisados/dia',r=>areaValue(r.avg_analyzed)],['M² salvos/dia',r=>areaValue(r.avg_saved)],['M² salvos em erros/dia',r=>areaValue(r.avg_error_saved_m2)],['Principal erro',r=>(r.main_error_types||[]).map(errorLabel).join(' / ')||'Sem erro atribuído']]));
    section.append(el('p','pdi-perf-muted','Média diária = total do vendedor ÷ dias distintos em que ele teve atendimento no período filtrado. Dias sem análise ficam fora do divisor.'));
    section.append(detailsTable('Relação diária por vendedor',data.seller_daily||[],[['Data',r=>day(r.date)],['Vendedor',r=>r.name],['Atendimentos',r=>fmt(r.reviews)],['Erros',r=>fmt(r.error_count)],['M² analisados',r=>areaValue(r.analyzed)],['M² salvos',r=>areaValue(r.saved)],['M² salvos em erros',r=>areaValue(r.error_saved_m2)],['Não atribuído',r=>fmt(r.unclassified_count)]]));
    host.append(section);
  }

  function renderPcpDashboard(error){
    const c=card('Produção · indicadores do período');c.dataset.sectorPane='overview';if(error||!dashboard){c.append(el('p','pdi-perf-status is-error','Não foi possível consultar os indicadores.'));return;}
    const metrics=el('dl','pdi-perf-metrics');for(const[label,value]of[['M² analisados',areaValue(dashboard.total_analyzed)],['M² salvos',areaValue(dashboard.total_m2)],['M² desperdiçados',areaValue(dashboard.total_wasted)],['Aproveitamento',percent(dashboard.utilization_percent)],['Taxa de desperdício',percent(dashboard.waste_percent)],['Recuperação · salvo/analisado',percent(dashboard.recovery_percent)]]){const n=el('div','pdi-perf-metric');n.append(el('dt','',label),el('dd','',value));metrics.append(n);}c.append(metrics);
    c.append(el('p','pdi-perf-muted',`${dashboard.entry_count} lançamento(s). ${dashboard.pending_count||0} dia(s) por PCP pendente(s) de conferência. O desperdício é contado uma vez por PCP e dia; percentuais usam apenas os totais diários com base completa.`),el('p','pdi-perf-muted','Aproveitamento = (analisado − desperdiçado) ÷ analisado × 100. Recuperação = salvo ÷ analisado × 100; os m² salvos já fazem parte da área analisada. Base zero: sem percentual.'));
    window.CDECharts.pcp(c,dashboard,`${day(filters.start)} a ${day(filters.end)} · ${filters.pcp?(context.pcps||[]).find(p=>p.id===filters.pcp)?.name||'PCP selecionado':'Todos os PCPs autorizados'}`);const details=el('details','sector-existing');details.append(el('summary','','Rankings e informações existentes'));const rankings=el('div','pcp-ranking-grid');
    for(const [title,key,negative,isPercent]of[['Mais m² analisados','total_analyzed',false,false],['Mais m² salvos','total_m2',false,false],['Ranking de aproveitamento','utilization_percent',false,true],['Mais desperdício · indicador negativo','total_wasted',true,false]]){
      const panel=el('section',`pcp-ranking-card${negative?' pcp-ranking-negative':''}`);panel.append(el('h3','',title));const items=[...(dashboard.ranking||[])].filter(r=>r[key]!==null&&r[key]!==undefined).sort((a,b)=>Number(b[key])-Number(a[key])||a.name.localeCompare(b.name));
      if(!items.length)panel.append(el('p','pdi-perf-empty',isPercent?'Sem base completa para classificar o aproveitamento.':'Nenhum valor informado neste período.'));
      const max=Math.max(1,...items.map(r=>Number(r[key]))),list=el('ol','pdi-perf-ranking-list');let last=null,place=0;
      items.forEach(row=>{if(last!==String(row[key]))place++;last=String(row[key]);const item=el('li','pdi-perf-rank-row'),head=el('div','pdi-perf-rank-heading');head.append(el('span','pdi-perf-place',`${place}º`),el('strong','pdi-perf-rank-name',row.name),el('strong','pdi-perf-rank-total',isPercent?percent(row[key]):areaValue(row[key])));const track=el('div','pdi-perf-rank-track'),bar=el('div','pdi-perf-rank-fill');bar.style.width=`${Math.max(0,Number(row[key]))/max*100}%`;track.setAttribute('aria-hidden','true');track.append(bar);item.append(head,track,el('p','pdi-perf-muted',`${row.entry_count} lançamento(s) · ${row.pending_count||0} pendência(s) de análise/desperdício`));list.append(item);});panel.append(list);if(isPercent)panel.append(el('p','pdi-perf-muted','Somente PCPs com análise e desperdício completos em todos os dias do recorte; percentual calculado sobre os totais diários.'));if(negative)panel.append(el('p','pdi-perf-muted','Maior volume perdido no topo: sinal de atenção, não de melhor desempenho. Compare também a taxa percentual e o volume analisado.'));rankings.append(panel);
    }details.append(rankings);c.append(details);
    const daily=el('details','pcp-daily');daily.append(el('summary','','Métricas por dia'));for(const d of dashboard.daily||[]){const row=el('article','pdi-perf-record');row.append(el('h3','',day(d.date)),el('p','',`Analisado: ${areaValue(d.analyzed)} · Salvo: ${areaValue(d.saved)} · Desperdício: ${areaValue(d.wasted)}`),el('p','pdi-perf-muted',`Aproveitamento: ${percent(d.utilization_percent)} · ${d.pending_count} pendência(s)`));daily.append(row);}c.append(daily);
    renderSellerDashboard(root);
  }
  function renderWasteManagement(){
    if(!dashboard?.can_record_waste)return;
    const c=card('Registrar desperdício por PCP');c.id='pdi-pcp-waste-management';c.dataset.sectorPane='waste';c.classList.add('pdi-perf-entry-card');
    c.append(el('p','pdi-perf-muted','Registre o desperdício por PCP e data, mesmo antes do lançamento diário. Informe zero quando a conferência confirmar que não houve desperdício. Sem a análise do PCP, o aproveitamento permanece pendente.'));
    const formEpoch=epoch,form=el('form','pdi-perf-form pdi-perf-waste-create-form'),pcpWrap=el('div','pdi-perf-field'),pcpLabel=el('label','','PCP responsável'),pcp=el('select');
    pcp.id='pdi-perf-waste-create-pcp';pcp.name='waste-create-pcp';pcp.required=true;pcpLabel.htmlFor=pcp.id;const choose=el('option','','Selecione o PCP');choose.value='';pcp.append(choose);
    for(const person of context.pcps||[]){const option=el('option','',`${person.name} · ${person.sector||'Sem setor'}`);option.value=person.id;pcp.append(option);}pcp.value=filters.pcp||'';pcpWrap.append(pcpLabel,pcp);form.append(pcpWrap);
    const date=field(form,'Data do desperdício','date','waste-create-day',context.today),amount=field(form,'M² desperdiçados','text','waste-create-m2'),observation=field(form,'Observação / lista de reposições (até 300 caracteres)','textarea','waste-create-notes');date.required=true;date.min='2020-01-01';date.max=context.today;amount.required=true;amount.inputMode='decimal';amount.maxLength=13;amount.placeholder='Ex.: 0 ou 12,350';observation.maxLength=300;
    const save=el('button','','Registrar desperdício');save.type='submit';form.append(save);
    form.addEventListener('submit',event=>{event.preventDefault();if(!current(formEpoch)||!form.isConnected)return;const existing=wasteData.rows.find(row=>row.pcp_id===pcp.value&&row.work_date===date.value);if(existing?.waste_id){status('Já há desperdício para este PCP e dia. Abra Ajustes do desperdício no registro para corrigir com justificativa.',true);return;}saveWaste({pcp_id:pcp.value,work_date:date.value,m2_analyzed:existing?.m2_analyzed??null,m2_saved:existing?.m2_saved??null,waste_id:null,waste_revision:null,draft_id:wasteDraft},amount.value,observation.value);});c.append(form);
    const history=el('section','pdi-perf-waste-history');history.append(el('h3','','Registros e conferências do período'));
    if(!wasteData.rows.length)history.append(el('p','pdi-perf-empty','Nenhum registro encontrado no período. O formulário acima permanece disponível para registrar o desperdício.'));
    for(const row of wasteData.rows){
      const item=el('article','pdi-perf-record');item.append(el('h3','',`${day(row.work_date)} · ${row.pcp_name_snapshot}`),el('p','',`Analisado: ${areaValue(row.m2_analyzed)} · Salvo: ${areaValue(row.m2_saved)} · Desperdício: ${areaValue(row.m2_wasted)}`));
      if(row.waste_notes)item.append(el('p','pdi-perf-muted',`Observações / lista de reposições: ${row.waste_notes}`));
      item.append(el('p','pdi-perf-muted',`${row.entry_count || 0} lançamento(s) do PCP neste dia. O desperdício é aplicado ao total diário.`));
      if(row.complete===false||row.m2_analyzed===null||row.m2_analyzed===undefined)item.append(el('p','pdi-perf-muted','Base diária pendente: complete os atendimentos ou confira os valores. O aproveitamento fica disponível quando análise, área salva e desperdício forem compatíveis.'));
      const isCorrection=Boolean(row.waste_id),rowDraft=isCorrection?null:crypto.randomUUID();
      window.CDEManagement.editor({host:item,label:'Ajustes do desperdício',alive:()=>current(formEpoch)&&item.isConnected,isBusy:()=>busy,render:()=>{
        const edit=el('form','pdi-perf-form'),wasted=field(edit,'M² desperdiçados','text',`waste-${row.id}`,row.m2_wasted===null||row.m2_wasted===undefined?'':String(row.m2_wasted).replace('.',','));wasted.inputMode='decimal';wasted.required=true;wasted.maxLength=13;
        const why=field(edit,isCorrection?'Justificativa da correção (10 a 300 caracteres)':'Observação / lista de reposições (até 300 caracteres)','textarea',`waste-reason-${row.id}`);why.maxLength=300;if(isCorrection){why.required=true;why.minLength=10;}
        const submit=el('button','',isCorrection?'Corrigir desperdício':'Registrar desperdício');submit.type='submit';edit.append(submit);
        edit.addEventListener('submit',event=>{event.preventDefault();if(!current(formEpoch)||!edit.isConnected)return;saveWaste({...row,draft_id:rowDraft},wasted.value,why.value);});
        if(row.waste_id)recordAdjustments?.({host:edit,id:row.waste_id,entity:'waste',inside:true,deleteLabel:'Excluir desperdício'});
        return edit;
      }});history.append(item);
    }
    history.append(pager(wastePage,wasteData.count,n=>{wastePage=n;refresh();}));c.append(history);
  }
  async function saveWaste(row,raw,rawReason){
    if(busy||!user||!dashboard?.can_record_waste)return;
    let amount;const reason=String(rawReason||'').trim(),correction=Boolean(row.waste_id);
    try{
      amount=parseM2(raw);
      if(!row.pcp_id||!(context.pcps||[]).some(person=>person.id===row.pcp_id))throw new Error('Selecione um PCP do seu acesso.');
      const date=String(row.work_date||''),timestamp=Date.parse(date+'T00:00:00Z');
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(timestamp)||new Date(timestamp).toISOString().slice(0,10)!==date||date>context.today)throw new Error('Informe uma data válida até hoje.');
      if(correction&&(!Number.isInteger(row.waste_revision)||row.waste_revision<1))throw new Error('A revisão do desperdício não está disponível. Atualize a tela antes de corrigir.');
      if(reason.length>300||(correction&&reason.length<10))throw new Error(correction?'Justifique a correção em 10 a 300 caracteres.':'A observação deve ter até 300 caracteres.');
    }catch(error){status(message(error),true);return;}
    const e=epoch;lock(true);
    try{
      const result=await db.rpc('pdi_pcp_waste_save',{p_pcp_id:row.pcp_id,p_day:row.work_date,p_m2_wasted:amount,p_id:row.waste_id||row.draft_id||wasteDraft,p_revision:correction?row.waste_revision:null,p_reason:reason||null});
      if(!current(e))return;if(result.error){if(result.error.code==='23505')throw new Error('Já existe desperdício para este PCP e dia. Atualize a tela e use Ajustes do desperdício.');throw result.error;}
      if(!correction)wasteDraft=crypto.randomUUID();
      await refresh('Desperdício salvo e registrado no log de auditoria. A análise pode ser completada depois pelo PCP.');
    }catch(error){if(current(e))status(message(error),true);}
    finally{if(current(e))lock(false);}
  }

  function pager(index, total, navigate) {
    const n = el('nav', 'pdi-perf-pager'); n.setAttribute('aria-label', 'Paginação');
    const prev = button('Anterior', () => { if (!busy) navigate(index - 1); }, true); prev.disabled = index === 0; prev.dataset.fixedDisabled = String(prev.disabled);
    const next = button('Próxima', () => { if (!busy) navigate(index + 1); }, true); next.disabled = (index + 1) * PAGE >= total; next.dataset.fixedDisabled = String(next.disabled);
    n.append(prev, el('span', '', `Página ${index + 1} de ${Math.max(1, Math.ceil(total / PAGE))}`), next); return n;
  }
  function record(row) {
    const analyzed=row.m2_analyzed, service=row.entry_kind==='service';
    const n = el('article', 'pdi-perf-record');
    n.append(el('h3', '', `${day(row.work_date)} · ${row.pcp_name_snapshot}`),el('span','pdi-perf-access-badge',service?'Atendimento':'Registro diário anterior'),el('strong', 'pdi-perf-result', `Salvo: ${fmt(row.m2_saved)} m²`),
      el('p','pdi-perf-muted',`Analisado: ${areaValue(analyzed)} · Desperdício e aproveitamento apurados no total diário.`),
      el('p', 'pdi-perf-orders', `${service?'Pedido analisado':'Pedidos'}: ${(row.order_numbers||[]).join(', ') || 'Nenhum'}`));
    if(service){n.append(el('p','pdi-perf-seller',`Vendedor: ${row.seller_name_snapshot || 'Não informado'}`),el('p','pdi-perf-error-type',`Erro: ${errorLabel(row.error_type)}`));if(row.error_description)n.append(el('p','pdi-perf-description',row.error_description));}
    n.append(el('p', 'pdi-perf-muted', `Última atualização: ${time(row.updated_at)} · revisão ${row.revision}`));
    if (context.can_correct) window.CDEManagement.editor({host:n,alive:()=>!!user&&n.isConnected,isBusy:()=>busy,render:()=>{
      if (busy || cashController?.isBusy()) return;
      root.querySelectorAll('.pdi-perf-edit-form').forEach(f => f.remove()); editId = row.id;
      const form = el('form', 'pdi-perf-form pdi-perf-edit-form');
      const m2 = field(form, service?'M² salvos neste atendimento — corrigidos':'M² salvos no dia — corrigidos', 'text', 'edit-m2', String(row.m2_saved).replace('.', ',')); m2.inputMode = 'decimal'; m2.required = true; m2.maxLength = 13;
      const analyzedInput=field(form,'M² Analisado — corrigido','text','edit-analyzed',row.m2_analyzed===null?'':String(row.m2_analyzed).replace('.',','));analyzedInput.required=true;analyzedInput.inputMode='decimal';analyzedInput.maxLength=13;
      const orders = field(form, service?'Número do pedido analisado — corrigido':'Pedidos para auditoria — corrigidos', service?'text':'textarea', service?'edit-order':'edit-orders', (row.order_numbers||[]).join(', ')); orders.maxLength = service?20:4400;
      if(service){orders.required=true;orders.inputMode='numeric';orders.pattern='[0-9]{1,20}';}
      const seller=service?sellerField(form,'edit-seller',row.seller_id,row.seller_name_snapshot):null;
      const error=service?errorFields(form,'edit',row):null;
      if(error&&!row.error_type)error.select.required=false;
      const reason = field(form, 'Justificativa da correção (10 a 300 caracteres)', 'textarea', 'edit-reason'); reason.required = true; reason.minLength = 10; reason.maxLength = 300;
      const save = el('button', '', 'Salvar correção'); save.type = 'submit';
      const cancel = button('Cancelar', () => { if (!busy) { const details=form.closest('details.record-adjustments');if(details){details.open=false;details.querySelector('summary')?.focus();}form.remove(); editId = null; } }, true); form.append(save, cancel);
      form.addEventListener('submit', event => { event.preventDefault(); updateEntry(row, m2.value, orders.value, reason.value,analyzedInput.value,seller?.value,error?.select.value,error?.description.value); });recordAdjustments?.({host:form,id:row.id,entity:'daily',inside:true});return form;
    }});
    if(!context.can_correct&&service&&context.can_classify_errors)window.CDEManagement.editor({host:n,label:'Ajustes da classificação',alive:()=>!!user&&n.isConnected,isBusy:()=>busy,render:()=>{
      const formEpoch=epoch,form=el('form','pdi-perf-form pdi-perf-classify-form'),error=errorFields(form,'classify',row);
      const reason=field(form,'Justificativa da classificação (10 a 300 caracteres)','textarea','classify-reason');reason.required=true;reason.minLength=10;reason.maxLength=300;
      const save=el('button','','Salvar classificação');save.type='submit';form.append(save);
      form.addEventListener('submit',event=>{event.preventDefault();if(current(formEpoch)&&form.isConnected)classifyEntry(row,error.select.value,error.description.value,reason.value);});
      recordAdjustments?.({host:form,id:row.id,entity:'daily',inside:true});return form;
    }});
    if(!context.can_correct&&!(service&&context.can_classify_errors))recordAdjustments?.({host:n,id:row.id,entity:'daily'});return n;
  }
  async function classifyEntry(row,type,description,rawReason){
    if(busy||!context?.can_classify_errors)return;
    let error;const reason=String(rawReason||'').trim();
    try{error=errorValues(type,description);if(reason.length<10||reason.length>300)throw new Error('Informe uma justificativa de 10 a 300 caracteres.');if(error.error_type===(row.error_type||null)&&error.error_description===(row.error_description||null))throw new Error('Não há alteração na classificação ou descrição.');}
    catch(err){status(message(err),true);return;}
    const e=epoch;lock(true);
    try{
      const result=await db.rpc('pdi_pcp_error_classify',{p_id:row.id,p_revision:row.revision,p_error_type:error.error_type,p_description:error.error_description,p_reason:reason});
      if(!current(e))return;if(result.error)throw result.error;
      await refresh('Classificação salva e registrada no log de auditoria.');
    }catch(err){if(current(e))status(message(err),true);}
    finally{if(current(e))lock(false);}
  }
  async function createEntry(rawM2, rawOrders,rawAnalyzed,sellerId,errorType,description) {
    if (busy || cashController?.isBusy()) return;
    let m2, orders,analyzed,error;
    try { error=errorValues(errorType,description);m2 = parseM2(rawM2);analyzed=parseM2(rawAnalyzed);if(areaUnits(m2)>areaUnits(analyzed))throw new Error('Salvo não pode superar analisado.');orders=parseOrder(rawOrders);if(!(context.sellers||[]).some(seller=>seller.id===sellerId))throw new Error('Selecione um Consultor de Vendas cadastrado.'); } catch (error) { status(message(error), true); return; }
    const e = epoch; lock(true);
    try {
      // Revalida o dia no servidor: não reutiliza a data de uma aba aberta ontem.
      const check = await db.rpc('pdi_desempenho_context'); if (!current(e)) return;
      if (check.error) throw check.error;
      if (check.data.today !== context.today) { await refresh('O dia mudou. Confira os dados e envie o lançamento novamente.'); return; }
      const payload={id:entryDraft,pcp_id:user.id,work_date:context.today,m2_saved:m2,m2_analyzed:analyzed,order_numbers:orders,seller_id:sellerId,entry_kind:'service',...error};
      const result = await db.from('pdi_pcp_daily').insert(payload);
      if (!current(e)) return;
      if (result.error) {
        if(result.error.code!=='23505')throw result.error;
        const existing=await db.from('pdi_pcp_daily').select('id,pcp_id,work_date,m2_saved,m2_analyzed,order_numbers,seller_id,entry_kind,error_type,error_description').eq('id',entryDraft).maybeSingle();
        if(!current(e))return;
        const saved=existing.data;
        if(existing.error)throw existing.error;
        if(!saved||saved.pcp_id!==payload.pcp_id)throw result.error;
        if(saved.work_date!==payload.work_date||saved.seller_id!==payload.seller_id||saved.entry_kind!=='service'||areaUnits(saved.m2_saved)!==areaUnits(m2)||areaUnits(saved.m2_analyzed)!==areaUnits(analyzed)||JSON.stringify(saved.order_numbers)!==JSON.stringify(orders)||(saved.error_type||null)!==error.error_type||(saved.error_description||null)!==error.error_description){
          entryDraft=crypto.randomUUID();
          await refresh('O envio anterior já havia sido salvo. Confira os lançamentos; estes novos dados não foram registrados. O formulário está disponível para o próximo atendimento.');
          return;
        }
      }
      entryDraft=crypto.randomUUID();
      await refresh('Atendimento registrado com sucesso. Você já pode informar o próximo pedido.');
    } catch (error) { if (current(e)) status(message(error), true); }
    finally { if (current(e)) lock(false); }
  }
  async function updateEntry(row, rawM2, rawOrders, rawReason,rawAnalyzed,sellerId,errorType,description) {
    if (busy || editId !== row.id) return;
    let m2, orders,analyzed,error={}; const reason = rawReason.trim();
    try {
      if(row.entry_kind==='service')error=errorValues(errorType,description);
      m2 = parseM2(rawM2);analyzed=parseM2(rawAnalyzed);if(areaUnits(m2)>areaUnits(analyzed))throw new Error('Salvo não pode superar analisado.');orders=row.entry_kind==='service'?parseOrder(rawOrders):parseOrders(rawOrders,Number(m2)||Number(analyzed));
      if(row.entry_kind==='service'&&sellerId!==row.seller_id&&!(context.sellers||[]).some(seller=>seller.id===sellerId))throw new Error('Selecione um Consultor de Vendas cadastrado.');
      if (reason.length < 10 || reason.length > 300) throw new Error('Informe uma justificativa de 10 a 300 caracteres.');
      if (row.m2_analyzed!==null&&Number(analyzed)===Number(row.m2_analyzed)&&Number(m2) === Number(row.m2_saved) && JSON.stringify(orders) === JSON.stringify(row.order_numbers)&&(row.entry_kind!=='service'||(sellerId===row.seller_id&&error.error_type===(row.error_type||null)&&error.error_description===(row.error_description||null)))) throw new Error('Não há alteração nos m², pedido, vendedor, erro ou descrição.');
    } catch (error) { status(message(error), true); return; }
    const e = epoch; lock(true);
    try {
      const result = await db.from('pdi_pcp_daily').update({ m2_saved: m2,m2_analyzed:analyzed, order_numbers: orders,...(row.entry_kind==='service'?{seller_id:sellerId,...error}:{}),edit_reason: reason }).eq('id', row.id).eq('revision', row.revision).select('id,revision');
      if (!current(e)) return; if (result.error) throw result.error;
      if (!result.data?.length) { status('O registro mudou ou sua permissão foi alterada. Atualize os dados e revise a correção antes de tentar novamente.', true); return; }
      await refresh('Correção salva e registrada no log de auditoria.');
      if (current(e)) { const h = $('[data-sector-pane="history"]', root); if (h) h.open = true; }
    } catch (error) { if (current(e)) status(message(error), true); }
    finally { if (current(e)) lock(false); }
  }
  async function loadLogs(body,details){if(!context?.can_view_logs||busy)return;details.dataset.loaded='true';const e=epoch;window.CDEAudit.mount({db,host:body,module:'pcp_m2',subjectId:filters.pcp||null,today:context.today,alive:()=>current(e)&&body.isConnected});}
  async function setSession(client, sessionUser, sessionProfile) {
    reset(); db = client; user = sessionUser; profile = sessionProfile;
    activeModule = isCashPosition(profile?.position) ? 'cash' : 'pcp';
    page = logPage = rankPage = wastePage = 0; filters = { pcp: '', start: '', end: '' };
    subscription?.unsubscribe(); subscription = null;
    if (!db || !user || !profile) return;
    const listener = db.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') reset(); });
    subscription = listener.data?.subscription; mount();
  }
  window.CDEDesempenho = Object.freeze({ setSession, clear: reset, open, openModule,isBusy:()=>busy||Boolean(cashController?.isBusy()), ui:Object.freeze({heading,periodButtons,icon}) });
})();
