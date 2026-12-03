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
const extras=(t,{invoice='',value=''}={})=>{t.q('#log-new-invoice_number').value=invoice;t.q('#log-new-order_value_cents').value=value;};
const text=t=>t.document.body.textContent.replaceAll('\u00a0',' ');

let t=boot();await t.start();
for(const id of ['invoice_number','order_value_cents']){
 const input=t.q('#log-new-'+id);assert(input,`External form has ${id}`);assert(!input.required,`${id} is optional`);assert(!input.closest('[hidden]')&&!input.disabled,`${id} is available for external movement`);assert.equal(input.value,'',`${id} starts blank instead of assuming zero`);
}
assert.equal(t.q('#log-new-invoice_number').maxLength,20);assert.equal(t.q('#log-new-invoice_number').inputMode,'numeric');assert.equal(t.q('#log-new-order_value_cents').inputMode,'decimal');
t.fill();await t.submit();assert.equal(saves(t).length,1,'External registration can omit both new optional fields');assert(!('invoice_number'in saves(t)[0].p_data.orders[0]));assert(!('order_value_cents'in saves(t)[0].p_data.orders[0]));

// Values are independently optional, preserving invoice zeroes and exact cents.
for(const [invoice,value,expected]of[['000000789','1.234,56',123456],['','12,30',1230],['000789','',undefined],['','0',0],['000789','0,00',0],['1'.repeat(20),'999999999,99',99999999999]]){
 t=boot();await t.start();t.fill();extras(t,{invoice,value});await t.submit();const args=saves(t)[0];assert(args,`Optional combination saves: ${invoice}/${value}`);assert.equal(args.p_data.orders[0].invoice_number,invoice||undefined);assert.equal(args.p_data.orders[0].order_value_cents,expected);assert.equal(args.p_data.collected_cents,0,'Order value does not replace delivery fee revenue');
 if(invoice)assert(text(t).includes(invoice),'Invoice appears in record history');
 if(expected===123456)assert(text(t).includes('R$ 1.234,56'),'History formats order amount separately');
 if(expected===0)assert(text(t).includes('R$ 0,00'),'Explicit zero remains a reported amount');
}

// The form rejects malformed data before invoking the RPC instead of silently truncating it.
for(const bad of [{invoice:'NF123'},{invoice:'123,456'},{invoice:'1'.repeat(21)},{value:'abc'},{value:'-1'},{value:'12,345'},{value:'1000000000,00'}]){
 t=boot();await t.start();t.fill();extras(t,bad);await t.submit();assert.equal(saves(t).length,0,`Rejects bad optional field: ${JSON.stringify(bad)}`);assert(t.q('.log-message').textContent,'Invalid value produces a visible explanation');
}

// Internal movements omit all commercial metadata, including stale typed values.
t=boot();await t.start();t.fill('000123');extras(t,{invoice:'000789',value:'99,90'});const type=t.q('#log-new-movement_type');type.value='internal';type.dispatchEvent(new t.window.Event('change'));
for(const key of ['order_number','invoice_number','order_value_cents']){const input=t.q('#log-new-'+key);assert(Boolean(input.closest('[hidden]'))&&input.disabled&&!input.required,`${key} is hidden for internal movement`);}
await t.submit();let args=saves(t)[0];assert(args);for(const key of ['orders','order_number','invoice_number','order_value_cents'])assert(!(key in args.p_data),`Internal payload omits ${key}`);

t=boot();await t.start();const toggle=t.q('#log-new-movement_type');toggle.value='internal';toggle.dispatchEvent(new t.window.Event('change'));toggle.value='external';toggle.dispatchEvent(new t.window.Event('change'));
for(const key of ['invoice_number','order_value_cents']){const input=t.q('#log-new-'+key);assert(!input.closest('[hidden]')&&!input.disabled&&!input.required,'Returning to external restores optional fields');}
assert(t.q('#log-new-order_number').required,'Required order behavior remains unchanged');

// Legacy records stay readable and optional fields may be filled, retained or removed with a justified correction.
const legacy=sample();legacy.data.order_number='000123';t=boot([legacy]);await t.start();assert(text(t).includes('Não informado'),'Older absent metadata is labelled unreported');let form=await t.edit();let invoice=form.querySelector('[name$="invoice_number"]'),value=form.querySelector('[name$="order_value_cents"]');assert.equal(invoice.value,'');assert.equal(value.value,'');assert(!invoice.required&&!value.required);invoice.value='000987';value.value='12,34';form.querySelector('[name$="reason"]').value='Inclusão da nota e valor do pedido';await t.submit(form);args=saves(t)[0];assert.equal(args.p_data.orders[0].invoice_number,'000987');assert.equal(args.p_data.orders[0].order_value_cents,1234);assert.equal(args.p_revision,1);

const identified=sample();Object.assign(identified.data,{order_number:'000123',invoice_number:'000987',order_value_cents:123456});t=boot([identified]);await t.start();form=await t.edit();invoice=form.querySelector('[name$="invoice_number"]');value=form.querySelector('[name$="order_value_cents"]');assert.equal(invoice.value,'000987');assert.equal(value.value,'1234,56');form.querySelector('[name$="m2"]').value='101';form.querySelector('[name$="reason"]').value='Correção de medida mantém nota e valor';await t.submit(form);args=saves(t)[0];assert.equal(args.p_data.orders[0].invoice_number,'000987');assert.equal(args.p_data.orders[0].order_value_cents,123456,'Unrelated adjustment preserves optional amount');
t=boot([identified]);await t.start();form=await t.edit();form.querySelector('[name$="invoice_number"]').value='';form.querySelector('[name$="order_value_cents"]').value='';form.querySelector('[name$="reason"]').value='Remoção das informações lançadas por engano';await t.submit(form);args=saves(t)[0];assert(args,'Justified removal is sent');assert(!('invoice_number'in args.p_data.orders[0]));assert(!('order_value_cents'in args.p_data.orders[0]));assert.equal(args.p_data.orders[0].order_number,'000123','Removing optional fields preserves mandatory order');

const stock=sample({origin_module:'stock',data:{movement_type:'internal',m2:'10',km:'0',fee:false,collected_cents:0,spent_cents:0,notes:'Movimentação no galpão'}});t=boot([stock]);await t.start();form=await t.edit();for(const key of ['invoice_number','order_value_cents']){const input=form.querySelector(`[name$="${key}"]`);assert(!input||Boolean(input.closest('[hidden]'))&&input.disabled,'Stock does not request external-order metadata');}

const csv=t.window.CDEFiles.csv([{module:'logistics',process:'movement',data:{data:{movement_type:'external',order_number:'000123',invoice_number:'000987',order_value_cents:123456}}}]);assert(csv.includes('campo_invoice_number')&&csv.includes('000987'));assert(csv.includes('campo_order_value_cents')&&csv.includes('campo_order_value_reais')&&csv.includes('1234,56'),'CSV carries order amount in cents and exact reais');
console.log('Logística NF/valor do pedido UI PASS: opcionais independentes, ausência vs zero, centavos, validação, histórico, ajustes, internos/Estoque e CSV.');
