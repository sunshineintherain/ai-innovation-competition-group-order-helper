import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

async function installation(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(),'campus-accounts-'));
  const file = path.join(dir,'board.json');
  const env = {...process.env,PORT:'0',CAMPUS_STATE:file};
  const bootstrap = ()=>execFileSync(process.execPath,['create-admin.mjs'],{env,encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const password = bootstrap().trim().split(/\s+/).at(-1);
  assert.throws(bootstrap);
  const credentials = JSON.parse(await readFile(file+'.admin','utf8'));
  assert.ok(credentials.hash && credentials.salt);
  assert.ok(!JSON.stringify(credentials).includes(password));
  let child, url;
  async function stop() {
    if (child && child.exitCode===null) {
      const done = once(child,'exit');
      child.kill();
      await done;
    }
    child = null;
  }
  async function start() {
    child = spawn(process.execPath,['server.mjs'],{env,stdio:['ignore','pipe','inherit']});
    const startup = once(child.stdout,'data').then(([message])=>message.toString().trim().split(' ').at(-1));
    url = await Promise.race([startup,once(child,'exit').then(()=>{throw Error('Server exited before startup');})]);
  }
  t.after(async()=>{await stop();await rm(dir,{recursive:true,force:true});});
  await start();
  function client() {
    let cookie = '';
    return async (route,body,status=200)=>{
      const response = await fetch(url+route,{method:body?'POST':'GET',headers:{cookie,'Content-Type':'application/json'},body:body && JSON.stringify(body)});
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      const result = await response.json();
      assert.equal(response.status,status,route+' '+(result.error||''));
      return result;
    };
  }
  return {client,file,password,restart:async()=>{await stop();await start();}};
}

test('legacy administrator sandbox keeps duplicate confirmations idempotent and durable',async t=>{
  const app = await installation(t);
  const admin = app.client();
  const login = ()=>admin('/api/login',{name:'admin',password:app.password});
  await login();
  const group = (await admin('/api/state')).groups[0];
  await Promise.all(['a','b','b','a'].map(id=>admin('/api/action',{type:'confirm',key:group.key,id})));
  await app.restart();
  await login();
  const snapshot = await admin('/api/state');
  assert.equal(snapshot.groups.length,1);
  assert.equal(snapshot.groups[0].status,'complete');
  assert.equal(snapshot.groups[0].total,1800);
  assert.deepEqual(snapshot.groups[0].confirmed.sort(),['a','b']);
  assert.equal(snapshot.activity.filter(a=>a.includes('Created one group summary')).length,1);
});

test('administrator and two isolated members parse, rematch, consent and restart using a mock provider', async t=>{
  let reply = {ok:true};
  let sent;
  const mock = http.createServer(async(req,res)=>{
    const buffers = [];
    for await (const chunk of req) buffers.push(chunk);
    sent = JSON.parse(Buffer.concat(buffers));
    assert.equal(req.headers.authorization,'Bearer mock-secret-123456');
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(reply)}}]}));
  });
  mock.listen(0,'127.0.0.1');
  await once(mock,'listening');
  t.after(()=>new Promise(resolve=>mock.close(resolve)));
  const app = await installation(t);
  const admin = app.client(), a = app.client(), b = app.client();
  const shared = 'example-test-password';
  const login = (client,name,password=shared)=>client('/api/login',{name,password});
  await login(admin,'admin',app.password);
  assert.equal((await a('/api/register',{name:'Anya',password:shared,role:'admin'},201)).user.role,'user');
  await b('/api/register',{name:'Bo',password:shared},201);
  for (const route of ['/api/admin','/api/state']) await a(route,undefined,403);
  for (const route of ['/api/admin/action','/api/admin/trial','/api/admin/test','/api/action']) await a(route,{},403);
  await a('/api/admin/demo-prompt',undefined,403);
  await a('/api/admin/demo-generate',{theme:'noodles'},403);
  await admin('/api/admin/demo-generate',{theme:'noodles'},400);
  const configure = body=>admin('/api/admin/action',body);
  let config = await configure({type:'provider-save',name:'Mock Café AI',model:'mock',baseUrl:'http://127.0.0.1:'+mock.address().port+'/v1',apiKey:'mock-secret-123456'});
  const id = config.providers.find(p=>p.name==='Mock Café AI').id;
  assert.ok(!JSON.stringify(config).includes('mock-secret-123456'));
  await admin('/api/admin/test',{id});
  await configure({type:'provider-select',id});
  const prompt=(await admin('/api/admin/demo-prompt')).prompt;
  const source=JSON.parse(await readFile('fixtures/enriched-demos.json','utf8'))[0];
  const generated={...source,id:'http-demo-kitchen',name:'HTTP Demo Kitchen'};
  reply={merchant:{...generated,demo:false}};
  await admin('/api/admin/demo-generate',{theme:'sambal rice'},400);
  reply={merchant:generated};
  const draft=await admin('/api/admin/demo-generate',{theme:'sambal rice'});
  assert.equal(sent.messages[0].content,prompt);
  assert.equal(JSON.parse(sent.messages[1].content).theme,'sambal rice');
  assert.deepEqual(draft.merchant,generated);
  const findMerchant=async client=>(await client('/api/my-board')).merchants.find(shop=>shop.id===generated.id);
  assert.equal(await findMerchant(a),undefined);
  await admin('/api/action',{type:'catalog-create',raw:draft.merchant});
  assert.deepEqual(await findMerchant(a),generated);
  await admin('/api/action',{type:'catalog-create',raw:draft.merchant},409);
  const system = '请用中文追问不确定的菜品。';
  await configure({type:'prompt-save',system,examples:[{input:'午餐',output:{fields:{},questions:['需要哪道菜？']}}]});
  const text = 'Demo Café 两份 Lunch Set，今天 12:30 到 12:50，每份预算 RM15。';
  const fields = {merchant:'cafe',item:'lunch',qty:2,date:'2026-12-01',earliest:'12:30',latest:'12:50',budgetPerItem:1500};
  reply = {fields,questions:[]};
  const parseBody = {text,merchant:'cafe'};
  await admin('/api/admin/trial',parseBody);
  assert.ok(JSON.stringify(sent).includes(system));
  assert.deepEqual((await admin('/api/my-board')).requests,[]);
  config = await configure({type:'prompt-publish'});
  const parsed = await a('/api/my-parse',parseBody);
  assert.equal(parsed.mode,'cloud');
  assert.ok(JSON.stringify(sent).includes(system));
  const save = (client,request)=>client('/api/my-action',{type:'save',request});
  const proposed = {...parsed.fields,minSaving:0,text};
  let aBoard = await save(a,proposed);
  const aId = aBoard.requests[0].id;
  assert.ok(aBoard.waiting[aId]);
  assert.deepEqual((await b('/api/my-board')).requests,[]);
  const bDraft = await b('/api/my-parse',parseBody);
  const bInput = {...bDraft.fields,minSaving:0,text};
  for (const [patch, reason] of [
    [{merchant:'orbit-kitchen',item:'pepper-wrap'},/Waiting for another request/],
    [{earliest:'13:00',latest:'13:10'},/windows do not overlap/],
    [{budgetTotal:2199},/超过成员预算/],
    [{minSaving:201},/minimum saving/],
  ]) {
    const blocked = await save(b,{...bInput,...patch});
    assert.equal(blocked.groups.length,0);
    const blockedId=blocked.requests[0].id;
    assert.match(blocked.waiting[blockedId],reason);
    assert.equal((await a('/api/my-board')).groups.length,0);
    await b('/api/my-action',{type:'withdraw',id:blockedId});
  }
  let bBoard = await save(b,bInput);
  const bId = bBoard.requests[0].id;
  const key = bBoard.groups[0].key;
  const confirm = (client,id,key,status=200)=>client('/api/my-action',{type:'confirm',id,key},status);
  aBoard = await a('/api/my-board');
  assert.deepEqual(aBoard.groups,bBoard.groups);
  assert.equal(aBoard.groups[0].pickup,'12:30');
  assert.ok(aBoard.groups[0].rows.every(row=>row.pay===2200 && row.saving===200));
  await b('/api/my-action',{type:'save',request:{...proposed,id:aId}},403);
  await b('/api/my-action',{type:'withdraw',id:aId},403);
  await confirm(b,aId,key,403);
  await confirm(a,aId,key);
  assert.equal((await confirm(b,bId,key)).groups[0].status,'complete');
  await app.restart();
  await a('/api/my-board',undefined,401);
  await login(a,'Anya'); await login(b,'Bo'); await login(admin,'admin',app.password);
  assert.deepEqual(await findMerchant(a),generated);
  assert.equal((await a('/api/my-board')).groups[0].status,'complete');
  const restored = await admin('/api/admin');
  assert.equal(restored.activeId,id);
  assert.equal(restored.publishedId,config.publishedId);
  assert.equal((await a('/api/my-parse',parseBody)).mode,'cloud');
  bBoard = await save(b,{...bInput,id:bId,earliest:'12:55',latest:'13:15'});
  assert.deepEqual(bBoard.groups,[]);
  assert.ok((await a('/api/my-board')).waiting[aId]);
  bBoard = await save(b,{...bInput,id:bId});
  assert.notEqual(bBoard.groups[0].key,key);
  assert.deepEqual(bBoard.groups[0].confirmed,[]);
  await b('/api/my-action',{type:'withdraw',id:bId});
  assert.ok((await a('/api/my-board')).waiting[aId]);
  await a('/api/logout',{});
  await a('/api/my-board',undefined,401);
});
