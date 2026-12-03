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
