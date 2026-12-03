import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {File,Blob} from 'node:buffer';

const source=fs.readFileSync(new URL('../assets/gerencia-storage.js',import.meta.url),'utf8');
const bucket='pdi-gerencia-cartoes-teste',path='previsao/atual.bin',actor='00000000-0000-4000-8000-000000000001';
const hash=async file=>Buffer.from(await webcrypto.subtle.digest('SHA-256',await file.arrayBuffer())).toString('hex');
function boot(){
 const window={};vm.runInNewContext(source,{window,crypto:webcrypto,File,Blob,FormData,Uint8Array,Date,Error,Number,Object,String});
 const state={allowed:true,current:null,blob:null,calls:[],uploadError:null,commitOnError:false,finishError:null,badFinish:false,downloads:0,corruptRead:false,revokeOnUpload:false,committedToken:null};
 const context=()=>({allowed:state.allowed,bucket,path,max_bytes:6291456,file:state.current});
 const db={auth:{async getUser(){return{data:{user:{id:actor}}};}},async rpc(name,args){state.calls.push([name,args]);
  if(name==='pdi_management_context')return{data:context()};
  if(name==='pdi_management_upload_begin')return{data:{token:'lease-1',bucket,path}};
  if(name==='pdi_management_upload_finish'){
   if(state.finishError)return{error:state.finishError};
   return{data:{saved:state.committedToken===args.p_token, file:state.badFinish?{...state.current,sha256:'b'.repeat(64)}:state.current}};
  }throw Error(name);
 },storage:{from(name){assert.equal(name,bucket);return{
  async download(name){assert.equal(name,path);state.downloads++;return{data:state.corruptRead?new Blob(['corrupt']):state.blob};},
  async upload(name,body,options){assert.equal(name,path);state.calls.push(['upload',{name,body,options}]);assert(body instanceof FormData);const metadata=JSON.parse(body.get('metadata')),file=body.get('file');if(state.revokeOnUpload)state.allowed=false;
   if(!state.uploadError||state.commitOnError){state.blob=file;state.current={revision:'r2',original_name:metadata.original_name,size:file.size,sha256:metadata.sha256,updated_at:'2026-12-03T12:00:00Z'};state.committedToken=metadata.upload_token;}
   return{error:state.uploadError};
  }
 };}}};return{A:window.CDEManagementFile,db,state};
}
const file=new File(['financial workbook bytes'],'Previsão.xls',{type:'application/vnd.ms-excel'});
let t=boot();assert.equal(await t.A.read(t.db),null);assert.equal(t.state.downloads,0);
t.state.allowed=false;await assert.rejects(t.A.read(t.db),e=>e.code==='ACCESS_DENIED');
await assert.rejects(t.A.replace(t.db,file,{validated:true,expectedRevision:null}),e=>e.code==='ACCESS_DENIED');assert(!t.state.calls.some(([n])=>n==='upload'));
t=boot();await assert.rejects(t.A.replace(t.db,file,{}),e=>e.code==='INVALID_FILE');
await assert.rejects(t.A.replace(t.db,new File(['bad'],'planilha.csv'),{validated:true,expectedRevision:null}),e=>e.code==='INVALID_FILE');
await assert.rejects(t.A.replace(t.db,file,{validated:true}),e=>e.code==='CONFLICT');
t.state.current={revision:'r1'};await assert.rejects(t.A.replace(t.db,file,{validated:true,expectedRevision:null}),e=>e.code==='CONFLICT');assert(!t.state.calls.some(([n])=>n==='upload'));
t=boot();const saved=await t.A.replace(t.db,file,{validated:true,expectedRevision:null});assert.equal(saved.sha256,await hash(file));assert.equal(saved.size,file.size);
const sent=t.state.calls.find(([n])=>n==='upload')[1],metadata=JSON.parse(sent.body.get('metadata'));assert.equal(await sent.body.get('file').text(),await file.text(),'Uploads the original binary, never rows');assert.deepEqual([...sent.body.keys()],['cacheControl','metadata','file'],'Authorization metadata precedes the binary');assert.equal(sent.body.get('file').type,'application/vnd.ms-excel');assert.equal(sent.options.metadata,undefined,'SDK must not append metadata after the file');assert.equal(sent.options.upsert,true);assert.equal(metadata.original_name,file.name);assert.equal(metadata.uploaded_by,actor);assert.equal(metadata.upload_token,'lease-1');assert.deepEqual(Object.keys(metadata).sort(),['file_size','original_name','sha256','upload_token','uploaded_by']);assert(!t.state.calls.some(([n])=>n==='delete'||n==='remove'));
const read=await t.A.read(t.db);assert.equal(await read.file.text(),await file.text());assert.equal(read.metadata.revision,'r2');
const newer=new File(['replacement only'],'2027.xlsx');await t.A.replace(t.db,newer,{validated:true,expectedRevision:'r2'});assert.equal(await t.state.blob.text(),'replacement only','A replacement does not append the preceding bytes');
t=boot();t.state.uploadError={statusCode:'500'};await assert.rejects(t.A.replace(t.db,file,{validated:true,expectedRevision:null}),e=>e.code==='UPLOAD_FAILED');assert.equal(t.state.current,null);assert.equal(t.state.calls.findLast(([n])=>n==='pdi_management_upload_finish')[1].p_succeeded,false);
t=boot();t.state.uploadError={statusCode:'500'};t.state.commitOnError=true;assert.equal((await t.A.replace(t.db,file,{validated:true,expectedRevision:null})).sha256,await hash(file),'Lost upload response can be confirmed by its lease token');
t=boot();t.state.badFinish=true;await assert.rejects(t.A.replace(t.db,file,{validated:true,expectedRevision:null}),e=>e.code==='CONFLICT','Never display another file as the selected workbook');
t=boot();await t.A.replace(t.db,file,{validated:true,expectedRevision:null});t.state.corruptRead=true;await assert.rejects(t.A.read(t.db),e=>e.code==='CONFLICT');assert.equal(t.state.downloads,2,'A corrupt or changed download is not returned as current');
t=boot();t.state.finishError={code:'42501'};await assert.rejects(t.A.replace(t.db,file,{validated:true,expectedRevision:null}),e=>e.code==='ACCESS_DENIED');

// Storage 403 is a file-upload failure until the server actually revokes panel access.
t=boot();t.state.uploadError={statusCode:'403'};await assert.rejects(t.A.replace(t.db,file,{validated:true,expectedRevision:null}),e=>e.code==='UPLOAD_FAILED');assert.equal(t.state.allowed,true);
t=boot();t.state.uploadError={statusCode:'403'};t.state.revokeOnUpload=true;await assert.rejects(t.A.replace(t.db,file,{validated:true,expectedRevision:null}),e=>e.code==='ACCESS_DENIED');
// A rejected replacement does not misreport an existing older file as the new save.
t=boot();t.state.current={revision:'old',sha256:'a'.repeat(64)};t.state.blob=new Blob(['old bytes']);t.state.uploadError={statusCode:'403'};await assert.rejects(t.A.replace(t.db,file,{validated:true,expectedRevision:'old'}),e=>e.code==='UPLOAD_FAILED');assert.equal(await t.state.blob.text(),'old bytes');assert.equal(t.state.current.revision,'old');
console.log('Gerência Storage PASS: autorização, arquivo original único, revisão, SHA-256, substituição, erros, confirmação de resposta perdida e ausência de parcelas persistidas.');
