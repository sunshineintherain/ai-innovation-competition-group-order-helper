import test from 'node:test';
import assert from 'node:assert/strict';
import {createDemo, actDemo, viewDemo} from '../competition-core.mjs';
import {
  SCENARIO_CONTROLS,
  ensureVisitorSpace,
  listScenarioControlsState,
  applyVisitorScenarioEvent,
} from '../competition-space.mjs';

function shopOf(state, merchantId) {
  return state.members.demo.directories.demo.find(m => m.id === merchantId);
}

function itemOf(state, merchantId, itemId) {
  return shopOf(state, merchantId).items.find(i => i.id === itemId);
}

function seedLiveSentinel(state) {
  state.members.live.directories.live.push({
    id: 'live-canteen',
    name: 'Live Canteen',
    point: 'Main Gate',
    fee: 250,
    pickupSlots: ['12:30'],
    items: [{id: 'live-meal', name: 'Live Meal', price: 900, stock: 5, category: 'Meals'}],
    offers: [],
  });
  state.members.live.requests.push({
    id: 'live-req-1',
    alias: 'LiveUser',
    owner: 'live-owner',
    merchant: 'live-canteen',
    item: 'live-meal',
    qty: 1,
    earliest: '12:30',
    latest: '12:30',
  });
  return JSON.stringify(state.members.live);
}

test('1. SCENARIO_CONTROLS exports exact 6 controls in required order', () => {
  assert.deepEqual(SCENARIO_CONTROLS, [
    {id: 'partner-leaves', label: 'Partner leaves', labelZh: '伙伴退出', target: 'participant'},
    {id: 'product-sold-out', label: 'Product sold out', labelZh: '商品售罄', target: 'item'},
    {id: 'price-increases', label: 'Price increases', labelZh: '价格上涨', target: 'item-price'},
    {id: 'new-partner-joins', label: 'New partner arrives', labelZh: '新伙伴到达', target: 'new-partner'},
    {id: 'promotion-expires', label: 'Promotion expires', labelZh: '优惠到期', target: 'offer'},
    {id: 'reset-scenario', label: 'Reset scenario', labelZh: '重置场景', target: 'none'},
  ]);
});

test('2. ensureVisitorSpace lazily initializes compact JSON-serializable state without board copy', () => {
  const state = createDemo(0);
  assert.equal(state.demoSpace, undefined);

  const space = ensureVisitorSpace(state);
  assert.equal(typeof space.id, 'string');
  assert.ok(space.id.length > 0);
  assert.equal(space.seq, 0);
  assert.deepEqual(space.events, []);
  assert.deepEqual(space.seenEventKeys, []);
  assert.equal('board' in space, false);

  const again = ensureVisitorSpace(state);
  assert.equal(again, space);
  assert.equal(again.id, space.id);
});

test('3. All 6 controls mutate synthetic state.members.demo and reset cleanly', () => {
  const state = createDemo(0);
  const liveBefore = seedLiveSentinel(state);

  const initialControls = listScenarioControlsState(state);
  assert.equal(initialControls.seq, 0);
  assert.equal(initialControls.controls.length, 6);
  assert.equal(initialControls.participants.length, 1);
  assert.equal(initialControls.participants[0].alias, 'Emma');
  assert.equal(initialControls.participants[0].isCurrentStudent, false);
  assert.equal(initialControls.merchants.length, 3);
  assert.equal(initialControls.merchants[0].id, 'palm-tea');
  assert.equal(initialControls.merchants[0].offers[0].active, true);
  assert.deepEqual(initialControls.events, []);

  // (a) price-increases (default target +RM2.00)
  const priceBefore = itemOf(state, 'palm-tea', 'milk-tea').price;
  const priceRes = applyVisitorScenarioEvent(state, {
    type: 'price-increases',
    target: {},
    expectedSeq: 0,
  });
  assert.equal(priceRes.ok, true);
  assert.equal(priceRes.duplicate, false);
  assert.equal(priceRes.event.seq, 1);
  assert.equal(priceRes.event.effects[0].kind, 'price');
  assert.equal(itemOf(state, 'palm-tea', 'milk-tea').price, priceBefore + 200);

  // (b) product-sold-out (explicit target)
  const soldOutRes = applyVisitorScenarioEvent(state, {
    type: 'product-sold-out',
    target: {merchantId: 'palm-tea', itemId: 'lemon-tea'},
    expectedSeq: 1,
  });
  assert.equal(soldOutRes.ok, true);
  assert.equal(soldOutRes.event.seq, 2);
  assert.equal(soldOutRes.event.effects[0].kind, 'sold-out');
  assert.equal(itemOf(state, 'palm-tea', 'lemon-tea').stock, 0);

  // (c) promotion-expires (default target -> palm-tea tea-waiver)
  const promoRes = applyVisitorScenarioEvent(state, {
    type: 'promotion-expires',
    target: {},
    expectedSeq: 2,
  });
  assert.equal(promoRes.ok, true);
  assert.equal(promoRes.event.seq, 3);
  assert.equal(promoRes.event.effects[0].kind, 'offer-expired');
  const palmOffer = shopOf(state, 'palm-tea').offers[0];
  assert.ok(palmOffer.end < state.members.demo.now);
  assert.equal(listScenarioControlsState(state).merchants[0].offers[0].active, false);

  // (d) new-partner-joins (explicit target)
  const joinRes = applyVisitorScenarioEvent(state, {
    type: 'new-partner-joins',
    target: {merchantId: 'palm-tea', itemId: 'iced-cocoa', qty: 2, time: '18:00'},
    expectedSeq: 3,
  });
  assert.equal(joinRes.ok, true);
  assert.equal(joinRes.event.seq, 4);
  assert.equal(joinRes.event.effects[0].kind, 'new-partner');
  const newPartnerId = joinRes.event.effects[0].requestId;
  assert.ok(state.members.demo.requests.some(r => r.id === newPartnerId));
  assert.equal(listScenarioControlsState(state).participants.length, 2);

  // (e) partner-leaves (default target removes first non-current-student request -> Emma)
  const emmaId = state.members.demo.requests.find(r => r.owner === 'emma').id;
  const leaveRes = applyVisitorScenarioEvent(state, {
    type: 'partner-leaves',
    target: {},
    expectedSeq: 4,
  });
  assert.equal(leaveRes.ok, true);
  assert.equal(leaveRes.event.seq, 5);
  assert.equal(leaveRes.event.effects[0].kind, 'partner-left');
  assert.equal(leaveRes.event.effects[0].requestId, emmaId);
  assert.equal(state.members.demo.requests.some(r => r.id === emmaId), false);

  const midState = listScenarioControlsState(state);
  assert.equal(midState.seq, 5);
  assert.equal(midState.events.length, 5);
  assert.equal(midState.events[0].seq, 5); // newest first
  assert.equal(midState.events[4].seq, 1);

  // (f) reset-scenario restores demo board and space while keeping live untouched
  const spaceIdBeforeReset = state.demoSpace.id;
  const resetRes = applyVisitorScenarioEvent(state, {
    type: 'reset-scenario',
    expectedSeq: 5,
  }, {actorId: 'alex', now: '2026-12-01T12:15:00.000Z'});
  assert.equal(resetRes.ok, true);
  assert.equal(resetRes.reset, true);
  assert.equal(resetRes.duplicate, false);
  assert.equal(resetRes.event.seq, 0);
  assert.equal(resetRes.event.type, 'reset-scenario');
  assert.equal(resetRes.event.target, null);
  assert.equal(resetRes.event.at, '2026-12-01T12:15:00.000Z');
  assert.equal(resetRes.event.actorId, 'alex');
  assert.deepEqual(resetRes.event.effects, [{kind: 'reset'}]);

  assert.equal(state.demoSpace.id, spaceIdBeforeReset);
  assert.equal(state.demoSpace.seq, 0);
  assert.deepEqual(state.demoSpace.events, []);
  assert.deepEqual(state.demoSpace.seenEventKeys, []);
  assert.equal(itemOf(state, 'palm-tea', 'milk-tea').price, 650);
  assert.equal(itemOf(state, 'palm-tea', 'lemon-tea').stock, 8);
  assert.equal(listScenarioControlsState(state).merchants[0].offers[0].active, true);
  assert.equal(state.members.demo.requests.length, 1);
  assert.equal(state.members.demo.requests[0].owner, 'emma');
  assert.equal(JSON.stringify(state.members.live), liveBefore);
});

test('4. Duplicate events via eventKey and repeated identical targets are rejected without mutation', () => {
  const state = createDemo(0);
  const emmaId = state.members.demo.requests[0].id;

  // (a) eventKey dedup (even if retried with old expectedSeq or default price increment)
  const firstKeyed = applyVisitorScenarioEvent(state, {
    type: 'price-increases',
    target: {merchantId: 'palm-tea', itemId: 'milk-tea'},
    expectedSeq: 0,
    eventKey: 'evt-price-1',
  });
  assert.equal(firstKeyed.ok, true);
  assert.equal(itemOf(state, 'palm-tea', 'milk-tea').price, 850);
  const boardAfter1 = JSON.stringify(state.members.demo);

  const dupKeyed = applyVisitorScenarioEvent(state, {
    type: 'price-increases',
    target: {merchantId: 'palm-tea', itemId: 'milk-tea'},
    expectedSeq: 0,
    eventKey: 'evt-price-1',
  });
  assert.equal(dupKeyed.ok, false);
  assert.equal(dupKeyed.duplicate, true);
  assert.equal(dupKeyed.error, 'duplicate_event');
  assert.equal(state.demoSpace.seq, 1);
  assert.equal(JSON.stringify(state.members.demo), boardAfter1);

  // (b) same price-increases without eventKey
  const dupPrice = applyVisitorScenarioEvent(state, {
    type: 'price-increases',
    target: {merchantId: 'palm-tea', itemId: 'milk-tea', price: 850},
  });
  assert.equal(dupPrice.ok, false);
  assert.equal(dupPrice.duplicate, true);
  assert.equal(dupPrice.error, 'duplicate_event');
  assert.equal(state.demoSpace.seq, 1);

  // (c) double product-sold-out
  const sold1 = applyVisitorScenarioEvent(state, {
    type: 'product-sold-out',
    target: {merchantId: 'palm-tea', itemId: 'milk-tea'},
  });
  assert.equal(sold1.ok, true);
  assert.equal(state.demoSpace.seq, 2);
  const boardAfter2 = JSON.stringify(state.members.demo);

  const sold2 = applyVisitorScenarioEvent(state, {
    type: 'product-sold-out',
    target: {merchantId: 'palm-tea', itemId: 'milk-tea'},
  });
  assert.equal(sold2.ok, false);
  assert.equal(sold2.duplicate, true);
  assert.equal(sold2.error, 'duplicate_event');
  assert.equal(state.demoSpace.seq, 2);
  assert.equal(JSON.stringify(state.members.demo), boardAfter2);

  // (d) double promotion-expires
  const promo1 = applyVisitorScenarioEvent(state, {
    type: 'promotion-expires',
    target: {merchantId: 'palm-tea', offerId: 'tea-waiver'},
  });
  assert.equal(promo1.ok, true);
  assert.equal(state.demoSpace.seq, 3);
  const boardAfter3 = JSON.stringify(state.members.demo);

  const promo2 = applyVisitorScenarioEvent(state, {
    type: 'promotion-expires',
    target: {merchantId: 'palm-tea', offerId: 'tea-waiver'},
  });
  assert.equal(promo2.ok, false);
  assert.equal(promo2.duplicate, true);
  assert.equal(promo2.error, 'duplicate_event');
  assert.equal(state.demoSpace.seq, 3);
  assert.equal(JSON.stringify(state.members.demo), boardAfter3);

  // (e) double new-partner-joins
  const join1 = applyVisitorScenarioEvent(state, {
    type: 'new-partner-joins',
    target: {merchantId: 'palm-tea', itemId: 'lemon-tea', qty: 1, time: '19:00'},
  });
  assert.equal(join1.ok, true);
  assert.equal(state.demoSpace.seq, 4);
  const boardAfter4 = JSON.stringify(state.members.demo);

  const join2 = applyVisitorScenarioEvent(state, {
    type: 'new-partner-joins',
    target: {merchantId: 'palm-tea', itemId: 'lemon-tea', qty: 1, time: '19:00'},
  });
  assert.equal(join2.ok, false);
  assert.equal(join2.duplicate, true);
  assert.equal(join2.error, 'duplicate_event');
  assert.equal(state.demoSpace.seq, 4);
  assert.equal(JSON.stringify(state.members.demo), boardAfter4);

  // (f) double partner-leaves (including after another intervening event)
  const leave1 = applyVisitorScenarioEvent(state, {
    type: 'partner-leaves',
    target: {requestId: emmaId},
  });
  assert.equal(leave1.ok, true);
  assert.equal(state.demoSpace.seq, 5);

  const leave2 = applyVisitorScenarioEvent(state, {
    type: 'partner-leaves',
    target: {requestId: emmaId},
  });
  assert.equal(leave2.ok, false);
  assert.equal(leave2.duplicate, true);
  assert.equal(leave2.error, 'duplicate_event');
  assert.equal(state.demoSpace.seq, 5);

  // Even after another event happens, repeating partner-leaves for emmaId is still duplicate_event
  const other = applyVisitorScenarioEvent(state, {
    type: 'price-increases',
    target: {merchantId: 'grove-kitchen', itemId: 'chicken-rice', price: 1300},
  });
  assert.equal(other.ok, true);
  assert.equal(state.demoSpace.seq, 6);

  const leave3 = applyVisitorScenarioEvent(state, {
    type: 'partner-leaves',
    target: {requestId: emmaId},
  });
  assert.equal(leave3.ok, false);
  assert.equal(leave3.duplicate, true);
  assert.equal(leave3.error, 'duplicate_event');
  assert.equal(state.demoSpace.seq, 6);
});

test('5. Stale expectedSeq is rejected without mutation', () => {
  const state = createDemo(0);
  const first = applyVisitorScenarioEvent(state, {
    type: 'price-increases',
    target: {merchantId: 'palm-tea', itemId: 'milk-tea', price: 800},
    expectedSeq: 0,
  });
  assert.equal(first.ok, true);
  assert.equal(state.demoSpace.seq, 1);
  const boardSnapshot = JSON.stringify(state.members.demo);

  const stale = applyVisitorScenarioEvent(state, {
    type: 'product-sold-out',
    target: {merchantId: 'palm-tea', itemId: 'milk-tea'},
    expectedSeq: 0,
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.error, 'stale_event');
  assert.equal(state.demoSpace.seq, 1);
  assert.equal(itemOf(state, 'palm-tea', 'milk-tea').stock, 12);
  assert.equal(JSON.stringify(state.members.demo), boardSnapshot);
});

test('6. Unknown and admin-only event types are rejected in public competition controls', () => {
  const state = createDemo(0);
  const boardSnapshot = JSON.stringify(state.members.demo);

  for (const badInput of [
    null,
    undefined,
    'price-increases',
    [],
    {type: 'store-becomes-unavailable', target: {merchantId: 'palm-tea'}},
    {type: 'delivery-fee-changes', target: {merchantId: 'palm-tea', fee: 600}},
    {type: 'stock-reduced', target: {merchantId: 'palm-tea', itemId: 'milk-tea', stock: 1}},
    {type: 'pickup-window-changes', target: {merchantId: 'palm-tea', slots: ['18:30']}},
    {type: 'meteor-strike', target: {}},
  ]) {
    const res = applyVisitorScenarioEvent(state, badInput);
    assert.equal(res.ok, false);
    assert.equal(res.error, 'unknown_event');
  }

  assert.equal(state.demoSpace, undefined);
  assert.equal(JSON.stringify(state.members.demo), boardSnapshot);
});

test('7. Orphaned applicant is withdrawn on partner-leaves (never silently republished) and complete groups are locked', () => {
  const state = createDemo(0);
  const hostReq = state.members.demo.requests.find(r => r.owner === 'emma');
  assert.ok(hostReq);

  // Alex searches and joins Emma's waiting order (awaits Emma's approval)
  actDemo(state, {op: 'chat', text: 'Milk Tea 18:30'});
  const joinQuote = viewDemo(state).quotes.find(q => q.type === 'join');
  assert.ok(joinQuote);
  actDemo(state, {op: 'join', ref: joinQuote.ref});

  const applicantReq = state.members.demo.requests.find(r => r.owner === 'alex');
  assert.ok(applicantReq);
  assert.equal(applicantReq.targetPeer, hostReq.id);
  assert.equal(listScenarioControlsState(state).participants.length, 2);

  // Emma leaves -> Alex's application must also be withdrawn, never silently republished
  const res = applyVisitorScenarioEvent(state, {
    type: 'partner-leaves',
    target: {requestId: hostReq.id},
  });
  assert.equal(res.ok, true);
  assert.equal(state.members.demo.requests.length, 0);
  assert.equal(state.members.demo.groups.length, 0);
  assert.deepEqual(res.event.effects[0].orphanedApplicants, [{
    requestId: applicantReq.id,
    owner: 'alex',
    merchantId: 'palm-tea',
    itemId: 'milk-tea',
    time: '18:30',
  }]);

  // No active partner left -> default partner-leaves returns invalid_target
  const emptyLeave = applyVisitorScenarioEvent(state, {type: 'partner-leaves', target: {}});
  assert.equal(emptyLeave.ok, false);
  assert.equal(emptyLeave.error, 'invalid_target');

  // Verify completed groups are excluded from participants and locked against partner-leaves
  const state2 = createDemo(0);
  const host2 = state2.members.demo.requests.find(r => r.owner === 'emma');
  actDemo(state2, {op: 'chat', text: 'Milk Tea 18:30'});
  const joinQuote2 = viewDemo(state2).quotes.find(q => q.type === 'join');
  actDemo(state2, {op: 'join', ref: joinQuote2.ref});
  actDemo(state2, {op: 'switch', student: 'emma'});
  actDemo(state2, {op: 'confirm'});

  assert.equal(state2.members.demo.groups[0].status, 'complete');
  assert.equal(listScenarioControlsState(state2).participants.length, 0);

  const locked = applyVisitorScenarioEvent(state2, {
    type: 'partner-leaves',
    target: {requestId: host2.id},
  });
  assert.equal(locked.ok, false);
  assert.equal(locked.duplicate, false);
  assert.equal(locked.error, 'locked_order');
});

test('8. Two independent visitor states never interfere with each other or state.members.live', () => {
  const visitorA = createDemo(0);
  const visitorB = createDemo(0);
  const liveA = seedLiveSentinel(visitorA);
  const liveB = seedLiveSentinel(visitorB);
  const demoBBefore = JSON.stringify(visitorB.members.demo);

  const resA1 = applyVisitorScenarioEvent(visitorA, {
    type: 'price-increases',
    target: {merchantId: 'palm-tea', itemId: 'milk-tea', price: 990},
    eventKey: 'shared-key-1',
  });
  const resA2 = applyVisitorScenarioEvent(visitorA, {
    type: 'product-sold-out',
    target: {merchantId: 'palm-tea', itemId: 'lemon-tea'},
  });
  const resA3 = applyVisitorScenarioEvent(visitorA, {
    type: 'new-partner-joins',
    target: {merchantId: 'grove-kitchen', itemId: 'chicken-rice', qty: 1, time: '13:00'},
  });
  assert.equal(resA1.ok, true);
  assert.equal(resA2.ok, true);
  assert.equal(resA3.ok, true);

  // Visitor B is completely untouched
  assert.equal(JSON.stringify(visitorB.members.demo), demoBBefore);
  assert.equal(listScenarioControlsState(visitorB).seq, 0);
  assert.deepEqual(listScenarioControlsState(visitorB).events, []);
  assert.notEqual(visitorA.demoSpace.id, visitorB.demoSpace.id);

  // Visitor B can even use the same eventKey independently
  const resB1 = applyVisitorScenarioEvent(visitorB, {
    type: 'price-increases',
    target: {merchantId: 'palm-tea', itemId: 'milk-tea', price: 750},
    eventKey: 'shared-key-1',
  });
  assert.equal(resB1.ok, true);
  assert.equal(itemOf(visitorA, 'palm-tea', 'milk-tea').price, 990);
  assert.equal(itemOf(visitorB, 'palm-tea', 'milk-tea').price, 750);

  // Live boards in both visitors remain untouched
  assert.equal(JSON.stringify(visitorA.members.live), liveA);
  assert.equal(JSON.stringify(visitorB.members.live), liveB);
});

test('9. JSON round-trip persistence preserves demoSpace seq, events, and eventKey deduplication', () => {
  const state = createDemo(1);
  const res1 = applyVisitorScenarioEvent(state, {
    type: 'price-increases',
    target: {merchantId: 'grove-kitchen', itemId: 'chicken-rice', price: 1350},
    expectedSeq: 0,
    eventKey: 'persist-key-1',
  });
  assert.equal(res1.ok, true);
  assert.equal('board' in state.demoSpace, false);

  const restored = JSON.parse(JSON.stringify(state));
  const view = listScenarioControlsState(restored);
  assert.equal(view.seq, 1);
  assert.equal(view.events.length, 1);
  assert.equal(view.events[0].type, 'price-increases');
  assert.equal(itemOf(restored, 'grove-kitchen', 'chicken-rice').price, 1350);

  // Seen eventKey survives JSON round-trip
  const dup = applyVisitorScenarioEvent(restored, {
    type: 'price-increases',
    target: {merchantId: 'grove-kitchen', itemId: 'tofu-bowl', price: 1200},
    expectedSeq: 1,
    eventKey: 'persist-key-1',
  });
  assert.equal(dup.ok, false);
  assert.equal(dup.duplicate, true);
  assert.equal(dup.error, 'duplicate_event');

  // Stale expectedSeq is still caught after round-trip
  const stale = applyVisitorScenarioEvent(restored, {
    type: 'promotion-expires',
    target: {merchantId: 'grove-kitchen', offerId: 'lunch-deal'},
    expectedSeq: 0,
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.error, 'stale_event');

  // Valid next event with expectedSeq: 1 succeeds after round-trip
  const next = applyVisitorScenarioEvent(restored, {
    type: 'promotion-expires',
    target: {merchantId: 'grove-kitchen', offerId: 'lunch-deal'},
    expectedSeq: 1,
    eventKey: 'persist-key-2',
  });
  assert.equal(next.ok, true);
  assert.equal(next.event.seq, 2);
  assert.equal(listScenarioControlsState(restored).seq, 2);
});

test('10. Default target resolution follows current student prefs when fields are omitted', () => {
  const state = createDemo(0);
  // Alex chats about Grove Kitchen Tofu Bowl 13:00
  actDemo(state, {op: 'chat', text: 'Grove Kitchen Tofu Bowl 13:00'});

  const priceRes = applyVisitorScenarioEvent(state, {type: 'price-increases'});
  assert.equal(priceRes.ok, true);
  assert.equal(priceRes.event.target.merchantId, 'grove-kitchen');
  assert.equal(priceRes.event.target.itemId, 'tofu-bowl');
  assert.equal(priceRes.event.target.price, 1150);

  const joinRes = applyVisitorScenarioEvent(state, {type: 'new-partner-joins'});
  assert.equal(joinRes.ok, true);
  assert.equal(joinRes.event.target.merchantId, 'grove-kitchen');
  assert.equal(joinRes.event.target.itemId, 'tofu-bowl');
  assert.equal(joinRes.event.target.qty, 1);
  assert.equal(joinRes.event.target.time, '13:00');

  const promoRes = applyVisitorScenarioEvent(state, {type: 'promotion-expires'});
  assert.equal(promoRes.ok, true);
  assert.equal(promoRes.event.target.merchantId, 'grove-kitchen');
  assert.equal(promoRes.event.target.offerId, 'lunch-deal');

  const soldRes = applyVisitorScenarioEvent(state, {type: 'product-sold-out'});
  assert.equal(soldRes.ok, true);
  assert.equal(soldRes.event.target.merchantId, 'grove-kitchen');
  assert.equal(soldRes.event.target.itemId, 'tofu-bowl');
  assert.equal(itemOf(state, 'grove-kitchen', 'tofu-bowl').stock, 0);
});
