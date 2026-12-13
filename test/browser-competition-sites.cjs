const {spawnSync}=require('node:child_process');
const {once}=require('node:events');
const {createServer}=require('node:http');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const {launchBrowser}=require('./browser-members.cjs');
async function run(){
  const build=spawnSync(process.execPath,['scripts/build-sites-demo.mjs'],{encoding:'utf8'});
  assert.equal(build.status,0,build.stderr);
  const mime={'/':'text/html; charset=utf-8','/demo.mjs':'text/javascript','/demo.css':'text/css','/scenario.json':'application/json'};
  const server=createServer((req,res)=>{
    if(!Object.hasOwn(mime,req.url)){res.writeHead(404).end();return;}
    res.writeHead(200,{'Content-Type':mime[req.url]});
    res.end(readFileSync(join(process.cwd(),'dist','competition-demo',req.url==='/'?'index.html':req.url.slice(1))));
  });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  let browser;
  try{
    browser=await launchBrowser();
    for(const width of [1366,390]){
      const page=await browser.newPage({viewport:{width,height:840}});
      const external=[];page.on('request',req=>{if(!req.url().startsWith('http://127.0.0.1:'))external.push(req.url());});
      await page.goto('http://127.0.0.1:'+server.address().port+'/');
      await page.getByText('1 / 8',{exact:true}).waitFor();
      assert.match(await page.locator('main').innerText(),/Group: RM6\.00/);
      for(let i=0;i<3;i++)await page.getByRole('button',{name:'Next'}).click();
      await page.getByRole('heading',{name:'What-if snapshot'}).waitFor();
      assert.match(await page.locator('main').innerText(),/After: .*Group: RM6\.00/);
      for(let i=0;i<4;i++)await page.getByRole('button',{name:'Next'}).click();
      await page.getByText('8 / 8',{exact:true}).waitFor();
      assert.match(await page.locator('main').innerText(),/Order writes by the assistant: 0/);
      assert.equal(await page.getByRole('button',{name:'Next'}).isDisabled(),true);
      await page.getByRole('button',{name:'Previous'}).click();
      await page.getByRole('heading',{name:'Synthetic partner withdraws'}).waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),true);
      assert.deepEqual(external,[]);
      await page.close();
    }
    console.log('Sites-format offline replay: Chromium desktop 1366 and mobile 390 passed; no external requests.');
  } finally {try{await browser?.close();}finally{await new Promise(resolve=>server.close(resolve));}}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
