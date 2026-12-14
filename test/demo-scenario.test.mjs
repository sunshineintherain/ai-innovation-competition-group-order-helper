import test from 'node:test';
import assert from 'node:assert/strict';
import {demoNow, seed, transact} from '../board.mjs';
import {initialBoard} from '../member-board.mjs';
import {initialAgent} from '../agent.mjs';
import {createSpace, enterSpace, leaveSpace, listSpaces, getSpace, resetSpace, scopedState} from '../demo-space.mjs';
import {applyEvent, EVENT_TYPES} from '../demo-scenario.mjs';
import {listOptions} from '../optimizer.mjs';

const userA = {id: 'u-alice', name: 'Alice', role: 'user'};
const userB = {id: 'u-bob', name: 'Bob', role: 'user'};

function createState() {
  const legacy = seed();
  return {
    legacy,
    accounts: [],
    members: initialBoard(legacy),
    agent: initialAgent(),
    assistant: {},
    spaces: {},
    spaceMembers: {},
  };
}

function makeSpace(state, label = 'Team A') {
  return createSpace(state, {label, createdBy: 'admin', now: '2026-12-01T12:00'});
}

// 往空间看板里塞一条真实的成员请求，走 board.mjs 的正常保存通道。
function saveRequest(board, {id, owner, name, merchant, item, qty = 1, time = '19:00', awaitHost = false}) {
  const shop = board.directories.demo.find(entry => entry.id === merchant);
  transact(board, {
    type: 'save',
    request: {
      id,
      merchant,
      item,
      qty,
      point: shop.point,
      date: board.now.slice(0, 10),
      earliest: time,
      latest: time,
      text: '',
      assistant: true,
      ...(awaitHost ? {awaitHost: true} : {}),
    },
  }, {id: owner, name});
  return board.requests.find(request => request.id === id);
}

function priceOf(board, merchantId, itemId) {
  return board.directories.demo.find(merchant => merchant.id === merchantId)
    .items.find(item => item.id === itemId).price;
}

function stockOf(board, merchantId, itemId) {
  return board.directories.demo.find(merchant => merchant.id === merchantId)
    .items.find(item => item.id === itemId).stock;
}

test('1. 演示空间：两个空间互不影响，也不碰主看板', () => {
  const state = createState();
  const spaceA = makeSpace(state, 'Team A');
  const spaceB = makeSpace(state, 'Team B');
  saveRequest(spaceA.board, {id: 'a1', owner: 'u1', name: 'Ann', merchant: 'courtyard-tea-house', item: 'oolong-milk-tea'});
  saveRequest(spaceB.board, {id: 'b1', owner: 'u2', name: 'Ben', merchant: 'courtyard-tea-house', item: 'jasmine-milk-tea'});
  const demoBefore = JSON.stringify(state.members.demo);
  const liveBefore = JSON.stringify(state.members.live);

  const result = applyEvent(state, spaceA.id, {
    type: 'price-increases',
    target: {merchantId: 'courtyard-tea-house', itemId: 'oolong-milk-tea', price: 900},
  }, {actorId: 'admin'});

  assert.equal(result.ok, true);
  assert.equal(result.event.seq, 1);
  assert.equal(priceOf(spaceA.board, 'courtyard-tea-house', 'oolong-milk-tea'), 900);
  assert.equal(priceOf(spaceB.board, 'courtyard-tea-house', 'oolong-milk-tea'), 650);
  assert.equal(spaceB.board.requests.length, 1);
  assert.equal(spaceB.board.requests[0].id, 'b1');
  assert.equal(JSON.stringify(state.members.demo), demoBefore);
  assert.equal(JSON.stringify(state.members.live), liveBefore);
  assert.notEqual(spaceA.code, spaceB.code);
  assert.match(spaceA.code, /^[A-Z0-9]{6}$/);
});

test('2. 涨价：目录价格和引擎算出的拼单总额一起变', () => {
  const state = createState();
  const space = makeSpace(state);
  saveRequest(space.board, {id: 'r1', owner: 'u1', name: 'Ann', merchant: 'courtyard-tea-house', item: 'oolong-milk-tea', awaitHost: true});
  saveRequest(space.board, {id: 'r2', owner: 'u2', name: 'Ben', merchant: 'courtyard-tea-house', item: 'oolong-milk-tea', awaitHost: true});
  const before = space.board.groups.find(group => group.ids.includes('r1'));
  assert.ok(before);
  assert.equal(before.total, 1600);
  assert.deepEqual(before.rows.map(row => row.pay), [800, 800]);

  const result = applyEvent(state, space.id, {
    type: 'price-increases',
    target: {merchantId: 'courtyard-tea-house', itemId: 'oolong-milk-tea', price: 800},
  }, {actorId: 'admin'});

  assert.equal(result.ok, true);
  assert.equal(result.event.effects[0].kind, 'price');
  assert.equal(result.event.effects[0].before, 650);
  assert.equal(result.event.effects[0].after, 800);
  const after = space.board.groups.find(group => group.ids.includes('r1'));
  assert.equal(after.total, 1900);
  assert.deepEqual(after.rows.map(row => row.pay), [950, 950]);
});

test('3. 售罄：引擎不再提供这件商品', () => {
  const state = createState();
  const space = makeSpace(state);
  const prefs = {merchant: 'courtyard-tea-house', product: 'Oolong Milk Tea', time: '19:00', quantity: 1};
  const before = listOptions(scopedState(state, space.id), userA, prefs);
  assert.ok(before.some(option => option.item === 'oolong-milk-tea'));

  const result = applyEvent(state, space.id, {
    type: 'product-sold-out',
    target: {merchantId: 'courtyard-tea-house', itemId: 'oolong-milk-tea'},
  }, {actorId: 'admin'});

  assert.equal(result.ok, true);
  assert.equal(result.event.effects[0].kind, 'sold-out');
  assert.equal(result.event.effects[0].before, 40);
  assert.equal(stockOf(space.board, 'courtyard-tea-house', 'oolong-milk-tea'), 0);
  const after = listOptions(scopedState(state, space.id), userA, prefs);
  assert.ok(!after.some(option => option.item === 'oolong-milk-tea'));
});

test('4. 伙伴离队：请求被撤回，剩下的请求回到等待状态', () => {
  const state = createState();
  const space = makeSpace(state);
  saveRequest(space.board, {id: 'r1', owner: 'u1', name: 'Ann', merchant: 'courtyard-tea-house', item: 'oolong-milk-tea', awaitHost: true});
  saveRequest(space.board, {id: 'r2', owner: 'u2', name: 'Ben', merchant: 'courtyard-tea-house', item: 'oolong-milk-tea', awaitHost: true});
  assert.ok(space.board.groups.some(group => group.ids.includes('r2')));

  const result = applyEvent(state, space.id, {
    type: 'partner-leaves',
    target: {requestId: 'r2'},
  }, {actorId: 'admin'});

  assert.equal(result.ok, true);
  assert.equal(result.event.effects[0].kind, 'partner-left');
  assert.equal(result.event.effects[0].alias, 'Ben');
  assert.equal(space.board.requests.length, 1);
  assert.equal(space.board.requests[0].id, 'r1');
  assert.ok(!space.board.groups.some(group => group.ids.includes('r2')));
  assert.ok(space.board.waiting['r1']);
});

test('5. 新伙伴加入：生成真实等待请求，其他同学可以找到并加入', () => {
  const state = createState();
  const space = makeSpace(state);
  const result = applyEvent(state, space.id, {
    type: 'new-partner-joins',
    target: {merchantId: 'courtyard-tea-house', itemId: 'oolong-milk-tea', qty: 1, time: '19:00'},
  }, {actorId: 'admin'});

  assert.equal(result.ok, true);
  const effect = result.event.effects[0];
  assert.equal(effect.kind, 'new-partner');
  assert.equal(effect.alias, 'Partner A');
  const partner = space.board.requests.find(request => request.id === effect.requestId);
  assert.ok(partner);
  assert.equal(partner.merchant, 'courtyard-tea-house');
  assert.equal(partner.owner, 'demo-partner-1');
  assert.ok(space.board.waiting[effect.requestId]);

  const options = listOptions(scopedState(state, space.id), userB, {
    merchant: 'courtyard-tea-house',
    product: 'Oolong Milk Tea',
    time: '19:00',
    quantity: 1,
  });
  const join = options.find(option => option.type === 'join');
  assert.ok(join);
  assert.equal(join.partner, 'Partner A');
  assert.equal(join.item, 'oolong-milk-tea');
});

test('6. 重复事件：拒绝执行，序号不变', () => {
  const state = createState();
  const space = makeSpace(state);
  const input = {type: 'price-increases', target: {merchantId: 'courtyard-tea-house', itemId: 'oolong-milk-tea', price: 800}};
  assert.equal(applyEvent(state, space.id, input, {actorId: 'admin'}).ok, true);
  const seq = getSpace(state, space.id).seq;

  const again = applyEvent(state, space.id, input, {actorId: 'admin'});
  assert.equal(again.ok, false);
  assert.equal(again.error, 'duplicate_event');
  assert.equal(getSpace(state, space.id).seq, seq);
  assert.equal(getSpace(state, space.id).events.length, 1);
});

test('7. 过期序号：拒绝执行', () => {
  const state = createState();
  const space = makeSpace(state);
  assert.equal(applyEvent(state, space.id, {
    type: 'price-increases',
    target: {merchantId: 'courtyard-tea-house', itemId: 'oolong-milk-tea', price: 800},
  }, {actorId: 'admin'}).ok, true);
  assert.equal(space.seq, 1);

  const stale = applyEvent(state, space.id, {
    type: 'stock-reduced',
    target: {merchantId: 'courtyard-tea-house', itemId: 'oolong-milk-tea', stock: 10},
    expectedSeq: 0,
  }, {actorId: 'admin'});
  assert.equal(stale.ok, false);
  assert.equal(stale.error, 'stale_event');
  assert.equal(space.seq, 1);
  assert.equal(stockOf(space.board, 'courtyard-tea-house', 'oolong-milk-tea'), 40);
});

test('8. 成单锁定：不能撤回，已确认的金额不被目录改动影响', () => {
  const state = createState();
  const space = makeSpace(state);
  saveRequest(space.board, {id: 'r1', owner: 'u1', name: 'Ann', merchant: 'courtyard-tea-house', item: 'oolong-milk-tea'});
  saveRequest(space.board, {id: 'r2', owner: 'u2', name: 'Ben', merchant: 'courtyard-tea-house', item: 'oolong-milk-tea'});
  const settled = space.board.groups.find(group => group.status === 'complete');
  assert.ok(settled);
  assert.deepEqual(settled.rows.map(row => row.pay), [800, 800]);
  assert.equal(settled.total, 1600);

  const locked = applyEvent(state, space.id, {type: 'partner-leaves', target: {requestId: 'r2'}}, {actorId: 'admin'});
  assert.equal(locked.ok, false);
  assert.equal(locked.error, 'locked_order');
  assert.equal(space.board.requests.length, 2);
  const stillSettled = space.board.groups.find(group => group.status === 'complete');
  assert.deepEqual(stillSettled.rows.map(row => row.pay), [800, 800]);
  assert.equal(stillSettled.total, 1600);

  const priced = applyEvent(state, space.id, {
    type: 'price-increases',
    target: {merchantId: 'courtyard-tea-house', itemId: 'oolong-milk-tea', price: 900},
  }, {actorId: 'admin'});
  assert.equal(priced.ok, true);
  const afterPrice = space.board.groups.find(group => group.status === 'complete');
  assert.equal(afterPrice.total, 1600);
  assert.deepEqual(afterPrice.rows.map(row => row.pay), [800, 800]);
});

test('9. 重置场景：目录、请求和事件都回到初始状态', () => {
  const state = createState();
  const space = makeSpace(state);
  saveRequest(space.board, {id: 'r1', owner: 'u1', name: 'Ann', merchant: 'courtyard-tea-house', item: 'oolong-milk-tea', awaitHost: true});
  saveRequest(space.board, {id: 'r2', owner: 'u2', name: 'Ben', merchant: 'courtyard-tea-house', item: 'oolong-milk-tea', awaitHost: true});
  applyEvent(state, space.id, {type: 'price-increases', target: {merchantId: 'courtyard-tea-house', itemId: 'oolong-milk-tea', price: 800}}, {actorId: 'admin'});
  applyEvent(state, space.id, {type: 'product-sold-out', target: {merchantId: 'courtyard-tea-house', itemId: 'oolong-milk-tea'}}, {actorId: 'admin'});

  const result = applyEvent(state, space.id, {type: 'reset-scenario', target: {}}, {actorId: 'admin'});
  assert.equal(result.ok, true);
  assert.equal(result.event.effects[0].kind, 'reset');
  assert.equal(result.event.effects[0].before.requests, 2);
  assert.equal(result.event.effects[0].after.requests, 0);
  assert.equal(priceOf(space.board, 'courtyard-tea-house', 'oolong-milk-tea'), 650);
  assert.equal(stockOf(space.board, 'courtyard-tea-house', 'oolong-milk-tea'), 40);
  assert.equal(space.board.requests.length, 0);
  assert.equal(space.board.groups.length, 0);
  assert.equal(space.board.now, demoNow);
  assert.equal(space.events.length, 1);
  assert.equal(space.seq, 1);
});

test('10. 优惠过期：合单金额里不再有折扣', () => {
  const state = createState();
  const space = makeSpace(state);
  saveRequest(space.board, {id: 'r1', owner: 'u1', name: 'Ann', merchant: 'evening-tea-house', item: 'classic-milk-tea', qty: 2, time: '19:00', awaitHost: true});
  saveRequest(space.board, {id: 'r2', owner: 'u2', name: 'Ben', merchant: 'evening-tea-house', item: 'classic-milk-tea', qty: 2, time: '19:00', awaitHost: true});
  const before = space.board.groups.find(group => group.ids.includes('r1'));
  assert.ok(before);
  assert.equal(before.total, 1900);
  assert.deepEqual(before.rows.map(row => row.pay), [950, 950]);

  const result = applyEvent(state, space.id, {
    type: 'promotion-expires',
    target: {merchantId: 'evening-tea-house', offerId: 'evening-five-off-twenty'},
  }, {actorId: 'admin'});

  assert.equal(result.ok, true);
  assert.equal(result.event.effects[0].kind, 'offer-expired');
  assert.equal(result.event.effects[0].offerName, 'RM5 off RM20');
  const after = space.board.groups.find(group => group.ids.includes('r1'));
  assert.equal(after.total, 2400);
  assert.equal(after.total - before.total, 500);
  assert.deepEqual(after.rows.map(row => row.pay), [1200, 1200]);
});

test('11. 空间与事件基础接口', () => {
  const state = createState();
  const space = makeSpace(state, 'Team A');
  assert.equal(getSpace(state, space.id), space);
  assert.equal(getSpace(state, 'nope'), null);
  assert.equal(scopedState(state, 'nope'), null);
  assert.throws(() => enterSpace(state, 'u1', 'nope'), /演示空间不存在。/);

  enterSpace(state, 'u1', space.id);
  assert.equal(state.spaceMembers['u1'], space.id);
  const other = makeSpace(state, 'Team B');
  enterSpace(state, 'u1', other.id);
  assert.equal(state.spaceMembers['u1'], other.id);
  assert.equal(listSpaces(state).find(entry => entry.id === space.id).participantCount, 0);
  assert.equal(listSpaces(state).find(entry => entry.id === other.id).participantCount, 1);
  assert.equal(leaveSpace(state, 'u1'), other.id);
  assert.equal(state.spaceMembers['u1'], undefined);

  const unknown = applyEvent(state, 'nope', {type: 'price-increases', target: {}}, {});
  assert.equal(unknown.ok, false);
  assert.equal(unknown.error, 'unknown_space');
  const unknownType = applyEvent(state, space.id, {type: 'meteor-strike', target: {}}, {});
  assert.equal(unknownType.error, 'unknown_event');
  const badTarget = applyEvent(state, space.id, {type: 'price-increases', target: {merchantId: 'courtyard-tea-house', itemId: 'nope', price: 700}}, {});
  assert.equal(badTarget.error, 'invalid_target');
  assert.equal(EVENT_TYPES.length, 10);
  assert.ok(EVENT_TYPES.every(type => type.id && type.label && type.target));
});

test('12. 店铺下架与配送费、取货时段、配送费改动', () => {
  const state = createState();
  const space = makeSpace(state);
  saveRequest(space.board, {id: 'r1', owner: 'u1', name: 'Ann', merchant: 'courtyard-tea-house', item: 'oolong-milk-tea', awaitHost: true});
  saveRequest(space.board, {id: 'r2', owner: 'u2', name: 'Ben', merchant: 'courtyard-tea-house', item: 'oolong-milk-tea', awaitHost: true});

  const fee = applyEvent(state, space.id, {
    type: 'delivery-fee-changes',
    target: {merchantId: 'courtyard-tea-house', fee: 500},
  }, {actorId: 'admin'});
  assert.equal(fee.ok, true);
  assert.equal(fee.event.effects[0].kind, 'fee');
  assert.equal(fee.event.effects[0].before, 300);
  assert.equal(fee.event.effects[0].after, 500);
  const afterFee = space.board.groups.find(group => group.ids.includes('r1'));
  assert.equal(afterFee.total, 1800);

  const stock = applyEvent(state, space.id, {
    type: 'stock-reduced',
    target: {merchantId: 'courtyard-tea-house', itemId: 'oolong-milk-tea', stock: 12},
  }, {actorId: 'admin'});
  assert.equal(stock.ok, true);
  assert.equal(stock.event.effects[0].kind, 'stock');
  assert.equal(stock.event.effects[0].before, 40);
  assert.equal(stock.event.effects[0].after, 12);
  assert.equal(stockOf(space.board, 'courtyard-tea-house', 'oolong-milk-tea'), 12);
  const sameStock = applyEvent(state, space.id, {
    type: 'stock-reduced',
    target: {merchantId: 'courtyard-tea-house', itemId: 'oolong-milk-tea', stock: 12},
  }, {actorId: 'admin'});
  assert.equal(sameStock.error, 'duplicate_event');

  const window = applyEvent(state, space.id, {
    type: 'pickup-window-changes',
    target: {merchantId: 'courtyard-tea-house', slots: ['19:30']},
  }, {actorId: 'admin'});
  assert.equal(window.ok, true);
  assert.deepEqual(window.event.effects[0].before, ['18:30', '19:00']);
  assert.deepEqual(window.event.effects[0].after, ['19:30']);
  const badWindow = applyEvent(state, space.id, {
    type: 'pickup-window-changes',
    target: {merchantId: 'courtyard-tea-house', slots: ['21:00']},
  }, {actorId: 'admin'});
  assert.equal(badWindow.error, 'invalid_target');

  const delisted = applyEvent(state, space.id, {
    type: 'store-becomes-unavailable',
    target: {merchantId: 'courtyard-tea-house'},
  }, {actorId: 'admin'});
  assert.equal(delisted.ok, true);
  assert.equal(delisted.event.effects[0].kind, 'store-unavailable');
  assert.equal(delisted.event.effects[0].merchantName, 'Courtyard Tea House');
  assert.ok(!space.board.directories.demo.some(merchant => merchant.id === 'courtyard-tea-house'));
  assert.equal(space.board.requests.length, 2);
  const again = applyEvent(state, space.id, {
    type: 'store-becomes-unavailable',
    target: {merchantId: 'courtyard-tea-house'},
  }, {actorId: 'admin'});
  assert.equal(again.error, 'duplicate_event');

  resetSpace(state, space.id, {now: '2026-12-01T12:00'});
  assert.ok(space.board.directories.demo.some(merchant => merchant.id === 'courtyard-tea-house'));
  assert.equal(space.board.requests.length, 0);
  assert.equal(priceOf(space.board, 'courtyard-tea-house', 'oolong-milk-tea'), 650);
});
