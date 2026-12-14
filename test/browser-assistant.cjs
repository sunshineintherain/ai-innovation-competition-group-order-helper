const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {mkdtempSync, rmSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const assert = require('node:assert/strict');
const http = require('node:http');
const {createTestAdmin, launchBrowser} = require('./browser-members.cjs');

async function run() {
  const directory = mkdtempSync(join(tmpdir(), 'campus-assistant-browser-'));
  const stateFile = join(directory, 'state.json');
  const admin = createTestAdmin(stateFile);
  const modelCalls = [];
  let callSeq = 0;

  const mock = http.createServer(async (req, res) => {
    const buffers = [];
    for await (const chunk of req) buffers.push(chunk);
    const body = JSON.parse(Buffer.concat(buffers));
    modelCalls.push({
      model: body.model,
      hasTools: Boolean(body.tools),
      messages: body.messages,
      authorized: req.headers.authorization === 'Bearer browser-model-test-key',
    });

    if (!body.tools) {
      const payload = JSON.parse(body.messages.at(-1).content);
      const ok = /帮我发起|算我一个|同意|确认/.test(payload.user_message) && !/先别|问问/.test(payload.user_message);
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(JSON.stringify({choices: [{message: {content: JSON.stringify({authorized: ok, reason: ok ? '明确授权' : '未授权'})}}]}));
      return;
    }

    const last = body.messages.at(-1);
    const userMsg = [...body.messages].reverse().find(m => m.role === 'user')?.content ?? '';
    const respond = toolCall => {
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(JSON.stringify({
        choices: [{
          message: {
            role: 'assistant',
            content: '',
            tool_calls: [{id: 'ba_' + (++callSeq), type: 'function', function: toolCall}],
          },
        }],
      }));
    };

    if (last.role === 'tool') {
      const out = JSON.parse(last.content);
      const prev = body.messages.at(-2)?.tool_calls?.[0]?.function?.name;

      if (prev === 'analyze_optimizations') {
        const addonRec = (out.addon_recommendations ?? []).find(r => r.unlocks_immediate_group) ?? out.addon_recommendations?.[0];
        return respond({
          name: 'reply_to_user',
          arguments: JSON.stringify({
            message: addonRec
              ? `发现凑单妙招：${addonRec.summary}`
              : '帮你核对过店铺优惠和凑单规则啦。',
            follow_up_question: '要不要带上这份茶冻直接加入拼单呀？',
            show_refs: addonRec ? [addonRec.ref] : [],
            pending_ref: addonRec?.ref,
          }),
        });
      }

      if (prev === 'search_options') {
        const opts = out.options ?? [];
        const crossStore = out.cross_store_recommendations ?? [];
        if (!out.conditions?.pickup_time) {
          // Deliberately omit follow_up_question to verify runtime ending-question hook in browser E2E!
          return respond({
            name: 'reply_to_user',
            arguments: JSON.stringify({
              message: '搭子帮你看了一下，暮色茶铺满 RM20.00 起送，有经典奶茶和茶冻可以凑单。',
            }),
          });
        }
        const showRefs = [
          ...(opts[0] ? [opts[0].ref] : []),
          ...(crossStore[0] ? [crossStore[0].ref] : []),
        ];
        const leadOpt = opts[0];
        const msg = crossStore[0]
          ? `暮色茶铺两杯经典奶茶 ${leadOpt?.your_pay ?? 'RM12.00'}（未满 RM20.00 起送需等伙伴）；隔壁${crossStore[0].alternative_store} ${crossStore[0].pickup_time} 有人在等，跨店成团实付 ${crossStore[0].your_pay}。`
          : leadOpt
            ? `查到${leadOpt.store} ${leadOpt.pickup_time} 的${leadOpt.product}报价为 ${leadOpt.your_pay}。`
            : '当前时段暂时没有直接匹配的报价。';
        return respond({
          name: 'reply_to_user',
          arguments: JSON.stringify({
            message: msg,
            follow_up_question: '要按当前推荐方案核对办理，还是换隔壁店看看？',
            show_refs: showRefs,
            pending_ref: leadOpt?.ref ?? crossStore[0]?.ref,
          }),
        });
      }

      return respond({
        name: 'reply_to_user',
        arguments: JSON.stringify({
          message: out.ok ? '已经帮你办妥啦！' : `暂时没办成：${out.detail ?? out.error}。`,
          follow_up_question: '还需要我帮你留意别的拼单吗？',
        }),
      });
    }

    // First model step per user turn
    if (/暮色茶铺\s*18:30\s*的经典奶茶拼单/.test(userMsg)) {
      return respond({
        name: 'analyze_optimizations',
        arguments: JSON.stringify({merchant: '暮色茶铺', product: '经典奶茶', time: '18:30', quantity: 1}),
      });
    }
    if (/庭院茶屋/.test(userMsg)) {
      return respond({
        name: 'search_options',
        arguments: JSON.stringify({merchant: '庭院茶屋', product: '乌龙奶茶', time: '18:30', quantity: 1}),
      });
    }
    if (/18:30|六点半/.test(userMsg) && /两杯|2\s*杯/.test(userMsg)) {
      return respond({
        name: 'search_options',
        arguments: JSON.stringify({merchant: '暮色茶铺', product: '经典奶茶', time: '18:30', quantity: 2}),
      });
    }
    if (/暮色茶铺/.test(userMsg)) {
      return respond({
        name: 'search_options',
        arguments: JSON.stringify({merchant: '暮色茶铺', product: '经典奶茶'}),
      });
    }
    return respond({
      name: 'search_options',
      arguments: JSON.stringify({product: '奶茶'}),
    });
  });

  mock.listen(0, '127.0.0.1');
  await once(mock, 'listening');

  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: require('node:path').resolve(__dirname, '..'),
    windowsHide: true,
    env: {...process.env, PORT: '0', CAMPUS_STATE: stateFile},
    stdio: ['ignore', 'pipe', 'inherit'],
  });

  let browser;
  try {
    const [message] = await once(child.stdout, 'data');
    const url = String(message).trim().split(' ').at(-1);
    browser = await launchBrowser();

    // Configure AI provider via admin API
    const manager = await browser.newContext();
    const login = await manager.request.post(url + '/api/login', {data: admin});
    assert.equal(login.status(), 200);
    const {token} = await login.json();
    const saveProv = await manager.request.post(url + '/api/admin/action', {
      data: {
        type: 'provider-save',
        name: 'Browser model',
        model: 'browser-mock',
        apiKey: 'browser-model-test-key',
        baseUrl: 'http://127.0.0.1:' + mock.address().port,
      },
      headers: {Authorization: 'Bearer ' + token},
    });
    assert.equal(saveProv.status(), 200);

    const errors = [];
    const button = (scope, name) => scope.getByRole('button', {name, exact: true});

    async function member(name, number, width) {
      const page = await browser.newPage({viewport: {width, height: 840}, locale: 'zh-CN'});
      page.setDefaultTimeout(12000);
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(url);
      await button(page, '注册账号').click();
      await page.getByLabel('用户名').fill(name);
      await page.getByLabel('密码', {exact: true}).fill('browser-tea-password');
      await page.getByLabel('WhatsApp 号码').fill(number);
      await button(page, '注册并登录').click();
      await page.getByRole('heading', {name: 'AI 拼单助手'}).waitFor();
      return page;
    }

    async function sendChat(page, text) {
      await page.locator('#chat-input').fill(text);
      const waitResp = page.waitForResponse(
        r => r.url() === url + '/api/assistant' && r.request().method() === 'POST',
      );
      await button(page, '发送').click();
      const resp = await waitResp;
      assert.equal(resp.status(), 200);
      return resp.json();
    }

    async function clickCardAction(page, selector) {
      if(!/data-card-op="(?:start|join|confirm)"/.test(selector)) {
        const response=page.waitForResponse(r=>r.url()===url+'/api/assistant' && r.request().method()==='POST');
        await page.locator(selector).click();
        const result=await response;
        assert.equal(result.status(),200);
        return result.json();
      }
      await page.locator(selector).click();
      const dialog = page.locator('#checkout-dialog');
      await dialog.waitFor();
      const time = dialog.locator('[name=time]');
      const quotedTime = await time.locator('option').nth(1).getAttribute('value');
      await time.selectOption(quotedTime);
      const dorm = dialog.locator('[name=dorm]');
      if (await dorm.count()) await dorm.selectOption('LY1');
      const willingness = dialog.locator('[name=willPickup]');
      if (await willingness.count()) await willingness.selectOption('no');
      const waitResp = page.waitForResponse(
        r => r.url() === url + '/api/assistant' && r.request().method() === 'POST',
      );
      await dialog.locator('[data-checkout-submit]').click();
      const resp = await waitResp;
      assert.equal(resp.status(), 200);
      return resp.json();
    }

    const a = await member('TeaDesktop', '+60123456781', 1200);
    const b = await member('TeaPhone', '+60123456782', 390);
    const c = await member('TeaThird', '+60123456783', 900);

    // 1. Verify legacy #product-form is gone, initial welcome bubble ends with a question mark, and left #menu-catalog shows shops & offer pills
    assert.equal(await a.locator('#product-form').count(), 0, 'Legacy #product-form must not exist');
    const welcomeBubble = (await a.locator('#chat-thread .assistant-bubble').first().innerText()).trim();
    assert.match(welcomeBubble, /[？?]$/, 'Initial welcome bubble must end with a question');
    await a.locator('#menu-catalog .shop-card').first().waitFor();
    assert.ok(await a.locator('#menu-catalog .offer-pill').count() >= 1, 'Left menu catalog must render store offer pills');

    // Test menu scope filter ('仅看有优惠' -> '全部店铺')
    await a.locator('[data-menu-scope="offers"]').click();
    assert.equal(await a.locator('#menu-catalog [data-shop-id="evening-tea"]').count(), 0);
    assert.ok(await a.locator('#menu-catalog [data-shop-id="fern-table"]').count() === 1);
    await a.locator('[data-menu-scope="all"]').click();
    await a.locator('#menu-catalog [data-shop-id="evening-tea"]').waitFor();

    // 2. TeaThird starts a waiting order at 庭院茶屋 18:30 so cross-store & waiting drawer have a ready peer
    await sendChat(c, '我想看看庭院茶屋 18:30 的乌龙奶茶');
    await clickCardAction(c, '#chat-thread [data-card-op="start"]');

    // 3. Click left menu item [data-ask-item] ('问搭子') -> auto-sends natural prompt -> AI replies ending with a question
    const askRespWait = a.waitForResponse(
      r => r.url() === url + '/api/assistant' && r.request().method() === 'POST',
    );
    await a.locator('#menu-catalog [data-ask-item][data-shop="暮色茶铺"][data-item="经典奶茶"]').click();
    await askRespWait;
    await a.locator('#chat-thread .user-bubble').filter({hasText: '我想看看暮色茶铺的经典奶茶'}).waitFor();
    const afterAskBubble = (await a.locator('#chat-thread .assistant-bubble > p').last().innerText()).trim();
    assert.match(afterAskBubble, /[？?]$/, 'Assistant follow-up after clicking [data-ask-item] must end with a question');

    // 4. TeaDesktop specifies 18:30 & 2 cups -> receives both publish quote card and cross-store badge (.quote-badge[data-opt="cross_store"]), then starts waiting order
    const eveningRequest='放学后晚上六点半拿两杯经典奶茶';
    await sendChat(a, eveningRequest);
    const crossStore=a.locator('#chat-thread .quote-badge[data-opt="cross_store"]').filter({hasText:'跨店成团'}).last();
    await crossStore.waitFor();
    // 线程里可能已经累积了多个跨店徽章，这里只断言最新出现的那一枚。
    assert.equal(await crossStore.innerText(), '跨店成团');
    await clickCardAction(a, '#chat-thread .quote-card [data-card-op="start"]');

    // 5. Open '等待拼单' drawer, filter by other shop / 18:30 / 奶茶 / ready, and click [data-waiting-id] ('问问这单')
    await button(a, '等待拼单').click();
    const listing = a.locator('#waiting-panel');
    await listing.locator('#waiting-list').getByText('加入即可成团').waitFor();
    await listing.getByLabel('店铺', {exact: true}).selectOption('other');
    await listing.getByLabel('取货时段', {exact: true}).selectOption('18:30');
    await listing.getByLabel('商品类别', {exact: true}).selectOption('奶茶');
    await listing.getByLabel('等待状态', {exact: true}).selectOption('ready');

    const askWaitingResp = a.waitForResponse(
      r => r.url() === url + '/api/assistant' && r.request().method() === 'POST',
    );
    await listing.locator('[data-waiting-id]').first().click();
    await askWaitingResp;
    await a.locator('#chat-thread .user-bubble').filter({hasText: '庭院茶屋 18:30 的乌龙奶茶拼单'}).waitFor();
    await listing.locator('#waiting-close').click();

    // 6. TeaPhone (390px mobile) opens '等待拼单', sees 暮色茶铺 (还差金额 RM2.00), clicks [data-waiting-id] -> receives smart addon quote card (.quote-addons + .quote-badge)
    await button(b, '等待拼单').click();
    const mobileWaiting = b.locator('#waiting-panel');
    await mobileWaiting.getByText('还差金额 RM2.00').waitFor();
    const mobileAskWait = b.waitForResponse(
      r => r.url() === url + '/api/assistant' && r.request().method() === 'POST',
    );
    const eveningRow = mobileWaiting.locator('li').filter({hasText: '暮色茶铺'});
    await eveningRow.locator('[data-waiting-id]').click();
    await mobileAskWait;
    // On mobile viewport (390px <= 1080px), clicking [data-waiting-id] automatically closes the drawer
    assert.equal(await mobileWaiting.isHidden(), true);

    await b.locator('#chat-thread .quote-addons').waitFor();
    assert.match(await b.locator('#chat-thread .quote-addons').innerText(), /茶冻 × 1（RM2\.00）/);
    assert.equal(await b.locator('#chat-thread .quote-badge[data-opt="addon_unlock"]').innerText(), '凑单划算');

    // TeaPhone confirms joining with the 茶冻 addon, then TeaDesktop confirms the group order!
    const addonCard=b.locator('#chat-thread .quote-card').filter({hasText:'茶冻 × 1'}).last();
    const addonRef=await addonCard.getAttribute('data-ref');
    await clickCardAction(b,`#chat-thread .quote-card[data-ref="${addonRef}"] [data-card-op="approve-adjustment"]`);
    await clickCardAction(b, '#chat-thread .quote-card [data-card-op="join"]');
    await a.locator('#chat-thread .notice-bubble[data-kind="needs-confirmation"]').waitFor({timeout: 10000});
    await sendChat(a, '改回暮色茶铺 18:30 两杯经典奶茶。');
    const confirmation=await clickCardAction(a, '#chat-actions [data-card-op="confirm"]');
    assert.equal(confirmation.chat.status.state,'complete',confirmation.chat.message);

    // 7. Both participants automatically get #match-dialog with addon details & WhatsApp links
    const aMatch = a.getByRole('dialog', {name: '拼单配对成功'});
    const bMatch = b.getByRole('dialog', {name: '拼单配对成功'});
    await aMatch.waitFor({timeout: 10000});
    await bMatch.waitFor({timeout: 10000});

    assert.match((await aMatch.locator('li').filter({hasText: '茶冻'}).textContent()).replace(/\s+/g, ' '), /对方的订单.*经典奶茶 × 1、茶冻 × 1.*RM8\.00/);
    assert.match((await bMatch.locator('li').filter({hasText: '茶冻'}).textContent()).replace(/\s+/g, ' '), /我的订单.*经典奶茶 × 1、茶冻 × 1.*RM8\.00/);
    await aMatch.getByText('TeaPhone', {exact: true}).waitFor();
    await bMatch.getByText('TeaDesktop', {exact: true}).waitFor();

    const aLink = aMatch.getByRole('link', {name: '在 WhatsApp 联系'});
    const bLink = bMatch.getByRole('link', {name: '在 WhatsApp 联系'});
    assert.equal(await aLink.getAttribute('href'), 'https://wa.me/60123456782');
    assert.equal(await bLink.getAttribute('href'), 'https://wa.me/60123456781');

    await button(aMatch, '关闭').click();
    await button(bMatch, '关闭').click();

    // Conversation isolation check
    assert.ok((await a.locator('#chat-thread').innerText()).includes(eveningRequest));
    assert.ok(!(await b.locator('#chat-thread').innerText()).includes(eveningRequest));

    // 8. Reload both pages -> #match-dialog pops open again with intact WhatsApp links
    await a.reload();
    await aMatch.waitFor();
    assert.equal(await aLink.getAttribute('href'), 'https://wa.me/60123456782');
    await button(aMatch, '关闭').click();

    await b.reload();
    await bMatch.waitFor();
    assert.equal(await bLink.getAttribute('href'), 'https://wa.me/60123456781');
    await button(bMatch, '关闭').click();

    // 9. Navigate to #orders ('我的请求') -> verify both sides' items (including 茶冻 addon!) and WhatsApp contacts
    await a.getByRole('link', {name: '我的请求'}).click();
    await a.locator('#orders .match').waitFor();
    const aOrdersText = await a.locator('#orders').innerText();
    assert.match(aOrdersText, /经典奶茶 × 2/);
    assert.match(aOrdersText, /经典奶茶 × 1、茶冻 × 1/);
    assert.equal(await a.locator('.order-contacts').getByRole('link', {name: '在 WhatsApp 联系'}).getAttribute('href'), 'https://wa.me/60123456782');

    await b.getByRole('link', {name: '我的请求'}).click();
    await b.locator('#orders .match').waitFor();
    const bOrdersText = await b.locator('#orders').innerText();
    assert.match(bOrdersText, /经典奶茶 × 1、茶冻 × 1/);
    assert.match(bOrdersText, /经典奶茶 × 2/);
    assert.equal(await b.locator('.order-contacts').getByRole('link', {name: '在 WhatsApp 联系'}).getAttribute('href'), 'https://wa.me/60123456781');

    // Third uninvolved user sees no match dialog and no participant phone numbers
    assert.equal(await c.locator('#match-dialog').isVisible(), false);
    assert.ok(!((await c.content()).includes('60123456781') || (await c.content()).includes('60123456782')));

    // Audit model calls: authenticated, tool-calling enabled, and zero raw WhatsApp numbers leaked to upstream LLM
    assert.ok(modelCalls.some(call => call.model === 'browser-mock' && call.authorized && call.hasTools));
    assert.ok(modelCalls.every(call => !JSON.stringify(call.messages).includes('+6012345678')));
    assert.ok(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Mobile viewport must not overflow horizontally');
    assert.deepEqual(errors, []);
    console.log('Pure conversational AI assistant browser flow passed on desktop and mobile.');
  } finally {
    await browser?.close();
    await new Promise(resolve => mock.close(resolve));
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
    rmSync(directory, {recursive: true, force: true});
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
