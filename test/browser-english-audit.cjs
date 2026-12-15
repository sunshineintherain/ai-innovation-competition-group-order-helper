const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {launchBrowser, createTestAdmin, openDemo} = require('./browser-members.cjs');

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'campus-english-'));
  const file = path.join(dir,'state.json');
  const admin = createTestAdmin(file);
  const proc = spawn(process.execPath,['server.mjs'],{
    env:{...process.env,PORT:'0',CAMPUS_STATE:file}, stdio:['ignore','pipe','inherit']
  });
  let browser;
  try {
    const [message] = await once(proc.stdout,'data');
    const url = message.toString().trim().split(' ').at(-1);
    browser = await launchBrowser();
    const page = await browser.newPage({viewport:{width:1366,height:768}});
    page.setDefaultTimeout(6000);
    const issues = new Set();
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    async function scan(label, selector) {
      await page.locator(selector).first().waitFor();
      const hits = await page.evaluate(()=>{
        const hits = [];
        const check = text=>{if (/\p{Script=Han}/u.test(text)) hits.push(text.trim().slice(0,130))};
        // The native-language toggle, user-authored text and editable source are intentional.
        for (const node of document.querySelectorAll('body *')) {
          if (!node.getClientRects().length || node.closest('#language-toggle,#language,.user-bubble,.message.user,pre.code-preview')) continue;
          for (const child of node.childNodes) if (child.nodeType===Node.TEXT_NODE) check(child.textContent);
          for (const attr of ['aria-label','placeholder','title']) check(node.getAttribute(attr) || '');
          if (node.tagName==='SELECT') for(const option of node.options) check(option.textContent);
        }
        if(document.documentElement.scrollWidth>innerWidth+1) hits.push('Horizontal overflow '+innerWidth);
        return hits;
      });
      for (const hit of hits) issues.add(hit);
      console.log(label, [...new Set(hits)]);
    }
    await page.goto(url);
    await page.locator('#language-toggle').click();
    await scan('Home','html[lang=en] #auth');
    await page.locator('[data-do=switch]').click();
    await scan('Register','input[name=whatsapp]');
    await page.locator('input[name=name]').fill('Synthetic Student');
    await page.locator('input[name=password]').fill('Synthetic-member-123');
    await page.locator('input[name=whatsapp]').fill('+12025550178');
    await page.locator('form#auth button').click();
    await scan('Menu','#chat-input');
    await page.locator('.waiting-toggle').click();
    await scan('Waiting','#waiting-panel');
    await page.locator('#waiting-close').click();
    await page.locator('#chat-input').fill('1 cup 经典奶茶 from 暮色茶铺 at 18:30, budget at most RM12, no add-ons');
    await page.locator('#chat-form button').click();
    await page.locator('#requirements-panel summary').click();
    await scan('Quotes','.quote-card');
    if (!await page.locator('#chat-thread [data-card-op=start]').count())
      await page.locator('#chat-thread [data-card-op=select]').first().click();
    await page.locator('#chat-thread [data-card-op=start]').first().click();
    await scan('Checkout','#checkout-dialog');
    await page.locator('[data-close-checkout]').click();
    await page.locator('[href="#multi-orders"]').click();
    await scan('Multi-person orders','#main form');
    await page.locator('[href="#orders"]').click();
    await scan('Orders','[data-do=manual]');
    await page.locator('[data-do=manual]').click();
    await scan('Manual order','#review-form');
    await openDemo(page,url,admin);
    await page.goto(url+'/#admin');
    await scan('Admin','#provider-form');
    await page.locator('[data-prompt-tab=parse]').click();
    await scan('Parser','#prompt-form');
    if(await page.locator('.demo-console-panel summary').count()){
      await page.locator('.demo-console-panel summary').click();
      await scan('Console','.demo-console-body');
    }
    await page.goto(url+'/competition');
    // UI fault injection only. The mock state is never counted as a real model turn.
    let original, retried;
    await page.route('**/api/competition', async route=>{
      const body=route.request().postDataJSON();
      if (body?.op!=='chat') return route.continue();
      if (body.retry) {
        retried = body;
        return route.fulfill({json:{...original,agent:{status:'offline'}}});
      }
      original = await (await route.fetch()).json();
      return route.fulfill({json:{...original,agent:{status:'fallback',reason:'timeout'}}});
    });
    const requestText = 'Please compare 1 Milk Tea at 18:30, no more than RM12.';
    await page.locator('.composer input').fill(requestText);
    await page.locator('.composer button').click();
    await page.locator('#agent-status[data-status=fallback]').waitFor();
    await page.locator('[data-op=retry-ai]').click();
    await page.locator('#agent-status[data-status=offline]').waitFor();
    assert.equal(retried.text,requestText);
    await page.unroute('**/api/competition');
    await page.locator('[data-op=reset]').click();
    await page.locator('#offline-mode').check();
    await page.locator('.prompt button').click();
    await page.locator('#agent-status[data-status=offline]').waitFor();
    await scan('Guest quote','.quotes button');
    const evidence = path.join(__dirname,'..','outputs','english-audit');
    fs.mkdirSync(evidence,{recursive:true});
    await page.locator('.quotes').screenshot({path:path.join(evidence,'offline-quotes.png')});
    for(const [width,height] of [[1920,1080],[1366,768],[1280,800],[768,1024],[390,844],[375,812],[360,800]]){
      await page.setViewportSize({width,height});
      await scan('Guest '+width,'.composer input');
    }
    await page.locator('[data-op=join]').first().click();
    await scan('Join request','aside .card');
    await page.getByText('Waiting for host',{exact:true}).waitFor();
    await page.locator('#student').selectOption('emma');
    await page.locator('[data-op=confirm]').click();
    await scan('Confirmation','aside .decision-metrics');
    await page.locator('aside .card').first().screenshot({path:path.join(evidence,'offline-confirmed-mobile.png')});
    assert.deepEqual([...issues],[]);
    assert.deepEqual(errors,[]);
    assert.match(await page.locator('body').innerText(),/This demonstration uses synthetic data\. No real purchases, payments or external messages are made\./);
    console.log('PASS English UI and accessible labels, seven guest viewports and mobile checkout.');
  } finally {
    await browser?.close();
    if (proc.exitCode === null) { const exit = once(proc,'exit'); proc.kill(); await exit; }
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
