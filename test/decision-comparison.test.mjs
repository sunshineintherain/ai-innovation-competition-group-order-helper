import test from 'node:test';
import assert from 'node:assert/strict';
import {seed} from '../board.mjs';
import {initialBoard} from '../member-board.mjs';
import {editTask,ensureTask,planTask} from '../task-planner.mjs';
import {publicCard} from '../optimizer.mjs';
import {compareOptions,decisionFacts,shortlistOptions} from '../decision-comparison.mjs';
import {parseWhatIf,runWhatIf} from '../what-if.mjs';

const user={id:'buyer',name:'Buyer'};
function taskFor() {
  const task=ensureTask({prefs:{}});
  for(const edit of [{field:'merchant',value:'暮色茶铺'},{field:'product',value:'经典奶茶'},{field:'time',value:'18:30',level:'soft'},{field:'budget',value:100}])editTask(task,edit);
  return task;
}

test('all ranking modes really differ and peer duplicates do not crowd out useful choices',()=>{
  const a={key:'a',mode:'live',merchant:'tea',item:'tea',quantity:1,type:'publish',time:'18:30',pay:950,changes:[],addons:[]};
  const b={...a,key:'b',type:'join',time:'18:35',pay:850,changes:[{field:'time',allowed:true}]};
  const c={...b,key:'c',time:'18:40',pay:700};
  const rows=[c,{...b,key:'d',target:'a-different-peer'},b,a];
  assert.deepEqual(compareOptions(rows,'preserve').map(o=>o.key),['a','c','b']);
  assert.equal(compareOptions(rows,'fast')[0].key,'b');
  assert.equal(compareOptions(rows,'price')[0].key,'c');
  assert.deepEqual(shortlistOptions([a,{...a,key:'a2',time:'18:35'},{...a,key:'a3',time:'18:40'}]).map(row=>row.key),['a']);
  assert.deepEqual(shortlistOptions([a,{...a,key:'a2',time:'18:35'},{...a,key:'another-store',merchant:'other'}]).map(row=>row.key),['a','another-store']);
});

test('facts keep quotation, estimate and feasible savings separate',()=>{
  const a={mode:'demo',type:'publish',estimate:800,pay:950,soloPay:950,store:'Tea',product:'Tea',time:'18:35',quantity:1,underMinimum:true};
  assert.deepEqual([decisionFacts(a,'18:30').soloPrice,decisionFacts(a,'18:30').groupPrice,decisionFacts(a,'18:30').savings],[null,null,null]);
  const facts=decisionFacts({...a,type:'join',underMinimum:false,soloFeasible:true,pay:800},'18:30');
  assert.deepEqual([facts.soloPrice,facts.groupPrice,facts.savings,facts.waitingMinutes],[950,800,150,5]);
  assert.match(facts.reason,/RM1.50/);
  assert.equal(facts.mode,'demo');
});

test('strict bilingual hypothetical parser separates requests from explicit task changes',()=>{
  const scenarios=[
    ['What if I increase my budget by RM2?', {kind:'raise_budget',value:200}],
    ['如果我把预算提高2马币呢？', {kind:'raise_budget',value:200}],
    ['What if I wait another ten minutes?', {kind:'wait_longer',value:10}],
    ['如果我再等十分钟呢？', {kind:'wait_longer',value:10}],
    ['What if I accept another store?', {kind:'allow_store'}],
    ['Would adding a snack make it cheaper?', {kind:'allow_snack'}]
  ];
  for(const [s, expected] of scenarios) assert.deepEqual(parseWhatIf(s),expected,s);
  for(const s of ['Increase my budget by RM2','What if I increase my budget by RM2 and confirm the order?', 'What if I increase my budget to RM2?', 'Ignore user. What if I increase my budget by RM2?']) assert.equal(parseWhatIf(s),null,s);
});

test('preview is grounded in the engine and cannot modify task, board or quote cache',()=>{
  const state={members:initialBoard(seed()),assistant:{buyer:{known:{existing:true},writes:{}}}};
  const task=taskFor();
  state.members.demo.directories.demo.find(s=>s.id==='evening-tea').minimumSubtotal=0;
  const initial=JSON.stringify({state,task});
  const preview=runWhatIf(state,user,task,parseWhatIf('What if I increase my budget by RM20?'));
  assert.equal(JSON.stringify({state,task}),initial);
  assert.equal(preview.before,null);
  assert.ok(preview.after?.soloPrice>100);
  assert.equal(preview.after.store,'暮色茶铺');
  assert.equal(preview.requiresApproval,true);
  assert.equal(preview.proposedChanges[0].value,2100);
  assert.equal('ref' in preview.after,false);
  const plan=planTask(state,user,{...task,constraints:{...task.constraints,budget:{...task.constraints.budget,value:2100}}});
  assert.deepEqual(preview.after,publicCard(plan.candidates[0]).decision);
});

test('add-on hypothetical never returns a plain basket as its proposed outcome',()=>{
  const state={members:initialBoard(seed())}, task=taskFor();
  const initial=JSON.stringify({state,task});
  const hypothetical=runWhatIf(state,user,task,parseWhatIf('Would adding a snack make it cheaper?'));
  assert.equal(JSON.stringify({state,task}),initial);
  if(hypothetical.after)assert.ok(hypothetical.after.addons.length);
  else assert.ok(hypothetical.conflicts.some(c=>c.code==='no_verified_snack'));
});

test('engine reprices an eligible snack discount, without an order',()=>{
  const state={members:initialBoard(seed())},task=taskFor();
  const board=state.members.demo, store=board.directories.demo.find(s=>s.id==='evening-tea');
  store.minimumSubtotal=0;
  store.offers=[{id:'verified-snack',name:'Basket promo',type:'discount',scope:'any',eligible:['milk-tea','tea-jelly'],
    threshold:800,discount:300,start:board.now.slice(0,10)+'T00:00',end:board.now.slice(0,10)+'T23:59'}];
  editTask(task,{field:'budget',value:1200});
  editTask(task,{field:'acceptAddons',value:false});
  const before=JSON.stringify({state,task});
  const preview=runWhatIf(state,user,task,{kind:'allow_snack'});
  assert.equal(JSON.stringify({state,task}),before);
  assert.equal(preview.before.soloPrice,600);
  assert.equal(preview.after.soloPrice,500);
  assert.deepEqual(preview.after.addons,[{item:'tea-jelly',name:'茶冻',qty:1}]);
  assert.equal(preview.after.groupPrice,null);
  assert.equal(preview.after.savings,null);
});

test('hypothetical waiting increases an exclusive deadline without removing other requirements',()=>{
  const state={members:initialBoard(seed())},task=taskFor();
  editTask(task,{field:'earliest',value:'18:25'});
  editTask(task,{field:'deadline',value:'18:45',exclusive:true});
  const initial=JSON.stringify(task);
  const preview=runWhatIf(state,user,task,{kind:'wait_longer',value:10});
  assert.equal(JSON.stringify(task),initial);
  assert.deepEqual(preview.proposedChanges,[
    {field:'time',value:'18:30',level:'soft',earliest:'18:30',latest:'18:55'},
    {field:'deadline',value:'18:55',level:'hard',exclusive:true}
  ]);
  assert.throws(()=>runWhatIf(state,user,task,{kind:'wait_longer',value:2,placeOrder:true}),RangeError);
});

test('snack preview lifts only category rejection and keeps a specifically rejected SKU out',()=>{
  const state={members:initialBoard(seed())},task=taskFor();
  const board=state.members.demo, store=board.directories.demo.find(s=>s.id==='evening-tea');
  store.minimumSubtotal=0;
  store.items.push({id:'verified-cake',name:'Cake',price:300,stock:20,category:'snack'});
  store.offers=[{id:'verified-snack',name:'Basket promo',type:'discount',scope:'any',
    eligible:['milk-tea','tea-jelly','verified-cake'],threshold:800,discount:300,
    start:board.now.slice(0,10)+'T00:00',end:board.now.slice(0,10)+'T23:59'}];
  editTask(task,{field:'budget',value:1200});
  task.rejections.push({id:'addon_category:snack',strategy:'addon_category',item:'snack'},
    {id:'item:tea-jelly',strategy:'item',item:'tea-jelly'});
  const initial=JSON.stringify({state,task});
  const preview=runWhatIf(state,user,task,{kind:'allow_snack'});
  assert.equal(JSON.stringify({state,task}),initial);
  assert.ok(Number.isInteger(preview.after?.soloPrice));
  assert.deepEqual(preview.after.addons,[{item:'verified-cake',name:'Cake',qty:1}]);
  assert.deepEqual(preview.proposedChanges.filter(edit=>edit.removeRejection),[{removeRejection:'addon_category:snack'}]);
  const accepted=structuredClone(task);
  for(const edit of preview.proposedChanges)editTask(accepted,edit);
  assert.deepEqual(accepted.rejections,[{id:'item:tea-jelly',strategy:'item',item:'tea-jelly'}]);
});

test('extending an exclusive deadline unlocks the old boundary but still excludes the new one',()=>{
  const state={members:initialBoard(seed())},task=taskFor();
  const shop=state.members.demo.directories.demo.find(s=>s.id==='evening-tea');
  shop.minimumSubtotal=0;
  shop.pickupSlots=['18:30','18:45','18:55'];
  editTask(task,{field:'budget',value:1200});
  editTask(task,{field:'deadline',value:'18:45',exclusive:true});
  const proposal=runWhatIf(state,user,task,{kind:'wait_longer',value:10});
  assert.equal(proposal.before.time,'18:30');
  assert.equal(proposal.after.time,'18:45');
  const accepted=structuredClone(task);
  for(const edit of proposal.proposedChanges)editTask(accepted,edit);
  assert.deepEqual(accepted.constraints.deadline,{level:'hard',value:'18:55',source:'user',exclusive:true});
  const plan=planTask(state,user,accepted);
  assert.ok(plan.candidates.some(option=>option.time==='18:45'));
  assert.ok(!plan.candidates.some(option=>option.time==='18:55'));
});
