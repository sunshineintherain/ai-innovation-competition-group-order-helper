const {execFileSync, spawn} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');

function createTestAdmin(stateFile) {
  const output = execFileSync(process.execPath, ['create-admin.mjs'], {
    cwd:root, env:{...process.env, CAMPUS_STATE:stateFile}, encoding:'utf8', windowsHide:true,
  });
  const match = output.match(/^密码 (\S+)$/m);
  assert.ok(match, 'CLI returned temporary credentials');
  return {name:'admin', password:match[1]};
}

async function launchBrowser(profile) {
  const bundled = path.resolve(path.dirname(process.execPath),'../node_modules/playwright');
  let chromium;
  // playwright-core 不带浏览器，但可以直接驱动系统装的 Chrome/Edge，所以也接受。
  for (const name of ['playwright','playwright-core']) {
    try { ({chromium} = require(name)); break; }
    catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
  }
  if (!chromium) ({chromium} = require(bundled));
  const channel = process.env.BROWSER_CHANNEL;
  const executablePath = channel ? undefined : [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => p && fs.existsSync(p));
  const options = {channel, executablePath, headless:true};
  return profile ? chromium.launchPersistentContext(profile, options) : chromium.launch(options);
}

async function openDemo(page, url, admin) {
  const response = await page.request.post(url+'/api/login', {data:admin});
  assert.equal(response.status(), 200);
  const {token} = await response.json();
  await page.goto(url);
  await page.evaluate(async token=>{
    const {setSessionToken} = await import('/session.mjs');
    setSessionToken(token);
  },token);
  await page.goto(url+'/admin-demo');
}

function pageApi(page,path,body) {
  return page.evaluate(async ({path,body})=>{
    const {sessionFetch} = await import('/session.mjs');
    const response = await sessionFetch('/api/'+path,body);
    return {status:response.status,data:await response.json()};
  },{path,body});
}

module.exports = {createTestAdmin, launchBrowser, openDemo, pageApi};

async function run() {
  const http = require('node:http');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'campus-members-e2e-'));
  const stateFile = path.join(dir, 'state.json');
  const admin = createTestAdmin(stateFile);
  const password = 'Campus-demo-test-only';
  const question = '我要 1 份 Ginger Chicken Rice，12:30 到 12:50 取，每份不超过 RM15。';
  const otherQuestion = 'One Sesame Tofu Bowl, pickup between 12:40 and 13:00. Whole order budget RM10.';
  const builtInSample = '我要 2 份 Rice Bowl，12:35 到 12:55 取。';
  const minimumA = '我要 1 份 Basil Chicken Rice，12:30 到 12:50 取。';
  const minimumB = 'One Mushroom Noodles, pickup between 12:40 and 13:00.';
  const example = {fields:{merchant:'fern-table',item:'chicken-rice',qty:1,
    earliest:'12:30',latest:'12:50',budgetPerItem:1500},questions:[]};
  const answers = new Map([
    [question,example],
    [otherQuestion,{fields:{item:'tofu-bowl',qty:1,earliest:'12:40',latest:'13:00',budgetTotal:1000},questions:[]}],
    [builtInSample,{fields:{item:'bowl',qty:2,earliest:'12:35',latest:'12:55'},questions:[]}],
    ['明天 12:30 到 12:50 取 1 份姜鸡饭。',example],
    [minimumA,{fields:{item:'basil-rice',qty:1,earliest:'12:30',latest:'12:50'},questions:[]}],
    [minimumB,{fields:{item:'mushroom-noodles',qty:1,earliest:'12:40',latest:'13:00'},questions:[]}],
  ]);
  const modelInputs=[];
  const chatTrialPrompts=[];
  let chatToolSeq=0;
  const source=JSON.parse(fs.readFileSync(path.join(root,'fixtures/enriched-demos.json'),'utf8'))[1];
  const generated={...source,id:'browser-demo-kitchen',name:'Browser Demo Kitchen'};
  let malformed = false;
  const mock = http.createServer(async (req,res) => {
    const chunks = [];
    for await (const part of req) chunks.push(part);
    const body = JSON.parse(Buffer.concat(chunks));
    if (body.tools) {
      chatTrialPrompts.push(body.messages[0]?.content ?? '');
      const last = body.messages.at(-1);
      const respondTool = toolCall => {
        res.writeHead(200, {'Content-Type':'application/json'});
        res.end(JSON.stringify({
          choices:[{
            message:{
              role:'assistant',
              content:'',
              tool_calls:[{id:'ct_'+(++chatToolSeq),type:'function',function:toolCall}],
            },
          }],
        }));
      };
      if (last.role === 'tool') {
        const out = JSON.parse(last.content);
        const topAddon = out.addon_recommendations?.[0] ?? out.options?.[0];
        return respondTool({
          name:'reply_to_user',
          arguments:JSON.stringify({
            message:'搭子帮你算好啦：单点鸡饭 RM12.00，加购一份豆腐碗凑满 RM20 立减 RM5，实付 RM15.00。',
            show_refs:topAddon ? [topAddon.ref] : [],
            pending_ref:topAddon?.ref,
          }),
        });
      }
      return respondTool({
        name:'analyze_optimizations',
        arguments:JSON.stringify({merchant:'Fern Table',product:'Ginger Chicken Rice',time:'12:30',quantity:1}),
      });
    }
    const {messages} = body;
    const input = messages.length === 1 ? null : JSON.parse(messages.at(-1).content);
    if (input) modelInputs.push(input);
    const reply = input ? (input.theme ? {merchant:generated} : answers.get(input.text)) : {ok:true};
    res.writeHead(200, {'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{message:{content:malformed || !reply ? '{' : JSON.stringify(reply)}}]}));
  });
  let child, browser;
  async function start() {
    child = spawn(process.execPath, ['server.mjs'], {cwd:root, windowsHide:true,
      env:{...process.env, PORT:'0', CAMPUS_STATE:stateFile},stdio:['ignore','pipe','inherit']});
    const [message] = await once(child.stdout,'data');
    return String(message).trim().split(' ').at(-1);
  }
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child,'exit');
    child.kill();
    await exited;
  }
  try {
    mock.listen(0,'127.0.0.1');
    await once(mock,'listening');
    let url = await start();
    browser = await launchBrowser();
    const errors = [];
    async function session(width) {
      const page = await browser.newPage({viewport:{width, height:800},locale:'zh-CN'});
      page.setDefaultTimeout(12000);
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(url+'/#orders');
      return page;
    }
    const button = (page,name) => page.getByRole('button',{name,exact:true});
    async function authenticate(page,name,secret,register=false) {
      if (register) await button(page,'注册账号').click();
      await page.getByLabel('用户名').fill(name);
      await page.getByLabel('密码',{exact:true}).fill(secret);
      if (register) await page.getByLabel('WhatsApp 号码').fill(name==='同学甲'?'+60123456789':'+60123456788');
      await button(page,register?'注册并登录':'登录').click();
      if (name===admin.name) {
        await page.getByRole('link',{name:'补填 WhatsApp'}).click();
        await page.getByLabel('WhatsApp 号码').fill('+60123456787');
        await button(page,'绑定并进入商品页').click();
        await page.getByRole('link',{name:'我的请求'}).click();
      }
      await page.getByRole('heading',{name:'我的拼单',exact:true}).waitFor();
    }
    const manager = await session(1250);
    await authenticate(manager,admin.name,admin.password);
    await manager.getByRole('link',{name:'管理后台'}).click();
    await manager.getByLabel('显示名称').fill('本机模拟模型');
    await manager.getByLabel('服务地址').fill('http://127.0.0.1:'+mock.address().port);
    await manager.getByLabel('模型名',{exact:true}).fill('mock');
    await manager.getByLabel('API Key',{exact:true}).fill('mock-key-for-browser-test');
    await button(manager,'保存接口').click();
    const provider = manager.locator('#providers article').filter({hasText:'本机模拟模型'});
    await provider.getByText(/••••/).waitFor();
    await button(provider,'测试连接').click();
    await manager.getByText('测试成功，模型接口已响应。').waitFor();
    await button(provider,'设为当前').click();
    await provider.getByText('使用中').waitFor();

    // --- 1. 默认展示「对话 Agent 提示词」面板（#chat-prompt-section）：护栏、预设试跑、钩子徽章、Trace、发布 v2 与回退 v1 ---
    const chatSection = manager.locator('#chat-prompt-section');
    assert.equal(await chatSection.isVisible(), true);
    assert.equal(await manager.locator('#parse-prompt-section').isHidden(), true);
    await manager.locator('#chat-published').getByText(/当前生效对话版本 · v1/).waitFor();
    assert.ok(await manager.locator('#chat-guardrails li').count() >= 4, 'Locked security guardrails must be rendered');

    await chatSection.locator('[data-chat-sample]').filter({hasText:'满减凑单加购'}).click();
    assert.match(await chatSection.locator('#chat-trial-form textarea[name="text"]').inputValue(), /Fern Table/);
    await button(manager,'保存草稿并试跑对话').click();

    const chatTrialOut = manager.locator('#chat-trial-output .sandbox-result');
    await chatTrialOut.waitFor();
    const sandboxBubbleText = (await chatTrialOut.locator('.sandbox-thread .assistant-bubble p').innerText()).trim();
    assert.match(sandboxBubbleText, /RM15\.00/);
    assert.match(sandboxBubbleText, /[？?]$/, 'Sandbox reply must end with a follow-up question');
    await chatTrialOut.locator('.quote-addons').getByText(/Sesame Tofu Bowl/).waitFor();
    await chatTrialOut.locator('.hook-badges').getByText('命中优化：优惠加购').waitFor();
    await chatTrialOut.locator('.hook-badges').getByText('尾句追问：钩子自动补全').waitFor();
    await chatTrialOut.locator('.hook-badges').getByText('安全守卫：已开启脱敏与事实核验').waitFor();
    await chatTrialOut.locator('.hook-badges').getByText('数据隔离：沙盒干跑未写入').waitFor();
    assert.equal(await chatTrialOut.locator('.trace-panel .trace-step').count(), 2);
    assert.equal((await pageApi(manager,'my-board')).data.requests.length, 0, 'Chat trial must write zero real orders');

    const originalChatSystem = await chatSection.locator('textarea[name="chatSystem"]').inputValue();
    await chatSection.locator('textarea[name="chatSystem"]').fill(originalChatSystem + '\n【后台发布 v2】优先展示加购倒省与跨店成团。');
    await button(manager,'发布对话版本').click();
    await manager.locator('#chat-published').getByText(/当前生效对话版本 · v2/).waitFor();

    await manager.locator('#chat-history details summary').filter({hasText:/^v1/}).click();
    manager.once('dialog', dialog => dialog.accept());
    await manager.locator('#chat-history [data-chat-version]').click();
    await manager.locator('#chat-published').getByText(/当前生效对话版本 · v1/).waitFor();
    assert.ok(chatTrialPrompts.length >= 1);

    // --- 2. 切换到「表单解析提示词」标签页，跑通原有样例填入、试跑、发布 v2、演示商家生成及双成员匹配确认 ---
    await manager.locator('[data-prompt-tab="parse"]').click();
    assert.equal(await manager.locator('#parse-prompt-section').isVisible(), true);
    assert.equal(await chatSection.isHidden(), true);

    await button(manager,'用于试跑').first().click();
    assert.equal(await manager.getByLabel('模拟拼单需求').inputValue(),builtInSample);
    await button(manager,'保存并试跑').click();
    await manager.locator('#trial-output').getByText('字段齐全。').waitFor();
    await manager.getByLabel('系统提示词',{exact:true}).fill('请遵循当前菜单并追问不确定的菜品。');
    await button(manager,'添加样例').click();
    await manager.getByLabel('样例输入').last().fill(question);
    await manager.getByLabel('期望输出（JSON 对象）').last().fill(JSON.stringify(example));
    await manager.getByLabel('模拟餐厅').selectOption('fern-table');
    await manager.getByLabel('模拟拼单需求').fill(question);
    await button(manager,'保存并试跑').click();
    await manager.locator('#trial-output').getByText('字段齐全。').waitFor();
    await button(manager,'发布此版本').click();
    await manager.locator('#published').getByText(/v2/).waitFor();
    assert.equal((await pageApi(manager,'my-board')).data.requests.length,0);
    const a = await session(1280), b = await session(390);
    await authenticate(a,'同学甲',password,true);
    await authenticate(b,'同学乙',password,true);
    const initialDemoCount = (await pageApi(a,'my-board')).data.merchants.filter(shop=>shop.demo).length;
    await a.getByText(new RegExp(`目录共有 ${initialDemoCount} 家演示商家`)).waitFor();
    await manager.getByRole('link',{name:'管理和生成演示商家'}).click();
    await manager.getByText('Generate a demo merchant',{exact:true}).click();
    await manager.getByText('View generation prompt',{exact:true}).click();
    await manager.waitForFunction(()=>document.querySelector('[data-prompt-text]').value.includes('4–8 distinct menu items'));
    await manager.getByLabel('Menu theme').fill('South Indian vegetarian tiffin');
    await button(manager,'Generate draft').click();
    await manager.getByText('Ready for confirmation',{exact:true}).waitFor();
    assert.equal(await a.locator('select[name=merchant] option[value=browser-demo-kitchen]').count(),0);
    await button(manager,'Confirm and activate').click();
    await a.getByText(new RegExp(`目录共有 ${initialDemoCount+1} 家演示商家`)).waitFor();
    assert.equal(await a.locator('select[name=merchant] option[value=browser-demo-kitchen]').count(),1);
    await a.getByLabel('选择餐厅').selectOption('fern-table');
    await a.getByLabel('拼单需求',{exact:true}).fill('明天 12:30 到 12:50 取 1 份姜鸡饭。');
    await button(a,'解析需求').click();
    await a.locator('#review').getByText(/当前只支持当天取餐/).waitFor();
    assert.equal(await button(a,'确认发布').isDisabled(),true);
    for (const [page,text,start,end] of [[a,question,'12:30','12:50'],[b,otherQuestion,'12:40','13:00']]) {
      await page.getByLabel('选择餐厅').selectOption('fern-table');
      await page.getByLabel('拼单需求',{exact:true}).fill(text);
      await button(page,page===a?'重新解析':'解析需求').click();
      await page.locator('#review').getByText(/云端模型/).waitFor();
      assert.equal(await page.locator('#review input[type=date]').count(),0);
      await page.locator('#review').getByText(/2026-12-01/).waitFor();
      assert.equal(await page.getByLabel(page===a?'每份预算上限（RM）':'总预算上限（RM）').inputValue(),page===a?'15.00':'10.00');
      if (page===a) {
        await page.route('**/api/my-action',async route=>{
          const data=route.request().postDataJSON();
          data.request.serviceDate='2026-11-30';
          await route.fulfill({response:await route.fetch({postData:data})});
        },{times:1});
        await page.locator('#review [name=dorm]').selectOption('D6');
        await page.locator('#review [name=willPickup]').selectOption('no');
        await button(page,'确认发布').click();
        await page.getByText(/取餐日期需要重新核对/).waitFor();
        assert.equal(await page.getByLabel('最早取餐').inputValue(),'');
        assert.equal(await page.locator('.own-card').count(),0);
        await page.getByLabel('最早取餐').fill(start);
        await page.getByLabel('最晚取餐').fill(end);
      }
      await page.locator('#review [name=dorm]').selectOption('D6');
      await page.locator('#review [name=willPickup]').selectOption(page===a?'yes':'no');
      await button(page,'确认发布').click();
      await page.locator('.own-card').waitFor();
      if (page === a) await page.getByText('等待匹配',{exact:true}).waitFor();
    }
    for (const [page,pay,saving] of [[a,'RM9.00','RM3.00'],[b,'RM6.00','RM2.00']]) {
      await page.locator('.match').waitFor();
      assert.match(await page.locator('.match').innerText(),/12:40–12:50/);
      assert.match(await page.locator('.match').innerText(),/Ginger Chicken Rice/);
      assert.match(await page.locator('.match').innerText(),/Sesame Tofu Bowl/);
      await page.locator('.group-facts').getByText(pay,{exact:true}).waitFor();
      await page.locator('.group-facts').getByText(saving,{exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    }
    assert.equal(await a.locator('.match').getAttribute('data-key'),await b.locator('.match').getAttribute('data-key'));
    await button(a,'确认我的方案').click();
    await a.locator('.match tr').filter({hasText:'我'}).getByText('已确认').waitFor();
    await button(b,'确认我的方案').click();
    await a.getByRole('heading',{name:'全员已确认'}).waitFor();
    await b.getByRole('heading',{name:'全员已确认'}).waitFor();
    for (const page of [a,b]) {
      await page.getByText(/取餐人：同学甲.*学校门口.*D6 楼下/s).waitFor();
    }
    assert.equal((await pageApi(b,'admin')).status,403);
    const foreign = await a.locator('.own-card').getAttribute('data-request');
    assert.equal((await pageApi(b,'my-action',{type:'save',request:{id:foreign}})).status,403);

    await stop();
    url = await start();
    for (const [page,name] of [[a,'同学甲'],[b,'同学乙']]) {
      await page.goto(url+'/#orders');
      await authenticate(page,name,password);
      await page.getByRole('heading',{name:'全员已确认'}).waitFor();
    }
    await button(b,'编辑请求').click();
    await b.getByLabel('最早取餐').fill('13:00');
    await b.getByLabel('最晚取餐').fill('13:25');
    assert.equal(await b.locator('#review [name=dorm]').inputValue(),'D6');
    assert.equal(await b.locator('#review [name=willPickup]').inputValue(),'no');
    await button(b,'保存修改').click();
    await a.getByText('等待匹配',{exact:true}).waitFor();
    await b.getByText('等待匹配',{exact:true}).waitFor();
    malformed = true;
    await b.getByLabel('拼单需求',{exact:true}).fill(question);
    await button(b,'解析需求').click();
    await b.locator('#review [role=alert]').waitFor();
    assert.equal(await b.getByLabel('拼单需求',{exact:true}).inputValue(),question);
    malformed = false;
    await button(b,'重新解析').click();
    await b.locator('#review').getByText(/云端模型/).waitFor();
    await button(b,'手动填写').click();
    await b.locator('#review').getByText(/本次填写方式 · 手动填写/).waitFor();
    assert.equal(await b.locator('#review input[type=date]').count(),0);
    for (const [page,text] of [[a,minimumA],[b,minimumB]]) {
      await page.getByLabel('选择餐厅').selectOption('lantern-courier');
      await page.getByLabel('拼单需求',{exact:true}).fill(text);
      await page.locator('#intent-form button[type=submit]').click();
      await page.locator('#review').getByText(/云端模型/).waitFor();
      await page.locator('#review [name=dorm]').selectOption('D6');
      await page.locator('#review [name=willPickup]').selectOption('no');
      await button(page,'确认发布').click();
      if (page===a) await page.getByText(/单点商品小计 .*可等待合单/).waitFor();
    }
    for (const [page,pay] of [[a,'RM15.00'],[b,'RM10.00']]) {
      await page.locator('.match .group-facts').getByText(pay,{exact:true}).waitFor();
      await page.locator('.match .group-facts').getByText('不适用',{exact:true}).waitFor();
      await page.getByText(/我单点未达起送金额/).waitFor();
    }
    assert.ok(modelInputs.some(input=>input.text===question && input.pickupDate==='2026-12-01'));
    assert.ok(modelInputs.some(input=>input.text===otherQuestion && input.merchant.id==='fern-table'));
    await button(b,'退出').click();
    await b.getByRole('heading',{name:'账号登录'}).waitFor();
    assert.deepEqual(errors,[]);
    console.log('PASS 对话 Agent 提示词沙盒试跑/发布 v2/回退 v1 + 表单解析提示词、演示商家生成及双账号匹配确认全链路通过。');
  } finally {
    if (browser) await browser.close();
    await stop();
    mock.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
}

if (require.main === module) run().catch(error => { console.error(error); process.exitCode=1; });
