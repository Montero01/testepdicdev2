import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from '/workspace/work/academy-icons-qa/node_modules/linkedom/esm/index.js';
import {boot} from './pcp-atendimentos.mjs';
const seller='00000000-0000-4000-8000-000000000020';
const writes=t=>t.state.calls.filter(c=>c.table==='pdi_pcp_daily'&&c.action!=='read');
let t=boot();await t.start();
const options=[...t.q('#pdi-perf-create-error').querySelectorAll('option')].map(o=>o.textContent);
assert.deepEqual(options,['Selecione o resultado da análise','Sem erro identificado','Metragem/Medida','Cor','Espessura','Outros']);
assert(t.q('#pdi-perf-create-error').required);assert(!t.q('#pdi-perf-create-description').required);
assert.equal(t.q('#pdi-perf-create-description').maxLength,1000);
t.fill({error:'measurement',description:'  Medida da peça corrigida  '});await t.submit();
assert.equal(writes(t)[0].payload.error_type,'measurement');assert.equal(writes(t)[0].payload.error_description,'Medida da peça corrigida');
assert(t.document.body.textContent.includes('Erro: Metragem/Medida'));assert(t.q('.pdi-perf-description').textContent==='Medida da peça corrigida');
for(const error of ['none','color','thickness','other']){t=boot();await t.start();t.fill({error});await t.submit();assert.equal(writes(t)[0].payload.error_type,error);assert.equal(writes(t)[0].payload.error_description,null);}
for(const input of [{error:''},{error:'invalid'},{error:'other',description:'x'.repeat(1001)}]){t=boot();await t.start();t.fill(input);await t.submit();assert.equal(writes(t).length,0);assert(t.q('.pdi-perf-status').textContent);}
// Uma duplicata de outro PCP não fica oculta atrás do tratamento de reenvio por ID.
t=boot();await t.start();t.fill({error:'color'});t.state.failInsert={code:'23505',message:'pdi_pcp_same_day_service_unique'};await t.submit();assert(t.q('.pdi-perf-status').textContent.includes('primeiro registro mantém o mérito'));assert.equal(t.q('#pdi-perf-create-error').value,'color');
// Uma resposta perdida não pode confirmar outra descrição/classificação silenciosamente.
t=boot();await t.start();t.fill({error:'measurement',description:'Primeira descrição'});t.state.beforeInsert=payload=>{t.state.records.push({revision:1,created_at:'2026-12-02T12:00:00Z',updated_at:'2026-12-02T12:00:00Z',pcp_name_snapshot:'PCP de teste',seller_name_snapshot:'Ana Consultora',...payload});t.state.beforeInsert=null;};t.state.failInsert={code:'08006',message:'Resposta perdida'};await t.submit();t.fill({error:'color',description:'Descrição diferente'});t.state.failInsert={code:'23505',message:'pkey'};await t.submit();assert.equal(t.state.records.length,1);assert.equal(t.state.records[0].error_type,'measurement');assert(t.q('.pdi-perf-status').textContent.includes('novos dados não foram registrados'));
const record={id:'00000000-0000-4000-8000-000000000501',pcp_id:'00000000-0000-4000-8000-000000000002',work_date:'2026-12-02',seller_id:seller,seller_name_snapshot:'Ana Consultora',pcp_name_snapshot:'PCP de teste',entry_kind:'service',m2_analyzed:'10',m2_saved:'2',order_numbers:['123'],revision:1,updated_at:'2026-12-02T12:00:00Z',error_type:'measurement',error_description:'Original'};
t=boot({management:true,records:[record]});await t.start();let editor=t.q('.pdi-perf-record details[data-record-editor]');editor.open=true;editor.dispatchEvent(new t.window.Event('toggle'));await t.flush();
t.q('#pdi-perf-edit-description').value='Somente a descrição foi ajustada';t.q('#pdi-perf-edit-reason').value='Complemento para a auditoria';t.q('.pdi-perf-edit-form').dispatchEvent(new t.window.Event('submit',{cancelable:true}));await t.flush();assert.equal(writes(t)[0].payload.error_description,'Somente a descrição foi ajustada');assert.equal(writes(t)[0].payload.error_type,'measurement');
// Conteúdo em texto, sem execução de HTML vindo de descrição de usuário.
t=boot({records:[{...record,error_description:'<img src=x onerror=alert(1)>'}]});await t.start();assert(!t.q('.pdi-perf-description img'));assert(t.q('.pdi-perf-description').textContent.includes('<img'));
const row={seller_id:seller,name:'Ana Consultora',reviews:6,orders:4,active_days:2,error_count:4,error_saved_m2:'11',analyzed:'65',saved:'17',classified_count:5,unclassified_count:1,avg_reviews:'3',avg_errors:'2',avg_analyzed:'32.5',avg_saved:'8.5',avg_error_saved_m2:'5.5',main_error_types:['color','measurement']};
const metrics={ranking:[row],daily:[{date:'2026-12-02',reviews:6,error_count:4,analyzed:'65',saved:'17',error_saved_m2:'11'}],seller_daily:[{...row,date:'2026-12-02'}],errors_by_type:[{error_type:'color',count:2,saved_m2:'5'},{error_type:'measurement',count:2,saved_m2:'6'}],summary:{reviews:6,error_count:4,error_saved_m2:'11',active_days:2,unclassified_count:1,legacy_count:3}};
t=boot({management:true,dashboard:{ranking:[],daily:[],total_analyzed:'65',total_m2:'17',entry_count:6,pending_count:1,seller_metrics:metrics}});await t.start();const pane=t.q('.pcp-sellers');assert(pane);assert.equal(pane.tagName,'DETAILS');assert(!pane.hasAttribute('open'),'Relatório comercial começa recolhido');assert.equal(pane.dataset.sectorPane,'overview');assert(pane.previousElementSibling.textContent.includes('Produção · indicadores do período'),'Desempenho dos PCPs vem primeiro');assert(pane.previousElementSibling.textContent.includes('Métricas por dia'),'Todo detalhamento dos PCPs precede o comercial');assert.equal(pane.querySelectorAll('.pcp-ranking-grid details').length,5);assert(pane.textContent.includes('Cor / Metragem/Medida (empate)'));assert(pane.textContent.includes('dias distintos'));assert.equal(pane.querySelectorAll('table').length,3);assert(pane.querySelectorAll('.pcp-seller-table-scroll[tabindex="0"]').length===3);
const csv=t.window.CDEFiles.csv([{module:'pcp_m2',process:'pcp',data:record}]);assert(csv.includes('error_type'));assert(csv.includes('error_description'));assert(csv.includes('Original'));
// Exercita o motor real de gráficos compartilhado, seus seletores e estados vazios.
const {window}=parseHTML('<html><body><main></main></body></html>');Object.defineProperty(window.HTMLSelectElement.prototype,'value',{configurable:true,get(){return this._value??this.querySelector('option')?.value??'';},set(v){this._value=String(v);}});
vm.runInContext(fs.readFileSync(new URL('../assets/graficos.js',import.meta.url),'utf8'),vm.createContext({window,document:window.document,Intl,Date,BigInt,Map,Number,Math}));
const host=window.document.querySelector('main');window.CDECharts.pcpSellers(host,metrics,'Período de teste');assert.equal(host.querySelectorAll('.sector-chart-card').length,4);
for(const select of host.querySelectorAll('select'))for(const option of select.querySelectorAll('option')){select.value=option.value;select.dispatchEvent(new window.Event('change'));assert(select.closest('.sector-chart-card').querySelector('svg'),'Cada indicador produz gráfico');}
assert(host.querySelector('svg[role="img"]'));assert(host.querySelector('.chart-table-scroll table'));host.replaceChildren();window.CDECharts.pcpSellers(host,{ranking:[],daily:[],errors_by_type:[]},'Vazio');assert.equal(host.querySelectorAll('.empty-state').length,4);assert(!host.innerHTML.includes('NaN'));
console.log('PCP erros/vendedores PASS: campos, validação, descrição, auditoria de correção, reenvio, duplicidade, rankings, médias, CSV e 4 gráficos compartilhados.');
