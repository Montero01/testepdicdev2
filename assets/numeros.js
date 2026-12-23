(() => {
 'use strict';
 function decimal(raw){const s=String(raw).trim();if(!/^\d{1,9}([,.]\d{1,3})?$/.test(s))throw new Error('Use quantidade sem separador de milhar, com até 3 casas decimais.');return s.replace(',','.');}
 function cents(raw){let s=String(raw).trim();if(/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s))s=s.replaceAll('.','').replace(',','.');else s=s.replace(',','.');if(!/^\d+(\.\d{1,2})?$/.test(s))throw new Error('Use R$ com até 2 casas decimais.');const[w,f='']=s.split('.'),n=BigInt(w)*100n+BigInt(f.padEnd(2,'0'));if(n>99999999999n)throw new Error('Valor acima de R$ 999.999.999,99.');return Number(n);}
 window.CDENumbers=Object.freeze({decimal,cents});
})();