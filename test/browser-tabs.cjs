const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {mkdtempSync, rmSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const assert = require('node:assert/strict');
const {launchBrowser} = require('./browser-members.cjs');

// 只看本站的 cookie：环境里的代理/扩展可能塞进第三方 cookie，那与本站无关。
const appCookies = async context => (await context.cookies()).filter(cookie => /localhost|127\.0\.0\.1/.test(cookie.domain));
async function run() {
  const directory = mkdtempSync(join(tmpdir(), 'campus-tabs-'));
  const child = spawn(process.execPath, ['server.mjs'], {cwd:require('node:path').resolve(__dirname,'..'),windowsHide:true,
    env:{...process.env, PORT:'0', CAMPUS_STATE:join(directory,'board.json'), CAMPUS_AUTH_DIAGNOSTICS:'1'},
    stdio:['ignore','pipe','inherit']});
  let context;
  try {
    const [startup] = await once(child.stdout,'data');
    const url = String(startup).trim().split(' ').at(-1);
    child.stdout.on('data',data=>process.stdout.write(data));
    context = await launchBrowser(join(directory,'chrome-profile'));
    const a = await context.newPage();
    const b = await context.newPage();
    assert.equal(a.context(),b.context());
    const identities = new Map([[a,[]],[b,[]]]);
    for (const page of [a,b]) page.on('response',async response=>{
      if (response.url()===url+'/api/me') {
        const data = await response.json();
        identities.get(page).push(data.user?.name ?? 'anonymous');
      }
    });
    const button = (page,name) => page.getByRole('button',{name,exact:true});
    const waitUser = (page,name) => page.locator('#account').getByText(name,{exact:true}).waitFor({timeout:5000});
    const password = 'campus-tabs-test-only';
    for (const [name,whatsapp] of [['TabsA','+12025550101'],['TabsB','+12025550102'],['TabsSwitch','+12025550103']]) {
      const response = await context.request.post(url+'/api/register',{data:{name,password,whatsapp}});
      assert.equal(response.status(),201);
    }
    async function authenticate(page,name) {
      await page.getByLabel('用户名').fill(name);
      await page.getByLabel('密码',{exact:true}).fill(password);
      await button(page,'登录').click();
      await waitUser(page,name);
    }
    await Promise.all([a.goto(url),b.goto(url)]);
    await authenticate(a,'TabsA');
    await authenticate(b,'TabsB');
    async function whoAmI(page) {
      const result = await page.evaluate(async()=>{
        const {sessionFetch} = await import('/session.mjs');
        return (await (await sessionFetch('/api/me')).json()).user?.name;
      });
      console.log('Server /api/me identity:',result);
      return result;
    }
    assert.deepEqual([await whoAmI(a),await whoAmI(b)],['TabsA','TabsB']);
    await Promise.all([a.reload(),b.reload()]);
    await Promise.all([waitUser(a,'TabsA'),waitUser(b,'TabsB')]);
    await button(a,'退出').click();
    await a.getByRole('heading',{name:'账号登录'}).waitFor();
    assert.equal(await whoAmI(b),'TabsB');
    await authenticate(a,'TabsSwitch');
    assert.deepEqual([await whoAmI(a),await whoAmI(b)],['TabsSwitch','TabsB']);
    await b.reload();
    await waitUser(b,'TabsB');
    assert.deepEqual(await appCookies(context),[]);
    assert.ok(identities.get(a).includes('TabsA') && identities.get(b).includes('TabsB'));
    console.log('PASS same BrowserContext with two tabs preserved A/B after reload, A logout and A account switch.');
  } finally {
    await context?.close();
    if (child.exitCode===null && child.signalCode===null) {
      const exited = once(child,'exit');
      child.kill();
      await exited;
    }
    rmSync(directory,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
