const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {mkdtempSync, rmSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const assert = require('node:assert/strict');
const http = require('node:http');
const {createTestAdmin,launchBrowser} = require('./browser-members.cjs');

async function run() {
  const directory = mkdtempSync(join(tmpdir(),'campus-assistant-browser-'));
  const stateFile=join(directory,'state.json');
  const admin=createTestAdmin(stateFile);
  const modelCalls=[];
  const mock=http.createServer(async(req,res)=>{
    const buffers=[];
    for await (const chunk of req) buffers.push(chunk);
    const {model,messages}=JSON.parse(Buffer.concat(buffers));
    const input=JSON.parse(messages.at(-1).content);
    modelCalls.push({model,input,authorized:req.headers.authorization==='Bearer browser-model-test-key'});
    const {platform}=input;
    const choice=input.interpret && input.text==='放学后六点半拿' ?
      platform.actions.find(action=>action.label==='18:30')?.ref : null;
    const message=platform.match?.status==='complete' ?
      `模型总结了你自己的订单，个人应付 RM${(platform.match.yourPaymentSen/100).toFixed(2)}。` : platform.platformStatus;
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({message,choice,suggestions:[]})}}]}));
  });
  mock.listen(0,'127.0.0.1');
  await once(mock,'listening');
  const child = spawn(process.execPath,['server.mjs'],{windowsHide:true,
    env:{...process.env,PORT:'0',CAMPUS_STATE:stateFile},stdio:['ignore','pipe','inherit']});
  let browser;
  try {
    const [message] = await once(child.stdout,'data');
    const url = String(message).trim().split(' ').at(-1);
    browser = await launchBrowser();
    const manager=await browser.newContext();
    const login = await manager.request.post(url+'/api/login',{data:admin});
    assert.equal(login.status(),200);
    const {token} = await login.json();
    assert.equal((await manager.request.post(url+'/api/admin/action',{data:{type:'provider-save',
      name:'Browser model',model:'browser-mock',apiKey:'browser-model-test-key',
      baseUrl:'http://127.0.0.1:'+mock.address().port},headers:{Authorization:'Bearer '+token}})).status(),200);
    const errors = [];
    const button = (page, name) => page.getByRole('button',{name,exact:true});
    async function member(name, number, width) {
      const page = await browser.newPage({viewport:{width,height:820}});
      page.setDefaultTimeout(10000);
      page.on('pageerror',error=>errors.push(error.message));
      await page.goto(url);
      await button(page,'注册账号').click();
      await page.getByLabel('用户名').fill(name);
      await page.getByLabel('密码',{exact:true}).fill('browser-tea-password');
      await page.getByLabel('WhatsApp 号码').fill(number);
      await button(page,'注册并登录').click();
      await page.getByRole('heading',{name:'AI 拼单助手'}).waitFor();
      return page;
    }
    async function order(page,shop,qty,typed=false) {
      await page.getByLabel('商品',{exact:true}).selectOption(shop+'/milk-tea');
      await page.getByLabel('数量',{exact:true}).fill(String(qty));
      await button(page,'开始拼单').click();
      await page.getByText('你想几点取货？',{exact:true}).waitFor();
      if (typed) {
        await page.getByLabel('回复助手').fill('放学后六点半拿');
        await button(page,'发送').click();
      } else await button(page,'18:30').click();
    }
    const a = await member('TeaDesktop','+60123456781',1200);
    const b = await member('TeaPhone','+60123456782',390);
    const c = await member('TeaThird','+60123456783',900);
    await order(c,'courtyard-tea',1);
    await c.getByText(/还差 1 人/).waitFor();
    await order(a,'evening-tea',2,true);
    await button(a,'查看推荐').waitFor();
    await button(a,'等待拼单').click();
    const listing=a.locator('#waiting-panel');
    await listing.locator('#waiting-list').getByText('加入即可成团',{exact:true}).waitFor();
    await listing.getByLabel('店铺',{exact:true}).selectOption('other');
    await listing.getByLabel('取货时段',{exact:true}).selectOption('18:30');
    await listing.getByLabel('商品类别',{exact:true}).selectOption('奶茶');
    await listing.getByRole('button',{name:'查看详情'}).click();
    await a.locator('#chat-thread').getByText(/经典奶茶 改为 乌龙奶茶.*RM15.00/).waitFor();
    await button(a,'返回当前拼单').click();
    await listing.getByRole('button',{name:'关闭',exact:true}).click();
    await button(a,'查看推荐').click();
    await a.getByText(/经典奶茶 → 乌龙奶茶.*RM15.00/).waitFor();
    await button(a,'继续等这家').click();
    await a.getByText(/已保留原店/).waitFor();
    await order(b,'evening-tea',1);
    await a.getByText(/还差 RM2.00/).waitFor();
    await button(b,'等待拼单').click();
    const mobileList=b.locator('#waiting-panel');
    await mobileList.getByText('还差金额 RM2.00').first().waitFor();
    await mobileList.getByRole('button',{name:'关闭',exact:true}).click();
    await a.getByRole('button',{name:/茶冻.*RM2.00/}).click();
    await button(a,'确认加购').click();
    const aMatch=a.getByRole('dialog',{name:'拼单配对成功'});
    const bMatch=b.getByRole('dialog',{name:'拼单配对成功'});
    await aMatch.waitFor();
    await bMatch.waitFor();
    assert.match((await aMatch.locator('li').filter({hasText:'茶冻'}).textContent()).replace(/\s+/g,' '),/我的订单.*茶冻.*RM14.00/);
    assert.match((await bMatch.locator('li').filter({hasText:'茶冻'}).textContent()).replace(/\s+/g,' '),/对方的订单.*茶冻/);
    await aMatch.getByText('TeaPhone',{exact:true}).waitFor();
    await bMatch.getByText('TeaDesktop',{exact:true}).waitFor();
    const aLink=aMatch.getByRole('link',{name:'在 WhatsApp 联系'});
    const bLink=bMatch.getByRole('link',{name:'在 WhatsApp 联系'});
    await aLink.waitFor();
    await bLink.waitFor();
    assert.equal(await aLink.getAttribute('href'),'https://wa.me/60123456782');
    assert.equal(await bLink.getAttribute('href'),'https://wa.me/60123456781');
    await button(aMatch,'关闭').click();
    await button(bMatch,'关闭').click();
    await a.locator('#chat-thread').getByText(/模型总结了你自己的订单，个人应付 RM14.00/).waitFor();
    await b.locator('#chat-thread').getByText(/模型总结了你自己的订单，个人应付 RM6.00/).waitFor();
    assert.ok((await a.locator('#chat-thread').innerText()).includes('放学后六点半拿'));
    assert.ok(!(await b.locator('#chat-thread').innerText()).includes('放学后六点半拿'));
    await a.reload();
    await aMatch.waitFor();
    assert.equal(await aLink.getAttribute('href'),'https://wa.me/60123456782');
    await button(aMatch,'关闭').click();
    await a.locator('#chat-thread').getByText(/个人应付 RM14.00/).waitFor();
    await b.reload();
    await bMatch.waitFor();
    assert.equal(await bLink.getAttribute('href'),'https://wa.me/60123456781');
    await button(bMatch,'关闭').click();
    await b.locator('#chat-thread').getByText(/个人应付 RM6.00/).waitFor();
    await a.getByRole('link',{name:'我的请求'}).click();
    assert.equal(await a.locator('.order-contacts').getByRole('link',{name:'在 WhatsApp 联系'}).getAttribute('href'),'https://wa.me/60123456782');
    await b.getByRole('link',{name:'我的请求'}).click();
    assert.equal(await b.locator('.order-contacts').getByRole('link',{name:'在 WhatsApp 联系'}).getAttribute('href'),'https://wa.me/60123456781');
    assert.ok(modelCalls.some(call=>call.model==='browser-mock' && call.authorized && call.input.text==='放学后六点半拿'));
    assert.ok(modelCalls.every(call=>!JSON.stringify(call.input).includes('+6012345678')));
    assert.ok(await b.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    console.log('AI assistant browser flow passed on desktop and mobile.');
  } finally {
    await browser?.close();
    await new Promise(resolve=>mock.close(resolve));
    if (child.exitCode===null && child.signalCode===null) {
      const exited = once(child,'exit');
      child.kill();
      await exited;
    }
    rmSync(directory,{recursive:true,force:true});
  }
}

run().catch(error=>{ console.error(error); process.exitCode=1; });
