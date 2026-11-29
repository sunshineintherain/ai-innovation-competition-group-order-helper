import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,view} from '../board.mjs';
import {initialAgent,adminAgent,changeAgent,testProvider,parseIntent,upgradeAgent} from '../agent.mjs';
import {legacySystem} from '../agent-default.mjs';

const snapshot=view(seed());
const example={merchant:'cafe',text:'Demo Café 两份 Lunch Set，今天 12:30 到 12:50，每份预算不超过 RM15，至少节省 RM2。'};
function configured(){
  const state=initialAgent();
  changeAgent(state,{type:'provider-save',id:'deepseek',name:'校园模型',model:'mock',baseUrl:'http://127.0.0.1:8000/v1',apiKey:'test-mock-credential'});
  changeAgent(state,{type:'provider-select',id:'deepseek'});
  return state;
}
function reply(payload){return Response.json({choices:[{message:{content:JSON.stringify(payload)}}]});}
test('离线中英文菜单、金额单位与澄清问题', async()=>{
  const state=initialAgent();
  const result=await parseIntent(state,example,snapshot);
  assert.equal(result.mode,'offline');
  assert.deepEqual(result.questions,[]);
  assert.deepEqual(result.fields,{merchant:'cafe',point:'Atrium counter',item:'lunch',qty:2,date:'2026-12-01',earliest:'12:30',latest:'12:50',budgetPerItem:1500,minSaving:200});
  const ambiguous=await parseIntent(state,{merchant:'cafe',text:'我想在 Demo Café 拼两份饭，今天，每份预算不超过 RM12。'},snapshot);
  assert.equal(ambiguous.fields.item,undefined);
  assert.equal(ambiguous.fields.budgetPerItem,1200);
  assert.equal(ambiguous.questions.length,3);
  const budget=await parseIntent(state,{merchant:'cafe',text:'two lunch sets today, budget RM30'},snapshot);
  assert.equal(budget.fields.item,'lunch');
  assert.equal(budget.fields.budgetTotal,3000);
  const relative=await parseIntent(state,example,{...snapshot,now:'2027-02-18T20:00',demoNow:'2026-12-01T12:10'});
  assert.equal(relative.fields.date,'2026-12-01');
});
test('接口选择、停用、删除、保留密钥与地址变更',()=>{
  const state=configured();
  const mask=adminAgent(state);
  assert.ok(mask.providers[0].keyMask);
  assert.ok(!JSON.stringify(mask).includes('test-mock-credential'));
  const current={type:'provider-save',id:'deepseek',name:'更名',model:'mock-v2',baseUrl:'http://127.0.0.1:8000/v1'};
  changeAgent(state,current);
  assert.equal(state.providers[0].apiKey,'test-mock-credential');
  assert.throws(()=>changeAgent(state,{...current,baseUrl:'https://example.test'}),/重新输入/);
  assert.throws(()=>changeAgent(state,{type:'provider-delete',id:'deepseek'}),/切换/);
  assert.throws(()=>changeAgent(state,{type:'provider-enabled',id:'deepseek',enabled:false}),/切换/);
  changeAgent(state,{type:'provider-select',id:null});
  changeAgent(state,{type:'provider-enabled',id:'deepseek',enabled:false});
  assert.throws(()=>changeAgent(state,{type:'provider-select',id:'deepseek'}),/启用/);
  changeAgent(state,{type:'provider-delete',id:'deepseek'});
  changeAgent(state,{...current,id:undefined,apiKey:'different-key'});
  assert.equal(state.providers.length,1);
  assert.notEqual(state.providers[0].id,'deepseek');
});
test('草稿试跑、发布、回退只影响对应的解析请求',async(t)=>{
  const state=configured(), calls=[];
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(url,'http://127.0.0.1:8000/v1/chat/completions');
    assert.equal(opts.headers.Authorization,'Bearer test-mock-credential');
    const body=JSON.parse(opts.body);calls.push(body.messages);
    return reply(body.messages.length===1 ? {ok:true} : {fields:{merchant:'other',item:'missing',qty:2,date:'2026-02-31',earliest:'24:61',budgetTotal:-5},questions:['这家店是哪一家？']});
  });
  assert.deepEqual(await testProvider(state,'deepseek'),{ok:true});
  changeAgent(state,{type:'prompt-save',system:'draft-marker',examples:[{input:'demo-input',output:{fields:{},questions:[]}}]});
  await parseIntent(state,example,snapshot);
  assert.ok(!calls.at(-1)[0].content.includes('draft-marker'));
  const result=await parseIntent(state,example,snapshot,{draft:true});
  assert.equal(result.mode,'cloud');
  assert.equal(result.fields.item,undefined);
  assert.equal(result.fields.earliest,undefined);
  assert.equal(result.fields.date,'2026-12-01');
  assert.equal(result.fields.budgetTotal,undefined);
  assert.equal(result.fields.merchant,'cafe');
  assert.ok(result.questions.some(q=>q.includes('Lunch Set')));
  assert.ok(calls.at(-1)[0].content.includes('draft-marker'));
  assert.equal(calls.at(-1)[1].content,'demo-input');
  changeAgent(state,{type:'prompt-publish'});
  await parseIntent(state,example,snapshot);
  assert.ok(calls.at(-1)[0].content.includes('draft-marker'));
  changeAgent(state,{type:'prompt-rollback',id:1});
  await parseIntent(state,example,snapshot);
  assert.ok(!calls.at(-1)[0].content.includes('draft-marker'));
  assert.equal(state.versions.length,2);
  assert.equal(state.draft.system,'draft-marker');
});
test('内置样例可按原餐厅试跑，保留日期、菜品歧义和金额单位', async()=>{
  const state=initialAgent();
  assert.ok(state.draft.examples.length>=5);
  for (const {input,output} of state.draft.examples) {
    const example=JSON.parse(input);
    const result=await parseIntent(state,{text:example.text,merchant:example.merchant.id},snapshot,{draft:true});
    assert.equal(result.original,example.text);
    assert.equal(result.fields.date,'2026-12-01');
    for (const key of ['item','qty','earliest','latest','budgetPerItem','budgetTotal','minSaving']) {
      assert.equal(result.fields[key],output.fields[key],example.text+' '+key);
    }
    assert.equal(result.questions.length>0,output.questions.length>0,example.text);
  }
  for (const text of ['明天 12:30 到 12:50 取 Lunch Set', 'Lunch Set on 2026-12-02, 12:30 to 12:50']) {
    const result=await parseIntent(state,{merchant:'cafe',text},snapshot);
    assert.equal(result.dateConflict,true);
    assert.match(result.questions.join(' '),/只支持当天/);
    assert.equal(result.fields.earliest,'12:30');
  }
});
test('升级安装保留自定义发布版本、回退及独立未发布草稿',()=>{
  const legacy = {system:legacySystem,examples:[]};
  const base = () => ({draft:structuredClone(legacy),versions:[{...legacy,id:1}],publishedId:1});
  const unmodified=base();
  assert.equal(upgradeAgent(unmodified),true);
  assert.equal(unmodified.publishedId,2);
  assert.equal(upgradeAgent(unmodified),false);
  changeAgent(unmodified,{type:'prompt-rollback',id:1});
  assert.equal(unmodified.versions[0].system,legacySystem);
  const modified=base();
  changeAgent(modified,{type:'prompt-save',system:'custom production',examples:[]});
  changeAgent(modified,{type:'prompt-publish'});
  assert.equal(upgradeAgent(modified),true);
  assert.equal(modified.versions[1].system,'custom production');
  assert.equal(modified.publishedId,2);
  assert.ok(modified.draft.examples.length);
  const unpublished=base();
  changeAgent(unpublished,{type:'prompt-save',system:'staff draft',examples:[]});
  upgradeAgent(unpublished);
  assert.equal(unpublished.draft.system,'staff draft');
  changeAgent(unpublished,{type:'prompt-load-default'});
  assert.equal(unpublished.publishedId,1);
  assert.ok(unpublished.draft.examples.length);
});
test('云端解析保留明确预算，清除杜撰字段并使用服务端日期',async(t)=>{
  t.mock.method(globalThis,'fetch',async()=>reply({fields:{
    merchant:'cafe',item:'lunch',qty:2,earliest:'12:30',latest:'12:50',date:'2099-01-01',
    budgetPerItem:1200,budgetTotal:1200,discount:9999,total:1,status:'complete'
  },questions:[]}));
  const r=await parseIntent(configured(),{merchant:'cafe',text:'两份 RM12 的 Lunch Set，12:30 到 12:50 取，每份不超过 RM15。'},snapshot);
  assert.deepEqual(r.fields,{merchant:'cafe',point:'Atrium counter',date:'2026-12-01',item:'lunch',qty:2,earliest:'12:30',latest:'12:50',budgetPerItem:1500});
});
test('菜单标价不能变成个人预算，模型也不能代填缺失的取餐时间',async(t)=>{
  t.mock.method(globalThis,'fetch',async()=>reply({
    fields:{item:'lunch',qty:1,date:'2026-12-01',earliest:'12:00',latest:'13:00',budgetPerItem:1200,minSaving:100},questions:[]
  }));
  const r=await parseIntent(configured(),{merchant:'cafe',text:'想要今天的 RM12 Lunch Set'},snapshot);
  for(const key of ['earliest','latest','budgetPerItem','minSaving']) assert.equal(r.fields[key],undefined);
  assert.ok(r.questions.some(q=>q.includes('最早')));
});
test('模型超时、鉴权失败、非法 JSON 和不符合约定的响应保留原文并可重试',async(t)=>{
  const state=configured();
  const outputs=[
    ()=>{throw new DOMException('sensitive upstream details','TimeoutError');},
    ()=>new Response('test-mock-credential',{status:401}),
    ()=>Response.json({choices:[{message:{content:'bad JSON'}}]}),
    ()=>reply({fields:'invalid'}),
    ()=>reply({fields:{},questions:['test-mock-credential']})
  ];
  const mock=t.mock.method(globalThis,'fetch',()=>{});
  for(const output of outputs){
    mock.mock.mockImplementation(output);
    const r=await parseIntent(state,example,snapshot);
    assert.equal(r.mode,'offline');
    assert.equal(r.original,example.text);
    assert.equal(r.fields.item,'lunch');
    assert.ok(r.error);
    assert.ok(!JSON.stringify(r).includes('test-mock-credential'));
  }
  mock.mock.mockImplementation(()=>reply({fields:{qty:2},questions:[]}));
  assert.equal((await parseIntent(state,example,snapshot)).mode,'cloud');
});
