import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
import {parseHTML} from 'linkedom';

const base=new URL('../',import.meta.url),source=file=>fs.readFileSync(new URL(file,base),'utf8');
const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const today='2026-12-02',pcp=uid(2),sellerA=uid(20),sellerB=uid(21);
export function boot({management=false,records=[],waste=[],context={},dashboard=null}={}){
 const {window}=parseHTML('<html><head></head><body><div id="management-view"><div class="tabs"></div></div><div id="employee-view"><div class="header"></div><p>Meu PDI</p></div></body></html>'),{document}=window;
 Object.defineProperty(window.HTMLSelectElement.prototype,'value',{configurable:true,get(){return this._value??this.querySelector('option')?.value??'';},set(v){this._value=String(v);}});
 window.HTMLElement.prototype.focus=function(){};
 const person={id:management?uid(3):pcp,full_name:management?'Supervisão':'PCP de teste',role:management?'supervisor':'employee',position:management?'Supervisor de Produção':'PCP',sector:'PRODUÇÃO'};
 const state={records:structuredClone(records),waste:structuredClone(waste),calls:[],failInsert:null,beforeInsert:null,ctx:{today,is_pcp:!management,can_manage:management,can_correct:management,can_collect:!management,can_view_logs:false,pcps:[{id:pcp,name:'PCP de teste',sector:'PRODUÇÃO'}],sellers:[{id:sellerA,name:'Ana Consultora'},{id:sellerB,name:'Bruno Consultor'}],own_today:{entry_count:0,service_count:0,total_saved:'0',total_analyzed:'0'},...context}};
 const ctx=()=>{const own=state.records.filter(r=>r.pcp_id===person.id&&r.work_date===state.ctx.today);return{...state.ctx,own_today:{entry_count:own.length,service_count:own.filter(r=>r.entry_kind==='service').length,total_saved:String(own.reduce((s,r)=>s+Number(r.m2_saved),0)),total_analyzed:String(own.reduce((s,r)=>s+Number(r.m2_analyzed),0))}};};
 const db={auth:{onAuthStateChange(){return{data:{subscription:{unsubscribe(){}}}};}},from(table){const q={fs:[],action:'read',payload:null,a:0,b:999,one:false,select(){return this;},order(){return this;},eq(k,v){this.fs.push(r=>r[k]===v);return this;},gte(k,v){this.fs.push(r=>r[k]>=v);return this;},lte(k,v){this.fs.push(r=>r[k]<=v);return this;},lt(k,v){this.fs.push(r=>r[k]<v);return this;},in(k,v){this.fs.push(r=>v.includes(r[k]));return this;},range(a,b){this.a=a;this.b=b;return this;},maybeSingle(){this.one=true;return this;},single(){this.one=true;return this;},insert(payload){this.action='insert';this.payload=payload;return this;},update(payload){this.action='update';this.payload=payload;return this;},then(resolve,reject){state.calls.push({table,action:this.action,payload:structuredClone(this.payload)});let rows=table==='pdi_pcp_daily'?state.records:table==='pdi_pcp_waste'?state.waste:[];
 if(this.action==='insert'){
  if(state.beforeInsert)state.beforeInsert(this.payload);
  if(state.failInsert)return Promise.resolve({data:null,error:state.failInsert}).then(resolve,reject);
  const row={pcp_name_snapshot:'PCP de teste',seller_name_snapshot:state.ctx.sellers.find(s=>s.id===this.payload.seller_id)?.name,updated_at:'2026-12-02T12:00:00Z',created_at:'2026-12-02T12:00:00Z',revision:1,...this.payload};state.records.push(row);rows=[row];
 }else if(this.action==='update'){
  rows=rows.filter(r=>this.fs.every(f=>f(r)));rows.forEach(r=>Object.assign(r,this.payload,{revision:r.revision+1}));
 }
 if(this.action!=='insert')rows=rows.filter(r=>this.fs.every(f=>f(r)));
 if(this.one&&rows.length>1)return Promise.resolve({data:null,error:{message:'Multiple rows requested as single'}}).then(resolve,reject);
 return Promise.resolve({data:structuredClone(this.one?rows[0]??null:rows.slice(this.a,this.b+1)),count:rows.length,error:null}).then(resolve,reject);
 }};return q;},async rpc(name,args){state.calls.push({rpc:name,args});if(name==='pdi_desempenho_context')return{data:ctx()};if(name==='pdi_pcp_error_classify'){const r=state.records.find(r=>r.id===args.p_id&&r.revision===args.p_revision);if(!r)return{error:{code:'PT409',message:'O atendimento mudou'}};Object.assign(r,{error_type:args.p_error_type,error_description:args.p_description,revision:r.revision+1});return{data:{id:r.id,revision:r.revision}};}if(name==='pdi_performance_permissions')return{data:{can_delete:false}};if(name==='pdi_pcp_waste_entries')return{data:{count:0,rows:[]}};if(name==='pdi_pcp_dashboard')return{data:dashboard||{total_analyzed:'200',total_m2:'30',total_wasted:'50',entry_count:2,pending_count:0,can_record_waste:false,ranking:[],daily:[]}};throw new Error(`RPC inesperada: ${name}`);}};
 window.CDEModelData={modules:[{page_key:'pcp'}]};window.CDECharts={organize(){},pcp(){},pcpSellers(){}};window.switchTab=()=>{};
 const runtime=vm.createContext({window,document,Intl,Date,Error,console,BigInt,crypto:{randomUUID},URL,Blob,Uint8Array,setTimeout,clearTimeout});
 for(const file of ['assets/arquivos.js','assets/gestao-desempenho.js','assets/performance-ui.js','assets/desempenho.js'])vm.runInContext(source(file),runtime,{filename:file});
 const flush=async()=>{for(let i=0;i<5;i++)await new Promise(r=>setTimeout(r,0));};
 const q=s=>document.querySelector(s);
 const root=document.createElement("section");root.className="pdi-perf";document.body.append(root);const controller=window.CDEPcp.create({db,user:{id:person.id},profile:person,root,isCurrent:()=>true});return{window,document,q,state,flush,async start(){await controller.refresh();await flush();},async reopen(){await controller.refresh();await flush();},async submit(){q('.pdi-perf-pcp-form').dispatchEvent(new window.Event('submit',{cancelable:true}));await flush();},fill({order='000123',saved='2,500',analyzed='10,000',seller=sellerA,error='none',description=''}={}){q('#pdi-perf-create-error').value=error;q('#pdi-perf-create-description').value=description;q('#pdi-perf-create-order').value=order;q('#pdi-perf-create-m2').value=saved;q('#pdi-perf-create-analyzed').value=analyzed;q('#pdi-perf-create-seller').value=seller;}};
}
const inserts=t=>t.state.calls.filter(c=>c.table==='pdi_pcp_daily'&&c.action==='insert');
const sample=(id,extra={})=>({id:uid(id),pcp_id:pcp,work_date:today,m2_saved:'2.500',m2_analyzed:'10.000',order_numbers:['000123'],entry_kind:'service',seller_id:sellerA,seller_name_snapshot:'Ana Consultora',pcp_name_snapshot:'PCP de teste',revision:1,updated_at:'2026-12-02T12:00:00Z',...extra});

// A successful attendance leaves collection available and the next submission creates another identity.
let t=boot();await t.start();assert(t.q('.pdi-perf-pcp-form'),'PCP has attendance form');assert(t.q('#pdi-perf-create-seller').required,'Seller is mandatory');
assert.deepEqual([...t.q('#pdi-perf-create-seller').querySelectorAll('option')].filter(o=>o.value).map(o=>o.textContent),['Ana Consultora','Bruno Consultor']);
t.fill();await t.submit();let first=inserts(t)[0].payload;assert.equal(first.entry_kind,'service');assert.equal(first.seller_id,sellerA);assert.deepEqual(first.order_numbers,['000123']);assert.equal(first.m2_saved,'2.500');assert.equal(first.m2_analyzed,'10.000');assert(first.id,'Draft identity is sent');assert(t.q('.pdi-perf-pcp-form'),'Form remains after first attendance');assert.equal(t.q('#pdi-perf-create-order').value,'','Order clears after success');
t.fill({order:'000124',saved:'3,500',analyzed:'20,000',seller:sellerB});await t.submit();assert.equal(inserts(t).length,2,'Second attendance accepted on same day');assert.notEqual(inserts(t)[1].payload.id,first.id,'Each attendance uses a fresh ID');assert.equal(t.state.records.length,2);assert(t.document.body.textContent.includes('Ana Consultora'));assert(t.document.body.textContent.includes('Bruno Consultor'));const totals=[...t.q('.pdi-perf-today-summary').querySelectorAll('dd')].map(n=>n.textContent);assert.deepEqual(totals,['2','30','6'],'Today summary adds all attendances without replacing earlier ones');

// Singular numeric order, exact seller membership, and m² validation happen before writing.
for(const bad of[{order:''},{order:'123,456'},{order:'ABC123'},{order:'1'.repeat(21)},{seller:''},{seller:uid(99)},{saved:'11',analyzed:'10'}]){t=boot();await t.start();t.fill(bad);await t.submit();assert.equal(inserts(t).length,0,`Bad input was rejected: ${JSON.stringify(bad)}`);assert(t.q('.pdi-perf-status').textContent,'Explains rejected submission');}

// Daily waste is independent of the one attendance's m², so no per-service false rejection.
t=boot({records:[sample(101,{m2_analyzed:'100',m2_saved:'10'})],waste:[{id:uid(201),pcp_id:pcp,work_date:today,entry_id:null,m2_wasted:'50'}]});await t.start();t.fill({order:'000125',saved:'1',analyzed:'2'});await t.submit();assert.equal(inserts(t).length,1,'Independent daily waste does not block a small attendance when day has enough analysis');assert.equal(t.state.records.length,2);
t=boot({waste:[{id:uid(202),pcp_id:pcp,work_date:today,entry_id:null,m2_wasted:'50'}]});await t.start();t.fill({order:'000125',saved:'1',analyzed:'2'});await t.submit();assert.equal(inserts(t).length,1,'First partial attendance is allowed even before analysis covers the pre-entered daily waste');

// Retry keeps the same ID and entered fields until save succeeds.
t=boot();await t.start();t.fill();t.state.failInsert={code:'08006',message:'Falha de conexão'};await t.submit();assert.equal(inserts(t).length,1);assert.equal(t.q('#pdi-perf-create-order').value,'000123');const retryID=inserts(t)[0].payload.id;t.state.failInsert=null;await t.submit();assert.equal(inserts(t)[1].payload.id,retryID,'Connection retry uses the same draft identity');assert.equal(t.state.records.length,1);

// A lost response after the database committed is recognized on the same draft ID, without duplication.
t=boot();await t.start();t.fill();t.state.beforeInsert=payload=>{t.state.records.push(sample(501,{...payload}));t.state.beforeInsert=null;};t.state.failInsert={code:'08006',message:'Resposta perdida'};await t.submit();assert.equal(t.state.records.length,1);const committedID=inserts(t)[0].payload.id;t.state.failInsert={code:'23505',message:'duplicate key'};await t.submit();assert.equal(t.state.records.length,1,'Committed retry never creates a second attendance');assert.equal(inserts(t)[1].payload.id,committedID);assert.equal(t.q('#pdi-perf-create-order').value,'','Recognized save clears the form');

// A conflicting retry cannot trap the user on the same committed draft forever.
t=boot();await t.start();t.fill();t.state.beforeInsert=payload=>{t.state.records.push(sample(502,{...payload}));t.state.beforeInsert=null;};t.state.failInsert={code:'08006',message:'Resposta perdida'};await t.submit();const oldDraft=inserts(t)[0].payload.id;t.fill({order:'000124',saved:'4',analyzed:'20'});t.state.failInsert={code:'23505',message:'duplicate key'};await t.submit();assert.equal(t.state.records.length,1,'A conflict does not silently submit changed values');t.state.failInsert=null;await t.reopen();t.fill({order:'000124',saved:'4',analyzed:'20'});await t.submit();assert.notEqual(inserts(t).at(-1).payload.id,oldDraft,'After consulting the saved attendance the next entry is not trapped on its ID');assert.equal(t.state.records.length,2);

// Two submit events during one request do not produce two writes.
t=boot();await t.start();t.fill();const submitting=t.q('.pdi-perf-pcp-form');submitting.dispatchEvent(new t.window.Event('submit',{cancelable:true}));submitting.dispatchEvent(new t.window.Event('submit',{cancelable:true}));await t.flush();assert.equal(inserts(t).length,1,'Busy guard prevents double submission');

// An old browser tab does not silently attribute the attendance to yesterday.
t=boot();await t.start();t.fill();t.state.ctx.today='2026-12-03';await t.submit();assert.equal(inserts(t).length,0,'Server date is revalidated before writing');assert(t.q('.pdi-perf-status').textContent.includes('dia'),'Explains the changed work date');

// Legacy aggregates stay readable and editable without retroactively assigning a seller.
t=boot({management:true,records:[sample(301,{entry_kind:'legacy_daily',seller_id:null,seller_name_snapshot:null,order_numbers:['123','456']})]});await t.start();assert(t.document.body.textContent.includes('123, 456'));const editor=t.q('.pdi-perf-record details[data-record-editor]');assert(editor,'Authorized supervisor can open old record adjustment');editor.open=true;editor.dispatchEvent(new t.window.Event('toggle'));await t.flush();assert(t.q('#pdi-perf-edit-orders'),'Legacy list retained');assert(!t.q('#pdi-perf-edit-seller'),'No seller required for legacy correction');t.q('#pdi-perf-edit-m2').value='3';t.q('#pdi-perf-edit-reason').value='Conferência do lançamento antigo';t.q('.pdi-perf-edit-form').dispatchEvent(new t.window.Event('submit',{cancelable:true}));await t.flush();const legacy=t.state.calls.find(c=>c.table==='pdi_pcp_daily'&&c.action==='update');assert(legacy,'Legacy correction sent');assert(!('seller_id'in legacy.payload),'Legacy correction does not invent seller');assert.deepEqual(legacy.payload.order_numbers,['123','456']);

// Service adjustments preserve attribution and require the same singular order.
t=boot({management:true,records:[sample(401)]});await t.start();const serviceEdit=t.q('.pdi-perf-record details[data-record-editor]');serviceEdit.open=true;serviceEdit.dispatchEvent(new t.window.Event('toggle'));await t.flush();assert.equal(t.q('#pdi-perf-edit-seller').value,sellerA);t.q('#pdi-perf-edit-seller').value=sellerB;t.q('#pdi-perf-edit-order').value='000126';t.q('#pdi-perf-edit-reason').value='Ajuste do vendedor e pedido';t.q('.pdi-perf-edit-form').dispatchEvent(new t.window.Event('submit',{cancelable:true}));await t.flush();const adjusted=t.state.calls.find(c=>c.table==='pdi_pcp_daily'&&c.action==='update');assert.equal(adjusted.payload.seller_id,sellerB);assert.deepEqual(adjusted.payload.order_numbers,['000126']);

const csv=t.window.CDEFiles.csv([{module:'pcp_m2',process:'atendimento',data:{order_numbers:['000126'],seller_id:sellerB,seller_name_snapshot:'Bruno Consultor',entry_kind:'service',m2_saved:'2.500'}}]);assert(csv.includes('seller_name_snapshot'));assert(csv.includes('Bruno Consultor'));assert(csv.includes('000126'));
console.log('PCP atendimentos UI PASS: vários registros/dia, vendedor e pedido obrigatórios, m², desperdício diário independente, reenvio, legado, correção e CSV.');
