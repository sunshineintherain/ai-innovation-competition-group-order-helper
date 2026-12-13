const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {once}=require('node:events');
const {spawn}=require('node:child_process');
const {launchBrowser}=require('./browser-members.cjs');

async function run(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'campus-decision-local-'));
  const file=path.join(dir,'state.json');
  const proc=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'0',CAMPUS_STATE:file},stdio:['ignore','pipe','inherit']});
  let browser;
  try{
    const url=await Promise.race([once(proc.stdout,'data').then(([msg])=>String(msg).trim().split(' ').at(-1)),once(proc,'exit').then(()=>{throw Error('Server not ready');})]);
    browser=await launchBrowser();
    for(const width of [1366,390]){
      const page=await browser.newPage({viewport:{width,height:850}});
      await page.goto(url);
      await page.locator('#language-toggle').click();
      await page.getByRole('button',{name:'Create account',exact:true}).click();
      await page.locator('input[name=name]').fill('LocalDecision'+width);
      await page.locator('input[name=password]').fill('isolated-fixture-password');
      await page.locator('input[name=whatsapp]').fill(width===390?'+12025550171':'+12025550172');
      await page.getByRole('button',{name:'Create account and sign in',exact:true}).click();
      const afterAction=async action=>{
        const response=page.waitForResponse(r=>r.url().endsWith('/api/assistant')&&r.request().method()==='POST');
        await action();
        const r=await response;assert.equal(r.status(),200);
        return (await r.json()).chat;
      };
      const say=async text=>{
        await page.locator('#chat-input').fill(text);
        return afterAction(()=>page.locator('#chat-form button').click());
      };
      const prepared=await say('1份 Lunch Set from Demo Café, budget RM25, preferred pickup 12:30');
      await page.locator('#requirements-panel summary').click();
      const budget=page.locator('[data-requirement-key=budget]');
      await budget.getByText('RM25.00',{exact:true}).waitFor();
      assert.ok(prepared.execution.events.some(e=>e.stage==='calculating_prices'&&e.status==='done'));
      await afterAction(()=>page.locator('#plan-ranking').selectOption('price'));
      await say('What if I increase my budget by RM2?');
      const panel=page.locator('#what-if-panel');
      await panel.getByRole('heading',{name:'What-if analysis',exact:true}).waitFor();
      await budget.getByText('RM25.00',{exact:true}).waitFor();
      await afterAction(()=>panel.getByRole('button',{name:'Apply these requirement changes'}).click());
      await budget.getByText('RM27.00',{exact:true}).waitFor();
      await afterAction(()=>budget.getByRole('button',{name:'Undo Budget limit'}).click());
      await budget.getByText('RM25.00',{exact:true}).waitFor();
      await afterAction(()=>budget.getByRole('button',{name:'Redo Budget limit'}).click());
      await budget.getByText('RM27.00',{exact:true}).waitFor();
      await page.reload();
      await page.locator('#requirements-panel summary').click();
      await budget.getByText('RM27.00',{exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      await page.close();
    }
    const state=JSON.parse(fs.readFileSync(file,'utf8'));
    assert.equal(Object.values(state.assistant).flatMap(a=>Object.keys(a.writes??{})).length,0);
    assert.ok(Object.values(state.members).every(b=>!b.requests.length && !b.groups.length));
    console.log('PASS local backend + Chromium desktop/mobile: real planner progress, what-if apply, undo/redo, refresh, zero order writes.');
  }finally{
    if(browser)await browser.close();
    if(proc.exitCode===null){const exited=once(proc,'exit');proc.kill();await exited;}
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
