const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {launchBrowser} = require('./browser-members.cjs');

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'campus-language-'));
  const proc = spawn(process.execPath,['server.mjs'],{
    env:{...process.env,PORT:'0',CAMPUS_STATE:path.join(dir,'state.json')},
    stdio:['ignore','pipe','inherit']
  });
  let browser;
  try {
    const [message] = await once(proc.stdout,'data');
    const url = message.toString().trim().split(' ').at(-1);
    browser = await launchBrowser();
    for (const width of [1366,390]) {
      const page = await browser.newPage({viewport:{width,height:880}});
      await page.goto(url);
      await page.getByRole('heading',{name:'账号登录',exact:true}).waitFor();
      assert.equal(await page.locator('html').getAttribute('lang'),'zh-CN');
      await page.locator('#language-toggle').click();
      await page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();
      assert.equal(await page.locator('html').getAttribute('lang'),'en');
      assert.equal(await page.getByText('账号登录',{exact:true}).count(),0);
      await page.reload();
      await page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      await page.locator('#language-toggle').click();
      await page.getByRole('heading',{name:'账号登录',exact:true}).waitFor();
      if(width===390) await page.locator('#language-toggle').click();
      const en=width===390;
      await page.getByRole('button',{name:en?'Create account':'注册账号',exact:true}).click();
      await page.locator('input[name=name]').fill('Planning QA '+width);
      await page.locator('input[name=password]').fill('planning-qa-password');
      await page.locator('input[name=whatsapp]').fill(en?'+12025550172':'+12025550171');
      await page.getByRole('button',{name:en?'Create account and sign in':'注册并登录',exact:true}).click();
      const say=async text=>{
        await page.locator('#chat-input').fill(text);
        const response=page.waitForResponse(r=>r.url().endsWith('/api/assistant')&&r.request().method()==='POST');
        await page.locator('#chat-form button').click();
        assert.equal((await response).status(),200);
      };
      await say(en?'1 cup 经典奶茶 from 暮色茶铺 at 18:30, budget at most RM12, no add-ons':'暮色茶铺 1杯经典奶茶，必须18:30，最多RM12，不加购');
      await page.locator('#requirements-panel summary').click();
      await page.locator('#requirements-content').getByText('RM12.00',{exact:false}).first().waitFor();
      await say(en?'Latest pickup by 18:35':'最晚18:35');
      await page.locator('#requirements-content').getByText('18:35',{exact:false}).first().waitFor();
      await page.reload();
      await page.locator('#requirements-panel summary').click();
      await page.locator('#requirements-content').getByText('18:35',{exact:false}).first().waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      assert.ok(await page.locator('#plan-comparison .quote-card').count());
      await page.close();
    }
    console.log('PASS latest home switches one-language Chinese/English UI and persists the choice at desktop and mobile widths.');
  } finally {
    if (browser) await browser.close();
    if (proc.exitCode === null) { const exit = once(proc,'exit'); proc.kill(); await exit; }
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
