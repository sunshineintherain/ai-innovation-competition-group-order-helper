import test from 'node:test';
import assert from 'node:assert/strict';
import {createDemo, actDemo, viewDemo} from '../competition-core.mjs';
import {listOptions} from '../optimizer.mjs';

const reload = state => JSON.parse(JSON.stringify(state));

test('1. Partner leaves triggers automatic replanning with real engine pricing and zero auto-orders', () => {
  let state = createDemo(0);
  const initial = actDemo(state, {op: 'chat', text: 'One Milk Tea at 18:30 under RM12', lang: 'en'});
  const joinQuote = initial.quotes.find(q => q.type === 'join' && q.product === 'Milk Tea');
  assert.ok(joinQuote, 'expected initial join quote with Emma');
  assert.equal(joinQuote.pay, 650);

  const emmaReq = state.members.demo.requests.find(r => r.owner === 'emma');
  assert.ok(emmaReq);

  const after = actDemo(state, {
    op: 'scenario-event',
    type: 'partner-leaves',
    target: {requestId: emmaReq.id},
    expectedSeq: initial.scenarioControls.seq,
    lang: 'en',
  });

  // No automatic order placed
  assert.equal(after.orders.length, 0);
  assert.equal(state.members.demo.requests.filter(r => r.owner === 'alex').length, 0);
  assert.equal(state.members.demo.groups.length, 0);

  // Replan card has all required sections
  assert.ok(after.replan, 'expected replan card');
  assert.ok(after.replan.whatHappened.length > 0);
  assert.equal(after.replan.previousPlan.total, 650);
  assert.equal(after.replan.previousPlan.type, 'join');
  assert.ok(after.replan.newPlan, 'expected engine-backed fallback plan');
  assert.equal(after.replan.newPlan.type, 'publish');

  // Verify new plan price matches real optimizer output (never hardcoded)
  const truth = listOptions(state, state.accounts[0], {merchant: 'Palm Tea', product: 'Milk Tea', time: '18:30', quantity: 1});
  const expected = truth.find(o => o.ref === after.replan.newPlan.ref);
  assert.ok(expected);
  assert.equal(after.replan.newPlan.total, expected.pay);
  assert.equal(after.replan.newPlan.total, 950);

  assert.ok(after.replan.whatChanged.some(c => c.field === 'total' && c.before === 650 && c.after === 950));
  assert.ok(after.replan.whatStayedTheSame.some(s => s.field === 'budget'));
  assert.ok(after.replan.nextActions.some(a => a.kind === 'confirm_new_plan' && a.ref === after.replan.newPlan.ref));

  // Original join quote cannot be submitted (409)
  assert.throws(() => actDemo(state, {op: 'join', ref: joinQuote.ref}), {status: 409});

  // Survives JSON reload
  state = reload(state);
  assert.equal(viewDemo(state).replan.newPlan.total, 950);
  assert.throws(() => actDemo(state, {op: 'join', ref: joinQuote.ref}), {status: 409});
});

test('2. Product sold out mutates real stock, blocks old quote, and replans to available item', () => {
  const state = createDemo(0);
  const initial = actDemo(state, {op: 'chat', text: 'One Milk Tea at 18:30 under RM12', lang: 'en'});
  const oldQuote = initial.quotes.find(q => q.product === 'Milk Tea');
  assert.ok(oldQuote);

  const after = actDemo(state, {
    op: 'scenario-event',
    type: 'product-sold-out',
    target: {merchantId: 'palm-tea', itemId: 'milk-tea'},
    expectedSeq: initial.scenarioControls.seq,
    lang: 'en',
  });

  // Real synthetic stock mutated to 0
  const milkTea = state.members.demo.directories.demo
    .find(m => m.id === 'palm-tea')
    .items.find(i => i.id === 'milk-tea');
  assert.equal(milkTea.stock, 0);

  // Old quote blocked
  assert.throws(() => actDemo(state, {op: 'join', ref: oldQuote.ref}), {status: 409});
  assert.ok(!after.quotes.some(q => q.product === 'Milk Tea'));

  // Replan produced an available alternative computed by engine
  assert.ok(after.replan);
  assert.ok(after.replan.newPlan);
  assert.notEqual(after.replan.newPlan.product, 'Milk Tea');
  assert.equal(after.replan.newPlan.store, 'Palm Tea');
  assert.ok(after.replan.whatChanged.some(c => c.field === 'product'));
  assert.equal(after.orders.length, 0);
});

test('3. Price increases mutates real price, invalidates old quote, and recalculates via engine', () => {
  const state = createDemo(0);
  const initial = actDemo(state, {op: 'chat', text: 'One Milk Tea at 18:30 under RM12', lang: 'en'});
  const oldQuote = initial.quotes.find(q => q.type === 'join');
  assert.equal(oldQuote.pay, 650);

  const after = actDemo(state, {
    op: 'scenario-event',
    type: 'price-increases',
    target: {merchantId: 'palm-tea', itemId: 'milk-tea', price: 850},
    expectedSeq: initial.scenarioControls.seq,
    lang: 'en',
  });

  const milkTea = state.members.demo.directories.demo
    .find(m => m.id === 'palm-tea')
    .items.find(i => i.id === 'milk-tea');
  assert.equal(milkTea.price, 850);
  assert.ok(after.replan);
  assert.equal(after.replan.previousPlan.total, 650);
  assert.equal(after.replan.newPlan.total, 850);
  assert.throws(() => actDemo(state, {op: 'join', ref: oldQuote.ref}), {status: 409});
  assert.equal(after.orders.length, 0);
});

test('4. Promotion expires removes real deal and recalculates group share from RM6.50 to RM8.00', () => {
  const state = createDemo(0);
  const initial = actDemo(state, {op: 'chat', text: 'One Milk Tea at 18:30 under RM12', lang: 'en'});
  const oldQuote = initial.quotes.find(q => q.type === 'join');
  assert.equal(oldQuote.pay, 650);

  const after = actDemo(state, {
    op: 'scenario-event',
    type: 'promotion-expires',
    target: {merchantId: 'palm-tea', offerId: 'tea-waiver'},
    expectedSeq: initial.scenarioControls.seq,
    lang: 'en',
  });

  assert.ok(after.replan);
  assert.equal(after.replan.previousPlan.total, 650);
  assert.equal(after.replan.newPlan.total, 800);
  assert.ok(after.replan.whatChanged.some(c => c.field === 'total' && c.before === 650 && c.after === 800));
  assert.throws(() => actDemo(state, {op: 'join', ref: oldQuote.ref}), {status: 409});
  assert.equal(after.orders.length, 0);
});

test('5. New partner arrives replans waiting user into a joinable group without auto-joining', () => {
  const state = createDemo(0);
  actDemo(state, {op: 'chat', text: 'One Milk Tea at 18:30 under RM12', lang: 'en'});
  const emmaReq = state.members.demo.requests.find(r => r.owner === 'emma');
  const afterLeave = actDemo(state, {
    op: 'scenario-event',
    type: 'partner-leaves',
    target: {requestId: emmaReq.id},
    lang: 'en',
  });
  assert.equal(afterLeave.replan.newPlan.type, 'publish');
  assert.equal(afterLeave.replan.newPlan.total, 950);

  const afterJoiner = actDemo(state, {
    op: 'scenario-event',
    type: 'new-partner-joins',
    target: {merchantId: 'palm-tea', itemId: 'milk-tea', qty: 1, time: '18:30'},
    expectedSeq: afterLeave.scenarioControls.seq,
    lang: 'en',
  });

  assert.ok(afterJoiner.replan);
  assert.equal(afterJoiner.replan.previousPlan.type, 'publish');
  assert.equal(afterJoiner.replan.previousPlan.total, 950);
  assert.equal(afterJoiner.replan.newPlan.type, 'join');
  assert.equal(afterJoiner.replan.newPlan.total, 650);
  assert.equal(afterJoiner.orders.length, 0, 'must never auto-join');
  assert.ok(afterJoiner.quotes.some(q => q.ref === afterJoiner.replan.newPlan.ref && q.type === 'join'));
});

test('6. Rejected strategies (No add-ons & No store changes) are preserved across replanning', () => {
  const state = createDemo(0);
  actDemo(state, {op: 'chat', text: 'One Milk Tea at 18:30 under RM12', lang: 'en'});
  actDemo(state, {op: 'chat', text: 'No add-ons and no store changes', lang: 'en'});

  const after = actDemo(state, {
    op: 'scenario-event',
    type: 'product-sold-out',
    target: {merchantId: 'palm-tea', itemId: 'milk-tea'},
    lang: 'en',
  });

  assert.ok(after.replan);
  assert.ok(after.replan.whatStayedTheSame.some(s => s.field === 'noAddons'));
  assert.ok(after.replan.whatStayedTheSame.some(s => s.field === 'noStoreChanges'));
  for (const q of after.quotes) {
    assert.equal(q.store, 'Palm Tea');
    assert.ok(!(q.addons?.length));
  }
});

test('7. Specific explanation when no solution exists under preserved hard constraints', () => {
  const state = createDemo(0);
  actDemo(state, {op: 'chat', text: 'One Milk Tea at 18:30 under RM7', lang: 'en'});
  actDemo(state, {op: 'chat', text: 'No add-ons and no store changes', lang: 'en'});
  const emmaReq = state.members.demo.requests.find(r => r.owner === 'emma');

  // Emma leaves: solo Palm Tea Milk Tea is RM9.50 > RM7.00 budget!
  const after = actDemo(state, {
    op: 'scenario-event',
    type: 'partner-leaves',
    target: {requestId: emmaReq.id},
    lang: 'en',
  });

  assert.ok(after.replan);
  assert.equal(after.replan.newPlan, null);
  assert.deepEqual(after.quotes, []);
  assert.ok(after.replan.noSolutionReason);
  assert.match(after.replan.noSolutionReason, /RM 7\.00/);
  assert.match(after.replan.noSolutionReason, /no add-ons/i);
  assert.match(after.replan.noSolutionReason, /no store changes/i);
  assert.equal(after.replan.nextActions[0].kind, 'no_plan');
  assert.equal(after.orders.length, 0);
});

test('8. Duplicate events do not reprocess, do not increment seq, and do not add duplicate change cards', () => {
  const state = createDemo(0);
  actDemo(state, {op: 'chat', text: 'One Milk Tea at 18:30 under RM12', lang: 'en'});

  const first = actDemo(state, {
    op: 'scenario-event',
    type: 'product-sold-out',
    target: {merchantId: 'palm-tea', itemId: 'milk-tea'},
    eventKey: 'evt-soldout-1',
    lang: 'en',
  });
  const seqAfterFirst = first.scenarioControls.seq;
  const changesAfterFirst = first.history.filter(h => h.role === 'change').length;
  assert.equal(changesAfterFirst, 1);

  // Repeat with same eventKey
  const dupKey = actDemo(state, {
    op: 'scenario-event',
    type: 'product-sold-out',
    target: {merchantId: 'palm-tea', itemId: 'milk-tea'},
    eventKey: 'evt-soldout-1',
    lang: 'en',
  });
  assert.equal(dupKey.scenarioControls.seq, seqAfterFirst);
  assert.equal(dupKey.history.filter(h => h.role === 'change').length, 1);
  assert.equal(dupKey.eventNotice?.kind, 'duplicate');

  // Repeat with different eventKey on already sold-out item
  const dupTarget = actDemo(state, {
    op: 'scenario-event',
    type: 'product-sold-out',
    target: {merchantId: 'palm-tea', itemId: 'milk-tea'},
    eventKey: 'evt-soldout-2',
    lang: 'en',
  });
  assert.equal(dupTarget.scenarioControls.seq, seqAfterFirst);
  assert.equal(dupTarget.history.filter(h => h.role === 'change').length, 1);
  assert.equal(dupTarget.eventNotice?.kind, 'duplicate');
});

test('9. Reset scenario restores initial catalog, waiting partner, and clears replan state', () => {
  const state = createDemo(0);
  actDemo(state, {op: 'chat', text: 'One Milk Tea at 18:30 under RM12', lang: 'en'});
  actDemo(state, {
    op: 'scenario-event',
    type: 'product-sold-out',
    target: {merchantId: 'palm-tea', itemId: 'milk-tea'},
    lang: 'en',
  });
  const reset = actDemo(state, {op: 'scenario-event', type: 'reset-scenario', lang: 'en'});
  assert.equal(reset.scenarioControls.seq, 0);
  assert.equal(reset.replan, null);
  assert.deepEqual(reset.invalidatedQuotes, []);
  const milkTea = reset.shops.find(s => s.id === 'palm-tea').items.find(i => i.id === 'milk-tea');
  assert.equal(milkTea.stock, 12);
  assert.equal(reset.waiting.length, 1);
});

test('10. Two independent visitor states remain completely isolated and live board stays empty', () => {
  const visitorA = createDemo(0);
  const visitorB = createDemo(0);
  actDemo(visitorA, {op: 'chat', text: 'One Milk Tea at 18:30 under RM12', lang: 'en'});
  actDemo(visitorB, {op: 'chat', text: 'One Milk Tea at 18:30 under RM12', lang: 'en'});
  const bBefore = JSON.stringify(visitorB);

  actDemo(visitorA, {
    op: 'scenario-event',
    type: 'product-sold-out',
    target: {merchantId: 'palm-tea', itemId: 'milk-tea'},
    lang: 'en',
  });

  assert.equal(JSON.stringify(visitorB), bBefore);
  assert.deepEqual(visitorA.members.live.directories.live, []);
  assert.deepEqual(visitorA.members.live.requests, []);
});
