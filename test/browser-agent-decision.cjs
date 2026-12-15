const assert=require('node:assert/strict');
const http=require('node:http');
const {once}=require('node:events');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {launchBrowser}=require('./browser-members.cjs');

const html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/home.css"><main id="main"></main><script type="module" src="/qa-mount.mjs"></script>';
const mount=`import {mountAssistant} from '/assistant-ui.mjs';
const api=async(path,body)=>await (await fetch('/api/'+path,body?{method:'POST',body:JSON.stringify(body)}:undefined)).json();
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
mountAssistant(document.querySelector('main'),{api,esc,rm:n=>'RM'+(n/100).toFixed(2),data:await api('assistant'),isCurrent:()=>true});`;
const card=(store,time,groupPrice,ref)=>({
  store,product:'Milk tea',time,quantity:1,ref,type:'join',mode:'demo',pay:groupPrice,
  matchStatus:'joinable',decision:{soloPrice:1200,groupPrice,savings:1200-groupPrice,waitingMinutes:time==='18:30'?0:5,
    matchingStatus:'joinable',requirementsPreserved:['time','product'],changesRequired:[],reason:'This is a confirmed fixture quote.'},
});
const initial=()=>({chat:{id:'test-task',revision:3,history:[],requirements:{revision:2,ranking:'preserve',
  constraints:{budget:{value:1200,level:'hard'},time:{value:'18:30',level:'soft'},deadline:{value:'18:40',level:'hard',exclusive:true}},
  undo:{undoable:['budget'],redoable:[]},clarifications:{product:'unknown_product'}},comparison:{cards:[card('Fern Table','18:30',880,'a'),card('Green Table','18:35',750,'b')],search:{limited:false},conflicts:[{code:'budget',certainty:'confirmed'}]}},matches:[],merchants:[]});
let state, release, messageId, calls, expected;
const signal=()=>new Promise(resolve=>{release=resolve;});
const server=http.createServer(async(req,res)=>{
  const json=(x,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(x));};
  const url=new URL(req.url,'http://localhost');
  try {
    if(url.pathname==='/'){res.writeHead(200,{'Content-Type':'text/html'});return res.end(html);}
    if(url.pathname==='/qa-mount.mjs'){res.writeHead(200,{'Content-Type':'text/javascript'});return res.end(mount);}
    if(['/home.css','/catalog-language.mjs','/assistant-ui.mjs','/order-checkout.mjs'].includes(url.pathname)){
      res.writeHead(200,{'Content-Type':url.pathname.endsWith('.css')?'text/css':'text/javascript'});
      return res.end(await readFile(join(__dirname,'../public',url.pathname)));
    }
    if(url.pathname==='/api/assistant/progress'){
      return json({active:true,events:url.searchParams.get('id')===messageId?[
        {stage:'understanding',status:'done',facts:{internal:'never expose'}},
        {stage:'checking_stores',status:'done',facts:{checkedStores:2}},
        {stage:'finding_partners',status:'started',facts:{comparedOptions:111}},
      ]:[]});
    }
    if(url.pathname==='/api/assistant'&&req.method==='GET')return json(state);
    if(url.pathname==='/api/assistant'&&req.method==='POST'){
      let raw='';for await(const part of req)raw+=part;
      const body=JSON.parse(raw);calls.push(body);
      const r=state.chat.requirements;
      assert.equal(body.revision,state.chat.revision);
      if(body.text){
        messageId=body.messageId;
        const wait=signal();await wait;
        const before=state.chat.comparison.cards[0];
        const after=state.chat.comparison.cards[1];
        const flatten=c=>({...c.decision,store:c.store,product:c.product,time:c.time,quantity:c.quantity});
        state.chat.whatIf={id:'preview-a',status:'pending',before:flatten(before),after:flatten(after),
          proposedChanges:[{field:'budget',value:1400}],requiresApproval:true};
        state.chat.execution={active:false,events:[{stage:'waiting_for_approval',status:'waiting'}]};
      } else if(body.action.op==='requirements'){
        const e=body.action.edit;
        if(e.ranking){r.ranking=e.ranking; state.chat.comparison.cards.reverse();}
        else if(e.operation==='undo'){assert.equal(e.expectedRevision,r.revision);r.constraints.budget.value=1000;r.undo={undoable:[],redoable:['budget']};}
        else if(e.operation==='redo'){assert.equal(e.expectedRevision,r.revision);r.constraints.budget.value=1200;r.undo={undoable:['budget'],redoable:[]};}
        else throw Error('Unexpected requirements action');
        r.revision++;
      } else if(body.action.op==='what_if_accept'||body.action.op==='what_if_decline'){
        assert.equal(body.action.proposalId,'preview-a');
        if(body.action.op==='what_if_accept')r.constraints.budget.value=1400;
        delete state.chat.whatIf;delete state.chat.execution;
      } else throw Error('Unexpected action '+body.action.op);
      state.chat.revision++;
      return json(state);
    }
    res.writeHead(404);res.end();
  }catch(error){expected=error;return json({error:'Fixture failed'},500);}
});
(async()=>{
  let browser;
  try {
    server.listen(0,'127.0.0.1');await once(server,'listening');
    browser=await launchBrowser();
    for(const width of [1366,390]){
      state=initial();calls=[];
      const page=await browser.newPage({viewport:{width,height:850}});
      await page.goto('http://127.0.0.1:'+server.address().port);
      await page.locator('#requirements-panel summary').click();
      const requirements=page.locator('#requirements-content');
      await requirements.getByText('Required',{exact:true}).first().waitFor();
      await requirements.getByText('Flexible',{exact:true}).first().waitFor();
      await requirements.getByText('Needs clarification',{exact:true}).first().waitFor();
      await requirements.getByText('18:40 (exclusive)',{exact:true}).waitFor();
      await requirements.getByRole('button',{name:'Undo Budget limit',exact:true}).click();
      await requirements.getByText('RM10.00',{exact:true}).waitFor();
      await requirements.getByRole('button',{name:'Redo Budget limit',exact:true}).click();
      await requirements.getByText('RM12.00',{exact:true}).waitFor();
      await page.locator('#plan-ranking').selectOption('price');
      await page.locator('#plan-comparison > .quote-list section').first().getByText('Green Table').waitFor();
      const simulate=async()=>{
        await page.locator('#chat-input').fill('What if I increase my budget by RM2?');
        await page.locator('#chat-form button').click();
        const progress=page.locator('#decision-execution');
        await progress.getByText('Finding compatible partners',{exact:true}).waitFor();
        await progress.getByText('2 stores checked',{exact:true}).waitFor();
        assert.equal(await progress.getByText('Comparing alternatives',{exact:true}).count(),0);
        assert.doesNotMatch(await progress.innerText(),/never expose|111/);
        release();
        await page.getByRole('heading',{name:'What-if analysis',exact:true}).waitFor();
        await page.getByText('Waiting for your approval',{exact:true}).waitFor();
        const panel=page.locator('#what-if-panel');
        assert.equal(await panel.getByText('Matching status',{exact:true}).count(),2);
        assert.equal(await panel.getByText('Pickup:',{exact:false}).count(),2);
        await requirements.getByText('RM12.00',{exact:true}).waitFor();
        return panel;
      };
      let panel=await simulate();
      await panel.getByRole('button',{name:'Keep my original requirements'}).click();
      await panel.waitFor({state:'hidden'});
      await requirements.getByText('RM12.00',{exact:true}).waitFor();
      panel=await simulate();
      await panel.getByRole('button',{name:'Apply these requirement changes'}).click();
      await panel.waitFor({state:'hidden'});
      await requirements.getByText('RM14.00',{exact:true}).waitFor();
      await page.reload();
      await page.locator('#requirements-panel summary').click();
      await requirements.getByText('RM14.00',{exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      assert.equal(calls.filter(c=>['join','start','confirm'].includes(c.action?.op)).length,0);
      if(expected)throw expected;
      await page.close();
    }
    console.log('PASS frontend mock: desktop/mobile server progress, ranking, undo/redo, what-if accept/decline, refresh, and zero order operations.');
  } finally {
    release?.();await browser?.close();server.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
