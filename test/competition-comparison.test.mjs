import test from 'node:test';
import assert from 'node:assert/strict';
import {createDemo, actDemo, viewDemo} from '../competition-core.mjs';
import {competitionAPI} from '../competition-api.mjs';
import {evaluate, inspect, quoteOptions} from '../engine.mjs';
import {memberAction} from '../member-board.mjs';

const chat = (state, text, lang = 'en') => actDemo(state, {op: 'chat', text, lang});
const reload = state => JSON.parse(JSON.stringify(state));

function memoryStore() {
  const rows = new Map();
  return {
    async get(id, now) {
      const row = rows.get(id);
      return row && row.expires > now ? {...row} : null;
    },
    async save(id, payload, expectedRevision, expires) {
      const cur = rows.get(id);
      if (expectedRevision !== undefined && cur?.revision !== expectedRevision) return false;
      rows.set(id, {id, payload, revision: (cur?.revision ?? 0) + 1, expires});
      return true;
    },
  };
}

test('shortlist caps at 1 primary recommended + at most 2 distinct alternatives (never 5 duplicate cards)', () => {
  const state = createDemo(0);
  const view = chat(state, 'One Milk Tea at 18:30 under RM12');
  assert.ok(view.quotes.length >= 1 && view.quotes.length <= 3, `expected 1..3 quotes, got ${view.quotes.length}`);
  assert.equal(view.quotes[0].role, 'recommended');
  assert.equal(view.quotes[0].rankIndex, 0);
  for (let i = 1; i < view.quotes.length; i++) {
    assert.equal(view.quotes[i].role, 'alternative');
    assert.equal(view.quotes[i].rankIndex, i);
  }
  assert.equal(view.comparison.ranking, 'preserve');
  assert.equal(view.comparison.shortlistedCount, view.quotes.length);
  assert.ok(view.comparison.totalCandidates >= view.quotes.length);
  // No two publish cards with identical store/product/pay should duplicate in the shortlist
  const publishPays = view.quotes.filter(q => q.type === 'publish').map(q => `${q.store}|${q.product}|${q.pay}`);
  assert.equal(new Set(publishPays).size, publishPays.length);
});

test('3-way ranking split: preserve, fast, and price genuinely select three different #1 winners on real engine pricing', () => {
  // Snack Lab (scenario 2): fee 200, min 800, RM2 off from RM10.
  // Seed already has Emma waiting at 17:00 for Fries (500). Withdraw her and seed two distinct peers:
  // - Emma at 16:30 for Corn Cup (400): joining with Fries (500) -> subtotal 900 (<1000, no deal), total 1100, Alex pays 611.
  // - Daniel at 18:30 for Nuggets (700): joining with Fries (500) -> subtotal 1200 (>=1000, RM2 off), total 1200, Alex pays 500.
  // Alex asks for Fries at 17:30 (soft) under RM12:
  // - Best Match (preserve): 17:30 publish (score 0, exact preferred time)
  // - Fastest Match (fast): 16:30 join with Emma (earliest joinable partner)
  // - Lowest Price (price): 18:30 join with Daniel (cheapest RM5.00 with RM2-off deal)
  const state = createDemo(2);
  const board = state.members.demo;
  const emma = state.accounts.find(a => a.id === 'emma');
  const daniel = state.accounts.find(a => a.id === 'daniel');
  const seedReq = board.requests.find(r => r.owner === 'emma');
  memberAction(state.members, emma, {type: 'withdraw', id: seedReq.id}, {assistant: true, requireDelivery: true});
  memberAction(state.members, emma, {
    type: 'save',
    request: {merchant: 'snack-lab', item: 'corn-cup', qty: 1, earliest: '16:30', latest: '16:30', dorm: 'LY1', manualMatch: true},
  }, {assistant: true, requireDelivery: true});
  memberAction(state.members, daniel, {
    type: 'save',
    request: {merchant: 'snack-lab', item: 'nuggets', qty: 1, earliest: '18:30', latest: '18:30', dorm: 'LY1', manualMatch: true},
  }, {assistant: true, requireDelivery: true});

  const bestMatch = chat(state, 'One Fries at 17:30 under RM12');
  const historyBeforeRank = bestMatch.history.length;
  assert.equal(bestMatch.comparison.ranking, 'preserve');
  assert.equal(bestMatch.quotes.length, 3);
  assert.equal(bestMatch.quotes[0].type, 'publish');
  assert.equal(bestMatch.quotes[0].time, '17:30');
  assert.equal(bestMatch.quotes[0].role, 'recommended');

  const fastest = actDemo(state, {op: 'rank', ranking: 'fast'});
  assert.equal(fastest.comparison.ranking, 'fast');
  assert.equal(fastest.quotes[0].type, 'join');
  assert.equal(fastest.quotes[0].time, '16:30');
  assert.equal(fastest.quotes[0].partner, 'Emma');
  assert.equal(fastest.history.length, historyBeforeRank, 'rank must not push fake chat messages');
  assert.deepEqual(fastest.orders, [], 'rank must not write orders');

  const lowestPrice = actDemo(state, {op: 'rank', ranking: 'price'});
  assert.equal(lowestPrice.comparison.ranking, 'price');
  assert.equal(lowestPrice.quotes[0].type, 'join');
  assert.equal(lowestPrice.quotes[0].time, '18:30');
  assert.equal(lowestPrice.quotes[0].partner, 'Daniel');
  assert.equal(lowestPrice.quotes[0].pay, 500);
  assert.equal(lowestPrice.history.length, historyBeforeRank, 'rank must not push fake chat messages');
  assert.deepEqual(lowestPrice.orders, [], 'rank must not write orders');

  // Verify all 3 #1 winners are distinct refs
  const winners = new Set([bestMatch.quotes[0].ref, fastest.quotes[0].ref, lowestPrice.quotes[0].ref]);
  assert.equal(winners.size, 3, 'all 3 ranking modes must pick distinct #1 winners');

  // Ranking persists across JSON reload
  const restored = viewDemo(reload(state));
  assert.equal(restored.comparison.ranking, 'price');
  assert.equal(restored.requirements.ranking, 'price');
  assert.equal(restored.quotes[0].ref, lowestPrice.quotes[0].ref);
});

test('decisionFacts match real engine pricing for soloPrice, groupPrice, savings, waitingMinutes, and changesRequired', () => {
  const state = createDemo(0);
  const view = chat(state, 'One Milk Tea at 18:00 under RM12');
  const board = state.members.demo;
  const shop = board.directories.demo.find(s => s.id === 'palm-tea');
  const peer = board.requests.find(r => r.owner === 'emma');

  // Compute ground-truth solo and group pricing directly from engine.mjs
  const order = {
    id: 'check', owner: 'alex', alias: 'Alex', assistant: true, manualMatch: true,
    merchant: 'palm-tea', item: 'milk-tea', qty: 1, point: shop.point, dorm: 'LY1',
    date: board.now.slice(0, 10), earliest: '18:30', latest: '18:30', minSaving: 0,
  };
  const soloLine = inspect(order, shop, board.now);
  const expectedSolo = quoteOptions(shop, [soloLine], board.now).options[0].total;
  const expectedGroup = evaluate({
    merchants: [shop],
    requests: [{...order, targetPeer: peer.id}, peer],
    now: board.now,
  }).groups[0].rows.find(r => r.id === 'check').pay;

  const joinCard = view.quotes.find(q => q.type === 'join' && q.time === '18:30');
  const pubCard = view.quotes.find(q => q.type === 'publish' && q.time === '18:00');
  assert.ok(joinCard && pubCard);

  assert.equal(joinCard.decision.soloPrice, expectedSolo);
  assert.equal(joinCard.decision.groupPrice, expectedGroup);
  assert.equal(joinCard.decision.savings, expectedSolo - expectedGroup);
  assert.equal(joinCard.decision.waitingMinutes, 30);
  assert.equal(joinCard.decision.matchingStatus, 'joinable');
  assert.equal(joinCard.decision.requiresApproval, false);
  assert.ok(joinCard.decision.changesRequired.some(c => c.field === 'time' && c.from === '18:00' && c.to === '18:30' && c.allowed === true));
  assert.ok(typeof joinCard.decision.reason === 'string' && joinCard.decision.reason.length > 0);

  assert.equal(pubCard.decision.soloPrice, expectedSolo);
  assert.equal(pubCard.decision.groupPrice, null);
  assert.equal(pubCard.decision.savings, null);
  assert.equal(pubCard.decision.waitingMinutes, 0);
  assert.equal(pubCard.decision.matchingStatus, 'waiting');
  assert.ok(pubCard.decision.requirementsPreserved.includes('time'));
  assert.deepEqual(pubCard.decision.changesRequired, []);
});

test('edit_requirements edits all constraint fields, syncs store/product, supports undo/redo & reload with zero order writes', () => {
  let state = createDemo(0);
  const init = chat(state, 'One Milk Tea at 18:30 under RM12');
  const historyLen = init.history.length;

  // Edit budget & deadline in a batch
  let view = actDemo(state, {
    op: 'edit_requirements',
    edits: [
      {field: 'budget', value: 800, level: 'hard'},
      {field: 'deadline', value: '18:45', level: 'hard'},
      {field: 'earliest', value: '18:00', level: 'hard', exclusive: true},
    ],
  });
  assert.equal(view.history.length, historyLen, 'edit_requirements must not push fake chat messages');
  assert.deepEqual(view.orders, []);
  assert.equal(view.requirements.budget, 800);
  assert.equal(view.requirements.deadline, '18:45');
  assert.equal(view.requirements.earliest, '18:00');
  assert.equal(view.requirements.exclusiveEarliest, true);
  assert.ok(view.quotes.every(q => q.pay <= 800 && q.time > '18:00' && q.time <= '18:45'));
  assert.ok(view.requirements.undo.undoable.includes('budget'));

  // Add rejections via canonical tokens (no raw reason persisted)
  view = actDemo(state, {
    op: 'edit_requirements',
    edits: [
      {addRejection: 'cross_store'},
      {addRejection: 'addon'},
    ],
  });
  assert.equal(view.requirements.noStoreChanges, true);
  assert.equal(view.requirements.acceptAddons, false);
  assert.deepEqual(view.requirements.rejections.map(r => r.id).sort(), ['addon:all', 'cross_store:all']);
  assert.ok(state.sessions.alex.task.rejections.every(r => !('reason' in r)), 'reason must be stripped');

  // Remove cross_store rejection and enable add-ons
  view = actDemo(state, {
    op: 'edit_requirements',
    edits: [
      {removeRejection: 'cross_store:all'},
      {field: 'acceptAddons', value: true},
    ],
  });
  assert.equal(view.requirements.noStoreChanges, undefined);
  assert.equal(view.requirements.acceptAddons, true);
  assert.deepEqual(view.requirements.rejections, []);

  // Undo budget back to 1200, then redo back to 800
  view = actDemo(state, {op: 'edit_requirements', edit: {operation: 'undo', field: 'budget'}});
  assert.equal(view.requirements.budget, 1200);
  assert.ok(view.requirements.undo.redoable.includes('budget'));
  view = actDemo(state, {op: 'edit_requirements', edit: {operation: 'redo', field: 'budget'}});
  assert.equal(view.requirements.budget, 800);

  // Switch product across store -> syncs merchant cleanly
  view = actDemo(state, {
    op: 'edit_requirements',
    edits: [
      {field: 'product', value: 'Chicken Rice'},
      {field: 'budget', value: 2500},
      {field: 'earliest', remove: true},
      {field: 'deadline', remove: true},
      {field: 'time', value: '12:30', level: 'soft'},
      {field: 'quantity', value: 2},
    ],
  });
  assert.equal(view.requirements.product, 'Chicken Rice');
  assert.equal(view.requirements.merchant, 'Grove Kitchen');
  assert.equal(view.requirements.quantity, 2);
  assert.ok(view.quotes.length > 0 && view.quotes.every(q => q.store === 'Grove Kitchen' && q.product === 'Chicken Rice' && q.quantity === 2));

  // Switch merchant to Snack Lab -> removes incompatible Chicken Rice cleanly
  view = actDemo(state, {op: 'edit_requirements', edit: {field: 'merchant', value: 'Snack Lab'}});
  assert.equal(view.requirements.merchant, 'Snack Lab');
  assert.equal(view.requirements.product, undefined);

  // Persist across JSON reload
  state = reload(state);
  const restored = viewDemo(state);
  assert.equal(restored.requirements.merchant, 'Snack Lab');
  assert.equal(restored.requirements.quantity, 2);
  assert.deepEqual(restored.orders, []);
});

test('edit_requirements validates inputs (400), rejects stale revision (409), and blocks PII', () => {
  const state = createDemo(0);
  const init = chat(state, 'One Milk Tea at 18:30 under RM12');
  const before = JSON.stringify(state);

  assert.throws(() => actDemo(state, {op: 'rank', ranking: 'bogus'}), {status: 400});
  assert.throws(() => actDemo(state, {op: 'edit_requirements'}), {status: 400});
  assert.throws(() => actDemo(state, {op: 'edit_requirements', edits: []}), {status: 400});
  assert.throws(() => actDemo(state, {op: 'edit_requirements', edits: Array(13).fill({field: 'budget', value: 1000})}), {status: 400});
  assert.throws(() => actDemo(state, {op: 'edit_requirements', edit: {field: 'budget', value: -50}}), {status: 400});
  assert.throws(() => actDemo(state, {op: 'edit_requirements', edit: {field: 'product', value: 'alex@campus.edu'}}), {status: 400});
  assert.throws(() => actDemo(state, {op: 'edit_requirements', edit: {field: 'merchant', value: '+60123456789'}}), {status: 400});
  assert.throws(() => actDemo(state, {op: 'edit_requirements', edit: {addRejection: 'bogus'}}), {status: 400});
  assert.throws(() => actDemo(state, {op: 'edit_requirements', edit: {field: 'budget', value: 900}, expectedRevision: init.requirements.revision + 99}), {status: 409});

  assert.equal(JSON.stringify(state), before, 'failed edits must leave state byte-for-byte unchanged');
});

test('honest execution progress: rule_based mode, real counts, no fake stages on early exit, waiting_for_approval only when pending', () => {
  const state = createDemo(0);
  // Fresh state has null execution
  assert.equal(viewDemo(state).execution, null);

  // Early exit (missing product/merchant): ONLY understanding, no partner/price/compare stages
  const early = chat(state, 'Under RM10');
  assert.ok(early.execution);
  assert.equal(early.execution.active, false);
  assert.equal(early.execution.mode, 'rule_based');
  const earlyStages = early.execution.events.map(e => e.stage);
  assert.deepEqual([...new Set(earlyStages)], ['understanding']);

  // Normal search with valid quotes: real checkedStores and comparedOptions, NO waiting_for_approval
  const normal = chat(state, 'One Milk Tea at 18:30 under RM12');
  assert.equal(normal.execution.mode, 'rule_based');
  assert.equal(normal.execution.active, false);
  const storeDone = normal.execution.events.find(e => e.stage === 'checking_stores' && e.status === 'done');
  const cmpDone = normal.execution.events.find(e => e.stage === 'comparing_alternatives' && e.status === 'done');
  assert.equal(storeDone.facts.checkedStores, normal.shops.length);
  assert.equal(cmpDone.facts.comparedOptions, normal.comparison.totalCandidates);
  assert.ok(!normal.execution.events.some(e => e.stage === 'waiting_for_approval'));

  // What-if preview sets waiting_for_approval
  const preview = chat(state, 'What if I increase my budget to RM15?');
  assert.ok(preview.preview);
  assert.equal(preview.execution.mode, 'rule_based');
  assert.ok(preview.execution.events.some(e => e.stage === 'waiting_for_approval' && e.status === 'waiting'));

  // Keep original clears preview and emits only understanding
  const kept = actDemo(state, {op: 'keep_original', id: preview.preview.id});
  assert.equal(kept.preview, null);
  assert.equal(kept.execution.mode, 'rule_based');
  assert.ok(!kept.execution.events.some(e => e.stage === 'waiting_for_approval'));

  // Impossible budget with 0 valid options produces sanitized proposal (no ref) + waiting_for_approval
  const blocked = chat(state, 'Change the budget to RM1');
  assert.deepEqual(blocked.quotes, []);
  assert.ok(blocked.comparison.proposal, 'expected approval-required proposal when 0 valid options exist');
  assert.equal(blocked.comparison.proposal.requiresApproval, true);
  assert.equal('ref' in blocked.comparison.proposal, false, 'proposal must not expose actionable ref');
  assert.ok(blocked.execution.events.some(e => e.stage === 'waiting_for_approval' && e.status === 'waiting'));

  // Reset clears execution back to null
  const reset = actDemo(state, {op: 'reset'});
  assert.equal(reset.execution, null);
});

test('competitionAPI HTTP roundtrip supports rank and edit_requirements with validation', async () => {
  const store = memoryStore();
  const baseUrl = 'https://campus.test/api/competition';
  const getRes = await competitionAPI(new Request(baseUrl), store);
  assert.equal(getRes.status, 200);
  const cookie = getRes.headers.get('set-cookie').split(';')[0];

  const post = async body => competitionAPI(new Request(baseUrl, {
    method: 'POST',
    headers: {'content-type': 'application/json', cookie},
    body: JSON.stringify(body),
  }), store);

  const r1 = await post({op: 'chat', text: 'One Milk Tea at 18:00 under RM12'});
  assert.equal(r1.status, 200);
  const v1 = await r1.json();
  assert.equal(v1.quotes[0].time, '18:00');
  assert.equal(v1.quotes[0].type, 'publish');

  const r2 = await post({op: 'rank', ranking: 'price'});
  assert.equal(r2.status, 200);
  const v2 = await r2.json();
  assert.equal(v2.comparison.ranking, 'price');
  assert.equal(v2.quotes[0].type, 'join');
  assert.equal(v2.quotes[0].pay, 650);

  const r3 = await post({op: 'edit_requirements', edit: {field: 'budget', value: 700}, expectedRevision: v2.requirements.revision});
  assert.equal(r3.status, 200);
  const v3 = await r3.json();
  assert.equal(v3.requirements.budget, 700);
  assert.ok(v3.quotes.every(q => q.pay <= 700));

  // Stale revision returns 409
  const r4 = await post({op: 'edit_requirements', edit: {field: 'budget', value: 900}, expectedRevision: 0});
  assert.equal(r4.status, 409);

  // Invalid ranking returns 400
  const r5 = await post({op: 'rank', ranking: 'invalid'});
  assert.equal(r5.status, 400);
});
