import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('competition routes, isolation, refresh, restart and privilege boundary',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'judge-'));
 const file=join(dir,'state.json');
 let child,url;
 async function start(){
   child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'0',CAMPUS_STATE:file},stdio:['ignore','pipe','inherit']});
   url=(await once(child.stdout,'data'))[0].toString().trim().split(' ').at(-1);
 }
 async function stop(){child.kill();await once(child,'exit')}
 t.after(async()=>{await stop();await rm(dir,{recursive:true,force:true})});
 await start();
 for(const route of ['/competition','/demo']) assert.equal((await fetch(url+route)).status,200);
 const snapshot=()=>readFile(file,'utf8').catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
 const original=await snapshot();
 const api=(cookie='',body)=>fetch(url+'/api/competition',{headers:{cookie,'content-type':'application/json'},method:body?'POST':'GET',body:JSON.stringify(body)});
 const open=async()=>{const res=await api();assert.equal(res.status,200);return res.headers.get('set-cookie').split(';')[0]};
 const a=await open(),b=await open();
 assert.notEqual(a,b);
 const student=async cookie=>(await (await api(cookie)).json()).student;
 assert.equal((await api(a,{op:'switch',student:'emma'})).status,200);
 assert.equal(await student(a),'emma');
 assert.equal(await student(b),'alex');
 assert.equal((await api(a,{op:'switch',student:'admin'})).status,400);
 assert.equal((await fetch(url+'/api/admin',{headers:{cookie:a}})).status,401);
 assert.equal((await fetch(url+'/api/my-board',{headers:{cookie:a}})).status,401);
 await api(b,{op:'reset'});
 assert.equal(await student(a),'emma');
 assert.equal(await snapshot(),original);
 await stop();await start();
 assert.equal(await student(a),'emma');
});
