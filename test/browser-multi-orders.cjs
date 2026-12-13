const {once} = require('node:events');
const {spawn} = require('node:child_process');
const {mkdtempSync,readFileSync,rmSync,writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join,resolve} = require('node:path');
const assert = require('node:assert/strict');
const {launchBrowser} = require('./browser-members.cjs');

async function run() {
  const dir=mkdtempSync(join(tmpdir(),'campus-multi-browser-'));
  const sites=process.argv.includes('--sites');
  let child,browser,db;
  try {
    const {seed} = await import('../board.mjs');
    const {initialBoard} = await import('../member-board.mjs');
    const {initialAgent} = await import('../agent.mjs');
    const {multiShops, products} = await import('./multi-fixture.mjs');
    const legacy=seed();
    const initial={legacy,members:initialBoard(legacy),agent:initialAgent(),accounts:[],sessions:{}};
    initial.members.demo.directories.demo=multiShops();
    let url, routeWorker;
    if (sites) {
      const {default:worker} = await import('../sites-campus/dist/server/index.js');
      const {localBinding} = await import('../sites-campus/local-db.mjs');
      const {DatabaseSync} = await import('node:sqlite');
      db=new DatabaseSync(':memory:');
      db.exec(readFileSync(resolve(__dirname,'../sites-campus/drizzle/0000_campus.sql'),'utf8'));
      db.prepare('INSERT INTO campus_state(part,revision,payload) VALUES(0,1,?)').run(JSON.stringify(initial));
      const env={DB:localBinding(db)};
      url='https://campus.test';
      routeWorker=route=> {
        const request=route.request();
        return worker.fetch(new Request(request.url(),{method:request.method(),headers:request.headers(),
          body:request.postData()||undefined}),env).then(async response=>route.fulfill({
          status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer()),
        }));
      };
    } else {
      const file=join(dir,'board.json');
      writeFileSync(file,JSON.stringify(initial));
      child=spawn(process.execPath,['server.mjs'],{cwd:resolve(__dirname,'..'),
        env:{...process.env,PORT:'0',CAMPUS_STATE:file},stdio:['ignore','pipe','inherit'],windowsHide:true});
      url=await Promise.race([once(child.stdout,'data').then(([buf])=>buf.toString().trim().split(' ').at(-1)),
        once(child,'exit').then(()=>{throw Error('Test server exited early');})]);
    }
    browser=await launchBrowser();
    const pages = [];
    for (const [index,width] of [1366,390,390].entries()) {
      const page=await browser.newPage({viewport:{width,height:880},isMobile:width===390});
      pages.push(page);
      if (routeWorker) await page.route(url+'/**',routeWorker);
      await page.goto(url);
      if (index===1) {
        await page.locator('#language-toggle').click();
        await page.waitForFunction(()=>document.documentElement.lang==='en');
      }
      await page.locator('[data-do=switch]').click();
      await page.locator('#auth [name=name]').fill('QA Member '+(index+1));
      await page.locator('#auth [name=password]').fill('synthetic-passphrase');
      await page.locator('#auth [name=whatsapp]').fill('+6012555012'+index);
      await page.locator('#auth button[type=submit],#auth button.solid').click();
      await page.locator('#chat-input').waitFor();
    }
    const [a,b,c] = pages;
    await a.locator('#chat-input').fill('我们三个人订饮料。我一杯无糖，预算RM10，18:40前必须拿到；室友两杯普通奶茶，总预算RM20，可以等到19:00；第三个人还没确定口味。尽量一起拼，分开明显更合适也可以。');
    await a.locator('#chat-input').press('Enter');
    await a.locator('#multi-editor').waitFor();
    assert.equal(await a.locator('[data-editor-member]').count(),3);
    await a.locator('[data-editor-member]').nth(0).locator('[name=pickup]').selectOption('group');
    await a.locator('[data-editor-member]').nth(1).locator('[name=pickup]').selectOption('group');
    await a.locator('#multi-editor button[type=submit]').click();
    await a.locator('[data-plan-kind=partial]').waitFor();
    assert.ok((await a.locator('.multi-page').innerText()).includes('还需补充'));
    await a.locator('[data-multi=invite]').first().click();
    await a.locator('input[name=invite]').first().waitFor();
    const codeB=await a.locator('input[name=invite]').first().inputValue();
    await a.locator('[data-multi=invite]').nth(1).click();
    await a.locator('input[name=invite]').nth(1).waitFor();
    const codeC=await a.locator('input[name=invite]').nth(1).inputValue();
    for (const [page,code] of [[b,codeB],[c,codeC]]) {
      await page.locator('#nav a[href="#multi-orders"]').click();
      await page.locator('#multi-join input').fill(code);
      await page.locator('#multi-join button[type=submit]').click();
      await page.locator('.multi-page h1').filter({hasText:'饮料拼单'}).waitFor();
    }
    await c.locator('[data-multi=edit]').click();
    await c.locator('[name=budget]').fill('8');
    await c.locator('[name=latest]').fill('19:00');
    await c.locator('[name=pickup]').selectOption('group');
    await c.locator('[data-multi=add-line]').click();
    await c.locator('[name=match]').selectOption('name');
    await c.locator('[name=item]').fill(products.fruit.name);
    await c.locator('#multi-editor button[type=submit]').click();
    await c.locator('[data-plan-kind=combined]').waitFor();
    await a.reload();
    await a.locator('[data-plan-kind=combined]').waitFor();
    await a.locator('[data-plan-kind=split]').waitFor();
    if (process.env.CAMPUS_MULTI_SCREEN_DIR) {
      await a.screenshot({path:join(process.env.CAMPUS_MULTI_SCREEN_DIR,'comparison-desktop.png'),fullPage:true});
      await b.reload();
      await b.getByRole('heading',{name:/All together|Split orders/}).first().waitFor();
      await b.screenshot({path:join(process.env.CAMPUS_MULTI_SCREEN_DIR,'comparison-mobile-en.png'),fullPage:true});
    }
    for (const page of [b,c]) {
      await page.locator('[data-multi=edit]').click();
      await page.locator('[name=earliest]').fill('18:50');
      await page.locator('#multi-editor button[type=submit]').click();
      await page.locator('#multi-editor').waitFor({state:'detached'});
    }
    await a.reload();
    await a.locator('[data-plan-kind=split] [data-multi=select]').click();
    await a.locator('[data-multi=confirm]').click();
    await a.locator('[data-status=submitted]').waitFor();
    await b.reload();
    await b.getByRole('button',{name:'Confirm my order'}).click();
    await b.getByText('Confirmed · 室友',{exact:true}).waitFor();
    assert.equal(await b.locator('[data-status=submitted]').count(),0);
    await c.reload();
    await c.locator('[data-multi=withdraw]').click();
    await c.locator('#multi-join').waitFor();
    await a.reload();
    await a.locator('[data-status=invalid]').waitFor();
    await a.locator('[data-status=submitted]').waitFor();
    await a.locator('[data-multi=select]').first().click();
    await a.getByText('等待确认 · 室友',{exact:true}).waitFor();
    await b.reload();
    await b.getByRole('button',{name:'Confirm my order'}).click();
    await b.locator('[data-status=submitted]').waitFor();
    await b.reload();
    await b.getByText(/Arrange payment and collection separately/).waitFor();
    assert.equal(await b.locator('[data-status=submitted]').count(),1);
    for (const page of pages) assert.ok(await page.evaluate(()=>
      document.documentElement.scrollWidth<=document.documentElement.clientWidth),
      'Multi-person page has horizontal overflow');
    console.log(`PASS ${sites?'Sites Worker':'Node'}: three accounts, chat intake, desktop and mobile, English and Chinese, compare, exit, replan, separate confirmations and reload.`);
  } finally {
    await browser?.close();
    if (child && child.exitCode===null) {
      const stopped=once(child,'exit');
      child.kill();
      await stopped;
    }
    db?.close();
    rmSync(dir,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
