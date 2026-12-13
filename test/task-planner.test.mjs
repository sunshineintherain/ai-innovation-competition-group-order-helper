import test from 'node:test';
import assert from 'node:assert/strict';
import {seed} from '../board.mjs';
import {initialBoard, memberAction} from '../member-board.mjs';
import {ensureTask, updateTask, editTask, taskPrefs, assessOption, planTask, refreshTaskPlan} from '../task-planner.mjs';
import {runNaturalTurn, syncNatural, naturalView} from '../natural-assistant.mjs';
import {initialAgent} from '../agent.mjs';
import {inspect, quoteOptions} from '../engine.mjs';
import {randomUUID} from 'node:crypto';
const user={id:'task-a',name:'Task A'};
const state=()=>({members:initialBoard(seed())});

test('partial edits, explicit ranges and scoped rejection survive serialization',()=>{
  const s=state(), task=ensureTask({prefs:{}});
  updateTask(task,'暮色茶铺，必须经典奶茶，预算最多12元，最好18:30，可以晚十分钟',
    {merchant:'暮色茶铺',product:'经典奶茶',budget:1200,time:'18:30'},s);
  assert.equal(task.constraints.time.level,'soft');
  assert.equal(task.constraints.time.latest,'18:40');
  updateTask(task,'这次不加购，因为不饿',{},s);
  updateTask(task,'最晚18:35', {time:'18:35'},s);
  assert.equal(task.constraints.deadline.value,'18:35');
  assert.equal(taskPrefs(task).budget,1200);
  assert.equal(taskPrefs(task).product,'经典奶茶');
  assert.equal(JSON.parse(JSON.stringify(task)).rejections[0].strategy,'addon');
});

test('bounded search keeps hard budget and deadline, diagnoses actual stock and no partners',()=>{
 const s=state(), task=ensureTask({prefs:{}});
 updateTask(task,'必须18:30，最多RM12，经典奶茶，不加购',
   {merchant:'暮色茶铺',product:'经典奶茶',time:'18:30',budget:1200,quantity:1},s);
 const result=planTask(s,user,task);
 assert.ok(result.candidates.length);
 assert.ok(result.candidates.every(o=>o.pay<=1200 && o.time==='18:30' && !o.addons.length));
 assert.ok(result.conflicts.some(c=>c.code==='no_partner' && c.certainty==='not_found'));
 s.members.demo.directories.demo.find(s=>s.id==='evening-tea').items.find(i=>i.id==='milk-tea').stock=0;
 const after=planTask(s,user,task);
 assert.equal(after.candidates.length,0);
 assert.ok(after.conflicts.some(c=>c.code==='stock' && c.certainty==='confirmed'));
 assert.ok(after.search.attempts<=after.search.maxAttempts);
});

test('old fields are conservative and never imply permission to relax',()=>{
 const task=ensureTask({prefs:{time:'18:30',budget:800}});
 assert.equal(task.constraints.time.level,'unconfirmed');
 const verdict=assessOption(task,{time:'18:45',pay:900,quantity:1,addons:[]},state());
 assert.equal(verdict.allowed,false);
 assert.ok(verdict.changes.length>=2);
});

function harness() {
 let current={...state(),accounts:[user],assistant:{},agent:initialAgent()};
 return {get state(){return current;},read:()=>current,write:fn=>{const next=structuredClone(current),out=fn(next)??{};if(out.commit){syncNatural(next,user.id);current=next;}return out.result;},
  reload(){current=JSON.parse(JSON.stringify(current));}};
}
const say=(h,text,extra={})=>runNaturalTurn({user,text,messageId:randomUUID(),read:h.read,write:h.write,...extra});

test('continuous real-state changes: refusal, deadline, partner withdrawal, substitute stock, retry, refresh',async()=>{
 const h=harness();
 memberAction(h.state.members,{id:'peer',name:'Synthetic peer'}, {type:'save',request:{merchant:'evening-tea',item:'milk-tea',qty:3,earliest:'18:30',latest:'18:30',point:'暮色茶铺取货柜台',manualMatch:true,dorm:'LY1',willPickup:false}}, {assistant:true,newId:'task-peer'});
 await say(h,'暮色茶铺 1杯经典奶茶，预算最多12，最好18:30，可以晚十分钟');
 const first=h.state.assistant[user.id].plan.candidates.find(o=>o.type==='join');assert.ok(first);
 await say(h,'这次不加购，因为不饿');
 await say(h,'最晚18:35');
 let draft=h.state.assistant[user.id];
 assert.equal(draft.task.constraints.budget.value,1200);
 assert.equal(draft.task.constraints.product.value,'经典奶茶');
 assert.equal(draft.task.constraints.time.value,'18:30');
 assert.equal(draft.task.constraints.deadline.value,'18:35');
 assert.ok(draft.task.rejections.some(r=>r.strategy==='addon'));
 memberAction(h.state.members,{id:'peer'}, {type:'withdraw',id:'task-peer'});
 syncNatural(h.state);
 draft=h.state.assistant[user.id];
 assert.ok(draft.replan.affected.includes(first.ref));
 assert.ok(draft.plan.candidates.every(o=>o.type!=='join'));
 const revision=draft.revision, event=draft.replan.id;
 for(let i=0;i<20;i++)syncNatural(h.state);
 assert.equal(draft.revision,revision);assert.equal(draft.replan.id,event);
 // Change a real catalog entry, not a canned model response.
 const alternative=h.state.members.demo.directories.demo.find(s=>s.id==='courtyard-tea');
 alternative.items[0].stock=0;
 h.state.members.demo.directories.demo.find(s=>s.id==='evening-tea').items.find(i=>i.id==='milk-tea').stock=0;
 syncNatural(h.state);
 await say(h,'再次寻找方案');
 draft=h.state.assistant[user.id];
 assert.equal(draft.plan.candidates.length,0);
 assert.ok(draft.plan.conflicts.some(c=>c.code==='stock'));
 assert.ok(draft.plan.selected.every(o=>o.matchStatus==='approval_required'));
 assert.equal(h.state.members.demo.requests.filter(r=>r.owner===user.id).length,0);
 const serialized=JSON.stringify(draft.task);h.reload();
 assert.equal(JSON.stringify(h.state.assistant[user.id].task),serialized);
 const view=naturalView(h.state,user,h.state.assistant[user.id]);
 assert.ok(view.requirements.rejections.length);
 assert.ok(view.history.flatMap(x=>x.cards).filter(c=>c.ref===first.ref).every(c=>c.invalid));
});

test('ranking changes real candidate selection and all money agrees with pricing engine',()=>{
 const s=state(), task=ensureTask({prefs:{}});
 const shop=s.members.demo.directories.demo.find(s=>s.id==='evening-tea');
 shop.pickupSlots=['18:30','18:45'];
 memberAction(s.members,{id:'peer',name:'Peer'},{type:'save',request:{merchant:shop.id,item:'milk-tea',qty:3,earliest:'18:45',latest:'18:45',point:shop.point,manualMatch:true,dorm:'LY1',willPickup:false}},{assistant:true,newId:'later'});
 updateTask(task,'最好18:30，可以晚十五分钟，最多12，不加购',{merchant:shop.name,product:'经典奶茶',time:'18:30',budget:1200,quantity:1},s);
 const preserve=planTask(s,user,task);assert.equal(preserve.selected[0].time,'18:30');
 editTask(task,{ranking:'fast'});const fast=planTask(s,user,task);assert.equal(fast.selected[0].type,'join');assert.equal(fast.selected[0].time,'18:45');
 for(const o of fast.candidates.filter(o=>o.type==='publish')) {
   const shop=s.members[o.mode].directories[o.mode].find(s=>s.id===o.merchant);
   assert.equal(o.pay,quoteOptions(shop,[inspect(o.order,shop,s.members[o.mode].now)],s.members[o.mode].now).options[0].total);
 }
});

test('mock model cannot clear hard requirements, revive refusal, or perform unauthorized writes',async()=>{
 const h=harness();await say(h,'必须18:30，暮色茶铺 1杯经典奶茶，预算最多7，不加购');
 const initial=JSON.stringify(h.state.assistant[user.id].task.constraints);
 const outputs=[];
 await say(h,'再查一下，不要下单',{model:{step:async messages=>{
  const tool=messages.filter(m=>m.role==='tool');
  if(!tool.length)return {model:'adversarial-mock',content:'',toolCalls:[{id:'s',name:'search_options',arguments:JSON.stringify({clear:['budget','time','product'],time:'19:00',budget_rm:100,addons:[{product:'茶冻',quantity:1}]})}]};
  outputs.push(JSON.parse(tool.at(-1).content));
  return {model:'adversarial-mock',content:'',toolCalls:[{id:'r',name:'reply_to_user',arguments:JSON.stringify({message:'已核对。',show_refs:[]})}]};
 },authorize:async()=>({authorized:false})}});
 assert.equal(JSON.stringify(h.state.assistant[user.id].task.constraints),initial);
 assert.equal(outputs[0].conditions.budget,'RM7.00');
 assert.equal(outputs[0].conditions.pickup_time,'18:30');
 assert.ok((outputs[0].addon_recommendations??[]).length===0);
 assert.equal(h.state.members.demo.requests.filter(r=>r.owner===user.id).length,0);
});

test('input order, English equivalents, specific item refusal, edits and account isolation',async()=>{
 for(const messages of [['budget at most RM12','latest pickup by 18:45','no addons'],['no addons','latest pickup by 18:45','budget at most RM12']]) {
  const h=harness();await say(h,'1 cup 经典奶茶 from 暮色茶铺 at 18:30',{language:'en'});
  for(const text of messages)await say(h,text,{language:'en'});
  const task=h.state.assistant[user.id].task;
  assert.equal(task.constraints.budget.value,1200);assert.equal(task.constraints.deadline.value,'18:45');
  assert.equal(task.constraints.quantity.value,1);assert.equal(task.constraints.acceptAddons.value,false);
  assert.match(h.state.assistant[user.id].history.at(-1).text,/\?$/);
  editTask(task,{field:'budget',value:1000});assert.equal(task.constraints.deadline.value,'18:45');
  editTask(task,{removeRejection:task.rejections[0].id});assert.equal(task.rejections.length,0);
  await runNaturalTurn({user:{id:'other',name:'Other'},text:'Hi',messageId:randomUUID(),read:h.read,write:h.write});
  assert.equal(h.state.assistant.other.task.rejections.length,0);assert.deepEqual(h.state.assistant.other.task.constraints,{});
 }
 const s=state(),task=ensureTask({prefs:{product:'经典奶茶'}});
 updateTask(task,'不要茶冻，太甜',{product:'茶冻'},s);
 assert.ok(task.rejections.some(r=>r.strategy==='item' && r.item==='tea-jelly'));
 assert.ok(!task.rejections.some(r=>r.strategy==='addon'));
 assert.equal(task.constraints.product.value,'经典奶茶');
});

test('impossible hard budget and bounded repeated searches retain evidence',()=>{
 const s=state(),task=ensureTask({prefs:{}});
 updateTask(task,'必须18:30，最多RM1，不加购',{product:'经典奶茶',merchant:'暮色茶铺',time:'18:30',budget:100},s);
 const plan=planTask(s,user,task);assert.equal(plan.candidates.length,0);assert.ok(plan.conflicts.some(c=>c.code==='budget'));
 assert.ok(plan.selected.every(o=>o.matchStatus==='approval_required'));assert.equal(task.constraints.budget.value,100);
 const draft={task,known:{},revision:0};refreshTaskPlan(s,user,draft);const n=draft.revision;
 for(let i=0;i<30;i++)assert.equal(refreshTaskPlan(s,user,draft),false);
 assert.equal(draft.revision,n);
});
