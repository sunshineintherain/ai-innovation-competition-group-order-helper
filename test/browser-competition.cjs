const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {launchBrowser} = require('./browser-members.cjs');

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'campus-competition-'));
  const proc = spawn(process.execPath,['server.mjs'],{
    cwd:path.resolve(__dirname,'..'),
    env:{...process.env,PORT:'0',CAMPUS_STATE:path.join(dir,'state.json')},
    stdio:['ignore','pipe','inherit']
  });
  let browser;
  try {
    const [message] = await once(proc.stdout,'data');
    const url = message.toString().trim().split(' ').at(-1);
    browser = await launchBrowser();
    const errors = [];
    async function open(width) {
      const page = await browser.newPage({viewport:{width,height:850}});
      page.setDefaultTimeout(6000);
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto(url);
      await page.getByRole('link',{name:'Create Account',exact:true}).click();
      await page.locator('input[name=whatsapp]').waitFor();
      await page.getByRole('link',{name:'Sign In',exact:true}).click();
      await page.locator('input[name=whatsapp]').waitFor({state:'detached'});
      await page.getByRole('link',{name:'Try Live Demo'}).click();
      await page.locator('#student').waitFor();
      assert.equal(await page.locator('html').getAttribute('lang'),'en');
      assert.equal(await page.locator('input[type=password],input[type=tel],input[type=email]').count(),0);
      return page;
    }
    const layout = async page => assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    async function send(page,text) {
      const turns = await page.locator('.history .user').count();
      await page.locator('.composer input').fill(text);
      await page.locator('.composer button').click();
      await page.locator('.history .user').nth(turns).waitFor();
    }
    const trial = await open(375);
    await send(trial,'One Milk Tea at 18:30 under RM12.');
    await send(trial,'What if I increase my budget to RM15?');
    const comparison = trial.getByRole('region',{name:'What-if comparison'});
    await comparison.waitFor();
    const details = await comparison.innerText();
    for (const fact of [/Original/,/Preview/,/RM 12\.00/,/RM 15\.00/,/18:30/,/Matched|No match/])
      assert.match(details,fact);
    assert.equal(await trial.locator('.quotes button').count(),0);
    await layout(trial);
    await trial.close();

    // What-if E2E (EN desktop 1366px): Keep Original, Apply Changes, reload recovery, zero order writes
    const whatIfEn = await open(1366);
    await send(whatIfEn,'Two Milk Tea at 18:30 under RM12.');
    await send(whatIfEn,'What if I increase my budget to RM15?');
    const enComp = whatIfEn.getByRole('region',{name:'What-if comparison'});
    const enReqs = whatIfEn.getByRole('region',{name:'My Requirements'});
    await enComp.waitFor();
    const enText = await enComp.innerText();
    for (const fact of [/Original/,/Preview/,/RM 12\.00/,/RM 15\.00/,/RM 13\.00/,/18:30/,/No match/,/Matched/,/Apply Changes/,/Keep Original/])
      assert.match(enText,fact);
    assert.equal(await whatIfEn.locator('.quotes button').count(),0);
    assert.match(await enReqs.innerText(),/RM 12\.00/);
    assert.doesNotMatch(await enReqs.innerText(),/RM 15\.00/);
    await whatIfEn.getByText('No orders yet.',{exact:true}).waitFor();
    await layout(whatIfEn);
    await whatIfEn.reload();
    await enComp.waitFor();
    assert.match(await enComp.innerText(),/RM 13\.00/);
    assert.match(await enReqs.innerText(),/RM 12\.00/);
    await whatIfEn.locator('[data-op=keep_original]').click();
    await enComp.waitFor({state:'detached'});
    assert.match(await enReqs.innerText(),/RM 12\.00/);
    await whatIfEn.getByText('No orders yet.',{exact:true}).waitFor();
    await send(whatIfEn,'What if I increase my budget to RM15?');
    await enComp.waitFor();
    await whatIfEn.locator('[data-op=apply_preview]').click();
    await enComp.waitFor({state:'detached'});
    assert.match(await enReqs.innerText(),/RM 15\.00/);
    await whatIfEn.locator('.quotes button').first().waitFor();
    assert.match(await whatIfEn.locator('.quotes').innerText(),/RM 13\.00/);
    await whatIfEn.getByText('No orders yet.',{exact:true}).waitFor();
    await whatIfEn.reload();
    await enReqs.waitFor();
    assert.match(await enReqs.innerText(),/RM 15\.00/);
    await whatIfEn.getByText('No orders yet.',{exact:true}).waitFor();
    await layout(whatIfEn);
    await whatIfEn.close();

    // What-if E2E (ZH mobile 375px): wait longer + reload recovery + store change + Grove Kitchen snack discount
    const whatIfZh = await open(375);
    await whatIfZh.locator('#language').click();
    await send(whatIfZh,'一杯奶茶，18:00，最晚18:20，预算12元');
    await send(whatIfZh,'如果我再等十分钟呢？');
    const zhComp = whatIfZh.getByRole('region',{name:'假设试算对比'});
    const zhReqs = whatIfZh.getByRole('region',{name:'我的要求'});
    await zhComp.waitFor();
    const zhWaitText = await zhComp.innerText();
    for (const fact of [/原方案/,/试算方案/,/18:00/,/18:30/,/RM 9\.50/,/RM 6\.50/,/等待拼单/,/可匹配|已匹配/,/应用调整/,/保留原方案/])
      assert.match(zhWaitText,fact);
    assert.equal(await whatIfZh.locator('.quotes button').count(),0);
    assert.match(await zhReqs.innerText(),/最晚.*18:20/);
    await layout(whatIfZh);
    await whatIfZh.reload();
    await zhComp.waitFor();
    assert.equal(await whatIfZh.locator('html').getAttribute('lang'),'zh-CN');
    assert.match(await zhComp.innerText(),/RM 6\.50/);
    assert.match(await zhComp.innerText(),/18:30/);
    await whatIfZh.locator('[data-op=keep_original]').click();
    await zhComp.waitFor({state:'detached'});
    await whatIfZh.locator('.quotes button').first().waitFor();
    assert.match(await zhReqs.innerText(),/最晚.*18:20/);
    await send(whatIfZh,'如果我换一家店呢？');
    await zhComp.waitFor();
    assert.match(await zhComp.innerText(),/无匹配/);
    await layout(whatIfZh);
    await whatIfZh.locator('[data-op=keep_original]').click();
    await zhComp.waitFor({state:'detached'});
    await whatIfZh.locator('[data-op=scenario]').click();
    await whatIfZh.getByText('场景 2',{exact:false}).waitFor();
    await send(whatIfZh,'两份豆腐，13:00，预算25元');
    await send(whatIfZh,'加个小食会更便宜吗？');
    await zhComp.waitFor();
    const zhSnackText = await zhComp.innerText();
    for (const fact of [/RM 23\.00/,/RM 20\.00/,/省 RM 3\.00/,/Egg/])
      assert.match(zhSnackText,fact);
    await layout(whatIfZh);
    await whatIfZh.close();

    // What-if E2E (mobile 375px): student switching isolation & rapid double-click guard on delta +RM3
    const guardPage = await open(375);
    await send(guardPage,'One Milk Tea at 18:30 under RM12.');
    await send(guardPage,'What if I increase my budget by RM3?');
    const guardComp = guardPage.getByRole('region',{name:'What-if comparison'});
    const guardReqs = guardPage.getByRole('region',{name:'My Requirements'});
    await guardComp.waitFor();
    await guardPage.locator('#student').selectOption('emma');
    await guardComp.waitFor({state:'detached'});
    assert.equal(await guardComp.count(),0);
    await guardPage.locator('#student').selectOption('alex');
    await guardComp.waitFor();
    await guardPage.evaluate(()=>{
      const btn = document.querySelector('[data-op=apply_preview]');
      btn.click();
      btn.click();
    });
    await guardComp.waitFor({state:'detached'});
    assert.match(await guardReqs.innerText(),/RM 15\.00/);
    assert.doesNotMatch(await guardReqs.innerText(),/RM 18\.00/);
    await guardPage.locator('.quotes button').first().waitFor();
    await guardPage.getByText('No orders yet.',{exact:true}).waitFor();
    await layout(guardPage);
    await guardPage.close();
    for (const zh of [false,true]) {
      const page = await open(zh ? 375 : 1366);
      if (zh) await page.locator('#language').click();
      await send(page,zh ? '一杯奶茶，18:30，预算1元' : 'One Milk Tea at 18:30 under RM1');
      await page.reload();
      await send(page,zh ? '这次不加购' : 'No add-ons this time');
      await page.reload();
      await page.locator('#student').waitFor();
      assert.equal(await page.locator('.quotes button').count(),0);
      const requirements = page.getByRole('region',{name:zh ? '我的要求' : 'My Requirements'});
      const details = await requirements.innerText();
      for (const pattern of [/Milk Tea/,/18:30/,/RM\s?1\.00/,zh ? /不加购/ : /No add-ons/]) assert.match(details,pattern);
      assert.match(await page.locator('.history .message').last().innerText(),zh ? /预算/ : /budget/i);
      await layout(page);
      await page.locator('[data-op=reset]').click();
      await page.locator('.prompt').waitFor();
      assert.equal(await requirements.count(),0);
      await send(page,zh ? '最晚18:45，一杯奶茶，18:30，预算12元' :
        'One Milk Tea at 18:30, no later than 18:45, under RM12');
      await page.reload();
      await page.locator('.quotes button').first().waitFor();
      assert.doesNotMatch(await page.locator('.quotes').innerText(),/19:00/);
      assert.match(await requirements.innerText(),zh ? /最晚.*18:45/ : /By.*18:45/);
      await layout(page);
      await page.close();
    }
    const desktop = await open(1366);
    const mobile = await open(375);
    for (const page of [desktop,mobile]) {
      await layout(page);
      await page.locator('#language').click();
      await page.getByText('切换学生',{exact:false}).first().waitFor();
      await page.locator('#language').click();
      await page.locator('.prompt button').click();
      await page.locator('[data-op=join]').first().click();
      await page.getByText('Waiting for host',{exact:true}).waitFor();
      await layout(page);
      await page.reload();
      await page.getByText('Waiting for host',{exact:true}).waitFor();
      await page.locator('#student').selectOption('emma');
      await page.locator('[data-op=confirm]').waitFor();
      assert.equal(await page.locator('.history .user').count(),0);
      await page.locator('[data-op=confirm]').click();
      await page.getByText('Complete',{exact:true}).waitFor();
      await page.locator('#student').selectOption('daniel');
      await page.getByText('No orders yet.',{exact:true}).waitFor();
      await page.locator('#student').selectOption('alex');
      await page.locator('.history .user').waitFor();
      await page.getByText('Complete',{exact:true}).waitFor();
      await layout(page);
    }
    await mobile.locator('[data-op=scenario]').click();
    await mobile.getByText('Scenario 2',{exact:false}).waitFor();
    await mobile.locator('[data-op=reset]').click();
    await mobile.getByText('No orders yet.',{exact:true}).waitFor();
    await desktop.reload();
    await desktop.getByText('Complete',{exact:true}).waitFor();
    await desktop.goto(url+'/demo');
    await desktop.getByText('Complete',{exact:true}).waitFor();
    await desktop.locator('#home').click();
    await desktop.locator('#auth').waitFor();
    assert.deepEqual(errors,[]);
    console.log('PASS competition homepage, bilingual desktop/mobile checkout, identity history, refresh, separate contexts, reset, scenario and /demo.');
  } finally {
    if (browser) await browser.close();
    if (proc.exitCode === null) { const exit = once(proc,'exit'); proc.kill(); await exit; }
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
