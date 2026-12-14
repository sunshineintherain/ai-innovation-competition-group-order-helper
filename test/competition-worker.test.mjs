import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {competitionRoute} from '../sites/competition-worker.mjs';

function worker(t){
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 db.exec(readFileSync(new URL('../sites/competition.sql',import.meta.url),'utf8'));
 const env={DB:{prepare(sql){const stmt=db.prepare(sql);return {bind(...args){return {
   first:()=>stmt.get(...args),run:()=>({meta:stmt.run(...args)})
 }}}}},ASSETS:{fetch:req=>new Response(new URL(req.url).pathname)}};
 const call=(cookie='',body,path='/api/competition')=>competitionRoute(new Request('https://campus.example'+path,{
   headers:{cookie,'content-type':'application/json'},method:body?'POST':'GET',body:body?JSON.stringify(body):undefined
 }),env);
 return {db,call};
}

test('Worker fetch routing, D1 SQL, isolation, optimistic writes and expiry',async t=>{
 const {db,call}=worker(t);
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

async function guest(t){
 const {call}=worker(t);
 const cookie=(await call()).headers.get('set-cookie').split(';')[0];
 return async (body,status=200)=>{
   const response=await call(cookie,body);
   assert.equal(response.status,status);
   return response.json();
 };
}
const chat=(text,lang='en')=>({op:'chat',text,lang});
const milk=chat('One Milk Tea at 18:30 under RM12.');
const raise=chat('What if I increase my budget to RM15?');

test('Competition API preserves the original task and engine price across a budget preview and reload',async t=>{
 const api=await guest(t);
 const original=await api(milk);
 const trial=await api(raise);
 assert.ok(trial.preview);
 assert.equal(original.prefs.budget,1200);
 assert.deepEqual(trial.prefs,original.prefs);
 assert.deepEqual(trial.preview.prefs,{...original.prefs,budget:1500});
 for(const plan of [trial.preview.before,trial.preview.after]){
   assert.equal(plan.pay,650);
   assert.equal(plan.time,'18:30');
   assert.equal(plan.type,'join');
 }
 for(const key of ['quotes','orders','waiting','shops']) assert.deepEqual(trial[key],original[key]);
 assert.deepEqual(await api(),trial);
});

test('Worker API supports Keep Original and Apply Changes across reload with zero order writes',async t=>{
 const api=await guest(t);
 const original=await api(chat('Two Milk Tea at 18:30 under RM12.'));
 assert.deepEqual(original.quotes,[]);
 assert.deepEqual(original.orders,[]);

 const trial=await api(raise);
 assert.ok(trial.preview?.id);
 assert.equal(trial.prefs.budget,1200);
 assert.equal(trial.preview.prefs.budget,1500);
 assert.equal(trial.preview.before,null);
 assert.equal(trial.preview.after.pay,1300);
 assert.equal(trial.preview.after.time,'18:30');
 assert.equal(trial.preview.after.type,'join');
 assert.deepEqual(trial.orders,[]);
 assert.deepEqual(await api(),trial);

 // Keep Original clears preview and preserves RM12 budget
 const kept=await api({op:'keep_original',id:trial.preview.id,lang:'en',expectedStudent:'alex'});
 assert.equal(kept.preview,null);
 assert.equal(kept.prefs.budget,1200);
 assert.deepEqual(kept.quotes,[]);
 assert.deepEqual(kept.orders,[]);
 assert.deepEqual(await api(),kept);

 // Re-run delta preview (+RM3) then Apply Changes: unlocks formal RM13.00 join with zero order writes
 const delta=await api(chat('What if I increase my budget by RM3?'));
 assert.ok(delta.preview?.id);
 assert.equal(delta.preview.prefs.budget,1500);
 const applied=await api({op:'apply_preview',id:delta.preview.id,lang:'en',expectedStudent:'alex'});
 assert.equal(applied.preview,null);
 assert.equal(applied.prefs.budget,1500);
 assert.ok(applied.quotes.some(q=>q.pay===1300 && q.time==='18:30' && q.type==='join'));
 assert.deepEqual(applied.orders,[]);
 assert.deepEqual(await api(),applied);
});

test('Worker API blocks duplicate apply_preview and keep_original clicks (sequential and concurrent) with 409',async t=>{
 const {call}=worker(t);
 const cookie=(await call()).headers.get('set-cookie').split(';')[0];
 const post=(body)=>call(cookie,body);

 assert.equal((await post(milk)).status,200);
 const deltaRes=await post(chat('What if I increase my budget by RM3?'));
 assert.equal(deltaRes.status,200);
 const deltaView=await deltaRes.json();
 const previewId=deltaView.preview.id;
 assert.ok(previewId);

 // Concurrent double-click on Apply Changes: exactly one 200 and one 409, budget RM15 (not RM18)
 const applyBody={op:'apply_preview',id:previewId,lang:'en',expectedStudent:'alex'};
 const concurrent=await Promise.all([post(applyBody),post(applyBody)]);
 assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409]);

 // Sequential replay of same preview ID also returns 409 and never double-applies
 assert.equal((await post(applyBody)).status,409);
 const afterApply=await (await call(cookie)).json();
 assert.equal(afterApply.prefs.budget,1500);
 assert.equal(afterApply.preview,null);
 assert.deepEqual(afterApply.orders,[]);

 // Duplicate Keep Original returns 200 then 409
 const trial2=await (await post(chat('What if I increase my budget by RM2?'))).json();
 const keepBody={op:'keep_original',id:trial2.preview.id,lang:'en',expectedStudent:'alex'};
 assert.equal((await post(keepBody)).status,200);
 assert.equal((await post(keepBody)).status,409);
 const afterKeep=await (await call(cookie)).json();
 assert.equal(afterKeep.prefs.budget,1500);
 assert.equal(afterKeep.preview,null);
});

test('Worker API enforces expectedStudent guard, multi-student isolation, and stale invalidation after board changes',async t=>{
 const api=await guest(t);
 await api(milk);
 const trial=await api(raise);
 const previewId=trial.preview.id;
 assert.ok(previewId);

 // Wrong expectedStudent is rejected 409 without mutating Alex's preview
 await api({op:'apply_preview',id:previewId,lang:'en',expectedStudent:'emma'},409);
 await api({op:'keep_original',id:previewId,lang:'en',expectedStudent:'daniel'},409);
 assert.equal((await api()).preview?.id,previewId);

 // Switch to Daniel: preview must not leak; stale Alex expectedStudent fails 409
 const daniel=await api({op:'switch',student:'daniel'});
 assert.equal(daniel.preview,null);
 await api({op:'apply_preview',id:previewId,lang:'en',expectedStudent:'alex'},409);

 // Daniel joins Emma's 18:30 Milk Tea and Emma confirms -> stock & board orders change
 const danielQuotes=await api(chat('One Milk Tea at 18:30'));
 const joinRef=danielQuotes.quotes.find(q=>q.type==='join' && q.time==='18:30').ref;
 await api({op:'join',ref:joinRef,expectedStudent:'daniel'});
 await api({op:'switch',student:'emma'});
 await api({op:'confirm',expectedStudent:'emma'});

 // Switch back to Alex: preview automatically invalidated and applying old preview ID throws 409
 const alexBack=await api({op:'switch',student:'alex'});
 assert.equal(alexBack.preview,null);
 await api({op:'apply_preview',id:previewId,lang:'en',expectedStudent:'alex'},409);
 assert.equal((await api()).prefs.budget,1200);
 assert.deepEqual((await api()).orders,[]);
});

test('Worker API serves Chinese Grove Kitchen snack discount preview and rejects PII hypotheticals with 400',async t=>{
 const api=await guest(t);
 const sc2=await api({op:'scenario',expectedStudent:'alex'});
 assert.equal(sc2.scenario,1);

 const base=await api(chat('两份豆腐，13:00，预算25元','zh'));
 assert.ok(base.quotes.some(q=>q.product==='Tofu Bowl' && q.pay===2300));

 // PII inside hypothetical must fail 400 without persisting
 await api(chat('加个小食会更便宜吗？email alex@campus.edu','zh'),400);
 assert.equal((await api()).preview,null);

 const trial=await api(chat('加个小食会更便宜吗？','zh'));
 assert.ok(trial.preview?.id);
 assert.equal(trial.preview.before.pay,2300);
 assert.equal(trial.preview.after.pay,2000);
 assert.ok(trial.preview.after.addons.some(a=>a.item==='egg'));
 assert.deepEqual(trial.orders,[]);
 assert.deepEqual(await api(),trial);
});
