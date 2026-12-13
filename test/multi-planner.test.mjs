import test from 'node:test';
import assert from 'node:assert/strict';
import {planMultiOrder} from '../multi-planner.mjs';
import {multiAction, multiView, reconcileMultiOrders} from '../multi-orders.mjs';
import {availableMerchants} from '../board.mjs';
import {initialBoard} from '../member-board.mjs';
import {intakeMultiOrder} from '../public/multi-intake.mjs';
import {draftNow, multiPeople, multiShop, multiShops, namedItem, products} from './multi-fixture.mjs';

const plans = (people=multiPeople(),shops=multiShops())=>planMultiOrder(people,shops,draftNow);

test('three distinct baskets compare shared and split quotes, including fee and time differences',()=>{
  const {proposals,search} = plans();
  const combined = proposals.find(p=>p.kind==='combined');
  const split = proposals.find(p=>p.kind==='split');
  assert.deepEqual(combined.orders[0].rows.map(row=>[row.id,row.goods.map(g=>g.qty),row.pay,row.adjustment]),
    [['a',[1,1],965,0],['b',[2],1502,-30],['c',[1],483,-30]]);
  assert.equal(combined.orders[0].pickup,'18:30');
  assert.equal(combined.orders[0].runner,'a');
  assert.equal(combined.total,2950);
  assert.equal(combined.pickups,1);
  assert.equal(combined.saving,null); // A would be over budget buying alone at that shop.
  assert.ok(split.orders.reduce((sum,o)=>sum+o.fee,0)>combined.orders[0].fee);
  assert.ok(split.total>combined.total);
  assert.equal(search.globalOptimal,false);
  assert.ok(search.quotes<=32*31 && search.transitions<=19440);
});

test('with no common window, split is feasible and a cheaper aggregate cannot bypass an individual budget',()=>{
  const people = multiPeople();
  people[0].lines.pop();
  people[1].earliest='18:50';
  people[2].earliest='18:50';
  const split = plans(people).proposals.find(p=>p.kind==='split');
  assert.equal(split.orders[0].pickup,'18:30');
  assert.equal(split.orders[1].pickup,'19:00');
  assert.ok(!plans(people).proposals.some(p=>p.kind==='combined'));

  people[1].earliest=null;
  people[2].earliest=null;
  people[0].budget=900;
  const shops = multiShops();
  shops[0].fee=350;
  shops[1].fee=90;
  const unconstrained = structuredClone(people);
  unconstrained[0].budget=1000;
  const lax = plans(unconstrained,shops).proposals;
  assert.ok(lax.find(p=>p.kind==='combined').total<lax.find(p=>p.kind==='split').total);
  const constrained = plans(people,shops).proposals;
  assert.ok(!constrained.some(p=>p.kind==='combined'));
  assert.ok(constrained.some(p=>p.kind==='split' && p.orders.some(o=>o.rows.some(r=>r.id==='a' && r.pay===890))));
});

test('merchant minimums and promotions are independent, with exact fee subsidy and no invented baseline',()=>{
  const people = multiPeople();
  people[0].lines.pop();
  people[0].pickup='none';
  people[1].pickup='none';
  const discount = {id:'qa-offer',name:'QA group offer',scope:'group',thresholdBasis:'eligible-subtotal',
    threshold:2000,discount:300,eligible:[products.sugar.id,products.milk.id,products.fruit.id],
    start:'2026-12-01T12:00',end:'2026-12-01T19:00',stack:false};
  const common = multiShop('qa-common',[products.sugar,products.milk,products.fruit],{
    fee:300,minimumSubtotal:2000,offers:[discount],
  });
  const {orders:[order]} = plans(people,[common]).proposals.find(p=>p.kind==='combined');
  assert.equal(order.runner,'c');
  assert.equal(order.subtotal,2650);
  assert.equal(order.discount,300);
  assert.equal(order.subsidy,51);
  assert.equal(order.total,2599);
  for (const row of order.rows) assert.equal(row.pay,row.subtotal-row.discount+row.fee-row.subsidy);
  assert.equal(order.saving,null);
  const isolated = multiShop('qa-early',[products.sugar],{minimumSubtotal:900});
  const separate = multiShop('qa-late',[products.milk,products.fruit],{minimumSubtotal:2000});
  assert.equal(plans(people,[isolated,separate]).proposals.length,0);
});

test('split candidates cannot reuse shared SKU stock and price options do not reserve anything',()=>{
  const milk = {...products.milk,stock:2};
  const people = multiPeople();
  people[0].lines=[namedItem(milk)];
  people[1].earliest='18:50';
  people[2].lines=[];
  const shops = [multiShop('qa-shared',[milk],{fee:0})];
  const first = plans(people,shops);
  assert.deepEqual(first.missing,[{id:'c',fields:['items']}]);
  assert.ok(first.proposals.every(p=>p.orders.flatMap(o=>o.rows).length===1));
  assert.equal(shops[0].items[0].stock,2);
  assert.deepEqual(plans(people,shops),first);
});

test('chat handoff understands the example and leaves undecided requirements open',()=>{
  const zh = intakeMultiOrder('我们三个人订饮料。我一杯无糖，预算RM10，18:40前必须拿到；室友两杯普通奶茶，总预算RM20，可以等到19:00；第三个人还没确定口味。尽量一起拼，分开明显更合适也可以。');
  const en = intakeMultiOrder('Three of us want drinks. I need one unsweetened by 18:40, budget RM10; my roommate wants two regular milk teas by 19:00, budget RM20; the third person is undecided.',true);
  for (const draft of [zh,en]) assert.deepEqual(draft.members.map(m=>[m.lines[0]?.qty,m.budget,m.latest]),
    [[1,1000,'18:40'],[2,2000,'19:00'],[undefined,null,null]]);
  assert.equal(intakeMultiOrder('I want two milk teas by 19:00'),null);
});

test('decline, repricing, and restarts preserve unrelated confirmations and restrict settled order details',()=>{
  let state = {members:initialBoard()};
  const shops = multiShops();
  state.members.demo.directories.demo=shops;
  const people = multiPeople();
  people[0].lines.pop();
  people[1].earliest='18:50';
  people[2].earliest='18:50';
  const [a,b,c,d] = ['a','b','c','d'].map(id=>({id,name:id}));
  const act = (user,body)=>multiAction(state,user,body);
  const id = act(a,{type:'create',requestId:crypto.randomUUID(),title:'QA Split',mode:'demo',members:people});
  const panel = user=>multiView(state,user,id).task;
  for (const [index,user] of [[1,b],[2,c]]) {
    const {id:memberId,revision} = panel(a).members[index];
    act(a,{type:'invite',taskId:id,memberId,revision});
    act(user,{type:'join',code:panel(a).members[index].invite});
  }
  const select = kind=>act(a,{type:'select',taskId:id,ref:panel(a).plan.proposals.find(p=>p.kind===kind).ref});
  select('split');
  let [early,late] = panel(a).orders;
  assert.throws(()=>act(a,{type:'confirm',taskId:id,version:late.version}),{status:404});
  assert.throws(()=>multiView(state,d,id),{status:404});
  act(a,{type:'confirm',taskId:id,version:early.version});
  act(b,{type:'confirm',taskId:id,version:late.version});
  state=JSON.parse(JSON.stringify(state));
  assert.deepEqual(panel(b).orders.find(o=>o.version===late.version).confirmed,[panel(b).members[1].id]);
  const bob=panel(b).members[1];
  act(b,{type:'edit',taskId:id,memberId:bob.id,revision:bob.revision,member:{...bob.requirements,budget:2100}});
  assert.deepEqual(panel(b).orders.find(o=>o.version===late.version).confirmed,[bob.id]);
  const spent = availableMerchants(state.members.demo).find(s=>s.id===early.merchant).items[0].stock;
  act(a,{type:'confirm',taskId:id,version:early.version});
  assert.equal(availableMerchants(state.members.demo).find(s=>s.id===early.merchant).items[0].stock,spent);
  assert.ok(!panel(b).orders.some(o=>o.version===early.version));
  act(c,{type:'decline',taskId:id,version:late.version});
  assert.throws(()=>act(b,{type:'confirm',taskId:id,version:late.version}),{status:409});
  assert.equal(panel(a).orders.find(o=>o.version===early.version).status,'submitted');
  assert.ok(panel(a).plan.proposals.every(p=>p.orders.every(o=>o.rows.every(r=>r.id!==panel(a).members[2].id))));
  select('solo');
  late=panel(b).orders.find(o=>o.status==='pending');
  state.members.demo.directories.demo.forEach(shop=>{
    const milk=shop.items.find(i=>i.id===products.milk.id);
    if (milk) milk.stock=0;
  });
  reconcileMultiOrders(state);
  assert.equal(panel(b).orders.find(o=>o.version===late.version).reason,'stock');
  assert.equal(panel(a).submittedCount,1);
  assert.equal(panel(a).plan.proposals.length,0);
});
