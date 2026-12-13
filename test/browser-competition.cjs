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
