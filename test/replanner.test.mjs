import test from 'node:test';
import assert from 'node:assert/strict';
import {seed} from '../board.mjs';
import {initialBoard} from '../member-board.mjs';
import {initialAgent} from '../agent.mjs';
import {listOptions, findAddonOptimizations} from '../optimizer.mjs';
import {
  analyzeImpact,
  planReplan,
  comparePlans,
  rankOptions,
  createReplanGuard,
  summaryFingerprint,
  CHANGE_LABELS,
} from '../replanner.mjs';

const NOW = '2026-12-01T18:00';
const DATE = '2026-12-01';

const CATALOG = [
  {
    id: 'campus-cafe', name: 'Campus Cafe', demo: true, point: 'Atrium counter',
    open: '11:00', close: '21:00', cutoff: '20:00', prep: 10, fee: 300,
    pickupSlots: ['18:30', '19:00', '19:30'],
    items: [
      {id: 'chicken-rice', name: 'Chicken Rice', price: 800, stock: 40, category: 'Rice'},
      {id: 'soft-egg', name: 'Soft Boiled Egg', price: 300, stock: 40, category: 'Side'},
    ],
    offers: [],
  },
  {
    id: 'night-noodles', name: 'Night Noodles', demo: true, point: 'North Gate kiosk',
    open: '17:00', close: '22:00', cutoff: '21:00', prep: 10, fee: 400,
    pickupSlots: ['18:30', '19:00'],
    items: [{id: 'beef-noodles', name: 'Beef Noodles', price: 1000, stock: 30, category: 'Noodles'}],
    offers: [],
  },
  {
    id: 'green-tea', name: 'Green Tea Lab', demo: true, point: 'Library lawn',
    open: '10:00', close: '21:00', cutoff: '20:00', prep: 10, fee: 200,
    pickupSlots: ['18:30', '19:00'],
    items: [{id: 'milk-tea', name: 'Milk Tea', price: 600, stock: 50, category: 'Tea'}],
    offers: [],
  },
];

const user = {id: 'u-alice', name: 'Alice', role: 'user', whatsappBound: true};
const partner = {id: 'u-ben', name: 'Ben', role: 'user', whatsappBound: true};

function peerRequest(overrides = {}) {
  return {
    id: 'peer-1', alias: 'Ben', owner: partner.id, merchant: 'campus-cafe', item: 'chicken-rice',
    qty: 1, point: 'Atrium counter', date: DATE, earliest: '18:30', latest: '18:30',
    minSaving: 0, assistant: true, manualMatch: true, dorm: 'LY1', ...overrides,
  };
}

function spaceBoard({merchants = CATALOG, requests = []} = {}) {
  return {
    mode: 'demo',
    now: NOW,
    directories: {demo: structuredClone(merchants), live: []},
    requests: structuredClone(requests),
    groups: [],
    waiting: {},
    activity: [],
    version: 'space-1',
  };
}

function emptyBoard() {
  return {
    mode: 'live',
    now: NOW,
    directories: {live: [], demo: []},
    requests: [],
    groups: [],
    waiting: {},
    activity: [],
    version: 'live-1',
  };
}

function createState() {
  const legacy = seed();
  return {legacy, accounts: [], members: initialBoard(legacy), agent: initialAgent(), assistant: {}};
}

function scoped(state, board) {
  return {...state, members: {...state.members, demo: board, live: emptyBoard()}};
}

function makeDraft(options, prefs, history = [{role: 'user', text: 'I want Chicken Rice from Campus Cafe at 6:30 PM'}]) {
  const known = {};
  for (const option of options) known[option.ref] = option;
  return {
    id: 'draft-1',
    version: 2,
    revision: 1,
    prefs: {...prefs},
    known,
    presented: options.map(option => option.ref),
    pending: options.length ? {kind: 'option', ref: options[0].ref} : null,
    history,
    orderId: null,
  };
}

const BASE_PREFS = {merchant: 'Campus Cafe', product: 'Chicken Rice', time: '18:30', quantity: 1, budget: 2000};

function setup({merchants, requests = [peerRequest()], prefs = {...BASE_PREFS}} = {}) {
  const board = spaceBoard({merchants, requests});
  const state = scoped(createState(), board);
  const options = listOptions(state, user, prefs, {joinOnly: false});
  const draft = makeDraft(options, prefs);
  return {board, state, options, draft, prefs};
}

test('1. price increase invalidates the old quote and the new plan total comes from the optimizer', () => {
  const {board, state, options, draft, prefs} = setup();
  const oldJoin = options.find(option => option.type === 'join');
  assert.ok(oldJoin, 'expected a join option with the waiting peer');

  board.directories.demo[0].items[0].price = 950;
  const effects = [{kind: 'price', merchant: 'campus-cafe', item: 'chicken-rice', from: 800, to: 950}];

  const impact = analyzeImpact({state, user, draft, effects});
  assert.equal(impact.affected, true);
  assert.ok(impact.affectedRefs.includes(oldJoin.ref));

  const result = planReplan({state, user, draft, effects, event: {id: 'ev-1', seq: 1}});
  assert.ok(result, 'expected a re-plan');
  assert.equal(result.affected, true);
  assert.ok(result.affectedRefs.includes(oldJoin.ref));
  assert.ok(result.invalidated.some(entry => entry.ref === oldJoin.ref));

  const fresh = listOptions(state, user, prefs, {joinOnly: false});
  const expected = fresh.find(option => option.type === 'join' && option.merchant === 'campus-cafe');
  assert.ok(expected, 'the optimizer must still produce a join option');
  assert.equal(result.newPlan.store, 'Campus Cafe');
  assert.equal(result.newPlan.product, 'Chicken Rice');
  assert.equal(result.newPlan.total, expected.pay);
  assert.notEqual(result.newPlan.total, oldJoin.pay);
  assert.ok(result.options.length >= 1);
  assert.equal(result.options[0].pay, expected.pay);
  assert.equal(result.summary.language, 'en');
});

test('2. sold out moves the plan to a still available item', () => {
  const {board, state, options, draft, prefs} = setup();
  const oldJoin = options.find(option => option.type === 'join');
  assert.ok(oldJoin);

  board.directories.demo[0].items[0].stock = 0;
  const effects = [{kind: 'sold-out', merchant: 'campus-cafe', item: 'chicken-rice'}];
  const result = planReplan({state, user, draft, effects, event: {id: 'ev-2', seq: 1}});

  assert.ok(result);
  assert.ok(result.affectedRefs.includes(oldJoin.ref));
  if (result.newPlan) {
    assert.notEqual(result.newPlan.product, 'Chicken Rice');
    assert.equal(result.newPlan.store, 'Campus Cafe');
    const fresh = listOptions(state, user, {...prefs, product: undefined}, {joinOnly: false});
    const expected = fresh.find(option => option.product === result.newPlan.product && option.time === '18:30');
    assert.ok(expected);
    assert.equal(result.newPlan.total, expected.pay);
  } else {
    assert.ok(result.nextActions.some(action => action.kind === 'no_plan'));
    assert.deepEqual(result.options, []);
  }
});

test('3. partner leaving invalidates the join quote and a new plan is produced from the real board', () => {
  const {board, state, options, draft, prefs} = setup();
  const oldJoin = options.find(option => option.type === 'join');
  assert.ok(oldJoin);

  board.requests = [];
  const effects = [{kind: 'partner-left', merchant: 'campus-cafe', requestId: 'peer-1'}];
  const result = planReplan({state, user, draft, effects, event: {id: 'ev-3', seq: 1}});

  assert.ok(result);
  assert.ok(result.affectedRefs.includes(oldJoin.ref));
  assert.ok(result.newPlan, 'a publish plan must still be produced');
  assert.equal(result.newPlan.store, 'Campus Cafe');
  assert.equal(result.newPlan.product, 'Chicken Rice');
  assert.equal(result.newPlan.type, 'publish');
  const fresh = listOptions(state, user, prefs, {joinOnly: false});
  const expected = fresh.find(option => option.type === 'publish' && option.time === '18:30');
  assert.ok(expected);
  assert.equal(result.newPlan.total, expected.pay);
  assert.ok(result.nextActions.some(action => action.kind === 'confirm_new_plan'));
});

test('4. an unrelated event does not force a re-plan', () => {
  const {state, draft} = setup();
  const effects = [{kind: 'price', merchant: 'green-tea', item: 'milk-tea', from: 600, to: 700}];
  const impact = analyzeImpact({state, user, draft, effects});
  assert.equal(impact.affected, false);
  assert.equal(planReplan({state, user, draft, effects, event: {id: 'ev-4', seq: 1}}), null);
});

test('5. a refused add-on never reappears and the addon finder is not used', () => {
  const merchants = CATALOG.map(shop => (shop.id === 'campus-cafe' ? {...shop, minimumSubtotal: 1000} : shop));
  const prefs = {...BASE_PREFS, noAddons: true};
  const {state, draft} = setup({merchants, prefs});

  // The addon finder would recommend a Soft Boiled Egg if it were allowed.
  const known = {};
  const addonRecs = findAddonOptimizations(state, user, {...prefs, noAddons: undefined}, {known, limit: 3});
  assert.ok(addonRecs.length > 0, 'the control case must have addon recommendations');
  assert.ok(addonRecs.some(rec => rec.addons.length > 0));

  const effects = [{kind: 'price', merchant: 'campus-cafe', item: 'chicken-rice'}];
  let addonCalls = 0;
  const result = planReplan({
    state, user, draft, effects, event: {id: 'ev-5', seq: 1},
    deps: {findAddonOptimizations: (...args) => { addonCalls += 1; return findAddonOptimizations(...args); }},
  });
  assert.ok(result);
  assert.ok(result.newPlan);
  assert.equal(addonCalls, 0, 'the addon finder must not run for a user who refused add-ons');
  for (const entry of result.options) assert.equal(entry.option.addons.length, 0);
  const fresh = listOptions(state, user, prefs, {joinOnly: false});
  const expected = fresh.find(option => option.ref === result.options[0].ref);
  assert.ok(expected);
  assert.equal(result.options[0].pay, expected.pay);
  assert.ok(result.whatStayedTheSame.some(entry => entry.field === 'noAddons'));
});

test('6. the hard budget is never relaxed', () => {
  const {board, state, options, draft} = setup();
  assert.ok(options.length, 'the first quote must exist');
  draft.prefs.budget = 500;
  board.directories.demo[0].items[0].price = 5000;
  const effects = [{kind: 'price', merchant: 'campus-cafe', item: 'chicken-rice', from: 800, to: 5000}];
  const result = planReplan({state, user, draft, effects, event: {id: 'ev-6', seq: 1}});

  assert.ok(result);
  assert.equal(result.newPlan, null);
  assert.deepEqual(result.options, []);
  assert.ok(result.nextActions.some(action => action.kind === 'no_plan'));
  assert.ok(result.nextActions.find(action => action.kind === 'no_plan').label.length > 0);
});

test('7. guard behaviour: concurrency, staleness, duplicate events and identical summaries', () => {
  const guard = createReplanGuard();
  const key = 'demo|u-alice|task-1';

  const first = guard.begin(key, 1);
  assert.equal(first.ok, true);
  assert.ok(first.token);
  const second = guard.begin(key, 1);
  assert.deepEqual(second, {ok: false, error: 'replan_in_progress'});
  guard.finish(key, first.token);
  assert.equal(guard.begin(key, 1).ok, true);

  // A newer event arrives while the previous plan is being produced.
  guard.begin('demo|u-alice|task-2', 2);
  assert.equal(guard.isStale(key, 1), true);
  assert.equal(guard.isStale(key, 2), false);
  assert.deepEqual(guard.begin('demo|u-alice|task-3', 1), {ok: false, error: 'stale_event'});

  assert.equal(guard.seen('ev-9', 'u-alice'), false);
  guard.markSeen('ev-9', 'u-alice');
  assert.equal(guard.seen('ev-9', 'u-alice'), true);
  assert.equal(guard.seen('ev-9', 'u-bob'), false);

  // Identical summaries are suppressed by the fingerprint helper.
  const {state, draft} = setup();
  const effects = [{kind: 'price', merchant: 'campus-cafe', item: 'chicken-rice'}];
  const firstPlan = planReplan({state, user, draft, effects, event: {id: 'ev-10', seq: 1}});
  const secondPlan = planReplan({state, user, draft, effects, event: {id: 'ev-10', seq: 1}});
  assert.equal(summaryFingerprint(firstPlan), summaryFingerprint(secondPlan));
  state.members.demo.directories.demo[0].items[0].price = 950;
  const thirdPlan = planReplan({state, user, draft, effects, event: {id: 'ev-10', seq: 1}});
  assert.notEqual(summaryFingerprint(firstPlan), summaryFingerprint(thirdPlan));
});

test('8. comparePlans reports the changes and the preserved conditions', () => {
  const previous = {
    ref: 'q1', store: 'Campus Cafe', product: 'Chicken Rice', quantity: 1,
    pickup: '18:30 @ Atrium counter', total: 950, savings: 150,
    matchStatus: 'Joining an existing group', type: 'join',
  };
  const next = {
    ref: 'q2', store: 'Night Noodles', product: 'Beef Noodles', quantity: 2,
    pickup: '19:00 @ North Gate kiosk', total: 1400, savings: 0,
    matchStatus: 'Waiting for partners', type: 'publish',
  };
  const compared = comparePlans(previous, next, 'en');
  assert.deepEqual(compared.changed.map(entry => entry.field).sort(),
    ['matchStatus', 'pickup', 'product', 'quantity', 'savings', 'store', 'total']);
  assert.deepEqual(compared.same, []);
  assert.equal(compared.changed.find(entry => entry.field === 'total').label, CHANGE_LABELS.en.total);

  const same = comparePlans(previous, {...previous, ref: 'q3'}, 'zh');
  assert.deepEqual(same.changed, []);
  assert.equal(same.same.length, 7);
  assert.equal(same.same[0].label, CHANGE_LABELS.zh.store);
});

test('9. the replanner never transacts and honours the language of the last user message', () => {
  const {board, state, draft} = setup();
  const before = JSON.stringify({requests: board.requests, groups: board.groups});
  const effects = [{kind: 'price', merchant: 'campus-cafe', item: 'chicken-rice'}];
  const result = planReplan({state, user, draft, effects, event: {id: 'ev-11', seq: 1}});
  assert.ok(result);
  assert.equal(JSON.stringify({requests: board.requests, groups: board.groups}), before);

  const chinese = makeDraft(
    draft.presented.map(ref => draft.known[ref]),
    draft.prefs,
    [{role: 'user', text: '我要点食堂的鸡饭，六点半取餐'}],
  );
  const chineseResult = planReplan({state, user, draft: chinese, effects, event: {id: 'ev-12', seq: 1}});
  assert.equal(chineseResult.summary.language, 'zh');
  assert.match(chineseResult.summary.whatHappened, /[\u4e00-\u9fff]/);
  assert.match(chineseResult.nextActions[0].label, /[\u4e00-\u9fff]/);
});

test('10. the effect shapes emitted by the demo scenario layer are understood', () => {
  const {board, state, options, draft} = setup();
  const oldJoin = options.find(option => option.type === 'join');
  assert.ok(oldJoin);

  // Exactly the shape demo-scenario.mjs emits for a price increase.
  const priceEffects = [{kind: 'price', merchantId: 'campus-cafe', itemId: 'chicken-rice', before: 800, after: 950}];
  const priceImpact = analyzeImpact({state, user, draft, effects: priceEffects});
  assert.equal(priceImpact.affected, true);
  assert.ok(priceImpact.affectedRefs.includes(oldJoin.ref));

  // A partner leaving carries the request id of the waiting peer.
  const partnerEffects = [{kind: 'partner-left', requestId: 'peer-1', alias: 'Ben', merchantId: 'campus-cafe', itemId: 'chicken-rice', time: '18:30'}];
  const partnerImpact = analyzeImpact({state, user, draft, effects: partnerEffects});
  assert.equal(partnerImpact.affected, true);
  assert.ok(partnerImpact.affectedRefs.includes(oldJoin.ref));

  // A store that becomes unavailable names the merchant and its display name.
  const storeEffects = [{kind: 'store-unavailable', merchantId: 'campus-cafe', merchantName: 'Campus Cafe'}];
  const storeImpact = analyzeImpact({state, user, draft, effects: storeEffects});
  assert.equal(storeImpact.affected, true);
  assert.ok(storeImpact.affectedMerchants.includes('campus-cafe'));

  // An offer expiry is a store level event.
  const offerEffects = [{kind: 'offer-expired', merchantId: 'campus-cafe', offerId: 'lunch-four', offerName: 'Lunch Together'}];
  assert.equal(analyzeImpact({state, user, draft, effects: offerEffects}).affected, true);

  // A reset touches everything in the space.
  const resetImpact = analyzeImpact({state, user, draft, effects: [{kind: 'reset', before: 1, after: 2}]});
  assert.equal(resetImpact.affected, true);
  assert.ok(resetImpact.affectedRefs.includes(oldJoin.ref));

  // The summary names the store, not its identifier.
  const result = planReplan({state, user, draft, effects: priceEffects, event: {id: 'ev-13', seq: 1}});
  assert.ok(result);
  assert.match(result.summary.whatHappened, /Campus Cafe/);
  assert.equal(board.requests.length, 1);
});

test('11. a draft with only preferences still reports an honest no-plan conclusion', () => {
  const state = scoped(createState(), spaceBoard());
  const draft = {
    prefs: {...BASE_PREFS, budget: 500},
    known: {},
    presented: [],
    pending: null,
    history: [{role: 'user', text: 'Chicken Rice please'}],
  };
  const effects = [{kind: 'price', merchantId: 'campus-cafe', itemId: 'chicken-rice'}];
  const result = planReplan({state, user, draft, effects, event: {id: 'ev-14', seq: 1}});
  assert.ok(result, 'an unsolvable task still deserves a conclusion');
  assert.equal(result.newPlan, null);
  assert.deepEqual(result.options, []);
  assert.ok(result.nextActions.some(action => action.kind === 'no_plan'));
  assert.equal(result.previousPlan, null);
});

test('12. rankOptions prefers a join option, then the lower price, then the bigger saving', () => {
  const options = [
    {ref: 'a', type: 'publish', pay: 900, saving: 100, time: '18:30'},
    {ref: 'b', type: 'join', pay: 1200, saving: 200, time: '19:00'},
    {ref: 'c', type: 'join', pay: 1000, saving: 50, time: '18:30'},
    {ref: 'd', type: 'join', pay: 1000, saving: 300, time: '19:30'},
  ];
  const ranked = rankOptions(options, {time: '18:30'});
  assert.deepEqual(ranked.map(option => option.ref), ['d', 'c', 'b', 'a']);
});
