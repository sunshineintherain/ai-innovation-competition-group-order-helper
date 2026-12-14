import test from 'node:test';
import assert from 'node:assert/strict';
import {createDemo, actDemo, viewDemo} from '../competition-core.mjs';

const chat = (state, text, lang = 'en') => actDemo(state, {op:'chat', text, lang});
const reload = state => JSON.parse(JSON.stringify(state));
const tea = 'One Milk Tea at 18:30 under RM12';

for (const [lang, request, refusal] of [
  ['en', 'One Milk Tea at 18:30 under RM1', 'No add-ons this time'],
  ['zh', '一杯奶茶，18:30，预算1元', '这次不加购'],
]) {
  test(`competition ${lang}: declining add-ons preserves an impossible budget through reload`, () => {
    let state = createDemo();
    assert.deepEqual(chat(state, request, lang).quotes, []);
    state = reload(state);
    const reply = chat(state, refusal, lang);
    assert.deepEqual(reply.quotes.map(q => q.pay), []);
    assert.match(reply.history.at(-1).text, /RM\s*1\.00/);
    const restored = reload(state);
    assert.deepEqual(viewDemo(restored).quotes, []);
    const {product, budget, time, quantity} = restored.sessions.alex.prefs;
    assert.deepEqual({product, budget, time, quantity}, {product:'Milk Tea', budget:100, time:'18:30', quantity:1});
    assert.deepEqual(viewDemo(restored).orders, []);
  });
}

for (const [lang, request] of [
  ['en', 'One Milk Tea at 18:30, no later than 18:45, under RM12'],
  ['en', 'No later than 18:45, under RM12, one Milk Tea at 18:30'],
  ['zh', '一杯奶茶，18:30，最晚18:45，预算12元'],
  ['zh', '预算12元，最晚18:45，一杯奶茶，18:30'],
]) {
  test('competition separates preferred time from cutoff: ' + request, () => {
    const state = createDemo();
    const result = chat(state, request, lang);
    assert.ok(result.quotes.some(q => q.time === '18:30' && q.type === 'join'));
    assert.ok(result.quotes.every(q => q.time <= '18:45' && q.product === 'Milk Tea' && q.quantity === 1));
    assert.equal(state.sessions.alex.prefs.time, '18:30');
    assert.equal(state.sessions.alex.prefs.budget, 1200);
    assert.deepEqual(viewDemo(reload(state)).quotes, result.quotes);
  });
}

test('competition retains item and store through a refusal and a budget edit', () => {
  const state = createDemo();
  chat(state, tea);
  chat(state, 'No store changes');
  const {product, budget, merchant} = state.sessions.alex.prefs;
  assert.deepEqual({product, budget, merchant}, {product:'Milk Tea', budget:1200, merchant:'Palm Tea'});
  const next = reload(state);
  const view = chat(next, 'Change the budget to RM8');
  assert.equal(next.sessions.alex.prefs.budget, 800);
  assert.deepEqual(view.quotes.map(q => [q.product, q.time, q.pay]), [['Milk Tea', '18:30', 650]]);
});

for (const [initial, edit, op, time] of [
  ['One Milk Tea at 19:00 under RM12', 'No later than 18:45', 'start', '19:00'],
  [tea, 'Change the budget to RM1', 'join', '18:30'],
]) {
  test('competition rechecks previously valid cards after reload: ' + edit, () => {
    const state = createDemo();
    const first = chat(state, initial);
    const card = first.quotes.find(q => q.time === time && q.type === (op === 'start' ? 'publish' : 'join'));
    assert.ok(card);
    const cached = reload(state).sessions.alex.quotes;
    chat(state, edit);
    // Simulate storage restoring an out-of-date card list alongside the latest task.
    const restored = reload(state);
    restored.sessions.alex.quotes = cached;
    assert.throws(() => actDemo(restored, {op, ref:card.ref}), {status:409});
    const view = viewDemo(restored);
    assert.ok(!view.quotes.some(q => q.ref === card.ref));
    assert.deepEqual(view.orders, []);
  });
}
