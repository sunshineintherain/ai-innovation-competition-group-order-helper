import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialBoard, memberView, memberAction, memberPickup, syncMemberCatalog, advanceMember} from '../member-board.mjs';
import {localNow} from '../board.mjs';

const a = {id: 'account-a', name: 'Anna'};
const b = {id: 'account-b', name: 'Bo'};
const sample = {
  merchant: 'cafe', item: 'lunch', qty: 2, date: '2026-12-01',
  earliest: '12:30', latest: '12:50', text: '两份 Lunch Set',
};
const save = (board, user, patch = {}) =>
  memberAction(board, user, {type: 'save', request: {...sample, ...patch}});

test('成员按最终分摊金额校验单份和总预算，修改或撤回自动更新方案', () => {
  const board = initialBoard();
  const first = save(board, a, {budgetPerItem: 1099});
  const id = first.requests[0].id;
  assert.ok(first.waiting[id]);
  const second = save(board, b);
  assert.equal(second.groups.length, 0);
  const blocked = save(board, a, {id, budgetPerItem: 1100, budgetTotal: 2199});
  assert.equal(blocked.groups.length, 0);
  const ready = save(board, a, {id, budgetPerItem: 1100, budgetTotal: 2200});
  const group = ready.groups[0];
  assert.deepEqual(group, memberView(board, b).groups[0]);
  assert.equal(group.rows.find(r => r.id === id).pay, 2200);
  assert.equal(group.rows.find(r => r.id === id).saving, 200);
  memberAction(board, a, {type: 'confirm', id, key: group.key});
  const otherId = second.requests[0].id;
  assert.equal(memberAction(board, b, {type: 'confirm', id: otherId, key: group.key}).groups[0].status, 'complete');
  save(board, b, {id: otherId, earliest: '13:00', latest: '13:30'});
  assert.equal(memberView(board, a).groups.length, 0);
  assert.throws(() => memberAction(board, a, {type: 'confirm', id, key: group.key}));
  save(board, b, {id: otherId});
  assert.deepEqual(memberView(board, a).groups[0].confirmed, []);
  memberAction(board, b, {type: 'withdraw', id: otherId});
  assert.ok(memberView(board, a).waiting[id]);
});

test('操作归属来自会话，同一账号不能与自己成团，成员只看到自己的需求原文', () => {
  const board = initialBoard();
  const first = save(board, a, {owner: b.id, alias: b.name, text: 'private note'});
  const id = first.requests[0].id;
  assert.equal(first.requests[0].alias, a.name);
  assert.equal(save(board, a).groups.length, 0);
  const second = save(board, b);
  assert.equal(second.requests.length, 1);
  assert.equal(second.groups[0].ids.length, 2);
  assert.ok(!JSON.stringify(second).includes('private note'));
  for (const action of [
    {type: 'save', request: {...sample, id}},
    {type: 'confirm', id, key: second.groups[0].key},
    {type: 'withdraw', id},
  ]) {
    assert.throws(() => memberAction(board, b, action), {status: 403});
  }
});

test('目录更新重新授权，来自模型或浏览器的非法金额不进入订单', () => {
  const board = initialBoard();
  for (const patch of [{budgetPerItem: -1}, {budgetTotal: '1500'}, {minSaving: 1.2}, {item: 'fictional'}]) {
    assert.throws(() => save(board, a, patch));
  }
  assert.equal(memberView(board, a).requests.length, 0);
  const id = save(board, a).requests[0].id;
  const group = save(board, b).groups[0];
  memberAction(board, a, {type: 'confirm', id, key: group.key});
  const shop = structuredClone(memberView(board, a).merchants[0]);
  shop.items[0].price += 100;
  syncMemberCatalog(board, shop);
  assert.notEqual(memberView(board, a).groups[0].key, group.key);
  assert.deepEqual(memberView(board, b).groups[0].confirmed, []);
});

test('服务端按马来西亚午夜确定新请求日期，历史日期与演示时钟保留',()=>{
  const board=initialBoard();
  const shop={...board.demo.directories.demo[0],id:'public-cafe',demo:false};
  syncMemberCatalog(board,shop);
  advanceMember(board,localNow(Date.parse('2026-11-29T15:59:59Z')));
  const request={merchant:shop.id,item:'lunch',qty:1,earliest:'12:30',latest:'12:50'};
  const first=memberAction(board,a,{type:'save',request}).requests[0];
  assert.equal(first.date,'2026-11-29');
  assert.equal(memberPickup(board,a,{...request,serviceDate:first.date},{parsing:true}).date,first.date);
  advanceMember(board,localNow(Date.parse('2026-11-29T16:00:00Z')));
  for (const patch of [{serviceDate:first.date},{date:'2026-12-02'}]) {
    assert.throws(()=>memberAction(board,b,{type:'save',request:{...request,...patch}}),{status:409,serviceDate:'2026-11-30'});
  }
  assert.throws(()=>memberPickup(board,b,{...request,serviceDate:first.date},{parsing:true}),{status:409});
  assert.throws(()=>memberAction(board,b,{type:'save',request:{...request,serviceDate:'2026-11-30',date:'2026-12-02'}}),/不能更改取餐日期/);
  for (const text of ['tomorrow 12:30 to 12:50','2026-12-02 12:30 到 12:50','12月2日 12:30 到 12:50','2 December 12:30 to 12:50']) {
    assert.throws(()=>memberAction(board,b,{type:'save',request:{...request,text}}),/只支持当天/);
  }
  assert.equal(memberView(board,b).requests.length,0);
  const second=memberAction(board,b,{type:'save',request:{...request,serviceDate:'2026-11-30'}}).requests[0];
  assert.equal(second.date,'2026-11-30');
  assert.equal(memberAction(board,a,{type:'save',request:{...request,id:first.id,qty:2}}).requests[0].date,'2026-11-29');
  assert.equal(save(board,a).requests.find(r=>r.merchant==='cafe').date,'2026-12-01');
});

test('三类演示商户按目录分别应用满减、一次性费用和最低起送门槛',()=>{
  for (const {merchant,first,second,pay,savings} of [
    {merchant:'fern-table',first:'chicken-rice',second:'tofu-bowl',pay:[900,600],savings:[300,200]},
    {merchant:'orbit-kitchen',first:'pepper-wrap',second:'pumpkin-rice',pay:[1500,1000],savings:[200,300]},
    {merchant:'lantern-courier',first:'basil-rice',second:'mushroom-noodles',pay:[1500,1000],savings:[null,null]},
  ]) {
    const board=initialBoard();
    const aId=save(board,a,{merchant,item:first,qty:1}).requests[0].id;
    const bBoard=save(board,b,{merchant,item:second,qty:1,earliest:'12:40',latest:'13:00'});
    const bId=bBoard.requests[0].id;
    const group=bBoard.groups[0];
    assert.equal(group.pickup,'12:40');
    assert.equal(group.until,'12:50');
    const rows=[aId,bId].map(id=>group.rows.find(row=>row.id===id));
    assert.deepEqual(rows.map(row=>row.pay),pay);
    assert.deepEqual(rows.map(row=>row.saving),savings);
    if (merchant==='fern-table') {
      const blocked=save(board,b,{id:bId,merchant,item:'corn-noodles',qty:1});
      assert.deepEqual(blocked.groups,[]);
      assert.match(blocked.waiting[bId],/RM1.00 more in eligible items/);
    }
    if (merchant==='lantern-courier') {
      assert.deepEqual(rows.map(row=>row.solo),[null,null]);
      assert.equal(group.saving,null);
      assert.deepEqual(save(board,b,{id:bId,merchant,item:second,qty:1,minSaving:1}).groups,[]);
      const blocked=save(board,a,{id:aId,merchant,item:second,qty:1});
      assert.deepEqual(blocked.groups,[]);
      assert.match(blocked.waiting[aId],/还差 RM4.00/);
    }
  }
});
