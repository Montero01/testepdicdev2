import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {parseHTML} from '/workspace/work/academy-icons-qa/node_modules/linkedom/esm/index.js';
function boot(){
 const {window}=parseHTML('<html><body><main></main></body></html>'),{document}=window;
 Object.defineProperty(document,'baseURI',{value:'https://montero01.github.io/testepdicdev2/'});
 Object.defineProperty(window.HTMLSelectElement.prototype,'value',{configurable:true,get(){return this._v??this.querySelector('option')?.value??'';},set(v){this._v=String(v);}});
 const participants=[{id:'p1',name:'Ana Silva'}];
 const report={summary:{count:1,value:10000,first:'2026-12-09',last:'2026-12-09'},issues:[],statuses:['Liberado'],orders:[{id:'100',date:'2026-12-09',seller:'ANA SILVA',status:'Liberado',value:10000,area:1000,noDiscount:false}]};
 const state={revision:7,allowed:true,canManage:true,calls:[],done:[],busy:[],error:null,hold:null,workers:0,reads:0};
 const db={from(table){const q={select(){return this;},eq(){return this;},gte(){return this;},lte(){return this;},order(){return this;},range(){return this;},maybeSingle(){return this;},then(resolve,reject){state.calls.push({table});return Promise.resolve({data:table==='pdi_sales_campaigns'?{id:'campaign',revision:state.revision,start_date:'2026-11-15',end_date:'2026-12-31'}:[]}).then(resolve,reject);}};return q;},async rpc(name,args){state.calls.push({rpc:name,args});if(name==='pdi_sales_context')return{data:{allowed:state.allowed,can_manage:state.canManage,participants,today:'2026-12-10'}};if(state.hold)await state.hold;if(state.error)return{error:state.error};return{data:{created:1,updated:0,unchanged:0}};}};
 class Worker{constructor(){state.workers++;}postMessage(){queueMicrotask(()=>this.onmessage({data:{ok:true,report}}));}terminate(){}}
 const runtime=vm.createContext({window,document,Intl,Date,URL,Blob,Worker,crypto:webcrypto,Uint8Array,setTimeout,clearTimeout});
 vm.runInContext(fs.readFileSync(new URL('../assets/comercial-xls.js',import.meta.url),'utf8'),runtime);runtime.CDESalesXLS=window.CDESalesXLS;
 vm.runInContext(fs.readFileSync(new URL('../assets/comercial-importacao.js',import.meta.url),'utf8'),runtime);
 const host=document.querySelector('main'),handle=window.CDESalesImporter.mount({db,host,ctx:{today:'2026-12-10',participants},campaign:{id:'campaign',revision:1,start:'2026-11-15',end:'2026-12-31'},onBusy:v=>{state.busy.push(v);host.querySelectorAll('input,button,select').forEach(n=>n.disabled=v||n.dataset.fixedDisabled==='true');},onFinish:(data,range)=>state.done.push({data,range})});
 const tick=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setTimeout(r,0));};
 const file=host.querySelector('input[type=file]');Object.defineProperty(file,'files',{configurable:true,value:[{name:'ListaPedidos.xls',size:100,arrayBuffer:async()=>{state.reads++;return new ArrayBuffer(4);}}]});
 const fire=node=>node.dispatchEvent(new window.Event('click',{cancelable:true}));
 return{window,host,state,handle,tick,file,fire,async read(){file.dispatchEvent(new window.Event('change'));await tick();},async preview(){host.querySelector('form').dispatchEvent(new window.Event('submit',{cancelable:true}));await tick();},confirm(){const ack=host.querySelector('.sales-import-ack input');ack.checked=true;ack.dispatchEvent(new window.Event('change'));return [...host.querySelectorAll('button')].find(b=>b.textContent==='Confirmar importação');}};
}
const writes=t=>t.state.calls.filter(c=>c.rpc==='pdi_sales_import');
// A revisão vem do servidor na nova leitura, e não da campanha capturada ao abrir a aba.
let t=boot();await t.read();await t.preview();let confirm=t.confirm();t.fire(confirm);await t.tick();assert.equal(writes(t)[0].args.p_campaign_revision,7);assert.equal(t.state.done.length,1);assert.equal(t.state.reads,1);
// PT409 invalida os vínculos/prévia, permite selecionar o mesmo arquivo e não repete a chamada.
for(const code of ['PT409','40001']){
 t=boot();await t.read();await t.preview();confirm=t.confirm();t.state.error={code,message:'Conflito'};t.fire(confirm);await t.tick();assert.equal(writes(t).length,1);assert.equal(t.state.done.length,0);assert(t.host.textContent.includes('Prévia desatualizada'));assert(t.host.textContent.includes('Leia a planilha novamente'));assert.equal(t.host.querySelector('form'),null);assert.equal(t.file.value,'');t.fire(confirm);await t.tick();assert.equal(writes(t).length,1,'Botão antigo não reutiliza prévia invalidada');assert.equal(t.state.busy.at(-1),false);
 t.state.revision=8;t.state.error=null;await t.read();await t.preview();t.fire(t.confirm());await t.tick();assert.equal(writes(t).length,2);assert.equal(writes(t)[1].args.p_campaign_revision,8);assert.equal(t.state.reads,2);assert.equal(t.state.done.length,1);t.handle.destroy();
}
// Eventos duplicados durante a mesma confirmação geram somente uma escrita.
t=boot();await t.read();await t.preview();confirm=t.confirm();let release;t.state.hold=new Promise(r=>release=r);t.fire(confirm);t.fire(confirm);await t.tick();assert.equal(writes(t).length,1);release();await t.tick();assert.equal(t.state.done.length,1);
// Falhas comuns retornam ao usuário e não disparam tentativas automáticas.
t=boot();await t.read();await t.preview();confirm=t.confirm();t.state.error={code:'08006',message:'Conexão indisponível'};t.fire(confirm);await t.tick();assert.equal(writes(t).length,1);assert(t.host.textContent.includes('Conexão indisponível'));assert(t.host.querySelector('.sales-import-ack'));assert.equal(t.state.busy.at(-1),false);
// O acesso é revalidado antes de ler e de produzir outra prévia.
t=boot();t.state.canManage=false;await t.read();assert.equal(t.state.workers,0);assert.equal(writes(t).length,0);assert(t.host.textContent.includes('não permite importar'));
// Uma resposta tardia depois de sair da aba não conclui outra tela.
t=boot();await t.read();await t.preview();confirm=t.confirm();t.state.hold=new Promise(r=>release=r);t.fire(confirm);await t.tick();t.handle.destroy();release();await t.tick();assert.equal(t.state.done.length,0);assert.equal(t.host.children.length,0);
console.log('Importação conflitos PASS: revisão atual, PT409 sem repetição, nova leitura obrigatória, seleção do mesmo arquivo, clique duplo, rede, acesso revogado e descarte de resposta tardia.');
