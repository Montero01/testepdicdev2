import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
import {parseHTML} from '/workspace/work/academy-icons-qa/node_modules/linkedom/esm/index.js';

const base=new URL('../',import.meta.url),source=file=>fs.readFileSync(new URL(file,base),'utf8');
const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const today='2026-12-02',vehicle=uid(800),person=uid(700);
const sample=(extra={})=>({id:uid(100),kind:'movement',origin_module:'logistics',work_date:today,vehicle_id:vehicle,person_id:person,vehicle_name_snapshot:'Van QA',plate_snapshot:'ABC1234',person_name_snapshot:'Motorista QA',revision:1,active:true,created_by:uid(9),updated_by:uid(9),data:{movement_type:'external',m2:'100',km:'20',fee:false,collected_cents:0,spent_cents:0,notes:'Entrega de mercadoria'},...extra});

function boot(records=[]){
 const {window}=parseHTML('<html><body><section id="host"></section></body></html>'),{document}=window;
 Object.defineProperty(window.HTMLSelectElement.prototype,'value',{configurable:true,get(){return this._value??this.querySelector('option')?.value??'';},set(value){this._value=String(value);}});
 window.HTMLElement.prototype.focus=function(){};
 const state={records:structuredClone(records),calls:[],saveError:null};
 const db={async rpc(name,args){
  state.calls.push([name,structuredClone(args)]);
  if(name==='pdi_logistics_context')return{data:{today,can_dashboard:false,can_create:true,can_correct:true,can_register:false,can_view_logs:false,people:[{id:person,full_name:'Motorista QA',kind:'driver',active:true}],vehicles:[{id:vehicle,name:'Van QA',plate:'ABC1234',active:true}]}};
  if(name==='pdi_logistics_list')return{data:{rows:structuredClone(state.records),count:state.records.length}};
  if(name==='pdi_performance_permissions')return{data:{can_delete:false}};
  if(name==='pdi_logistics_save'){
   if(state.saveError)return{error:state.saveError};
   const existing=state.records.find(r=>r.id===args.p_id),row=sample({id:args.p_id,revision:(existing?.revision||0)+1,data:structuredClone(args.p_data),work_date:args.p_day,vehicle_id:args.p_vehicle,person_id:args.p_person,active:args.p_active});
   if(existing)Object.assign(existing,row);else state.records.push(row);
   return{data:{id:args.p_id,revision:row.revision}};
  }
  throw Error(`RPC inesperada: ${name}`);
 }};
 window.CDEModelData={getPerson:()=>({full_name:'Responsável QA'})};window.CDELogisticsCalculations={monthEnd:date=>date};
 const runtime=vm.createContext({window,document,Intl,Date,Error,console,BigInt,crypto:{randomUUID},URL,Blob,Uint8Array,setTimeout,clearTimeout});
 for(const file of ['assets/arquivos.js','assets/gestao-desempenho.js','assets/logistica-calculos.js','assets/logistica.js'])vm.runInContext(source(file),runtime,{filename:file});
 const flush=async()=>{for(let i=0;i<5;i++)await new Promise(resolve=>setTimeout(resolve,0));};
 const q=selector=>document.querySelector(selector);
 return{window,document,state,q,flush,async start(){window.CDELogistics.mount({db,host:q('#host')});await flush();[...q('.log-tabs').querySelectorAll('button')].find(b=>b.textContent==='Movimentações de Carga').click();await flush();},fill(order='000123'){q('#log-new-vehicle').value=vehicle;q('#log-new-person').value=person;q('#log-new-m2').value='100,125';q('#log-new-km').value='20';q('#log-new-order_number').value=order;},async submit(form=q('.log-record-form')){form.dispatchEvent(new window.Event('submit',{cancelable:true}));await flush();},async edit(){const details=q('.log-record details[data-record-editor]');assert(details,'Adjustment is available');details.open=true;details.dispatchEvent(new window.Event('toggle'));await flush();return details.querySelector('form');}};
}
const saves=t=>t.state.calls.filter(([name])=>name==='pdi_logistics_save').map(([,args])=>args);

let t=boot();await t.start();let order=t.q('#log-new-order_number');assert(order,'External form has order input');assert(order.required,'New external movement requires order');assert(!order.disabled&&!order.closest('[hidden]'),'Order is available for external movement');assert.equal(order.maxLength,20);assert.equal(order.inputMode,'numeric');
for(const bad of ['', '123,456', 'ABC123', '1'.repeat(21)]){
 t=boot();await t.start();t.fill(bad);await t.submit();assert.equal(saves(t).length,0,`Rejects invalid order: ${JSON.stringify(bad)}`);assert(t.q('.log-message').textContent,'Validation explains why it cannot save');
}
t=boot();await t.start();t.fill('000123');await t.submit();assert.equal(saves(t).length,1);assert.equal(saves(t)[0].p_data.orders[0].order_number,'000123','Leading zeroes preserved as text');assert.equal(saves(t)[0].p_data.m2,'100.125');assert(t.document.body.textContent.includes('000123'),'Saved order appears in record history');

// Internal movements hide the field and do not accidentally retain an earlier order.
t=boot();await t.start();t.fill('000777');const type=t.q('#log-new-movement_type');type.value='internal';type.dispatchEvent(new t.window.Event('change'));order=t.q('#log-new-order_number');assert(Boolean(order.closest('[hidden]'))&&order.disabled&&!order.required,'Internal field is hidden, disabled and optional');await t.submit();assert.equal(saves(t).length,1);assert.equal(saves(t)[0].p_data.movement_type,'internal');assert(!('order_number'in saves(t)[0].p_data)&&!('orders'in saves(t)[0].p_data),'Internal payload drops even stale orders');
t=boot();await t.start();t.fill('000777');const switching=t.q('#log-new-movement_type');switching.value='internal';switching.dispatchEvent(new t.window.Event('change'));switching.value='external';switching.dispatchEvent(new t.window.Event('change'));order=t.q('#log-new-order_number');assert(order.required&&!order.disabled&&!order.closest('[hidden]'),'Returning to external restores collection');

// Historical external records remain adjustable without inventing a missing order.
t=boot([sample()]);await t.start();assert(t.q('.log-record').textContent.includes('Não informado'),'History labels missing old order');let form=await t.edit();order=form.querySelector('[name$="order_number"]');assert(order&&!order.required,'Old external order can stay unreported for unrelated correction');form.querySelector('[name$="m2"]').value='101';form.querySelector('[name$="reason"]').value='Conferência de medida histórica';await t.submit(form);assert.equal(saves(t).length,1,'Historical unrelated correction succeeds');assert(!saves(t)[0].p_data.order_number&&!saves(t)[0].p_data.orders,'Does not invent an order for old record');

// Existing identified external movements require and preserve their order on adjustment.
const identified=sample();identified.data.order_number='000456';t=boot([identified]);await t.start();form=await t.edit();order=form.querySelector('[name$="order_number"]');assert.equal(order.value,'000456');assert(order.required,'Identified external record cannot lose order');order.value='';form.querySelector('[name$="reason"]').value='Tentativa de remover referência';await t.submit(form);assert.equal(saves(t).length,0,'Cannot erase an existing external order');order.value='000457';await t.submit(form);assert.equal(saves(t)[0].p_data.orders[0].order_number,'000457','Authorized correction sends new order value');assert.equal(saves(t)[0].p_revision,1,'Correction uses expected revision');

// A stock-origin internal movement never requests commercial order metadata.
const stock=sample({origin_module:'stock',data:{movement_type:'internal',m2:'10',km:'0',fee:false,collected_cents:0,spent_cents:0,notes:'Movimentação no galpão'}});t=boot([stock]);await t.start();form=await t.edit();order=form.querySelector('[name$="order_number"]');assert(!order||Boolean(order.closest('[hidden]')),'Stock internal order remains hidden');assert(form.querySelector('[name$="movement_type"]').disabled,'Stock movement remains internal-only');

const csv=t.window.CDEFiles.csv([{module:'logistics',process:'movement',data:{data:{movement_type:'external',order_number:'000123'}}}]);assert(csv.includes('campo_order_number')&&csv.includes('000123'),'Generic export preserves order metadata');
console.log('Logística pedido externo UI PASS: obrigatório em novas entregas externas, zero à esquerda, alternância interna/externa, legado, ajustes e CSV.');
