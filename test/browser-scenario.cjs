/* 比赛演示的浏览器端到端测试：
 *   1. 首页与演示控制台正常渲染（没有 JS 报错）；
 *   2. 评委在控制台里创建演示空间、触发真实事件；
 *   3. 同学在空间里跟助手对话拿到真实报价卡；
 *   4. 事件之后助手给出「方案变化」卡片，旧报价卡失效；
 *   5. 全程没有自动产生任何订单。
 * 跑法：CAMPUS_BROWSER_HEADLESS=1 node test/browser-scenario.cjs
 */
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {mkdtempSync, readFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const assert = require('node:assert/strict');
const http = require('node:http');
const {createTestAdmin} = require('./browser-members.cjs');

const root = require('node:path').resolve(__dirname, '..');
const fs = require('node:fs');

/* 浏览器驱动：优先用 playwright，其次 playwright-core（不下载浏览器，直接用系统 Edge/Chrome）。 */
function loadPlaywright() {
  for (const name of ['playwright', 'playwright-core']) {
    try { return require(name); }
    catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
  }
  throw new Error('需要 playwright 或 playwright-core：先跑 npm i playwright-core，再用系统 Edge/Chrome 跑这套浏览器测试。');
}

async function launchBrowser() {
  const {chromium} = loadPlaywright();
  const executablePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => p && fs.existsSync(p));
  return chromium.launch({channel: process.env.BROWSER_CHANNEL, executablePath, headless: true});
}

async function run() {
  const directory = mkdtempSync(join(tmpdir(), 'campus-scenario-browser-'));
  const stateFile = join(directory, 'state.json');
  const admin = createTestAdmin(stateFile);
  let callSeq = 0;
  const modelCalls = [];

  const mock = http.createServer(async (req, res) => {
    const buffers = [];
    for await (const chunk of req) buffers.push(chunk);
    const body = JSON.parse(Buffer.concat(buffers));
    modelCalls.push({tools: Boolean(body.tools), messages: body.messages});
    const respond = toolCall => {
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(JSON.stringify({
        choices: [{
          message: {
            role: 'assistant',
            content: '',
            tool_calls: [{id: 'bs_' + (++callSeq), type: 'function', function: toolCall}],
          },
        }],
      }));
    };
    if (!body.tools) {
      // 授权确认：演示里不需要自动下单，一律回「未授权」。
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(JSON.stringify({
        choices: [{message: {content: JSON.stringify({authorized: false, reason: '演示不自动下单'})}}],
      }));
      return;
    }
    const last = body.messages.at(-1);
    if (last.role === 'tool') {
      const out = JSON.parse(last.content);
      const prev = body.messages.at(-2)?.tool_calls?.[0]?.function?.name;
      if (prev === 'search_options') {
        const first = (out.options ?? [])[0];
        return respond({
          name: 'reply_to_user',
          arguments: JSON.stringify({
            message: first
              ? `Courtyard Tea House 的 ${first.product}，${first.pickup_time} 取，报价 ${first.your_pay}。`
              : '这个时间点暂时没有合适的拼单方案。',
            show_refs: first ? [first.ref] : [],
            pending_ref: first?.ref,
          }),
        });
      }
      return respond({
        name: 'reply_to_user',
        arguments: JSON.stringify({message: '好的。'}),
      });
    }
    return respond({
      name: 'search_options',
      arguments: JSON.stringify({
        product: 'Milk Tea', merchant: 'Courtyard Tea House', time: '18:30', quantity: 1, budget_rm: 12,
      }),
    });
  });
  mock.listen(0, '127.0.0.1');
  await once(mock, 'listening');

  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: root,
    windowsHide: true,
    env: {...process.env, PORT: '0', CAMPUS_STATE: stateFile},
    stdio: ['ignore', 'pipe', 'inherit'],
  });

  let browser;
  try {
    const [message] = await once(child.stdout, 'data');
    const url = String(message).trim().split(' ').at(-1);
    browser = await launchBrowser();

    /* ---------- 评委（管理员） ---------- */
    const judgeContext = await browser.newContext({viewport: {width: 1280, height: 900}, locale: 'zh-CN'});
    const judge = await judgeContext.newPage();
    judge.setDefaultTimeout(15000);
    const pageErrors = [];
    judge.on('pageerror', error => pageErrors.push(error.message));
    const judgeLogin = await judgeContext.request.post(url + '/api/login', {data: admin});
    assert.equal(judgeLogin.status(), 200);
    const {token} = await judgeLogin.json();
    await judge.goto(url);
    await judge.evaluate(async token => {
      const {setSessionToken} = await import('/session.mjs');
      setSessionToken(token);
    }, token);
    await judge.goto(url);
    await judge.getByRole('heading', {name: 'AI 拼单助手'}).waitFor();

    const saveProvider = await judgeContext.request.post(url + '/api/admin/action', {
      data: {
        type: 'provider-save', name: 'Scenario mock', model: 'scenario-mock',
        apiKey: 'scenario-model-key', baseUrl: 'http://127.0.0.1:' + mock.address().port,
      },
      headers: {Authorization: 'Bearer ' + token},
    });
    assert.equal(saveProvider.status(), 200);

    // 演示控制台必须挂在页面上，而且十种事件都要有。
    const consolePanel = judge.locator('.demo-console-panel');
    await consolePanel.waitFor();
    await consolePanel.locator('summary').click();
    assert.equal(await judge.locator('[data-op]').count(), 10, '十种演示事件都要出现在控制台');

    // 评委在控制台里创建演示空间。
    await judge.locator('[data-space-label]').fill('Judge Table A');
    await judge.locator('[data-space-create] button[type=submit]').click();
    await judge.waitForFunction(() => /^[A-Z0-9]{6}$/.test(
      (document.querySelector('.demo-space-code')?.textContent ?? '').trim()));
    const spaceCode = (await judge.locator('.demo-space-code').innerText()).trim();
    assert.match(spaceCode, /^[A-Z0-9]{6}$/, '控制台要显示空间代码');
    const spaceId = await judge.evaluate(async () => {
      const {sessionFetch} = await import('/session.mjs');
      const response = await sessionFetch('/api/demo/session');
      const data = await response.json();
      return data.space?.id ?? null;
    });
    assert.ok(spaceId, '管理员应当已经在演示空间里');

    /* ---------- 同学（普通账号） ---------- */
    const studentContext = await browser.newContext({viewport: {width: 1280, height: 900}, locale: 'zh-CN'});
    const student = await studentContext.newPage();
    student.setDefaultTimeout(15000);
    student.on('pageerror', error => pageErrors.push(error.message));
    await student.goto(url);
    await student.getByRole('button', {name: '注册账号'}).click();
    await student.getByLabel('用户名').fill('scenario-student');
    await student.getByLabel('密码', {exact: true}).fill('scenario-password');
    await student.getByLabel('WhatsApp 号码').fill('+60123456782');
    await student.getByRole('button', {name: '注册并登录'}).click();
    await student.waitForTimeout(1500);
    await student.getByRole('heading', {name: 'AI 拼单助手'}).waitFor();

    // 同学用空间代码进入同一个演示空间。
    const panel = student.locator('.demo-console-panel');
    await panel.locator('summary').click();
    assert.equal(await panel.locator('[data-op], [data-space-create]').count(), 0);
    await panel.locator('[data-space-code]').fill(spaceCode.toLowerCase());
    await panel.locator('[data-space-enter] button').click();
    await panel.locator('[data-space-leave]').waitFor();
    assert.equal(await panel.locator('.demo-space-code').innerText(), spaceCode);
    await student.getByRole('heading', {name: 'AI 拼单助手'}).waitFor();

    // 同学提出英文需求，助手必须用真实目录算出报价。
    await student.locator('#chat-input').fill('One milk tea, under RM12, preferably at 6:30 PM and no later than 6:45 PM.');
    const waitChat = student.waitForResponse(
      r => r.url() === url + '/api/assistant' && r.request().method() === 'POST',
    );
    await student.getByRole('button', {name: '发送'}).click();
    const chatResponse = await waitChat;
    assert.equal(chatResponse.status(), 200);
    await student.locator('.quote-card').first().waitFor();
    const firstQuote = await student.locator('.quote-card').first().innerText();
    assert.match(firstQuote, /Oolong Milk Tea/, '第一次报价应该来自真实目录：' + firstQuote);

    /* ---------- 事件：商品涨价 ---------- */
    const priceOp = opBlock(judge, 'price-increases');
    await priceOp.locator('[data-field=merchantId]').selectOption('courtyard-tea-house');
    await priceOp.locator('[data-field=itemId]').selectOption('oolong-milk-tea');
    await priceOp.locator('[data-field=price]').fill('13');
    await priceOp.locator('[data-field=price]').blur();
    await priceOp.locator('[data-fire=price-increases]').click();
    await judge.locator('.demo-log b').first().waitFor();
    const logText = await judge.locator('.demo-log').innerText();
    assert.match(logText, /price-increases/, '事件日志要记录涨价事件');

    // 涨价必须真的改到目录里（同一空间的目录，不是正式目录）。
    const catalog = await judge.evaluate(async () => {
      const {sessionFetch} = await import('/session.mjs');
      const response = await sessionFetch('/api/demo/session');
      return (await response.json()).merchants;
    });
    const courtyard = catalog.find(shop => shop.id === 'courtyard-tea-house');
    const oolong = courtyard.items.find(item => item.id === 'oolong-milk-tea');
    assert.equal(oolong.price, 1300, '涨价事件要真的改目录价格');

    /* ---------- 重新规划 ---------- */
    await student.reload();
    await student.getByRole('heading', {name: 'AI 拼单助手'}).waitFor();
    const changeBubble = student.locator('.change-bubble').first();
    await changeBubble.waitFor();
    const changeText = await changeBubble.innerText();
    assert.match(changeText, /What happened|发生了什么/, '变化卡片要说明发生了什么：' + changeText);
    assert.match(changeText, /Previous plan|原方案/, '变化卡片要给出原方案');
    assert.match(changeText, /New plan|新方案/, '变化卡片要给出新方案');
    assert.match(changeText, /What stayed the same|没变的/, '变化卡片要说明没变的部分');
    assert.match(changeText, /What changed|变的是/, '变化卡片要说明变了的部分');
    assert.ok(await student.locator('.change-plan').count() >= 2, '变化卡片要有原方案和新方案两栏');
    const nextPlan = await student.locator('.change-plan').nth(1).innerText();
    assert.match(nextPlan, /RM/, '新方案要带真实金额：' + nextPlan);
    assert.doesNotMatch(nextPlan, /Oolong Milk Tea/, '涨价超预算后新方案不能还是原来那款：' + nextPlan);

    // 旧报价卡必须失效、不可提交（失效卡只留提示，不再给一键提交的按钮）。
    const expired = student.locator('.quote-card', {hasText: '已失效'});
    assert.ok(await expired.count() >= 1, '旧的报价卡要标记失效');
    assert.equal(await expired.first().locator('button[data-card-op]').count(), 0,
      '失效报价不能再给一键提交的按钮');

    // 变化卡片里的新方案仍然可提交（需要用户自己点）。
    const freshButton = changeBubble.locator('.quote-card button[data-card-op]:not([disabled])');
    assert.ok(await freshButton.count() >= 1, '新方案要保留可操作按钮');

    // 没有自动下单：既没有订单，也不该有确认过的请求。
    const board = await student.evaluate(async () => {
      const {sessionFetch} = await import('/session.mjs');
      const response = await sessionFetch('/api/my-board');
      return await response.json();
    });
    assert.equal((board.matches ?? []).length, 0, '事件之后不允许自动产生订单');
    const state = JSON.parse(readFileSync(stateFile, 'utf8'));
    const space = Object.values(state.spaces ?? {}).find(item => item.code === spaceCode);
    assert.ok(space, '演示空间要留在状态文件里');
    assert.equal(space.board.groups.length, 0, '演示空间里不能凭空出现拼单');
    assert.equal(space.board.requests.length, 0, '演示空间里不能凭空出现请求');

    // 事件必须记进空间事件流，且带唯一编号与序号。
    assert.ok(space.events.length >= 1, '事件要写进空间事件流');
    assert.equal(space.events[0].seq, 1, '事件序号要递增');
    assert.ok(space.events[0].id, '事件要有唯一编号');

    // 从界面退出，确认恢复原目录，演示报价不会出现在正式对话中。
    await panel.locator('summary').click();
    const restored = student.waitForResponse(r => r.url() === url + '/api/assistant' && r.request().method() === 'GET');
    await panel.locator('[data-space-leave]').click();
    const original = await (await restored).json();
    assert.equal(original.space, null);
    assert.ok(!original.merchants.some(m => m.id === 'courtyard-tea-house'));
    await student.getByRole('heading', {name: 'AI 拼单助手'}).waitFor();
    assert.equal(await student.locator('.change-bubble, .quote-card').count(), 0);
    await student.reload();
    await panel.waitFor();
    assert.equal(await panel.locator('[data-space-leave]').count(), 0);

    // 页面不能有 JS 报错（首页控制器曾经因为一个括号错误整体加载不了）。
    assert.deepEqual(pageErrors, [], '页面不能有脚本报错：' + pageErrors.join(' | '));

    console.log('browser-scenario: 全部通过（控制台渲染 / 真实事件 / 变化卡片 / 旧卡失效 / 无自动下单）');
  } finally {
    if (browser) await browser.close();
    child.kill();
    mock.close();
  }
}

/* 控制台里每个事件区块在字段变化后会整块重渲染，所以每次都要重新取一次。 */
function opBlock(page, type) {
  return page.locator(`[data-op="${type}"]`);
}

run().catch(error => {
  console.error(error);
  process.exit(1);
});
