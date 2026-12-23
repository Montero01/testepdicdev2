(() => {
 'use strict';
  const NS = 'http://www.w3.org/2000/svg';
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
 window.CDEPerformanceUI=Object.freeze({el,button,icon,heading,periodButtons});
})();