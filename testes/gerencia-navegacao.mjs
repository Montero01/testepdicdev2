import assert from 'node:assert/strict';
import {boot} from './interface.mjs';

// Cargo não concede a aba; a decisão vem do contexto autenticado do servidor.
let t=boot(1);t.controls.rpc.pdi_management_context=async()=>({data:{allowed:false}});
await t.login();assert(!t.q('[data-route="management"]'),'Master fora da lista não vê a aba');
assert.equal(await t.M.navigate('management'),false);

// Uma conta de colaborador autorizada abre o mesmo painel, sem mudar seu cargo.
t=boot(2);let liberar;
t.controls.rpc.pdi_management_context=()=>new Promise(resolve=>{liberar=()=>resolve({data:{allowed:true,bucket:'pdi-gerencia-cartoes-teste',path:'previsao/atual.bin',max_bytes:6291456}});});
let mounted=0,destroyed=0;
t.window.CDEManagementPanel={mount({host,viewer,alive}){mounted++;assert(viewer.id);assert(alive());const title=t.document.createElement('h1');title.textContent='Previsão de Recebimento';host.append(title);return{isBusy:()=>false,destroy(){destroyed++;host.replaceChildren();}};}};
await t.login();assert.equal(t.M.route,'mypdi');liberar();await new Promise(r=>setImmediate(r));assert.equal(t.M.route,'mypdi');assert(t.q('[data-route="management"]'));assert.equal(mounted,0);assert.equal(await t.M.navigate('management'),true);assert.equal(t.M.route,'management');assert.equal(mounted,1);
await t.M.logout();assert.equal(destroyed,1);assert.equal(t.D.managementContext.allowed,false);assert(!t.q('#page-content').textContent);

// Falha do novo serviço não bloqueia as demais páginas e não libera acesso.
t=boot(1);t.controls.rpc.pdi_management_context=async()=>({error:{message:'Serviço indisponível'}});
await t.login();assert.equal(t.D.managementContext.allowed,false);assert(!t.q('[data-route="management"]'));assert.equal(await t.M.navigate('management'),false);
console.log('Gerência navegação PASS: contexto do servidor, colaborador autorizado, master não autorizado, indisponibilidade e encerramento de sessão.');
