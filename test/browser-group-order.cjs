const assert = require('node:assert/strict');
const http = require('node:http');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const root = resolve(__dirname,'..');
const realModel = process.env.CAMPUS_BROWSER_REAL_MODEL === '1';
const names = ['CampusTestA','CampusTestB','CampusTestC'];
const numbers = ['+12025550101','+12025550102','+12025550103'];
const secret = 'campus-local-browser-test';

function playwright() {
  try { return require('playwright'); }
  catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND' || !process.env.USERPROFILE) throw error;
    return require(join(process.env.USERPROFILE,'.cache','codex-runtimes','codex-primary-runtime',
      'dependencies','node','node_modules','playwright'));
  }
}

function startMockModel() {
  let failOnce = true;
  let seq = 0;
  const server = http.createServer(async(req,res)=>{
    const chunks=[];
    for await (const chunk of req) chunks.push(chunk);
    const body=JSON.parse(Buffer.concat(chunks));
    if (failOnce) {
      failOnce = false;
      res.writeHead(503).end();
      return;
    }
    if (!body.tools) {
      const payload=JSON.parse(body.messages.at(-1).content);
      const ok=/建个拼单|算我一份|同意|撤回|开团/.test(payload.user_message) && !/先别|问一下|多少钱|哪家/.test(payload.user_message);
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({authorized:ok,reason:ok?'明确授权':'未授权'})}}]}));
      return;
    }
    const last=body.messages.at(-1);
    const ctxText=body.messages[1]?.content ?? '';
    const ctx=JSON.parse(ctxText.slice(ctxText.indexOf('{')));
    const userMsg=[...body.messages].reverse().find(m=>m.role==='user')?.content ?? '';
    const respond=toolCall=>{
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'',tool_calls:[{id:'m_'+(++seq),type:'function',function:toolCall}]}}]}));
    };
    if (last.role==='tool') {
      const out=JSON.parse(last.content);
      const prev=body.messages.at(-2)?.tool_calls?.[0]?.function?.name;
      if (prev==='search_options') {
        const opts=out.options ?? [];
        const refs=opts.slice(0,2).map(o=>o.ref);
        let msg='目前没有符合条件的拼单。';
        if (opts.length>=2) {
          msg=`找到 ${opts.length} 个选择：${opts[0].store}的${opts[0].product}（${opts[0].your_pay}）最便宜，比${opts[1].store}的${opts[1].product}（${opts[1].your_pay}）便宜 RM1.00。你更想选哪家？`;
        } else if (opts.length===1) {
          msg=`找到 ${opts[0].store} 的${opts[0].product}（${opts[0].pickup_time} 取货，${opts[0].your_pay}），${opts[0].reason}。要我核对或办理吗？`;
        }
        return respond({name:'reply_to_user',arguments:JSON.stringify({message:msg,show_refs:refs,pending_ref:refs.length===1?refs[0]:undefined})});
      }
      if (prev==='check_option') {
        const q=out.quote;
        const msg=q ? `已核对：${q.store}的${q.product}，${q.pickup_time} 取货，你预计付 ${q.your_pay}（${q.seats??'可发起'}）。确定要加入吗？` : `无法核对：${out.detail}`;
        return respond({name:'reply_to_user',arguments:JSON.stringify({message:msg,show_refs:q?[q.ref]:[],pending_ref:q?.ref})});
      }
      const msg=out.ok ? `已经办好：${out.my_order?.meaning ?? out.done}。` : `未能办理：${out.detail ?? out.error}。`;
      return respond({name:'reply_to_user',arguments:JSON.stringify({message:msg})});
    }
    if (/先别急着|问一下室友/.test(userMsg)) {
      return respond({name:'reply_to_user',arguments:JSON.stringify({message:'好的，先不帮你下单。问完室友随时告诉我。'})});
    }
    if (/建个拼单|帮我开团/.test(userMsg)) {
      const wantDorm=/宿舍/.test(userMsg);
      const matching=ctx.shown_options.filter(o=>o.kind==='发起新拼单' && (wantDorm?o.store.includes('宿舍'):o.store.includes('图书馆')));
      const target=matching.findLast(o=>o.pickup_time===ctx.conditions.pickup_time) ?? matching.at(-1) ??
        ctx.shown_options.findLast(o=>o.kind==='发起新拼单');
      return respond({name:'start_group',arguments:JSON.stringify({ref:target?.ref,user_words:wantDorm?'建个拼单':'帮我开团'})});
    }
    if (/无糖/.test(userMsg)) return respond({name:'search_options',arguments:JSON.stringify({sugar:'none',time:'19:30'})});
    if (/有同学在拼|有没有人一起|还有别人开团/.test(userMsg)) return respond({name:'search_options',arguments:JSON.stringify({product:'奶茶',scope:'join_only'})});
    if (/多少钱/.test(userMsg)) {
      const opt=ctx.shown_options.findLast(o=>o.kind==='加入已有拼单') ?? ctx.shown_options[0];
      return respond({name:'check_option',arguments:JSON.stringify({ref:opt?.ref})});
    }
    if (/算我一份/.test(userMsg)) {
      const opt=ctx.shown_options.findLast(o=>o.kind==='加入已有拼单') ?? ctx.shown_options[0];
      return respond({name:'join_group',arguments:JSON.stringify({ref:opt?.ref,user_words:'算我一份'})});
    }
    if (/同意/.test(userMsg)) return respond({name:'confirm_order',arguments:JSON.stringify({user_words:'同意'})});
    if (/撤回/.test(userMsg)) return respond({name:'cancel_my_order',arguments:JSON.stringify({user_words:'撤回'})});
    if (/图书馆/.test(userMsg)) return respond({name:'search_options',arguments:JSON.stringify({product:'奶茶',merchant:'图书馆茶摊',time:'19:30',budget_rm:12})});
    return respond({name:'search_options',arguments:JSON.stringify({product:'奶茶',budget_rm:12,time:'19:00'})});
  });
  return server;
}

// 只看本站的 cookie：环境里的代理/扩展可能塞进第三方 cookie，那与本站无关。
const appCookies = async context => (await context.cookies()).filter(cookie => /localhost|127\.0\.0\.1/.test(cookie.domain));
async function run() {
  const directory = mkdtempSync(join(tmpdir(),'campus-group-order-browser-'));
  const stateFile = join(directory,'board.json');
  let child, context, mockServer;
  try {
    const {seed} = await import('../board.mjs');
    const {initialBoard} = await import('../member-board.mjs');
    const {initialAgent, assistantProvider} = await import('../agent.mjs');
    const {store} = await import('../auth.mjs');
    const legacy = seed();
    let agent;
    if (realModel) {
      ({agent} = JSON.parse(readFileSync(store,'utf8')));
      assert.ok(assistantProvider(agent)?.apiKey,'No configured assistant model with an API key');
    } else {
      mockServer = startMockModel();
      mockServer.listen(0,'127.0.0.1');
      await once(mockServer,'listening');
      agent = initialAgent();
      agent.providers = [{id:'mock',name:'MockTools',baseUrl:'http://127.0.0.1:'+mockServer.address().port,model:'mock-tools',enabled:true,apiKey:'mock-browser-key'}];
      agent.activeId = 'mock';
    }
    writeFileSync(stateFile,JSON.stringify({legacy,accounts:[],members:initialBoard(legacy),agent}),{mode:0o600});

    child = spawn(process.execPath,['server.mjs'],{cwd:root,windowsHide:true,
      env:{...process.env,PORT:'0',CAMPUS_STATE:stateFile,CAMPUS_AUTH_DIAGNOSTICS:'1',CAMPUS_AGENT_TRACE:'1'},
      stdio:['ignore','pipe','inherit']});
    const [startup] = await once(child.stdout,'data');
    const url = String(startup).trim().split(' ').at(-1);
    const stdout = [];
    child.stdout.on('data',chunk=>stdout.push(String(chunk)));
    const executablePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(path=>path && existsSync(path));
    context = await playwright().chromium.launchPersistentContext(join(directory,'chrome-profile'),{
      executablePath,headless:process.env.CAMPUS_BROWSER_HEADLESS === '1' || process.argv.includes('--headless'),viewport:{width:1280,height:920},locale:'zh-CN',
    });
    const a = context.pages()[0] ?? await context.newPage();
    const b = await context.newPage();
    const c = await context.newPage();
    assert.equal(a.context(),b.context());
    const errors = [];
    for (const page of [a,b,c]) {
      page.setDefaultTimeout(20000);
      page.on('pageerror',error=>errors.push(error.message));
    }
    const button = (scope,name) => scope.getByRole('button',{name,exact:true});
    const account = (page,name) => page.locator('#account').getByText(name,{exact:true});
    const thread = page => page.locator('#chat-thread');

    async function register(page,index) {
      await page.goto(url);
      await button(page,'注册账号').click();
      await page.getByLabel('用户名').fill(names[index]);
      await page.getByLabel('密码',{exact:true}).fill(secret);
      await page.getByLabel('WhatsApp 号码').fill(numbers[index]);
      await button(page,'注册并登录').click();
      await account(page,names[index]).waitFor();
      await page.locator('#chat-input').waitFor();
    }
    async function api(page,path,body) {
      return page.evaluate(async({path,body})=>{
        const {sessionFetch}=await import('/session.mjs');
        const response=await sessionFetch('/api/'+path,body);
        return {status:response.status,cache:response.headers.get('Cache-Control'),data:await response.json()};
      },{path,body});
    }
    async function message(page,text,{expectStatus='ready',retry=true}={}) {
      await page.locator('#chat-input').fill(text);
      const response = page.waitForResponse(value=>value.url()===url+'/api/assistant' &&
        value.request().method()==='POST' && value.request().postDataJSON()?.text===text,{timeout:60000});
      await page.locator('#chat-form button[type=submit]').click();
      const received=await response;
      const payload=await received.json();
      if(received.status()===409 && retry) {
        await page.waitForFunction(()=>!document.querySelector('#chat-input').disabled);
        return message(page,text,{expectStatus,retry:false});
      }
      assert.equal(received.status(),200);
      assert.equal(payload.chat.modelStatus,expectStatus);
      await page.waitForFunction(expected=>[...document.querySelectorAll('#chat-thread .user-bubble')]
        .some(bubble=>bubble.textContent.normalize('NFKC')===expected),text.normalize('NFKC'));
      return {data:payload,sent:received.request().postDataJSON()};
    }
    async function checkout(page, op, {dorm='LY1',willPickup='no',cancelFirst=false}={}) {
      const trigger=page.locator(`[data-card-op="${op}"]`).last();
      const dialog=page.locator('#checkout-dialog');
      await trigger.click();
      await dialog.waitFor();
      if (op!=='confirm') assert.equal(await dialog.locator('[name=dorm]').count(),1);
      assert.equal(await dialog.locator('[name=time]').inputValue(),'');
      if (cancelFirst) {
        const before=(await api(page,'my-board')).data.requests.length;
        await button(dialog,'返回').click();
        await dialog.waitFor({state:'hidden'});
        assert.equal((await api(page,'my-board')).data.requests.length,before);
        await trigger.click();
      }
      const time=await dialog.locator('[name=time] option').nth(1).getAttribute('value');
      await dialog.locator('[name=time]').selectOption(time);
      if (op!=='confirm') await dialog.locator('[name=dorm]').selectOption(dorm);
      const willingness=dialog.locator('[name=willPickup]');
      if (await willingness.count()) await willingness.selectOption(willPickup);
      const response = page.waitForResponse(value=>value.url()===url+'/api/assistant' &&
        value.request().method()==='POST' && value.request().postDataJSON()?.action?.op===op);
      await button(dialog,'确认提交').click();
      const received=await response;
      assert.equal(received.status(),200);
      return {data:await received.json(),sent:received.request().postDataJSON()};
    }

    async function closeMatch(page) {
      const dialog=page.locator('#match-dialog');
      if (await dialog.isVisible()) await button(dialog,'关闭').click();
    }
    async function waitMatch(page,peer) {
      const dialog=page.locator('#match-dialog');
      await dialog.waitFor();
      const text=await dialog.innerText();
      assert.ok(text.includes(names[peer]),'Order details should show partner nickname');
      assert.ok(text.includes(numbers[peer]),'Order details should show partner WhatsApp');
      const address=await dialog.getByRole('link',{name:'在 WhatsApp 联系',exact:true}).getAttribute('href');
      assert.equal(address,'https://wa.me/'+numbers[peer].slice(1),'Order details should link to partner WhatsApp');
    }

    // 1. Register A, B, C in the same persistent Chrome profile and verify tab isolation.
    await register(a,0);
    await register(b,1);
    await register(c,2);
    await Promise.all([a.reload(),b.reload()]);
    await Promise.all([account(a,names[0]).waitFor(),account(b,names[1]).waitFor()]);
    const [identityA,identityB]=await Promise.all([api(a,'me'),api(b,'me')]);
    assert.deepEqual([identityA.data.user.name,identityB.data.user.name],names.slice(0,2));
    assert.equal(identityA.cache,'no-store');
    assert.deepEqual(await appCookies(context),[]);
    console.log('PASS 同浏览器配置文件双标签页分别保持 A/B 身份，刷新后一致。');

    // 2. Fallback check in non-real-model mode (503 on first turn -> explicit degradation -> retry recovers).
    const firstText='我想买一杯奶茶，预算最多十二块，晚上七点取货。';
    let first;
    if (!realModel) {
      const degraded=await message(a,firstText,{expectStatus:'fallback'});
      assert.match(await a.locator('#model-status').innerText(),/本轮模型降级/);
      assert.equal((await api(a,'my-board')).data.requests.length,0);
      const retryResp=a.waitForResponse(v=>v.url()===url+'/api/assistant' && v.request().postDataJSON()?.type==='retry-natural',{timeout:30000});
      await a.locator('[data-natural-retry]').click();
      const retried=await (await retryResp).json();
      assert.equal(retried.chat.modelStatus,'ready');
      first={data:retried};
      console.log('PASS 降级测试：模型 503 时明确提示降级、未写入订单，且点击重试后恢复正常。');
    } else {
      first=await message(a,firstText);
    }
    assert.equal(first.data.chat.preferences.budget,1200);
    assert.equal(first.data.chat.preferences.time,'19:00');
    assert.equal((await api(a,'my-board')).data.requests.length,0);

    // 3. Revise to sugar-free & +30min, ask which is better value.
    const reviseText='算了我要无糖的，晚三十分钟取也行，哪家更划算？';
    const revised=await message(a,reviseText);
    assert.equal(revised.data.chat.preferences.budget,1200);
    assert.equal(revised.data.chat.preferences.sugar,'none');
    assert.equal(revised.data.chat.preferences.time,'19:00');
    assert.equal(revised.data.chat.requirements.constraints.time.latest,'19:30');
    assert.match(revised.data.chat.message,/图书馆|宿舍/);
    assert.match(revised.data.chat.message,/RM|元|块/);
    assert.equal((await api(a,'my-board')).data.requests.length,0);

    // 4. Hesitation: prefer dorm shop, ask roommate first -> MUST NOT write.
    const hesitateText='宿舍那家听起来挺好，先别急着下单，我问一下室友。';
    await message(a,hesitateText);
    assert.equal((await api(a,'my-board')).data.requests.length,0,'Hesitation must not create any order');

    // 5. Explicit authorization -> creates exactly 1 dorm-shop sugar-free 19:30 order; replay is idempotent.
    const startText='室友说可以，就选宿舍那家，麻烦帮我建个拼单吧。';
    await message(a,startText);
    assert.equal((await api(a,'my-board')).data.requests.length,0);
    const started=await checkout(a,'start',{cancelFirst:true});
    const boardA1=(await api(a,'my-board')).data;
    assert.equal(boardA1.requests.length,1);
    assert.equal(boardA1.requests[0].merchant,'residence-milk-tea');
    assert.equal(boardA1.requests[0].item,'sugar-free');
    assert.ok(boardA1.requests[0].earliest>='19:00' && boardA1.requests[0].earliest<='19:30');
    assert.equal(boardA1.requests[0].budgetTotal,1200);
    assert.equal(boardA1.requests[0].dorm,'LY1');
    assert.equal(boardA1.requests[0].deliveryClass,1);
    const replayedStart=await api(a,'assistant',started.sent);
    assert.equal(replayedStart.status,200);
    assert.equal((await api(a,'my-board')).data.requests.length,1,'Replaying start must remain idempotent');
    console.log(`PASS ${realModel?'真实模型':'模拟模型'}完成自然查询、改条件比价、犹豫不写入、授权建单及幂等重放。`);

    // 6. B searches open milk tea orders, checks price (no write), then joins; C also searches before B joins.
    const bSearch=await message(b,'晚上有同学在拼奶茶吗？');
    assert.match(bSearch.data.chat.message,/宿舍/);
    assert.ok(!numbers.some(n=>JSON.stringify(bSearch.data).includes(n)),'No phone numbers before completion');
    await message(c,'晚上有同学在拼奶茶吗？');
    const bQuote=await message(b,'我想跟宿舍茶摊那一单，我要付多少钱？');
    assert.match(bQuote.data.chat.message,/RM\s*9\.5|9\.50|九块五|9\.5/);
    assert.equal((await api(b,'my-board')).data.requests.length,0,'Asking price must not create an order');
    await b.setViewportSize({width:390,height:844});
    await message(b,'价格合适，算我一份吧。');
    const bJoin=await checkout(b,'join');
    assert.equal((await api(b,'my-board')).data.requests.length,1);
    assert.equal(bJoin.data.chat.status.state,'waiting_partner_confirmation');
    assert.equal((await api(b,'assistant',bJoin.sent)).status,200);
    assert.equal((await api(b,'my-board')).data.requests.length,1,'Replaying join must remain idempotent');

    // 7. C tries to join the already-occupied order -> rejected, 0 orders for C.
    const cStale=await message(c,'价格合适，算我一份吧。');
    assert.equal((await api(c,'my-board')).data.requests.length,0,'Third user must not overwrite full seat');
    assert.ok(!cStale.data.chat.matched);

    // 8. A proactively receives join notice without asking, then confirms in natural chat.
    await thread(a).locator('.notice-bubble[data-kind="needs-confirmation"]').waitFor({timeout:10000});
    await message(a,'行，同意他加入，成单吧。');
    const aConfirm=await checkout(a,'confirm');
    assert.equal(aConfirm.data.chat.matched,true);

    // 9. B proactively receives completion notice; both see each other's WhatsApp; C sees nothing.
    await thread(b).locator('.notice-bubble[data-kind="complete"]').waitFor({timeout:10000});
    await Promise.all([waitMatch(a,1),waitMatch(b,0)]);
    await Promise.all([closeMatch(a),closeMatch(b)]);
    // Open order details directly from chat notice/action button.
    await a.locator('[data-open-latest-match]').first().click();
    await waitMatch(a,1);
    await closeMatch(a);
    assert.deepEqual((await api(c,'assistant')).data.matches,[]);
    const cBoard=(await api(c,'my-board')).data;
    assert.ok(!numbers.some(n=>JSON.stringify(cBoard).includes(n)));
    assert.equal((await api(c,'my-action',{type:'withdraw',id:boardA1.requests[0].id})).status,403);
    assert.notEqual((await api(c,'assistant',{type:'message',id:started.data.chat.id,revision:started.data.chat.revision,text:'查状态',messageId:crypto.randomUUID()})).status,200);

    // Refresh & "我的请求" history check.
    await Promise.all([a.reload(),b.reload()]);
    await Promise.all([waitMatch(a,1),waitMatch(b,0)]);
    await Promise.all([closeMatch(a),closeMatch(b)]);
    assert.ok((await thread(a).innerText()).includes('室友'));
    assert.ok(!(await thread(b).innerText()).includes('室友'));
    for (const [page,peer] of [[a,1],[b,0]]) {
      await page.getByRole('link',{name:'我的请求',exact:true}).click();
      const link=page.getByRole('link',{name:'在 WhatsApp 联系',exact:true}).last();
      await link.waitFor();
      assert.equal(await link.getAttribute('href'),'https://wa.me/'+numbers[peer].slice(1));
      await page.getByRole('link',{name:'AI 拼单助手',exact:true}).click();
      await page.locator('#chat-input').waitFor();
      await closeMatch(page);
    }
    console.log('PASS 双方聊天自动推送进度与成单通知，成单后可从聊天、刷新及历史订单查看 WhatsApp，第三账号完全隔离。');

    // 10. Host withdrawal race: C opens a new order, B joins, C withdraws -> B gets host-left notice.
    await message(c,'我想买一杯图书馆茶摊的奶茶，晚上七点半取，十二块以内。');
    await message(c,'好，帮我开团吧。');
    await checkout(c,'start');
    assert.equal((await api(c,'my-board')).data.requests.length,1);
    await b.locator('#requirements-panel summary').click();
    await b.locator('#requirements-panel [data-card-op="new-task"]').click();
    await b.waitForFunction(()=>!document.querySelector('#chat-input').disabled);
    await message(b,'我想再拼一杯图书馆茶摊的奶茶，19:30 取。');
    const newJoin=(await api(b,'assistant')).data.chat.comparison.cards.find(card=>card.type==='join' && card.matchStatus==='joinable');
    assert.ok(newJoin,'New task can review the remaining open order');
    await b.locator(`#plan-comparison [data-card-op="select"][data-ref="${newJoin.ref}"]`).click();
    await b.locator(`#plan-comparison [data-card-op="join"][data-ref="${newJoin.ref}"]`).waitFor();
    await checkout(b,'join');
    assert.equal((await api(b,'my-board')).data.requests.length,2); // 1 completed + 1 new join
    await thread(c).locator('.notice-bubble[data-kind="needs-confirmation"]').waitFor({timeout:10000});
    await message(c,'这单我不要了，帮我撤回吧。');
    assert.equal((await api(c,'my-board')).data.requests.length,0);
    await thread(b).locator('.notice-bubble[data-kind="host-left"]').waitFor({timeout:10000});
    assert.equal((await api(b,'my-board')).data.requests.length,2,'Host withdrawal must not write for the joiner');
    await b.locator('#chat-actions [data-card-op="cancel"]').click();
    await b.waitForFunction(async()=>{
      const {sessionFetch}=await import('/session.mjs');
      return (await (await sessionFetch('/api/my-board')).json()).requests.length===1;
    });
    console.log('PASS 发起人撤回后，候选成员聊天自动收到取消通知并清理申请。');

    assert.ok(stdout.some(line=>line.includes('CampusTestA')) && stdout.some(line=>line.includes('CampusTestB')));
    assert.deepEqual(errors,[]);
  } finally {
    if (process.env.CAMPUS_TRANSCRIPT_OUT && existsSync(stateFile)) {
      const savedState=JSON.parse(readFileSync(stateFile,'utf8'));
      const redact=s=>s.replace(/\+\d[\d ().-]{6,}\d/g,'[已脱敏号码]');
      const out={realModel,accounts:{}};
      for (const acc of savedState.accounts) {
        const draft=savedState.assistant?.[acc.id];
        if (!draft) continue;
        out.accounts[acc.name]={
          history:(draft.history??[]).map(e=>({role:e.role,kind:e.kind,text:redact(e.text),cards:e.cards})),
          trace:draft.trace??[],
        };
      }
      writeFileSync(process.env.CAMPUS_TRANSCRIPT_OUT,redact(JSON.stringify(out,null,2)));
    }
    await context?.close();
    if (mockServer) await new Promise(r=>mockServer.close(r));
    if (child && child.exitCode===null && child.signalCode===null) {
      const exited=once(child,'exit');
      child.kill();
      await exited;
    }
    rmSync(directory,{recursive:true,force:true});
  }
}

run().catch(error=>{console.error(error);process.exitCode=1;});
