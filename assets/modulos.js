(() => {
 'use strict';
 const base = document.currentScript.src;
 const common = ['graficos','gestao-desempenho','auditoria'];
 const routes = {
   apontador: ['apontador'],
   pcp: [...common,'performance-ui','desempenho'],
   cash: [...common,'performance-ui','desempenho-caixa'],
   logistics: [...common,'numeros','logistica-calculos','logistica'],
   stock: [...common,'numeros','estoque'],
   sales: [...common,'comercial-calculos','comercial-metas-calculos','comercial-metas-ui','comercial-xls','comercial-importacao','comercial'],
   management: ['graficos','xlsx-0.20.3.min','gerencia-calculos','gerencia'],
   eg: ['graficos','erika-glass/calculos','erika-glass/app'],
   areas: ['auditoria','acessos-desempenho']
 };
 routes.egstock=routes.eg;
 const cache=new Map();
 function load(name,css=false){
   const key=(css?'css:':'js:')+name;
   if(cache.has(key))return cache.get(key);
   const promise=new Promise((resolve,reject)=>{
     const node=css?document.querySelector('link[data-file="'+name+'"]'):document.createElement('script');
     if(!node)throw new Error('Arquivo de estilo ausente.');
     const timer=setTimeout(fail,15000);
     function finish(){clearTimeout(timer);node.onload=node.onerror=null;}
     function fail(){finish();if(css)node.removeAttribute('href');else node.remove();reject(new Error('Falha ao carregar '+name));}
     node.onload=()=>{finish();resolve();};node.onerror=fail;
     if(css)node.href=node.dataset.file;
     else {node.async=false;node.src=new URL(name+'.js?v='+(name==='apontador'?'semana7':'20261223-8'),base).href;document.head.append(node);}
   });
   cache.set(key,promise);
   promise.catch(()=>cache.delete(key));
   return promise;
 }
 const links=[...document.querySelectorAll('link[data-file]')];
 const applies=(node,key)=>node.dataset.routes.split(' ').includes(key);
 window.CDEModules=Object.freeze({
   async prepare(key){
     const styles=links.filter(n=>applies(n,key)).map(n=>load(n.dataset.file,true));
     await Promise.all([...styles,...(routes[key]||[]).map(name=>load(name))]);
   },
   activate(key){
     for(const link of links)link.media=applies(link,key)?'all':'not all';
     document.documentElement.dataset.pdiRoute=key;
   }
 });
})();
