import {test} from 'node:test';
import assert from 'node:assert/strict';
import {competitionAPI} from '../competition-api.mjs';

async function setup(step){
  let row,cookie;
  const store={get:()=>row,save(id,payload,rev,expires){row={payload,revision:(rev??0)+1,expires};return true}};
  async function call(body){
    const r=await competitionAPI(new Request('https://example.org/api/competition',body?{
      method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify({op:'chat',...body})}:{}),store,{step});
    cookie=r.headers.get('set-cookie')?.split(';')[0]??cookie;
    return r.json();
  }
  await call();
  return call;
}
const result={content:'The group forms right away. RM0.01',toolCalls:[{name:'compare',arguments:'{"item":"Milk Tea","focus":"savings"}'}]};
test('guest calls a read-only tool once, ignores invented price and confirmation, replays a receipt',async()=>{
  let n=0;
  const call=await setup(async()=>{n++;return result});
  const body={text:'A cuppa of boba at 18:30 under RM12',requestId:crypto.randomUUID()};
  const a=await call(body);
  assert.equal(a.agent?.status,'ready');
  assert.equal(a.quotes[0].pay,650);
  assert.equal(a.orders.length,0);
  assert.doesNotMatch(JSON.stringify(a.history),/right away|0\.01/);
  await call(body);
  assert.equal(n,1);
});
test('sensitive input never reaches provider, unknown words excluded, timeout retry does not repeat edits',async()=>{
  let count=0,wire='';
  const call=await setup(async messages=>{
    wire=JSON.stringify(messages);
    if(++count===1)throw Error('timeout');
    return result;
  });
  assert.equal((await call({text:'Email test@example.invalid'})).code,'privacy');
  assert.equal(count,0);
  const text='SecretExample milk tea by 19:00 for at most RM1';
  const fallback=await call({text});
  assert.equal(fallback.agent.reason,'timeout');
  assert.doesNotMatch(wire,/secretexample/i);
  const retried=await call({text,retry:true});
  assert.equal(retried.agent.status,'ready');
  assert.deepEqual(retried.requirements,fallback.requirements);
  assert.equal(retried.orders.length,0);
  assert.equal((await call({text,offline:true})).agent.status,'offline');
  assert.equal(count,2);
});
