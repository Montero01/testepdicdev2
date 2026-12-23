import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
import {parseHTML} from 'linkedom';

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
 for(const file of ['assets/arquivos.js','assets/gestao-desempenho.js','assets/logistica-calculos.js','assets/numeros.js','assets/logistica.js'])vm.runInContext(source(file),runtime,{filename:file});
 const flush=async()=>{for(let i=0;i<5;i++)await new Promise(resolve=>setTimeout(resolve,0));};
 const q=selector=>document.querySelector(selector);
 return{window,document,state,q,flush,async start(){window.CDELogistics.mount({db,host:q('#host')});await flush();[...q('.log-tabs').querySelectorAll('button')].find(b=>b.textContent==='Movimentações de Carga').click();await flush();},fill(order='000123'){q('#log-new-vehicle').value=vehicle;q('#log-new-person').value=person;q('#log-new-m2').value='100,125';q('#log-new-km').value='20';q('#log-new-order_number').value=order;},async submit(form=q('.log-record-form')){form.dispatchEvent(new window.Event('submit',{cancelable:true}));await flush();},async edit(){const details=q('.log-record details[data-record-editor]');assert(details,'Adjustment is available');details.open=true;details.dispatchEvent(new window.Event('toggle'));await flush();return details.querySelector('form');}};
}
const saves=t=>t.state.calls.filter(([name])=>name==='pdi_logistics_save').map(([,args])=>args);
const rows=t=>[...t.document.querySelectorAll('.log-orders .log-order-row')];
const input=(line,key)=>line.querySelector(`[name$="${key}"]`);
const fill=(line,{order='',invoice='',value=''}={})=>{input(line,'order_number').value=order;input(line,'invoice_number').value=invoice;input(line,'order_value_cents').value=value;};

let t=boot();await t.start();t.fill();assert(t.q('#log-new-orders'),'Movement form groups delivered orders');assert.equal(rows(t).length,1);assert(rows(t)[0].querySelector('[data-remove-order]').disabled,'Last order cannot be removed');
t.q('[data-add-order]').click();await t.flush();assert.equal(rows(t).length,2,'User can add another order to the same delivery');assert.equal(input(rows(t)[0],'order_type').value,'vidro');assert.equal(input(rows(t)[1],'order_type').value,'vidro');input(rows(t)[1],'order_type').value='ferragem';fill(rows(t)[0],{order:'000123',invoice:'000456',value:'1.234,56'});fill(rows(t)[1],{order:'000124',value:'0'});await t.submit();let args=saves(t)[0];assert(args);assert.deepEqual(args.p_data.orders,[{order_type:'vidro',order_number:'000123',invoice_number:'000456',order_value_cents:123456},{order_type:'ferragem',order_number:'000124',order_value_cents:0}]);assert(!('order_number'in args.p_data)&&!('invoice_number'in args.p_data)&&!('order_value_cents'in args.p_data),'New payload is canonical and has no duplicate flat order fields');assert(t.q('.log-record').textContent.includes('000123')&&t.q('.log-record').textContent.includes('000124'),'History lists both orders');assert(t.q('.log-record').textContent.replaceAll('\u00a0',' ').includes('R$ 1.234,56'),'History includes each order value');

t=boot();await t.start();t.fill();t.q('[data-add-order]').click();await t.flush();await t.submit();assert.equal(saves(t).length,0,'Added order cannot stay empty');fill(rows(t)[1],{order:'000123'});await t.submit();assert.equal(saves(t).length,0,'Duplicate numbers in the same delivery are rejected');fill(rows(t)[1],{order:'000125'});await t.submit();assert.equal(saves(t).length,1,'Distinct orders in same delivery are accepted');

// Removing or adding lines must not duplicate DOM IDs or accidentally submit the form.
t=boot();await t.start();t.fill();t.q('[data-add-order]').click();await t.flush();t.q('[data-add-order]').click();await t.flush();assert.equal(saves(t).length,0,'Add controls do not submit movement');rows(t)[1].querySelector('[data-remove-order]').click();await t.flush();t.q('[data-add-order]').click();await t.flush();const ids=[...t.document.querySelectorAll('.log-orders [id]')].map(n=>n.id);assert.equal(new Set(ids).size,ids.length,'Field IDs remain unique after remove/add');while(rows(t).length>1){rows(t).at(-1).querySelector('[data-remove-order]').click();await t.flush();}assert.equal(rows(t).length,1);assert(rows(t)[0].querySelector('[data-remove-order]').disabled,'Minimum one line is retained');

t=boot();await t.start();for(let i=1;i<200;i++)t.q('[data-add-order]').click();await t.flush();assert.equal(rows(t).length,200,'Supports the allowed 200-order list');assert(t.q('[data-add-order]').disabled,'Add button signals maximum size');t.q('[data-add-order]').click();await t.flush();assert.equal(rows(t).length,200,'Cannot exceed 200 rows through add control');

// Switching to internal ignores every order even if a previous external draft had several.
t=boot();await t.start();t.fill();t.q('[data-add-order]').click();await t.flush();fill(rows(t)[1],{order:'000124',invoice:'000999',value:'20,00'});const type=t.q('#log-new-movement_type');type.value='internal';type.dispatchEvent(new t.window.Event('change'));assert(t.q('#log-new-orders').hidden,'Order group is hidden for internal movement');assert(rows(t).every(line=>[...line.querySelectorAll('input')].every(n=>n.disabled)),'Internal order inputs are disabled');await t.submit();args=saves(t)[0];assert(args&&!('orders'in args.p_data),'Internal payload omits order list');

// Existing arrays are restored exactly; each row can be corrected or removed with the standard reason and revision.
const multi=sample({data:{movement_type:'external',orders:[{order_number:'000001',invoice_number:'000101',order_value_cents:10001},{order_number:'000002',order_value_cents:20002}],m2:'100',km:'20',fee:false,collected_cents:0,spent_cents:0,notes:''}});t=boot([multi]);await t.start();let form=await t.edit();let line=[...form.querySelectorAll('.log-order-row')];assert.equal(line.length,2);assert.equal(input(line[0],'order_number').value,'000001');assert.equal(input(line[0],'invoice_number').value,'000101');assert.equal(input(line[1],'order_value_cents').value,'200,02');fill(line[1],{order:'000003',invoice:'000103',value:'300,03'});form.querySelector('[name$="reason"]').value='Correção da relação de pedidos entregues';await t.submit(form);args=saves(t)[0];assert.equal(args.p_revision,1);assert.equal(args.p_data.orders.length,2);assert.equal(args.p_data.orders[1].order_number,'000003');assert.equal(args.p_data.orders[1].order_value_cents,30003);
t=boot([multi]);await t.start();form=await t.edit();line=[...form.querySelectorAll('.log-order-row')];line[1].querySelector('[data-remove-order]').click();await t.flush();form.querySelector('[name$="reason"]').value='Retirada de pedido incluído por engano';await t.submit(form);assert.equal(saves(t)[0].p_data.orders.length,1,'Authorized correction can remove an extra line');

// Legacy flat identified orders migrate only when adjusted, without requiring a bulk data rewrite.
const flat=sample();Object.assign(flat.data,{order_number:'000111',invoice_number:'000222',order_value_cents:33344});t=boot([flat]);await t.start();form=await t.edit();line=[...form.querySelectorAll('.log-order-row')];assert.equal(line.length,1);assert.equal(input(line[0],'order_number').value,'000111');assert.equal(input(line[0],'order_value_cents').value,'333,44');form.querySelector('[name$="reason"]').value='Ajuste preserva o pedido antigo';form.querySelector('[name$="m2"]').value='101';await t.submit(form);assert.deepEqual(saves(t)[0].p_data.orders,[{order_number:'000111',invoice_number:'000222',order_value_cents:33344}]);

// A legacy unnumbered delivery keeps one optional placeholder, but adding another line requires real order identities.
const unnumbered=sample();Object.assign(unnumbered.data,{invoice_number:'000222',order_value_cents:44455});t=boot([unnumbered]);await t.start();form=await t.edit();line=[...form.querySelectorAll('.log-order-row')];assert.equal(line.length,1);assert(!input(line[0],'order_number').required,'Historical unknown number remains optional');form.querySelector('[name$="reason"]').value='Conferência da medida de entrega anterior';form.querySelector('[name$="m2"]').value='101';await t.submit(form);args=saves(t)[0];assert(!('orders'in args.p_data),'No fictitious order is invented for old delivery');assert.equal(args.p_data.invoice_number,'000222');assert.equal(args.p_data.order_value_cents,44455,'Old known financial data is retained');
t=boot([unnumbered]);await t.start();form=await t.edit();form.querySelector('[data-add-order]').click();await t.flush();line=[...form.querySelectorAll('.log-order-row')];fill(line[1],{order:'000333'});form.querySelector('[name$="reason"]').value='Adicionando um pedido à entrega anterior';await t.submit(form);assert.equal(saves(t).length,0,'Multiple lines require numbers even for the old placeholder');line[0].querySelector('[data-remove-order]').click();await t.flush();await t.submit(form);args=saves(t)[0];assert(args);assert.deepEqual(args.p_data.orders,[{order_type:'vidro',order_number:'000333'}],'Removing the placeholder allows the remaining identified order');

const csv=t.window.CDEFiles.csv([{module:'logistics',process:'movement',data:{data:{movement_type:'external',orders:[{order_number:'000001',invoice_number:'000101',order_value_cents:12345},{order_number:'000002'}]}}}]);assert(csv.includes('campo_orders')&&csv.includes('000001')&&csv.includes('000002'),'CSV preserves full order relation');
console.log('Logística múltiplos pedidos UI PASS: lista, valores individuais, histórico, limites, duplicações, ajustes, legado, internos e CSV.');
