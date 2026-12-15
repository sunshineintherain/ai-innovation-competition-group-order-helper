// A clean browser context. Never register, inspect a member account or send a payment.
const {chromium}=require(process.env.PW_MODULE||'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const prompts=[
  "I want one sugar-free milk tea at 19:00. My maximum budget is RM12. Can you compare the available options and tell me how much I could save by ordering with someone else? Do not place an order yet.",
  "I can collect it up to 30 minutes later, but I do not want any add-ons. Which option gives me the best value?",
  "That sounds good, but let me ask my roommate first. Please do not place an order.",
  "I would like to start this group order. Show me the final details before confirming.",
  "I want to join an existing milk tea order at 19:00. My budget is RM12. How much would I actually pay?",
  "I would like to join this group. Please show me the final price and pickup arrangements.",
  "I approve this partner. Show me the final confirmation.",
  "I need one milk tea by 19:00 for at most RM1. No add-ons, no changes to my budget. Is there a match? Do not place an order.",
  "What would happen if I increased my budget by RM2? Just compare the options without changing my current order.",
  "Find another option that meets my original requirements. Do not change my budget or place a new order without asking me."
];
const live=process.argv.includes('--hosted');
const base=live?'https://campus-group-order-helper.finitejoy64.chatgpt.site':'http://127.0.0.1:43129';
const dir='outputs/'+(live?'hosted-final':'local-final');
fs.mkdirSync(dir,{recursive:true});
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.TEST_BROWSER});
 const p=await browser.newPage({viewport:{width:1366,height:768}});
 p.setDefaultTimeout(28000);
 const logs=[];
 try{
   await p.goto(base+'/competition');
   await p.locator('#student').waitFor();
   const run=async action=>{
     const timed=Date.now();
     const resp=p.waitForResponse(r=>r.url().endsWith('/api/competition')&&r.request().method()==='POST');
     await action();
     const r=await resp;
     assert.equal(r.status(),200);
     const data=await r.json();
     await p.locator('.composer input:enabled').waitFor();
     const body=(await p.locator('body').innerText()).replace(await p.locator('#language').innerText(),'');
     assert.doesNotMatch(body,/[\u3400-\u9fff]/);
     assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
     return [data,Date.now()-timed];
   };
   const shot=async name=>p.screenshot({path:dir+'/'+name+'.png',fullPage:true});
   const click=async op=>(await run(()=>p.locator('[data-op="'+op+'"]').first().click()))[0];
   const swap=async id=>(await run(()=>p.locator('#student').selectOption(id)))[0];
   const chat=async n=>{
     await p.locator('.composer input').fill(prompts[n-1]);
     const [v,ms]=await run(()=>p.locator('.composer button').click());
     const {status,tool,reason,calls,elapsedMs}=v.agent;
     const row={n,input:prompts[n-1],status,tool,reason,calls,elapsedMs,ms,reply:v.history.at(-1).text,orders:v.orders.map(o=>o.status),budget:v.requirements?.budget};
     logs.push(row);
     fs.writeFileSync(dir+'/turns.json',JSON.stringify(logs,null,2));
     console.log(n,status,tool,reason,ms,row.orders,row.budget,row.reply.slice(0,100));
     if(live)assert.equal(status,'ready');
     if(n!==7)assert.equal(v.orders.length,0);
     return v;
   };
   const first=await chat(1);
   assert.equal(first.requirements.budget,1200);
   assert.equal(first.quotes[0].time,'19:00');
   assert.equal(first.quotes[0].pay,950);
   await shot('comparison');
   const mod=await chat(2);
   assert.equal(mod.requirements.acceptAddons,false);
   assert.equal(mod.requirements.budget,1200);
   await chat(3);
   await chat(4);
   assert.equal((await click('start')).orders[0].status,'waiting');
   await p.setViewportSize({width:390,height:844});
   await swap('daniel');
   const q=await chat(5);
   assert.equal(q.quotes.find(o=>o.type==='join').pay,650);
   assert.match(q.history.at(-1).text,/host/i);
   await chat(6);
   assert.equal((await click('join')).orders[0].status,'pending');
   await shot('pending');
   await swap('alex');
   assert.equal((await chat(7)).orders[0].status,'confirm');
   const receipt=(await click('confirm')).orders[0];
   assert.equal(receipt.status,'complete');
   assert.equal(receipt.impact.groupSavings,600);
   await p.reload();
   await p.getByText('Complete',{exact:true}).waitFor();
   assert.doesNotMatch(await p.locator('#execution-slot').innerText(),/Waiting for your approval/i);
   await shot('receipt');
   assert.equal((await swap('daniel')).orders[0].pay,650);
   assert.equal((await swap('emma')).orders.some(o=>o.status==='complete'),false);
   await click('reset');
   await p.setViewportSize({width:1280,height:800});
   const impossible=await chat(8);
   assert.match(impossible.history.at(-1).text,/meets.*deadline/i);
   assert.equal(impossible.quotes.length,0);
   await shot('budget');
   const trial=await chat(9);
   assert.equal(trial.preview.prefs.budget,300);
   assert.equal(trial.requirements.budget,100);
   await click('keep_original');
   await p.locator('details.scenario-controls summary').click();
   const [changed]=await run(()=>p.locator('[data-sc-fire="partner-leaves"]').click());
   assert.equal(changed.eventNotice.kind,'applied');
   assert.equal((await chat(10)).requirements.budget,100);
   await p.locator('#offline-mode').check();
   await p.locator('.composer input').fill('New task Milk Tea at 18:30 under RM12');
   const [off]=await run(()=>p.locator('.composer button').click());
   assert.equal(off.agent.status,'offline');
   assert.equal(off.agent.calls,0);
   await click('reset');
   console.log('PASS',live?'hosted':'local',receipt.impact);
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,210),e.stack.split('\n').filter(l=>l.includes('verify-guest')).at(-1));process.exitCode=1});
