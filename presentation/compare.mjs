// Synthetic, fixed-slot comparison for slide 4. No network access or persistent state.
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {createDemo, actDemo, viewDemo} from '../competition-core.mjs';

const state = createDemo();
const [shop] = state.members.demo.directories.demo;
const [item] = shop.items;
const [offer] = shop.offers;
const [host] = viewDemo(state).waiting;
const time = '18:30';
const budget = 1200;
assert.equal(shop.name, 'Palm Tea');
assert.equal(item.name, 'Milk Tea');
assert.equal(offer.type, 'fee-waiver');
assert.ok(offer.eligible.includes(item.id));
assert.equal(host.product, item.name);
assert.equal(host.store, shop.name);
assert.equal(host.quantity, 1);
assert.equal(host.time, time);
assert.ok(shop.pickupSlots.includes(time) && item.stock >= 2);
assert.ok(offer.start <= state.members.demo.now && state.members.demo.now <= offer.end);

// Worksheet arithmetic for this single offer and two equal baskets.
const basket = n => item.price * n + (item.price * n >= offer.threshold ? 0 : shop.fee);
const solo = basket(1);
const pair = basket(2);
assert.ok(solo <= budget && pair <= budget * 2);
console.log({itemSen:item.price, feeSen:shop.fee, thresholdSen:offer.threshold, soloSen:solo,
  pairSen:pair, savingSen:2 * solo - pair, percentage:((2 * solo - pair) * 100 / (2 * solo)).toFixed(2)});
for (const [stage, action, partner] of [
  ['Initial quote', {op:'chat', text:'One Milk Tea at 18:30 under RM12.'}, true],
  ['Partner leaves', {op:'scenario-event', type:'partner-leaves'}, false],
  ['New partner arrives', {op:'scenario-event', type:'new-partner-joins'}, true],
]) {
  const start = performance.now();
  const view = await actDemo(state, {...action, lang:'en'});
  const elapsed = performance.now() - start;
  const fixed = view.quotes.filter(q => q.store === shop.name && q.product === item.name &&
    q.quantity === 1 && q.time === time && !q.addons.length);
  const matches = fixed.filter(q => q.type === 'join');
  assert.equal(matches.length, Number(partner));
  const quote = partner ? matches[0] : fixed.find(q => q.type === 'publish');
  const worksheet = partner ? pair / 2 : solo;
  assert.equal(quote.pay, worksheet);
  assert.equal(view.orders.length, 0);
  console.log({stage, feasiblePairs:matches.length, worksheetSen:worksheet, quoteSen:quote.pay,
    differenceSen:quote.pay - worksheet, coreMs:Number(elapsed.toFixed(2))});
}
console.log('Timing covers the local rules and planner only. Human and hosted timings require separate observation.');
