import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {newAccount} from '../auth.mjs';
import {transact} from '../board.mjs';
import {randomUUID} from 'node:crypto';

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
    let token = '';
    return async (route,body,status=200)=>{
      const response = await fetch(url+route,{method:body?'POST':'GET',headers:{Authorization:token?'Bearer '+token:'','Content-Type':'application/json'},body:body && JSON.stringify(body)});
      const result = await response.json();
      if (result.token) token = result.token;
      if (response.ok && route==='/api/logout') token = '';
      assert.equal(response.status,status,route+' '+(result.error||''));
      return result;
    };
  }
  return {client,file,password,restart:async()=>{await stop();await start();}};
}

function assistant(client) {
  return {
    view:()=>client('/api/assistant'),
    start:(merchant='evening-tea',qty=1,price=600)=>client('/api/assistant',{type:'start',merchant,item:'milk-tea',qty,price}),
    async reply(label,status=200) {
      const {chat}=await client('/api/assistant');
      const action=chat.actions.find(action=>action.label===label);
      assert.ok(action,label+' · '+chat.message);
      return client('/api/assistant',{type:'reply',id:chat.id,key:action.key},status);
    },
    async text(text) {
      const {chat}=await client('/api/assistant');
      return client('/api/assistant',{type:'reply',id:chat.id,text});
    },
  };
}

test('conversational agent uses tool loop, blocks unconfirmed writes, notifies peers, and handles fallback and legacy migration',async t=>{
  const {client,file,password,restart}=await installation(t);
  let failNext=false;
  const toolCallsSeen=[];
  const mock=http.createServer(async(req,res)=>{
    const chunks=[];
    for await (const chunk of req) chunks.push(chunk);
    const body=JSON.parse(Buffer.concat(chunks));
    if (failNext) { failNext=false; res.writeHead(503).end(); return; }
    // Independent authorization check uses response_format json_object without tools.
    if (!body.tools) {
      const payload=JSON.parse(body.messages.at(-1).content);
      const ok=/开个拼单|算我一个|同意|确认|撤回/.test(payload.user_message) && !/先别|问问|好像不错/.test(payload.user_message);
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({authorized:ok,reason:ok?'明确授权':'未明确同意'})}}]}));
      return;
    }
    const last=body.messages.at(-1);
    const ctxText=body.messages[1]?.content ?? '';
    const ctx=JSON.parse(ctxText.slice(ctxText.indexOf('{')));
    const userMsg=[...body.messages].reverse().find(m=>m.role==='user')?.content ?? '';
    const respond=(toolCall)=>{
      toolCallsSeen.push(toolCall.name);
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'',tool_calls:[{id:'c_'+toolCallsSeen.length,type:'function',function:toolCall}]}}]}));
    };
    if (last.role==='tool') {
      const toolOut=JSON.parse(last.content);
      const prevCall=body.messages.at(-2)?.tool_calls?.[0]?.function?.name;
      if (prevCall==='search_options') {
        const opts=toolOut.options ?? [];
        const refs=opts.slice(0,2).map(o=>o.ref);
        const msg=opts.length ? `查到 ${opts.length} 个方案，优先推荐 ${opts[0].store} 的 ${opts[0].product}（${opts[0].your_pay}）。` : '目前没有符合条件的拼单。';
        return respond({name:'reply_to_user',arguments:JSON.stringify({message:msg,show_refs:refs,pending_ref:refs[0]})});
      }
      if (prevCall==='check_option') {
        const q=toolOut.quote;
        const msg=q ? `${q.store}的${q.product}预计实付 ${q.your_pay}，${q.seats??'可以发起'}。需要我帮你办吗？` : `查不到了：${toolOut.detail}`;
        return respond({name:'reply_to_user',arguments:JSON.stringify({message:msg,show_refs:q?[q.ref]:[],pending_ref:q?.ref})});
      }
      const msg=toolOut.ok ? `已办好（${toolOut.done}）：${toolOut.my_order?.meaning ?? ''}。` : `未能办理：${toolOut.detail ?? toolOut.error}。`;
      return respond({name:'reply_to_user',arguments:JSON.stringify({message:msg})});
    }
    if (/先别下|好像不错/.test(userMsg)) {
      const ref=ctx.shown_options.find(o=>o.store==='宿舍茶摊')?.ref ?? ctx.shown_options[0]?.ref;
      return respond({name:'start_group',arguments:JSON.stringify({ref,user_words:userMsg})});
    }
    if (/帮我开个拼单/.test(userMsg)) {
      const ref=ctx.shown_options.findLast(o=>o.store==='宿舍茶摊' && o.kind==='发起新拼单')?.ref;
      return respond({name:'start_group',arguments:JSON.stringify({ref,user_words:'帮我开个拼单'})});
    }
    if (/无糖/.test(userMsg)) return respond({name:'search_options',arguments:JSON.stringify({sugar:'none',time:'19:30'})});
    if (/有没有人一起买/.test(userMsg)) return respond({name:'search_options',arguments:JSON.stringify({product:'奶茶',scope:'join_only'})});
    if (/多少钱/.test(userMsg)) return respond({name:'check_option',arguments:JSON.stringify({ref:ctx.shown_options[0]?.ref})});
    if (/算我一个/.test(userMsg)) return respond({name:'join_group',arguments:JSON.stringify({ref:ctx.shown_options[0]?.ref,user_words:'算我一个'})});
    if (/同意/.test(userMsg)) return respond({name:'confirm_order',arguments:JSON.stringify({user_words:'同意'})});
    if (/撤回/.test(userMsg)) return respond({name:'cancel_my_order',arguments:JSON.stringify({user_words:'撤回'})});
    return respond({name:'search_options',arguments:JSON.stringify({product:'奶茶',budget_rm:12,time:'19:00'})});
  });
  mock.listen(0,'127.0.0.1');
  await once(mock,'listening');
  t.after(()=>new Promise(resolve=>mock.close(resolve)));
  const admin=client();
  await admin('/api/login',{name:'admin',password});
  const saved=await admin('/api/admin/action',{type:'provider-save',name:'ToolMock',model:'mock-tools',
    baseUrl:'http://127.0.0.1:'+mock.address().port,apiKey:'mock-secret-key'});
  const providerId=saved.providers.at(-1).id;
  await admin('/api/admin/action',{type:'provider-select',id:providerId});

  const [a,b,c]=Array.from({length:3},()=>client());
  for (const [index,actor] of [a,b,c].entries())
    await actor('/api/register',{name:'natural-'+index,password:'test-password',whatsapp:'+1202555010'+index},201);
  const send=async (actor,text,messageId=randomUUID())=>{
    const {chat}=await actor('/api/assistant');
    const body={type:'message',id:chat?.id,revision:chat?.revision,text,messageId};
    return {body,data:await actor('/api/assistant',body)};
  };

  // Fallback on 503: explicit degradation, no writes, retry recovers.
  failNext=true;
  const degraded=await send(a,'想喝奶茶，12块以内，晚上7点拿');
  assert.equal(degraded.data.chat.modelStatus,'fallback');
  assert.match(degraded.data.chat.message,/暂时没响应|离线/);
  assert.equal((await a('/api/my-board')).requests.length,0);
  const retried=await a('/api/assistant',{type:'retry-natural',id:degraded.data.chat.id,revision:degraded.data.chat.revision,messageId:randomUUID()});
  assert.equal(retried.chat.modelStatus,'ready');
  assert.equal(retried.chat.preferences.budget,1200);
  assert.equal(retried.chat.preferences.time,'19:00');

  // Revise constraints -> retains budget & quantity.
  const second=await send(a,'还是喝无糖，晚半小时也没事');
  assert.deepEqual(second.data.chat.preferences,{product:'奶茶',time:'19:30',sugar:'none',budget:1200});

  // Hesitation and mild praise must NOT write even if the model attempts start_group.
  await send(a,'宿舍那家听着不错，先别下，我问问室友');
  assert.equal((await a('/api/my-board')).requests.length,0);
  await send(a,'这个好像不错');
  assert.equal((await a('/api/my-board')).requests.length,0);

  // Explicit authorization writes once; replay is idempotent.
  const started=await send(a,'室友说行，帮我开个拼单');
  assert.equal((await a('/api/my-board')).requests.length,1);
  assert.equal((await a('/api/my-board')).requests[0].merchant,'residence-milk-tea');
  await a('/api/assistant',started.body);
  assert.equal((await a('/api/my-board')).requests.length,1);

  // B searches, checks price (no write), then joins; C tries to join the same now-full order.
  const foundB=await send(b,'今晚有没有人一起买奶茶？');
  assert.equal(foundB.data.chat.history.at(-1).cards[0].type,'join');
  assert.doesNotMatch(JSON.stringify(foundB.data.chat),/1202555010/);
  await send(b,'宿舍那个多少钱？');
  assert.equal((await b('/api/my-board')).requests.length,0);
  await send(c,'今晚有没有人一起买奶茶？');
  const joinedB=await send(b,'可以，算我一个');
  assert.equal((await b('/api/my-board')).requests.length,1);
  assert.equal(joinedB.data.chat.status.state,'waiting_partner_confirmation');
  await b('/api/assistant',joinedB.body);
  assert.equal((await b('/api/my-board')).requests.length,1);

  // C's stale join fails because B already took the seat.
  const staleC=await send(c,'可以，算我一个');
  assert.equal((await c('/api/my-board')).requests.length,0);
  assert.match(staleC.data.chat.message,/已满|名额|未能办理/);

  // A proactively receives a join notice without asking, then confirms.
  const aBeforeConfirm=await a('/api/assistant');
  assert.ok(aBeforeConfirm.chat.history.some(e=>e.role==='notice' && e.kind==='needs-confirmation'));
  const confirmed=await send(a,'好的，同意');
  assert.equal(confirmed.data.chat.matched,true);
  const bAfterConfirm=await b('/api/assistant');
  assert.equal(bAfterConfirm.chat.matched,true);
  assert.ok(bAfterConfirm.chat.history.some(e=>e.role==='notice' && e.kind==='complete'));
  assert.equal(confirmed.data.matches[0].key,bAfterConfirm.matches[0].key);
  assert.deepEqual((await c('/api/assistant')).matches,[]);
  const state=JSON.parse(await readFile(file,'utf8'));
  assert.equal(state.members.demo.requests.length,2);
  assert.equal(state.members.demo.groups.filter(g=>g.status==='complete').length,1);

  // Legacy button session migrates cleanly to natural chat when user sends a free-text message.
  const d=client();
  await d('/api/register',{name:'legacy-migrator',password:'test-password',whatsapp:'+12025550109'},201);
  const startedLegacy=await d('/api/assistant',{type:'start',merchant:'evening-tea',item:'milk-tea',qty:1,price:600});
  assert.equal(startedLegacy.chat.workflow,undefined);
  const migrated=await d('/api/assistant',{type:'message',id:startedLegacy.chat.id,text:'今晚有没有人一起买奶茶？',messageId:randomUUID()});
  assert.equal(migrated.chat.workflow,'natural');
  assert.ok(migrated.chat.history.some(e=>e.role==='notice' && e.kind==='migrated'));

  // Host withdrawal while joiner is waiting notifies the joiner and cleans up their join request.
  await send(c,'想喝奶茶，12块以内，晚上7点拿');
  await send(c,'还是喝无糖，晚半小时也没事');
  await send(c,'帮我开个拼单');
  assert.equal((await c('/api/my-board')).requests.length,1);
  await send(d,'今晚有没有人一起买奶茶？');
  await send(d,'可以，算我一个');
  assert.equal((await d('/api/my-board')).requests.length,1);
  await send(c,'帮我撤回');
  assert.equal((await c('/api/my-board')).requests.length,0);
  const dAfterHostLeft=await d('/api/assistant');
  assert.ok(dAfterHostLeft.chat.history.some(e=>e.role==='notice' && e.kind==='host-left'));
  // Pre-upgrade saved legacy session (workflow: undefined) auto-migrates on login.
  const e=client();
  const regE=await e('/api/register',{name:'pre-upgrade-user',password:'test-password',whatsapp:'+12025550110'},201);
  await e('/api/assistant',{type:'start',merchant:'evening-tea',item:'milk-tea',qty:1,price:600});
  const onDisk=JSON.parse(await readFile(file,'utf8'));
  delete onDisk.assistant[regE.user.id].workflow;
  await writeFile(file,JSON.stringify(onDisk));
  await restart();
  await e('/api/login',{name:'pre-upgrade-user',password:'test-password'});
  const autoMigrated=await e('/api/assistant');
  assert.equal(autoMigrated.chat.workflow,'natural');
  assert.equal(autoMigrated.chat.version,2);
  assert.ok(autoMigrated.chat.history.some(entry=>entry.role==='notice' && entry.kind==='migrated'));
});

test('assistant calls the saved model, validates suggestions, retries and isolates the two conversations',async t=>{
  const inputs=[];
  const mock=http.createServer(async(req,res)=>{
    const buffers=[];
    for await (const chunk of req) buffers.push(chunk);
    const payload=JSON.parse(Buffer.concat(buffers));
    const input=JSON.parse(payload.messages.at(-1).content);
    inputs.push({input,model:payload.model,authorized:req.headers.authorization==='Bearer assistant-mock-key'});
    if (input.text==='接口重试测试' && inputs.filter(entry=>entry.input.text===input.text).length===1) {
      res.writeHead(503).end();
      return;
    }
    const time=input.platform.actions.find(action=>action.label==='18:30');
    const message=input.text==='接口重试测试'?'模型重试成功，请选时段。':
      input.interpret?'模型理解了你的回复。':`模型已读取你的 ${input.platform.selected.quantity} 件商品。`;
    const reply={message,choice:input.text==='放学六点半拿'?time?.ref:'fake',
      suggestions:[time?.ref,'not-a-platform-action']};
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(reply)}}]}));
  });
  mock.listen(0,'127.0.0.1');
  await once(mock,'listening');
  t.after(()=>new Promise(resolve=>mock.close(resolve)));
  const app=await installation(t);
  const admin=app.client(), aClient=app.client(), bClient=app.client();
  const password='model-test-password';
  await admin('/api/login',{name:'admin',password:app.password});
  const config=await admin('/api/admin/action',{type:'provider-save',name:'Saved model',
    model:'chat-mock',baseUrl:'http://127.0.0.1:'+mock.address().port,apiKey:'assistant-mock-key'});
  assert.equal(config.activeId,null);
  assert.equal(config.assistantProviderId,config.providers.find(provider=>provider.name==='Saved model').id);
  await aClient('/api/register',{name:'ModelA',password,whatsapp:'+60123456791'},201);
  await bClient('/api/register',{name:'ModelB',password,whatsapp:'+60123456792'},201);
  const a=assistant(aClient), b=assistant(bClient);
  const first=await a.start('evening-tea',2);
  const second=await b.start();
  assert.match(first.chat.message,/模型已读取你的 2 件/);
  assert.match(second.chat.message,/模型已读取你的 1 件/);
  assert.notEqual(first.chat.id,second.chat.id);
  assert.equal(first.chat.actions[0].label,'18:30');
  assert.equal(first.chat.actions.some(action=>action.label==='not-a-platform-action'),false);
  await bClient('/api/assistant',{type:'reply',id:first.chat.id,text:'越权'},409);
  const failure=await a.text('接口重试测试');
  assert.equal(failure.chat.modelStatus,'error');
  assert.equal(failure.chat.retryText,'接口重试测试');
  assert.ok(failure.chat.actions.some(action=>action.label==='18:30'));
  const retried=await aClient('/api/assistant',{type:'retry-model',id:first.chat.id});
  assert.equal(retried.chat.modelStatus,'ready');
  assert.equal(retried.chat.message,'模型重试成功，请选时段。');
  const reply=await a.text('放学六点半拿');
  assert.ok(reply.chat.history.some(entry=>entry.text.includes('放学六点半拿')));
  assert.equal((await aClient('/api/my-board')).requests[0].earliest,'18:30');
  assert.equal((await bClient('/api/my-board')).requests.length,0);
  assert.ok(!JSON.stringify((await b.view()).chat).includes('放学六点半拿'));
  assert.ok(inputs.every(entry=>entry.authorized && entry.model==='chat-mock'));
  assert.ok(!JSON.stringify(inputs).includes('+60123456791'));
  const bInput=inputs.find(entry=>entry.input.platform.selected.quantity===1).input;
  assert.ok(!JSON.stringify(bInput).includes('接口重试测试'));
  await app.restart();
  await aClient('/api/login',{name:'ModelA',password});
  assert.deepEqual((await a.view()).chat.history,reply.chat.history);
});

test('waiting list classifies live requests, stages a join, and removes matched, withdrawn and expired rows',async t=>{
  const app=await installation(t);
  const clients=Array.from({length:4},()=>app.client());
  const password='waiting-test-password';
  const numbers=['+60123456791','+60123456792','+60123456793','+60123456794'];
  await Promise.all(clients.map((client,i)=>client('/api/register',{name:'List'+i,password,whatsapp:numbers[i]},201)));
  const [a,b,c,d]=clients.map(assistant);
  await c.start('courtyard-tea',1,650);
  await c.reply('18:30');
  await d.start('courtyard-tea',1,650);
  await d.reply('19:00');
  await a.start('evening-tea',2);
  await a.reply('18:30');
  await b.start();
  await b.reply('18:30');
  const initial=await a.view();
  const same=initial.waiting.find(row=>row.shop==='暮色茶铺' && !row.mine);
  const other=initial.waiting.find(row=>row.shop==='庭院茶屋' && row.earliest==='18:30');
  assert.equal(same.status,'amount');
  assert.equal(same.gap,200);
  assert.equal(other.status,'ready');
  assert.equal(other.sameTime,true);
  assert.equal(other.category,'奶茶');
  assert.ok(numbers.every(number=>!JSON.stringify(initial.waiting).includes(number)));
  const details=await clients[0]('/api/assistant',{type:'waiting-detail',id:initial.chat.id,target:other.id});
  assert.match(details.chat.message,/经典奶茶 改为 乌龙奶茶.*RM15.00/);
  await a.reply('加入此拼单');
  assert.equal((await a.view()).matches.length,0);
  const joined=await a.reply('确认加入');
  assert.equal(joined.matches[0].shop,'庭院茶屋');
  assert.ok(!joined.waiting.some(row=>row.id===other.id));
  const bOrder=(await clients[1]('/api/my-board')).requests[0].id;
  await clients[1]('/api/my-action',{type:'withdraw',id:bOrder});
  assert.ok(!(await a.view()).waiting.some(row=>row.id===bOrder));
  const saved=JSON.parse(await readFile(app.file,'utf8'));
  transact(saved.members.demo,{type:'clock',now:'2026-12-01T19:05'});
  await writeFile(app.file,JSON.stringify(saved));
  await app.restart();
  await clients[0]('/api/login',{name:'List0',password});
  assert.deepEqual((await a.view()).waiting,[]);
});

test('AI chat releases the other member’s contact to confirmed order participants only',async t=>{
  const app=await installation(t);
  const clients=Array.from({length:4},()=>app.client());
  const numbers=['+60123456781','+60123456782','+60123456783','+60123456784'];
  const password='tea-test-password';
  await clients[0]('/api/register',{name:'TeaOne',password},400);
  await clients[0]('/api/register',{name:'TeaOne',password,whatsapp:'0123456781'},400);
  await Promise.all(clients.map((client,i)=>client('/api/register',{name:'Tea'+i,password,whatsapp:numbers[i]},201)));
  const [a,b,other,outsider]=clients.map(assistant);
  assert.equal((await other.start('courtyard-tea',1,650)).chat.message,'你想几点取货？');
  await other.reply('18:30');
  const started=await a.start('evening-tea',2);
  assert.deepEqual(started.chat.actions.filter(action=>action.type==='time').map(action=>action.label),['18:00','18:30','19:00']);
  const alone=await a.text('我想晚上6点半取货');
  assert.match(alone.chat.message,/还差 1 人/);
  const recommended=await a.reply('查看推荐');
  assert.match(recommended.chat.actions.find(action=>action.type==='switch').details,/经典奶茶 → 乌龙奶茶.*18:30.*RM15.00/);
  await a.reply('继续等这家');
  assert.match((await a.view()).chat.message,/已保留原店/);

  await b.start();
  await b.reply('18:30');
  const blocked=await a.view();
  assert.match(blocked.chat.message,/人数已凑齐.*还差 RM2.00/);
  assert.match(blocked.chat.actions.find(action=>action.type==='addon').details,/RM2.00.*加购后达标.*RM14.00/);
  await a.reply('茶冻');
  assert.deepEqual((await b.view()).matches,[]);
  assert.ok(!JSON.stringify(await clients[0]('/api/my-board')).includes(numbers[1]));
  assert.ok(!JSON.stringify((await a.view()).waiting).includes(numbers[1]));
  const done=await a.reply('确认加购');
  assert.equal(done.chat.matched,true);
  const [match]=done.matches;
  assert.equal(match.shop,'暮色茶铺');
  assert.equal(match.pickup,'18:30');
  assert.equal(match.total,2000);
  assert.deepEqual(match.contacts,[{nickname:'Tea1',whatsapp:numbers[1]}]);
  assert.equal((await other.view()).matches.length,0);
  assert.deepEqual((await outsider.view()).matches,[]);
  assert.ok(!JSON.stringify(await clients[3]('/api/my-board?key='+match.key)).includes(numbers[1]));
  assert.deepEqual((await b.view()).matches[0].contacts,[{nickname:'Tea0',whatsapp:numbers[0]}]);
  assert.deepEqual((await clients[0]('/api/my-board')).groups[0].contacts,match.contacts);
  await app.restart();
  await clients[0]('/api/login',{name:'Tea0',password});
  assert.deepEqual((await a.view()).matches[0].contacts,match.contacts);
  const state=JSON.parse(await readFile(app.file,'utf8'));
  const peer=state.accounts.find(account=>account.name==='Tea1');
  delete peer.whatsapp;
  await writeFile(app.file,JSON.stringify(state));
  await app.restart();
  await clients[0]('/api/login',{name:'Tea0',password});
  await clients[1]('/api/login',{name:'Tea1',password});
  assert.deepEqual((await a.view()).matches[0].contacts,[{nickname:'Tea1'}]);
  assert.deepEqual((await b.view()).matches[0].contacts,[{nickname:'Tea0',whatsapp:numbers[0]}]);
  await clients[1]('/api/whatsapp',{whatsapp:numbers[1]});
  assert.deepEqual((await a.view()).matches[0].contacts,match.contacts);
});

test('legacy binding gates orders, and offer selection rejects stale quotes before applying changes',async t=>{
  const app=await installation(t);
  const aClient=app.client(), bClient=app.client(), admin=app.client();
  const password='legacy-test-password';
  await bClient('/api/register',{name:'Current',password,whatsapp:'+60123456783'},201);
  const state=JSON.parse(await readFile(app.file,'utf8'));
  state.accounts.push(await newAccount('Earlier',password,'user'));
  await writeFile(app.file,JSON.stringify(state));
  await app.restart();
  const loggedIn=await aClient('/api/login',{name:'Earlier',password});
  assert.equal(loggedIn.user.whatsappBound,false);
  assert.deepEqual((await aClient('/api/assistant')).matches,[]);
  await aClient('/api/my-action',{type:'save',request:{}},403);
  await aClient('/api/whatsapp',{whatsapp:'0123456782'},400);
  const bound=await aClient('/api/whatsapp',{whatsapp:'+60 12-345 6782'});
  assert.equal(bound.user.whatsappBound,true);
  assert.ok(!JSON.stringify(await aClient('/api/me')).includes('+60123456782'));
  await bClient('/api/login',{name:'Current',password});
  await admin('/api/login',{name:'admin',password:app.password});
  const a=assistant(aClient), b=assistant(bClient);
  const shop=(await a.view()).merchants.find(shop=>shop.id==='courtyard-tea');
  const rule={scope:'group',thresholdBasis:'eligible-subtotal',threshold:0,eligible:['milk-tea'],
    start:'2026-12-01T12:00',end:'2026-12-01T19:30',stack:false};
  shop.offers=[
    {...rule,id:'discount',name:'满减',discount:500,cap:500},
    {...rule,id:'delivery',name:'免配送费',type:'fee-waiver'},
  ];
  const update=()=>admin('/api/action',{type:'catalog',raw:shop});
  await update();
  await a.start(shop.id,1,650);
  await a.reply('18:30');
  await b.start(shop.id,1,650);
  await b.reply('18:30');
  assert.match((await a.view()).chat.message,/满减的预计实付最低/);
  const pending=await a.reply('免配送费');
  assert.match(pending.chat.message,/RM6.50/);
  assert.deepEqual((await b.view()).matches,[]);
  shop.items[0].price=700;
  await update();
  await aClient('/api/assistant',{type:'reply',id:pending.chat.id,key:pending.chat.actions.find(action=>action.type==='confirm').key},409);
  assert.deepEqual((await b.view()).matches,[]);
  await a.reply('免配送费');
  const complete=await a.reply('确认优惠');
  const [match]=complete.matches;
  assert.equal(match.offer,'免配送费');
  assert.equal(match.total,1400);
  assert.deepEqual(match.contacts,[{nickname:'Current',whatsapp:'+60123456783'}]);
  assert.equal((await a.view()).chat.matched,true);
  assert.equal((await a.view()).merchants.find(m=>m.id===shop.id).items[0].stock,58);
});

test('approved store switch rechecks aggregate stock and preserves the original order when unavailable',async t=>{
  const app=await installation(t);
  const aClient=app.client(), bClient=app.client(), admin=app.client();
  const password='switch-test-password';
  await aClient('/api/register',{name:'Original',password,whatsapp:'+60123456786'},201);
  await bClient('/api/register',{name:'Waiting',password,whatsapp:'+60123456787'},201);
  await admin('/api/login',{name:'admin',password:app.password});
  const a=assistant(aClient), b=assistant(bClient);
  await b.start('courtyard-tea',1,650);
  await b.reply('18:30');
  await a.start('evening-tea',2);
  await a.reply('18:30');
  const recommendation='庭院茶屋 · 乌龙奶茶';
  await a.reply('查看推荐');
  const pending=await a.reply(recommendation);
  const shop=(await a.view()).merchants.find(shop=>shop.id==='courtyard-tea');
  const update=stock=>{
    shop.items[0].stock=stock;
    return admin('/api/action',{type:'catalog',raw:shop});
  };
  await update(2);
  await aClient('/api/assistant',{type:'reply',id:pending.chat.id,key:pending.chat.actions.find(action=>action.type==='confirm').key},409);
  assert.equal((await aClient('/api/my-board')).requests[0].merchant,'evening-tea');
  assert.deepEqual((await b.view()).matches,[]);
  await update(3);
  await a.reply('返回选择');
  const selected=await a.reply(recommendation);
  assert.match(selected.chat.message,/确认换到/);
  const done=await a.reply('确认换店');
  assert.equal(done.matches[0].shop,'庭院茶屋');
  assert.equal((await b.view()).matches[0].key,done.matches[0].key);
  assert.equal(done.merchants.find(m=>m.id===shop.id).items[0].stock,0);
});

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
  assert.equal((await a('/api/register',{name:'Anya',password:shared,role:'admin',whatsapp:'+60123456781'},201)).user.role,'user');
  await b('/api/register',{name:'Bo',password:shared,whatsapp:'+60123456782'},201);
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
