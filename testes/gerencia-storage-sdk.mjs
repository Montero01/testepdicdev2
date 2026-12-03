import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {Blob,File} from 'node:buffer';

const actor='00000000-0000-4000-8000-000000000001',bucket='pdi-gerencia-cartoes-teste',path='previsao/atual.bin';
const part=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const token=`${part({alg:'HS256',typ:'JWT'})}.${part({sub:actor,aud:'authenticated',role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})}.synthetic-test-signature`;
const user={id:actor,email:'test@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[]};
const calls=[];let current=null,lease='test-upload-lease';
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});

// The service reads fields until the first file part and then starts the upload.
// Reproduce that boundary; do not pretend late multipart metadata is available.
async function storageParts(form){
 const fields={},order=[];let binary=null;
 for(const[key,value]of form.entries()){
  order.push(key);
  if(typeof value!=='string'){binary=value;break;}
  fields[key]=value;
 }
 return{fields,order,binary};
}
async function fakeFetch(url,options={}){
 const target=String(url),headers=new Headers(options.headers||{});calls.push({url:target,headers,options});
 assert.equal(headers.get('apikey'),'sb_publishable_synthetic_test','Every request uses only the synthetic publishable key');
 assert.equal(headers.get('authorization'),`Bearer ${token}`,'Auth, RPC and Storage retain the authenticated JWT');
 if(target.endsWith('/auth/v1/user'))return response(user);
 if(target.endsWith('/rest/v1/rpc/pdi_management_context'))return response({allowed:true,bucket,path,max_bytes:6291456,file:current});
 if(target.endsWith('/rest/v1/rpc/pdi_management_upload_begin'))return response({token:lease,bucket,path});
 if(target.endsWith('/rest/v1/rpc/pdi_management_upload_finish'))return response({saved:!!current,file:current});
 if(target.includes(`/storage/v1/object/${bucket}/${path}`)){
  assert.equal(options.method,'POST');assert.equal(headers.get('x-upsert'),'true');
  assert(options.body instanceof FormData,'This regression exercises the browser FormData branch of the actual SDK');
  assert.equal(headers.get('content-type'),null,'Fetch must generate the multipart boundary');
  const parsed=await storageParts(options.body);calls.at(-1).parts=parsed;
  if(!parsed.fields.metadata)return response({statusCode:'403',error:'Unauthorized',message:'new row violates row-level security policy'},403);
  const metadata=JSON.parse(parsed.fields.metadata);
  assert.equal(metadata.uploaded_by,actor);assert.equal(metadata.upload_token,lease);
  assert.deepEqual(Object.keys(metadata).sort(),['file_size','original_name','sha256','upload_token','uploaded_by']);
  assert(parsed.binary);assert.equal(parsed.fields.cacheControl,'0');
  const bytes=await parsed.binary.arrayBuffer(),hash=Buffer.from(await webcrypto.subtle.digest('SHA-256',bytes)).toString('hex');
  assert.equal(metadata.sha256,hash);assert.equal(metadata.file_size,bytes.byteLength);
  current={revision:'r'+calls.length,sha256:hash,size:bytes.byteLength,original_name:metadata.original_name,updated_at:'2026-12-03T20:00:00Z'};
  return response({Key:`${bucket}/${path}`,Id:'test-object'});
 }
 throw new Error('Unexpected request: '+target);
}

const runtime={console,URL,Headers,Request,Response,FormData,Blob,File,TextEncoder,TextDecoder,setTimeout,clearTimeout,setInterval,clearInterval,crypto:webcrypto,atob,btoa,fetch:fakeFetch,document:{currentScript:{src:'https://example.invalid/assets/supabase.js',tagName:'SCRIPT'},getElementsByTagName:()=>[]},location:{href:'https://example.invalid/'}};
runtime.self=runtime;runtime.window=runtime;
const context=vm.createContext(runtime);
vm.runInContext(fs.readFileSync(new URL('../assets/supabase-2.45.4.min.js',import.meta.url),'utf8'),context);
vm.runInContext(fs.readFileSync(new URL('../assets/gerencia-storage.js',import.meta.url),'utf8'),context);
const memory=new Map(),storage={getItem:key=>memory.get(key)||null,setItem:(key,value)=>memory.set(key,value),removeItem:key=>memory.delete(key)};
const db=runtime.supabase.createClient('https://example.invalid','sb_publishable_synthetic_test',{global:{fetch:fakeFetch},auth:{autoRefreshToken:false,persistSession:true,detectSessionInUrl:false,storage,storageKey:'gerencia-sdk-regression'}});
const initialized=await db.auth.setSession({access_token:token,refresh_token:'synthetic-refresh-token'});assert.equal(initialized.error,null);

// Existing SDK Blob upload places the binary before options.metadata.
const old=new File(['old workbook'],'old.xls',{type:'application/vnd.ms-excel'});
const legacy=await db.storage.from(bucket).upload(path,old,{upsert:true,cacheControl:'0',metadata:{original_name:old.name,file_size:old.size,sha256:'a'.repeat(64),uploaded_by:actor,upload_token:lease}});
assert(legacy.error,'Old request reproduces the permission error');assert.equal(String(legacy.error.statusCode),'403');
assert.deepEqual(calls.at(-1).parts.order,['cacheControl',''],'The first file precedes metadata in SDK 2.45.4');
assert.equal(current,null,'Rejected upload never creates an object');

// The adapter must construct fields before its binary, preserve Unicode, and send raw workbook bytes.
for(const[name,type]of[['QuitarParcCartao (2).xls',''],['Previsão_😀.xls','text/plain'],['Recebíveis_2027.xlsx','']]){
 const file=new File([new Uint8Array([0,1,2,254,255])],name,{type});
 const before=current?.revision||null;
 const saved=await runtime.CDEManagementFile.replace(db,file,{validated:true,expectedRevision:before});
 assert.equal(saved.original_name,name,'Unicode file names survive JSON/multipart without btoa conversion');
 const request=calls.filter(c=>c.url.includes('/storage/v1/object/')).at(-1);
 assert.deepEqual(request.parts.order,['cacheControl','metadata','file'],'Required metadata reaches Storage before the file');
 assert.deepEqual(new Uint8Array(await request.parts.binary.arrayBuffer()),new Uint8Array(await file.arrayBuffer()));
 assert.equal(request.parts.binary.type,name.endsWith('.xlsx')?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'application/vnd.ms-excel','Empty or wrong File.type does not change the Excel MIME');
 assert.equal(request.parts.binary.name,name);
}
console.log('Gerência SDK 2.45.4 PASS: 403 antigo reproduzido; metadados antes do arquivo, bytes originais, UTF-8, MIME Excel e JWT autenticado preservados. Nenhuma rede real utilizada.');
