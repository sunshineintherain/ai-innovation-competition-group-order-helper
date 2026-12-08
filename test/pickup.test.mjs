import test from 'node:test';
import assert from 'node:assert/strict';
import {seed} from '../board.mjs';
import {validateCatalog} from '../catalog.mjs';
import {initialBoard, memberAction, syncMemberCatalog} from '../member-board.mjs';
import {deliveryFields} from '../public/order-checkout.mjs';
import {listOptions, revalidate} from '../optimizer.mjs';
import {matches, waitingEntries} from '../assistant.mjs';

const userA = {id: 'u-alice', name: '阿狸'};
const userB = {id: 'u-bob', name: '大熊'};

const merchant = {
  id: 'pickup-tea',
  name: '取餐测试茶铺',
  demo: true,
  deliveryClass: 2,
  point: '取餐测试茶铺柜台',
  open: '12:00',
  close: '20:00',
  cutoff: '19:30',
  prep: 5,
  fee: 300,
  items: [{id: 'tea', name: '测试奶茶', price: 650}],
  offers: [],
};

const requestBase = {
  merchant: 'pickup-tea',
  item: 'tea',
  qty: 1,
  point: '取餐测试茶铺柜台',
  earliest: '18:30',
  latest: '18:30',
};

function setup(deliveryClass=2) {
  const board=initialBoard(seed());
  syncMemberCatalog(board,{...merchant,deliveryClass});
  const act=(user,action)=>memberAction(board,user,action,{requireDelivery:true});
  const save=(user,fields={})=>act(user,{type:'save',request:{...requestBase,dorm:'LY1',willPickup:false,...fields}});
  function settle(a,b) {
    const key=b.groups[0].key;
    act(userA,{type:'confirm',key,id:a.requests[0].id});
    return act(userB,{type:'confirm',key,id:b.requests[0].id}).groups[0];
  }
  return {save,settle,act};
}

test('delivery classification is validated and both forms offer exactly the supported dorms',()=>{
  assert.equal(validateCatalog({...merchant,deliveryClass:1}).merchant.deliveryClass,1);
  assert.equal(validateCatalog(merchant).merchant.deliveryClass,2);
  assert.deepEqual(validateCatalog({...merchant,deliveryClass:'1'}).issues.map(issue=>issue.path),['$.deliveryClass']);
  const fields=deliveryFields(merchant);
  const codes=[...fields.matchAll(/value="((?:LY|D)\d+)"/g)].map(match=>match[1]);
  assert.deepEqual(codes,['LY1','LY2','LY3','LY4','LY5','LY6','LY7','LY8','LY9','D1','D2','D3','D4','D5','D6']);
  assert.match(fields,/name="willPickup"/);
  assert.doesNotMatch(deliveryFields({...merchant,deliveryClass:1}),/name="willPickup"/);
});

test('gate delivery requires a listed dorm and a boolean opt-in, and different dorms cannot match',()=>{
  const {save}=setup();
  for (const dorm of [undefined,'LY10','D7','学校门口','LY1-203']) assert.throws(()=>save(userA,{dorm}),/选择宿舍楼/);
  for (const willPickup of [undefined,'yes',0]) assert.throws(()=>save(userA,{willPickup}),/取餐/);
  save(userA,{dorm:'LY1'});
  const other=save(userB,{dorm:'D1',willPickup:true});
  assert.equal(other.groups.length,0);
  const matched=save(userB,{id:other.requests[0].id,dorm:'LY1',willPickup:true});
  assert.equal(matched.groups[0].dorm,'LY1');
});

test('a volunteer is assigned at settlement and does not change the bill',()=>{
  const {save,settle}=setup();
  const a=save(userA);
  const b=save(userB,{willPickup:true,pickupIncentive:true});
  assert.equal(b.groups[0].runner,undefined);
  const group=settle(a,b);
  assert.equal(group.runner,b.requests[0].id);
  assert.equal(group.runnerAssignment,'volunteer');
  assert.equal(group.deliveryClass,2);
  assert.equal(group.feeSubsidy,undefined);
  assert.equal(group.pickupRebate,undefined);
  assert.deepEqual(group.rows.map(row=>row.pay),[800,800]);
});

test('when nobody volunteers, exactly one group member is assigned and retry keeps that member',()=>{
  const {save,settle,act}=setup();
  const a=save(userA,{dorm:'D6'}), b=save(userB,{dorm:'D6'});
  const group=settle(a,b);
  assert.equal(group.dorm,'D6');
  assert.equal(group.runnerAssignment,'random');
  assert.ok(group.ids.includes(group.runner));
  const retry=act(userB,{type:'confirm',key:group.key,id:b.requests[0].id}).groups[0];
  assert.equal(retry.runner,group.runner);
});

test('direct dorm delivery still matches by building and has no collector',()=>{
  const {save,settle}=setup(1);
  const a=save(userA,{dorm:'LY9',willPickup:undefined});
  const other=save(userB,{dorm:'D6',willPickup:true});
  assert.equal(other.groups.length,0);
  const b=save(userB,{id:other.requests[0].id,dorm:'LY9',willPickup:true});
  assert.equal(Object.hasOwn(b.requests[0],'willPickup'),false);
  const group=settle(a,b);
  assert.equal(group.deliveryClass,1);
  assert.equal(group.runner,undefined);
});

test('legacy waiting orders without a building produce no join quote or joinable waiting row',()=>{
  const members=initialBoard(seed());
  syncMemberCatalog(members,merchant);
  const board=members.demo;
  const old={...requestBase,id:'old',owner:userA.id,alias:userA.name,date:board.now.slice(0,10),
    assistant:true,manualMatch:true,minSaving:0};
  board.requests.push(old);
  const state={members};
  const options=listOptions(state,userB,{merchant:merchant.name,product:'测试奶茶',time:'18:30'});
  assert.equal(options.some(option=>option.type==='join'),false);
  assert.equal(waitingEntries(state,userB,null).some(entry=>entry.peer.id===old.id),false);
  const stale={...options[0],type:'join',target:old.id};
  assert.equal(revalidate(state,userB,stale).status,'unavailable');
});

test('legacy completed orders retain their collector and recorded pickup payments',()=>{
  const members=initialBoard(seed());
  syncMemberCatalog(members,merchant);
  const board=members.demo;
  board.requests=[
    {...requestBase,id:'old-a',owner:userA.id,alias:userA.name,date:board.now.slice(0,10)},
    {...requestBase,id:'old-b',owner:userB.id,alias:userB.name,date:board.now.slice(0,10)},
  ];
  board.groups=[{key:'historical',status:'complete',ids:['old-a','old-b'],
    runner:'old-a',pickup:'18:30',offer:'Shared order fee',total:1450,
    feeSubsidy:150,pickupRebate:75,rows:[{id:'old-a',pay:650},{id:'old-b',pay:800}]}];
  const [order]=matches({members,accounts:[userA,userB]},userA);
  assert.equal(order.runner,userA.name);
  assert.equal(order.feeSubsidy,150);
  assert.equal(order.pickupRebate,75);
  assert.equal(order.dorm,undefined);
});
