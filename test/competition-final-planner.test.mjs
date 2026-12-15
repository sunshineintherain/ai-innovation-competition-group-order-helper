import test from 'node:test';
import assert from 'node:assert/strict';
import {createDemo,actDemo,viewDemo} from '../competition-core.mjs';
import {ensureTask,updateTask,assessOption} from '../task-planner.mjs';

const chat=(state,text,lang='en')=>actDemo(state,{op:'chat',text,lang});
const initial='I want one sugar-free milk tea at 19:00. My maximum budget is RM12. Can you compare the available options and tell me how much I could save by ordering with someone else? Do not place an order yet.';
const later='I can collect it up to 30 minutes later, but I do not want any add-ons. Which option gives me the best value?';
const impossible='I need one milk tea by 19:00 for at most RM1. No add-ons, no changes to my budget. Is there a match? Do not place an order.';

test('a pickup tolerance is never a new budget, including a follow-up question',()=>{
  const state=createDemo();
  const first=chat(state,initial);
  assert.equal(first.requirements.budget,1200);
  const next=chat(state,later);
  assert.equal(next.requirements.budget,1200);
  assert.equal(next.requirements.acceptAddons,false);
  assert.equal(next.requirements.constraints.time.latest,'19:30');
  assert.ok(next.quotes.length && next.quotes.every(q=>q.time>='19:00'&&q.time<='19:30'));
  assert.equal(first.requirements.sugar,'none');
  assert.equal(next.requirements.sugar,'none');
  assert.match(first.history.at(-1).text,/RM3\.00/);
  assert.deepEqual(next.orders,[]);
});

test('impossible budget reports a verified time-compatible shortfall, then previews a delta without edits',()=>{
  const state=createDemo();
  const before=chat(state,impossible);
  assert.deepEqual(before.quotes,[]);
  const reply=before.history.at(-1).text;
  assert.match(reply,/RM1\.00.*18:30.*meets.*deadline.*RM5\.50/i);
  assert.doesNotMatch(reply,/increase|raising|later pickup/i);
  const preview=chat(state,'What would happen if I increased my budget by RM2? Just compare the options without changing my current order.');
  assert.equal(preview.preview.prefs.budget,300);
  assert.deepEqual(preview.requirements,before.requirements);
  assert.deepEqual(preview.orders,[]);
  const next=chat(state,'Find another option that meets my original requirements. Do not change my budget or place a new order without asking me.');
  assert.deepEqual(next.requirements,before.requirements);
  assert.deepEqual(next.orders,[]);
});

for (const [price,fee,waiver,solo,pay,saving,percent] of [
  [850,200,false,1050,950,100,9.52],
  [650,300,true,950,650,300,31.58],
]) test('host review, pending and confirmed receipt with '+price+' sen item and '+fee+' sen delivery',()=>{
  const state=createDemo();
  const shop=state.members.demo.directories.demo.find(s=>s.id==='palm-tea');
  shop.items[0].price=price;
  shop.fee=fee;
  if(!waiver)shop.offers=[];
  chat(state,initial);
  const hesitant=chat(state,'That sounds good, but let me ask my roommate first. Please do not place an order.');
  assert.match(hesitant.history.at(-1).text,/no order/i);
  const review=chat(state,'I would like to start this group order. Show me the final details before confirming.');
  assert.deepEqual(review.orders,[]);
  assert.match(review.history.at(-1).text,/Library Plaza/);
  const start=review.quotes.find(q=>q.type==='publish'&&q.time==='19:00');
  actDemo(state,{op:'start',ref:start.ref});
  actDemo(state,{op:'switch',student:'daniel'});
  const quote=chat(state,'I want to join an existing milk tea order at 19:00. My budget is RM12. How much would I actually pay?');
  assert.match(quote.history.at(-1).text,/host approval/i);
  const request=chat(state,'I would like to join this group. Please show me the final price and pickup arrangements.');
  assert.deepEqual(request.orders,[]);
  const join=request.quotes.find(q=>q.type==='join'&&q.time==='19:00');
  const pending=actDemo(state,{op:'join',ref:join.ref});
  assert.equal(pending.orders[0].status,'pending');
  assert.equal(pending.orders[0].impact,undefined);
  actDemo(state,{op:'switch',student:'alex'});
  const approval=chat(state,'I approve this partner. Show me the final confirmation.');
  assert.equal(approval.orders[0].status,'confirm');
  assert.match(approval.history.at(-1).text,/confirm/i);
  const completed=actDemo(state,{op:'confirm'});
  assert.equal(completed.execution,null,'do not show a stale approval step on a receipt');
  const receipt=completed.orders[0].impact;
  assert.deepEqual(receipt,{soloPay:solo,pay,groupPay:2*pay,groupSavings:2*saving,saving,savingsPercent:percent,
    participants:2,fee:waiver?0:fee,discount:waiver?fee:0});
  state.members.demo.directories.demo.find(s=>s.id==='palm-tea').fee=999;
  assert.deepEqual(viewDemo(JSON.parse(JSON.stringify(state))).orders[0].impact,receipt);
});

for (const [phrase,field,exclusive] of [
  ['by 19:00','deadline',false],['I cannot wait beyond 19:00','deadline',false],
  ['no later than 19:00','deadline',false],['before 19:00','deadline',true],
  ['最晚晚上七点','deadline',false],['不能等到晚上七点以后','deadline',false],
  ['after 19:00','earliest',true],['晚上七点之后','earliest',true],['from 19:00','earliest',false],
  ['not before 19:00','earliest',false],['not after 19:00','deadline',false],
]) test('competition and shared planner agree on '+phrase,()=>{
  const task=ensureTask({});
  updateTask(task,phrase);
  const demo=chat(createDemo(),'Milk Tea, '+phrase);
  for(const c of [task.constraints,demo.requirements.constraints]) {
    assert.equal(c[field]?.value,'19:00');
    assert.equal(Boolean(c[field].exclusive),exclusive);
  }
  for(const time of ['18:00','18:59','19:00','19:01']) {
    const expected=time==='19:00'?!exclusive:field==='deadline'?time<'19:00':time>'19:00';
    assert.equal(assessOption(task,{time}).allowed,expected);
  }
});

test('inclusive window and sen boundaries, earlier pickup vs fastest available partner',()=>{
  const task=ensureTask({});
  updateTask(task,'between 18:30 and 19:00, at most RM12');
  for(const [time,pay,expected] of [['18:29',1199,false],['18:30',1199,true],['18:59',1201,false],['19:00',1200,true],['19:01',1199,false]]) {
    assert.equal(assessOption(task,{time,pay}).allowed,expected);
  }
  const state=createDemo();
  chat(state,'One milk tea around 19:00, by 19:00');
  assert.equal(actDemo(state,{op:'rank',ranking:'earliest'}).quotes[0].time,'13:00');
  assert.equal(actDemo(state,{op:'rank',ranking:'fast'}).quotes[0].time,'18:30');
});

test('a scenario partner is a switchable synthetic host and can approve a rechecked quote',()=>{
  const state=createDemo();
  chat(state,'Milk Tea at 18:30 under RM12');
  actDemo(state,{op:'scenario-event',type:'partner-leaves'});
  const arrivals=actDemo(state,{op:'scenario-event',type:'new-partner-joins'});
  const partner=arrivals.students.find(s=>s.name==='Partner A');
  assert.ok(partner);
  const request=actDemo(state,{op:'join',ref:arrivals.replan.newPlan.ref});
  assert.equal(request.orders[0].status,'pending');
  actDemo(state,{op:'switch',student:partner.id});
  assert.equal(actDemo(state,{op:'confirm'}).orders[0].status,'complete');
  assert.equal(actDemo(state,{op:'reset'}).students.length,3);
});

test('what-if partner loss, earlier collection, change of merchant and no extras are isolated simulations',()=>{
  const state=createDemo();
  const first=chat(state,'One Milk Tea at 18:30 under RM12');
  const board=JSON.stringify(state.members);
  for(const [question,kind] of [
    ['What if my partner leaves?','partner_leaves'],
    ['What if I need the order earlier?','earlier_pickup'],
    ['What if I change the merchant?','allow_store'],
    ['What if I do not want any add-ons?','no_addons'],
  ]){
    const trial=chat(state,question);
    assert.equal(trial.preview?.scenario.kind,kind);
    if(kind==='partner_leaves'){
      assert.equal(trial.preview.before.pay,650);
      assert.equal(trial.preview.after.pay,950);
      assert.throws(()=>actDemo(state,{op:'apply_preview',id:trial.preview.id}),{status:409});
    }
    if(kind==='earlier_pickup')assert.ok(trial.preview.after.time<'18:30');
    if(kind==='no_addons')assert.equal(trial.preview.requirements.acceptAddons,false);
    assert.deepEqual(trial.requirements,first.requirements);
    assert.deepEqual(trial.quotes,first.quotes);
    assert.equal(JSON.stringify(state.members),board);
  }
});

test('translated member catalogue names select the same underlying shop and item',async()=>{
  const {itemFits,merchantMatches}=await import('../optimizer.mjs');
  const {default:shops}=await import('../fixtures/tea-demos.json',{with:{type:'json'}});
  const library=shops.find(s=>s.id==='library-milk-tea');
  assert.equal(merchantMatches(library,'Library Tea'),true);
  assert.equal(merchantMatches(library,'Residence Tea'),false);
  assert.equal(itemFits(library.items[1],{product:'Sugar-free Black Milk Tea',sugar:'none'}),true);
  assert.equal(itemFits(library.items[0],{product:'Sugar-free Black Milk Tea'}),false);
});

test('refusing a budget increase, merchant switch or later pickup survives a subsequent comparison',()=>{
  const state=createDemo();
  chat(state,'One milk tea at 18:30, budget RM12');
  const locked=chat(state,'No budget changes. Do not switch merchants. I cannot wait any later. No add-ons.');
  assert.equal(locked.requirements.noStoreChanges,true);
  assert.equal(locked.requirements.deadline,'18:30');
  assert.equal(locked.requirements.constraints.budget.locked,true);
  const after=chat(state,'Is the RM14 option cheaper if I wait?');
  assert.equal(after.requirements.budget,1200);
  assert.ok(after.quotes.every(q=>q.time<='18:30'&&q.pay<=1200&&q.store==='Palm Tea'&&!q.addons.length));
  const permit=chat(state,'Change my budget to RM14');
  assert.equal(permit.requirements.budget,1400);
});

test('an explicit new cap with a refusal applies that cap before freezing',()=>{
  const s=createDemo();
  chat(s,initial);
  const v=chat(s,impossible);
  assert.equal(v.requirements.budget,100);
  assert.deepEqual(v.quotes,[]);
  assert.equal(v.requirements.constraints.budget.locked,true);
});
