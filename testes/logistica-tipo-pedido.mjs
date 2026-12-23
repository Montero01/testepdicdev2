import assert from 'node:assert/strict';
import {boot} from './interface.mjs';
const t=boot(1);
const base={id:'1',kind:'movement',work_date:'2026-11-15',vehicle_id:'v',person_id:'p',vehicle_name_snapshot:'Van',active:true,is_deleted:false};
const mixed={...base,data:{movement_type:'external',m2:12,km:5,orders:[
 {order_number:'0001',order_type:'vidro',order_value_cents:10000},
 {order_number:'0002',order_type:'ferragem',order_value_cents:550},
 {order_number:'0003',order_type:'ferragem',order_value_cents:300}
]}};
const legacy={...base,id:'2',data:{movement_type:'external',order_number:'0004',order_value_cents:505}};
const rows=[mixed,legacy,{...mixed,active:false},{...mixed,is_deleted:true},{...mixed,work_date:'2025-01-01'}];
t.controls.tables.pdi_logistics_records=rows;
await t.login();await t.M.navigate('logistics');await t.flush();
const calc=t.window.CDELogisticsCalculations;
const report=type=>calc.byOrderType(rows,{start:'2026-11-01',end:'2026-11-16'},type);
assert.equal(report('ferragem').totals.value_cents,'850');
assert.equal(report('ferragem').trips.length,1);
assert.equal(report('ferragem').totals.count,2);
assert.equal(report('vidro').totals.count,1);
assert.equal(report('unknown').totals.value_cents,'505');
assert.equal(report('outro').trips.length,0);
assert.equal(calc.byOrderType(rows,{vehicle:'outro'},'ferragem').trips.length,0);
assert.equal(mixed.data.orders.length,3);
for(const type of ['ferragem','esquadria','acessorio','outro','unknown','vidro','']){
 const select=t.q('#log-filter-order-type');assert.ok(select);select.value=type;
 select.closest('form').dispatchEvent(new t.window.Event('submit',{cancelable:true}));await t.flush();
 const screen=t.q('#page-content').textContent;
 if(type==='ferragem'){assert.match(screen,/Pedido 0002/);assert.match(screen,/8,50/);assert.doesNotMatch(screen,/Pedido 0001/);}
 if(type==='unknown')assert.match(screen,/Pedido 0004/);
 if(type==='vidro')assert.match(screen,/Pedido 0001/);
 if(!type)assert.match(screen,/Pedidos entregues/);
}
console.log('Tipos de pedidos: filtros, viagem mista, centavos, histórico e retorno à visão geral OK');
