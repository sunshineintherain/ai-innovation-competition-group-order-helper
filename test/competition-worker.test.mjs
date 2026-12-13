import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {competitionRoute} from '../sites/competition-worker.mjs';

test('Worker fetch routing, D1 SQL, isolation, optimistic writes and expiry',async t=>{
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 db.exec(readFileSync(new URL('../sites/competition.sql',import.meta.url),'utf8'));
 const env={DB:{prepare(sql){const stmt=db.prepare(sql);return {bind(...args){return {
   first:()=>stmt.get(...args),run:()=>({meta:stmt.run(...args)})
 }}}}},ASSETS:{fetch:req=>new Response(new URL(req.url).pathname)}};
 const call=(cookie='',body,path='/api/competition')=>competitionRoute(new Request('https://campus.example'+path,{
   headers:{cookie,'content-type':'application/json'},method:body?'POST':'GET',body:body?JSON.stringify(body):undefined
 }),env);
 assert.equal(await (await call('',null,'/demo')).text(),'/competition.html');
 assert.equal(await call('',null,'/api/admin'),null);
 const cookie=(await call()).headers.get('set-cookie');
 assert.match(cookie,/Secure/);
 const a=cookie.split(';')[0],b=(await call()).headers.get('set-cookie').split(';')[0];
 const switchTo=student=>call(a,{op:'switch',student});
 assert.deepEqual((await Promise.all([switchTo('emma'),switchTo('daniel')])).map(r=>r.status).sort(),[200,409]);
 assert.equal((await (await call(b)).json()).student,'alex');
 db.exec('UPDATE competition_spaces SET expires=0');
 assert.equal((await switchTo('alex')).status,401);
 assert.notEqual((await call(a)).headers.get('set-cookie'),cookie);
});
