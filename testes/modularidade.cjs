const {JSDOM}=require('jsdom'),fs=require('fs'),assert=require('node:assert/strict'),test=require('node:test');
const read=p=>fs.readFileSync(require('node:path').resolve(__dirname,'..',p),'utf8');
const tick=()=>new Promise(r=>setImmediate(r));
async function boot(t,{skip=[],rpc={},position='PCP',modules=['pcp','cash'],session=true}={}){
 const dom=new JSDOM(read('index.html'),{url:'https://example.invalid/',runScripts:'outside-only'});
 const w=dom.window,d=w.document;
 t.after(()=>w.close());
 const profile={id:'a',role:'colaborador',position,full_name:'Teste Local',sector:'Teste',email:'teste@example.invalid'};
 const today='2026-12-23',ok=data=>({data}),calls=[];
 const results={pdi_module_access_context:{today,modules:modules.map(page_key=>({page_key,can_collect:true}))},pdi_desempenho_context:{today,is_pcp:true,can_collect:true,sellers:[]},pdi_cash_context:{today,is_cashier:true,can_collect:true},pdi_pcp_waste_entries:{rows:[]}};
 const db={auth:{getSession:async()=>ok({session}),getUser:async()=>ok({user:profile}),onAuthStateChange:()=>({}),signOut:async()=>ok(null),signInWithPassword:async()=>ok({})},
 rpc:async k=>{calls.push(k);return rpc[k]?rpc[k]():ok(results[k]||{allowed:false})},
 from(table){calls.push(table);const q={};for(const method of ['select','order','gte','lte','eq','lt','limit'])q[method]=()=>q;
 q.single=async()=>ok(profile);q.range=async()=>ok(table==='profiles'?[profile]:[]);q.maybeSingle=async()=>ok(null);return q;}};
 w.matchMedia=()=>({matches:false,addEventListener(){}});w.scrollTo=()=>{};w.supabase={createClient:()=>db};w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;
 for(const tag of [...d.scripts].sort((a,b)=>a.defer-b.defer)){
 const p=tag.getAttribute('src')?.split('?')[0];if(!p||p==='assets/modulos.js'||p.includes('.min.js')||skip.includes(p))continue;
 if(p==='modelo.js'){
    const registered=new Set();
    w.CDEModules={async prepare(key){
      const files=['numeros','performance-ui','graficos','gestao-desempenho','auditoria',({pcp:'desempenho',cash:'desempenho-caixa',stock:'estoque'})[key]].filter(Boolean);
      for(const name of files){const f='assets/'+name+'.js';if(!skip.includes(f)&&!registered.has(f)){w.eval(read(f));registered.add(f);}}
    },activate(key){d.documentElement.dataset.pdiRoute=key}};
 }
 w.eval(read(p)+'\n//# sourceURL='+p);}
 const m=w.CDEModel,D=w.CDEModelData;
 await tick();await m.idle();await tick();
 const go=async key=>{m.navigate(key);await m.idle();await tick()};
 return {w,d,m,D,calls,go};
}
const fail=()=>({error:{message:'indisponível'}});
test('Login, navegação e saída sem PCP, Caixa, Logística e contextos opcionais',async t=>{
 const {m,D,go,d}=await boot(t,{session:false,skip:['assets/desempenho.js','assets/desempenho-caixa.js','assets/logistica.js'],rpc:{pdi_sales_context:fail,pdi_eg_context:fail,pdi_management_context:fail}});
 d.querySelector('#login-form').dispatchEvent(new d.defaultView.Event('submit'));await m.idle();await tick();
 assert.equal(m.route,'mypdi');assert.ok(m.active);assert.equal(D.optionalState.sales,'error');assert.equal(D.optionalState.eg,'error');
 await go('sales');assert.equal(m.route,'mypdi');await go('pcp');assert.match(d.querySelector('#page-performance').textContent,/indisponível/);await go('profile');assert.equal(m.route,'profile');m.logout();await m.idle();assert.ok(!m.active);
});
test('Autorização obrigatória indisponível impede entrada',async t=>{const {m}=await boot(t,{rpc:{pdi_module_access_context:fail}});assert.ok(!m.active)});
test('Contexto lento não bloqueia entrada e não restaura acesso após saída',async t=>{
 let resolve;const {m,D}=await boot(t,{rpc:{pdi_sales_context:()=>new Promise(r=>resolve=r)}});assert.ok(m.active);assert.equal(D.optionalState.sales,'pending');m.logout();await m.idle();resolve({data:{allowed:true,can_manage:true}});await tick();assert.equal(D.modules.length,0);
});
test('Comercial atrasado atualiza o menu sem trocar a página',async t=>{
 let resolve;const {m,go,d}=await boot(t,{rpc:{pdi_sales_context:()=>new Promise(r=>resolve=r)}});await go('performance');resolve({data:{allowed:true,can_manage:true}});await tick();assert.equal(m.route,'performance');assert.ok(d.querySelector('[data-route=sales]'));
});
for(const [key,title,position,other] of [['pcp','PCP','PCP','desempenho-caixa'],['cash','Caixa','Caixa','desempenho']]){
 test(title+' abre isoladamente e sai sem deixar formulário',async t=>{
 const {d,go,m}=await boot(t,{position,skip:['assets/'+other+'.js']});await go(key);
 const root=d.querySelector('.pdi-perf');assert.ok(root?.querySelector('h1')?.textContent.includes(title),root?.textContent||d.querySelector('#toast').textContent);assert.ok(root.querySelector('form'),root.textContent);await go('mypdi');assert.equal(m.route,'mypdi');assert.ok(!d.querySelector('.pdi-perf'));
 });
}
test('Conversões sem Logística',async t=>{const {w}=await boot(t,{skip:['assets/logistica.js']});const n=w.CDENumbers;assert.equal(n.decimal('10,043'),'10.043');assert.equal(n.cents('1.234,50'),123450);assert.equal(n.cents('0'),0);assert.throws(()=>n.decimal('1.2345'));assert.throws(()=>n.cents('-1'));for(const file of ['estoque','gestao-desempenho'])assert.doesNotMatch(read('assets/'+file+'.js'),/CDELogistics/)});
test('Gerência rejeita configuração de armazenamento divergente',async t=>{const {D}=await boot(t,{rpc:{pdi_management_context:()=>({data:{allowed:true,bucket:'errado'}})}});assert.equal(D.managementContext.allowed,false);assert.equal(D.optionalState.management,'error')});
test('Rotas não autorizadas continuam fechadas',async t=>{const {m,go}=await boot(t,{modules:[]});for(const key of ['pcp','cash','stock','sales','eg','management','logistics']){await go(key);assert.equal(m.route,'mypdi')}});

test('Indicadores atualizam só metas e certificados',async t=>{
 const {calls,D}=await boot(t);calls.length=0;await D.refreshMetrics();
 assert.deepEqual(calls,['goals','certificates']);calls.length=0;await D.refreshMetrics('certificates');assert.deepEqual(calls,['certificates']);
});
test('Uma rota atrasada não substitui a escolha mais recente',async t=>{
 const {w,m,go}=await boot(t);let release;
 w.CDEModules.prepare=k=>k==='pcp'?new Promise(r=>release=r):Promise.resolve();
 const pending=m.navigate('pcp');await tick();await go('profile');release();await pending;assert.equal(m.route,'profile');
});
test('Uma falha de módulo preserva a tela anterior',async t=>{
 const {w,m,go}=await boot(t);w.CDEModules.prepare=async()=>{throw Error('offline')};await go('pcp');assert.equal(m.route,'mypdi');assert.ok(m.active);
});
function runtime(t){
 const dom=new JSDOM(read('index.html'),{url:'https://example.invalid/',runScripts:'outside-only'}),w=dom.window,d=w.document;
 t.after(()=>w.close());
 Object.defineProperty(d,'currentScript',{value:d.querySelector('script[src*="modulos.js"]')});
 const requested=[];let offline='';
 d.head.append=node=>{
   const id=new URL(node.src).pathname.slice(1);requested.push(id);
   queueMicrotask(()=>{if(id===offline)node.onerror();else node.onload()});
 };
 for(const link of d.querySelectorAll('[data-file]'))Object.defineProperty(link,'href',{set(v){requested.push(v);queueMicrotask(()=>link.onload())}});
 w.eval(read('assets/modulos.js'));
 return {loader:w.CDEModules,d,requested,block:v=>offline=v};
}
test('Indicadores abre diretamente com orçamento e conversão monetária',async t=>{
 const {loader,requested}=runtime(t);await loader.prepare('analytics');
 for(const name of ['numeros','gestao-desempenho'])assert.ok(requested.includes('assets/'+name+'.js'));
});
test('Erika Glass e estoque E.G. carregam gráficos sem abrir outro setor',async t=>{
 for(const key of ['eg','egstock']){
   const {loader,requested}=runtime(t);await loader.prepare(key);
   assert.ok(requested.includes('assets/graficos.js'));
   assert.ok(requested.includes('assets/erika-glass/app.js'));
 }
});
test('Entrada não inclui XLSX nem módulos de setor',t=>{
 const {d,requested}=runtime(t);
 assert.ok([...d.scripts].every(n=>!/(xlsx|comercial|desempenho|logistica|estoque|erika-glass)/.test(n.src)));
 assert.equal(requested.length,0);
});
test('Estoque carrega uma vez, sem Logística nem planilhas',async t=>{
 const {loader,requested}=runtime(t);await loader.prepare('stock');await loader.prepare('stock');
 assert.equal(requested.filter(x=>x==='assets/estoque.js').length,1);
 assert.ok(!requested.some(x=>/logistica\.js|xlsx/.test(x)));
 await loader.prepare('management');assert.equal(requested.filter(x=>x.includes('xlsx')).length,1);
});
test('Estilos setoriais são desativados na saída',async t=>{
 const {loader,d}=runtime(t);await loader.prepare('cash');loader.activate('cash');
 const css=d.querySelector('[data-file*="desempenho.css"]');assert.equal(css.media,'all');loader.activate('profile');
 assert.ok([...d.querySelectorAll('[data-file]')].every(n=>n.media==='not all'));
});
test('PCP indisponível não impede Caixa e pode ser recarregado',async t=>{
 const {loader,requested,block}=runtime(t);block('assets/desempenho.js');await assert.rejects(loader.prepare('pcp'));await loader.prepare('cash');block('');await loader.prepare('pcp');
 assert.equal(requested.filter(x=>x==='assets/desempenho.js').length,2);
});
