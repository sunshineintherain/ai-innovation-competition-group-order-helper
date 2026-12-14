import test from 'node:test';
import assert from 'node:assert/strict';
import {createDemo, actDemo, viewDemo} from '../competition-core.mjs';

const chat = (state, text, lang = 'en') => actDemo(state, {op: 'chat', text, lang});
const reload = state => JSON.parse(JSON.stringify(state));
const lastReply = view => view.history.at(-1)?.text ?? '';
const rejectionIds = session => (session.task?.rejections ?? []).map(r => r.id).sort();

/* ============================================================================
 * 1. Hard vs Soft Time Constraints
 * ========================================================================== */

test('soft ideal time without deadline prioritizes 18:30 and keeps nearby valid slots under budget', () => {
  const state = createDemo();
  const view = chat(state, 'One Milk Tea at 18:30 under RM12');
  assert.ok(view.quotes.length >= 2 && view.quotes.length <= 3, 'expected shortlisted distinct options');
  assert.equal(view.quotes[0].time, '18:30');
  assert.equal(view.quotes[0].type, 'join');
  assert.ok(view.comparison.totalCandidates >= 3, 'expected nearby slots evaluated in comparison pool');
  assert.ok(view.quotes.every(q => q.pay <= 1200 && q.product === 'Milk Tea' && q.quantity === 1));

  const session = state.sessions.alex;
  assert.equal(session.prefs.time, '18:30');
  assert.equal(session.prefs.budget, 1200);
  assert.equal(session.task.constraints.time.value, '18:30');
  assert.equal(session.task.constraints.time.level, 'soft');
  assert.equal(session.task.constraints.deadline, undefined);
  assert.deepEqual(viewDemo(reload(state)).quotes, view.quotes);

  // Soft ideal 19:00 keeps 19:00 publish as Best Match alongside nearby 18:30 join
  const altState = createDemo();
  const altView = chat(altState, 'One Milk Tea at 19:00 under RM12');
  assert.equal(altView.quotes[0].time, '19:00');
  assert.ok(altView.quotes.some(q => q.time === '18:30' && q.type === 'join'), 'expected nearby 18:30 join when no deadline');
});

for (const [lang, prompt] of [
  ['en', 'One Milk Tea must be 18:30 under RM12'],
  ['zh', '一杯奶茶，必须18:30，预算12元'],
]) {
  test(`hard exact time (${lang}) restricts quotes strictly to 18:30`, () => {
    const state = createDemo();
    const view = chat(state, prompt, lang);
    assert.ok(view.quotes.length > 0, 'expected at least one 18:30 quote');
    assert.ok(view.quotes.every(q => q.time === '18:30' && q.pay <= 1200 && q.product === 'Milk Tea'));
    assert.ok(!view.quotes.some(q => q.time === '18:00' || q.time === '19:00'));

    const session = state.sessions.alex;
    assert.equal(session.prefs.time, '18:30');
    assert.equal(session.task.constraints.time.value, '18:30');
    assert.equal(session.task.constraints.time.level, 'hard');
    assert.deepEqual(viewDemo(reload(state)).quotes, view.quotes);
  });
}

for (const [lang, prompt] of [
  ['en', 'One Milk Tea at 18:30, no later than 18:45, under RM12'],
  ['en', 'One Milk Tea at 18:30, by 18:45, under RM12'],
  ['en', 'By 18:45, one Milk Tea at 18:30 under RM12'],
  ['zh', '最晚18:45，一杯奶茶，18:30，预算12元'],
]) {
  test(`ideal time + hard inclusive deadline (${lang}): ${prompt}`, () => {
    const state = createDemo();
    const view = chat(state, prompt, lang);
    assert.ok(view.quotes.some(q => q.time === '18:30' && q.type === 'join'));
    assert.ok(!view.quotes.some(q => q.time === '19:00'), 'deadline 18:45 must exclude 19:00');
    assert.ok(view.quotes.every(q => q.time <= '18:45' && q.pay <= 1200 && q.product === 'Milk Tea'));

    const session = state.sessions.alex;
    assert.equal(session.prefs.time, '18:30');
    assert.equal(session.task.constraints.time.value, '18:30');
    assert.equal(session.task.constraints.time.level, 'soft');
    assert.equal(session.task.constraints.deadline.value, '18:45');
    assert.equal(session.task.constraints.deadline.level, 'hard');
    assert.notEqual(session.task.constraints.deadline.exclusive, true);
    assert.deepEqual(viewDemo(reload(state)).quotes, view.quotes);
  });
}

for (const [lang, prompt] of [
  ['en', 'One Milk Tea before 18:30 under RM12'],
  ['zh', '一杯奶茶，18:30以前，预算12元'],
]) {
  test(`exclusive deadline (${lang}) excludes 18:30 and 19:00 while allowing <= 18:00`, () => {
    const state = createDemo();
    const view = chat(state, prompt, lang);
    assert.ok(view.quotes.length > 0, 'expected earlier slots like 18:00 under RM12');
    assert.ok(view.quotes.every(q => q.time < '18:30' && q.pay <= 1200 && q.product === 'Milk Tea'));
    assert.ok(!view.quotes.some(q => q.time === '18:30' || q.time === '19:00'));
    assert.ok(view.quotes.some(q => q.time <= '18:00'));

    const session = state.sessions.alex;
    assert.equal(session.task.constraints.deadline.value, '18:30');
    assert.equal(session.task.constraints.deadline.level, 'hard');
    assert.equal(session.task.constraints.deadline.exclusive, true);
    assert.deepEqual(viewDemo(reload(state)).quotes, view.quotes);
  });
}

test('hard exclusive earliest bound (en: after 18:00) excludes 17:30 and 18:00', () => {
  const state = createDemo();
  const view = chat(state, 'One Milk Tea after 18:00 under RM12', 'en');
  assert.ok(view.quotes.length > 0, 'expected 18:30 / 19:00 slots');
  assert.ok(view.quotes.every(q => q.time > '18:00' && q.pay <= 1200 && q.product === 'Milk Tea'));
  assert.ok(!view.quotes.some(q => q.time === '13:00' || q.time === '17:30' || q.time === '18:00'));
  assert.ok(view.quotes.some(q => q.time === '18:30'));

  const session = state.sessions.alex;
  assert.equal(session.task.constraints.earliest.value, '18:00');
  assert.equal(session.task.constraints.earliest.level, 'hard');
  assert.equal(session.task.constraints.earliest.exclusive, true);
  assert.deepEqual(viewDemo(reload(state)).quotes, view.quotes);
});

test('hard inclusive earliest bound (zh: 最早18:30) excludes earlier slots and allows 18:30+', () => {
  const state = createDemo();
  const view = chat(state, '一杯奶茶，最早18:30，预算12元', 'zh');
  assert.ok(view.quotes.length > 0, 'expected 18:30 / 19:00 slots');
  assert.ok(view.quotes.every(q => q.time >= '18:30' && q.pay <= 1200 && q.product === 'Milk Tea'));
  assert.ok(!view.quotes.some(q => q.time === '13:00' || q.time === '17:30' || q.time === '18:00'));
  assert.ok(view.quotes.some(q => q.time === '18:30'));

  const session = state.sessions.alex;
  assert.equal(session.task.constraints.earliest.value, '18:30');
  assert.equal(session.task.constraints.earliest.level, 'hard');
  assert.notEqual(session.task.constraints.earliest.exclusive, true);
  assert.deepEqual(viewDemo(reload(state)).quotes, view.quotes);
});

test('conflicting time window returns 0 quotes, explains conflict, and creates 0 orders', () => {
  const state = createDemo();
  const view = chat(state, 'One Milk Tea after 19:00, no later than 18:00 under RM12', 'en');
  assert.deepEqual(view.quotes, []);
  assert.deepEqual(view.orders, []);
  assert.match(lastReply(view), /19:00|18:00|conflict|window|earliest|deadline|cutoff|time/i);
  const restored = reload(state);
  assert.deepEqual(viewDemo(restored).quotes, []);
  assert.deepEqual(viewDemo(restored).orders, []);
});

/* ============================================================================
 * 2. Incremental Edits & Refusal Memory
 * ========================================================================== */

test('sequential refusals (no add-ons + no store changes) preserve RM1 budget and never show RM6.50', () => {
  let state = createDemo();
  const step1 = chat(state, 'One Milk Tea at 18:30 under RM1');
  assert.deepEqual(step1.quotes, []);

  state = reload(state);
  const step2 = chat(state, 'No add-ons this time');
  assert.deepEqual(step2.quotes, []);
  assert.match(lastReply(step2), /RM\s*1\.00|budget/i);

  state = reload(state);
  const step3 = chat(state, 'No store changes');
  assert.deepEqual(step3.quotes, []);
  assert.ok(!step3.quotes.some(q => q.pay === 650), 'must never emit RM6.50 under RM1 budget');
  assert.match(lastReply(step3), /RM\s*1\.00|budget/i);

  const restored = reload(state);
  const session = restored.sessions.alex;
  assert.deepEqual(
    {
      product: session.prefs.product,
      merchant: session.prefs.merchant,
      budget: session.prefs.budget,
      time: session.prefs.time,
      quantity: session.prefs.quantity,
    },
    {product: 'Milk Tea', merchant: 'Palm Tea', budget: 100, time: '18:30', quantity: 1},
  );
  assert.deepEqual(rejectionIds(session), ['addon:all', 'cross_store:all']);
  assert.deepEqual(viewDemo(restored).quotes, []);
  assert.deepEqual(viewDemo(restored).orders, []);
});

for (const [lang, editText] of [
  ['en', '2 cups'],
  ['zh', '改成2杯'],
]) {
  test(`partial edit changing only quantity (${lang}: ${editText}) preserves untouched constraints`, () => {
    let state = createDemo();
    chat(state, 'One Milk Tea at 18:30, no later than 18:45, under RM15');
    chat(state, 'No add-ons this time');
    chat(state, 'No store changes');
    state = reload(state);

    const view = chat(state, editText, lang);
    const session = state.sessions.alex;
    assert.equal(session.prefs.quantity, 2);
    assert.equal(session.prefs.product, 'Milk Tea');
    assert.equal(session.prefs.merchant, 'Palm Tea');
    assert.equal(session.prefs.budget, 1500);
    assert.equal(session.prefs.time, '18:30');
    assert.equal(session.task.constraints.deadline.value, '18:45');
    assert.deepEqual(rejectionIds(session), ['addon:all', 'cross_store:all']);
    assert.ok(view.quotes.length > 0);
    assert.ok(view.quotes.every(q => q.quantity === 2 && q.product === 'Milk Tea' && q.time <= '18:45' && q.pay <= 1500));
  });
}

for (const [lang, editText] of [
  ['en', 'Change the budget to RM8'],
  ['zh', '预算改成8元'],
]) {
  test(`partial edit changing only budget (${lang}: ${editText}) preserves untouched constraints`, () => {
    let state = createDemo();
    chat(state, 'One Milk Tea at 18:30, no later than 18:45, under RM12');
    chat(state, 'No add-ons this time');
    chat(state, 'No store changes');
    state = reload(state);

    const view = chat(state, editText, lang);
    const session = state.sessions.alex;
    assert.equal(session.prefs.budget, 800);
    assert.equal(session.prefs.product, 'Milk Tea');
    assert.equal(session.prefs.merchant, 'Palm Tea');
    assert.equal(session.prefs.quantity, 1);
    assert.equal(session.prefs.time, '18:30');
    assert.equal(session.task.constraints.deadline.value, '18:45');
    assert.deepEqual(rejectionIds(session), ['addon:all', 'cross_store:all']);
    assert.deepEqual(view.quotes.map(q => [q.product, q.time, q.pay]), [['Milk Tea', '18:30', 650]]);
  });
}

for (const [lang, editText] of [
  ['en', 'change to 18:00'],
  ['zh', '改成18:00'],
]) {
  test(`partial edit changing only time (${lang}: ${editText}) preserves untouched constraints`, () => {
    let state = createDemo();
    chat(state, 'One Milk Tea at 18:30, no later than 18:45, under RM12');
    chat(state, 'No add-ons this time');
    chat(state, 'No store changes');
    state = reload(state);

    const view = chat(state, editText, lang);
    const session = state.sessions.alex;
    assert.equal(session.prefs.time, '18:00');
    assert.equal(session.prefs.product, 'Milk Tea');
    assert.equal(session.prefs.merchant, 'Palm Tea');
    assert.equal(session.prefs.quantity, 1);
    assert.equal(session.prefs.budget, 1200);
    assert.equal(session.task.constraints.deadline.value, '18:45');
    assert.deepEqual(rejectionIds(session), ['addon:all', 'cross_store:all']);
    assert.ok(view.quotes.some(q => q.time === '18:00'));
    assert.ok(view.quotes.every(q => q.time <= '18:45' && q.pay <= 1200 && q.product === 'Milk Tea' && q.quantity === 1));
  });
}

for (const [lang, resetText] of [
  ['en', 'New task'],
  ['zh', '新任务'],
]) {
  test(`bare reset (${lang}: ${resetText}) clears previous budget, deadline, product, and rejections`, () => {
    let state = createDemo();
    chat(state, 'One Milk Tea at 18:30, no later than 18:45, under RM12');
    chat(state, 'No add-ons this time');
    chat(state, 'No store changes');
    state = reload(state);

    const view = chat(state, resetText, lang);
    const session = state.sessions.alex;
    assert.equal(session.prefs?.budget, undefined);
    assert.equal(session.prefs?.product, undefined);
    assert.equal(session.prefs?.merchant, undefined);
    assert.equal(session.task.constraints.budget, undefined);
    assert.equal(session.task.constraints.deadline, undefined);
    assert.deepEqual(rejectionIds(session), []);
    assert.deepEqual(view.quotes, []);
    assert.deepEqual(view.orders, []);
  });
}

test('inline reset (New task: 1 Chicken Rice at 12:30) clears previous constraints and starts fresh', () => {
  let state = createDemo();
  chat(state, 'One Milk Tea at 18:30, no later than 18:45, under RM12');
  chat(state, 'No add-ons this time');
  chat(state, 'No store changes');
  state = reload(state);

  const view = chat(state, 'New task: 1 Chicken Rice at 12:30', 'en');
  const session = state.sessions.alex;
  assert.equal(session.prefs.product, 'Chicken Rice');
  assert.equal(session.prefs.merchant, 'Grove Kitchen');
  assert.equal(session.prefs.quantity, 1);
  assert.equal(session.prefs.time, '12:30');
  assert.equal(session.prefs.budget, undefined);
  assert.equal(session.task.constraints.budget, undefined);
  assert.equal(session.task.constraints.deadline, undefined);
  assert.deepEqual(rejectionIds(session), []);
  assert.ok(view.quotes.some(q => q.product === 'Chicken Rice' && q.store === 'Grove Kitchen' && q.time === '12:30'));
});

/* ============================================================================
 * 3. Server-Side Submit Re-Verification & Reload Consistency
 * ========================================================================== */

for (const [label, initialPrompt, editPrompt, op, targetTime] of [
  ['tightened exclusive deadline (before 18:30)', 'One Milk Tea at 18:30 under RM12', 'before 18:30', 'join', '18:30'],
  ['tightened inclusive deadline (no later than 18:45)', 'One Milk Tea at 19:00 under RM12', 'no later than 18:45', 'start', '19:00'],
  ['lowered budget (under RM1)', 'One Milk Tea at 18:30 under RM12', 'under RM1', 'join', '18:30'],
  ['switched product (Lemon Tea) vs join', 'One Milk Tea at 18:30 under RM12', 'Lemon Tea', 'join', '18:30'],
  ['switched product (Lemon Tea) vs start', 'One Milk Tea at 19:00 under RM12', 'Lemon Tea', 'start', '19:00'],
]) {
  test(`server-side submit rejects stale quote after ${label} with 409 and viewDemo filters it across reload`, () => {
    const state = createDemo();
    const initial = chat(state, initialPrompt);
    const staleCard = initial.quotes.find(
      q => q.time === targetTime && q.type === (op === 'start' ? 'publish' : 'join'),
    );
    assert.ok(staleCard, `expected initial ${op} card at ${targetTime}`);
    const cachedQuotes = reload(state).sessions.alex.quotes;

    chat(state, editPrompt);

    // Simulate reload with stale cached quote list alongside updated task constraints.
    const restored = reload(state);
    restored.sessions.alex.quotes = cachedQuotes;

    assert.throws(() => actDemo(restored, {op, ref: staleCard.ref}), {status: 409});
    const view = viewDemo(restored);
    assert.ok(!view.quotes.some(q => q.ref === staleCard.ref), 'stale violating quote must be hidden by viewDemo');
    assert.deepEqual(view.orders, []);
  });
}

test('viewDemo and submit reject a valid other-store quote when merchant is locked with cross_store rejection', () => {
  const state = createDemo();
  const otherSearch = chat(state, 'Chicken Rice at 12:30');
  const otherCard = otherSearch.quotes.find(q => q.store === 'Grove Kitchen' && q.type === 'publish');
  assert.ok(otherCard);
  const otherQuoteRaw = reload(state).sessions.alex.quotes.find(q => q.ref === otherCard.ref);

  chat(state, 'New task: One Milk Tea at 18:30 under RM12');
  chat(state, 'No store changes');

  const restored = reload(state);
  restored.sessions.alex.quotes.push(otherQuoteRaw);

  assert.throws(() => actDemo(restored, {op: 'start', ref: otherCard.ref}), {status: 409});
  const view = viewDemo(restored);
  assert.ok(!view.quotes.some(q => q.ref === otherCard.ref), 'cross-store quote must not appear in viewDemo');
  assert.deepEqual(view.orders, []);
});

/* ============================================================================
 * 4. What-if Hypothetical Isolation
 * ========================================================================== */

for (const [lang, basePrompt, whatIfPrompt] of [
  ['en', 'One Milk Tea at 18:30 under RM12', 'What if I increase my budget to RM15?'],
  ['zh', '一杯奶茶，18:30，预算12元', '如果我把预算提高到15元？'],
]) {
  test(`what-if budget query (${lang}) isolates committed prefs/task/quotes/orders and persists preview across reload`, () => {
    let state = createDemo();
    const original = chat(state, basePrompt, lang);
    const trial = chat(state, whatIfPrompt, lang);

    const session = state.sessions.alex;
    assert.equal(session.prefs.budget, 1200);
    assert.equal(session.task.constraints.budget.value, 1200);
    assert.equal(trial.prefs.budget, 1200);
    assert.deepEqual(trial.quotes, original.quotes);
    assert.deepEqual(trial.orders, []);

    assert.ok(trial.preview, 'expected preview object on view');
    assert.equal(trial.preview.prefs.budget, 1500);
    assert.equal(trial.preview.before.pay, 650);
    assert.equal(trial.preview.before.time, '18:30');
    assert.equal(trial.preview.before.type, 'join');
    assert.equal(trial.preview.after.pay, 650);
    assert.equal(trial.preview.after.time, '18:30');
    assert.equal(trial.preview.after.type, 'join');

    state = reload(state);
    const afterReload = viewDemo(state);
    assert.equal(state.sessions.alex.prefs.budget, 1200);
    assert.equal(state.sessions.alex.task.constraints.budget.value, 1200);
    assert.deepEqual(afterReload.preview, trial.preview);
    assert.deepEqual(afterReload.quotes, original.quotes);
    assert.deepEqual(afterReload.orders, []);
  });
}

test('what-if preview shows newly unlocked engine price (2 Milk Tea RM12 -> RM15) and supports discard-preview & apply-preview', () => {
  let state = createDemo();
  const original = chat(state, 'Two Milk Tea at 18:30 under RM12');
  assert.deepEqual(original.quotes, [], '2 Milk Tea costs RM13.00, exceeding RM12');

  const trial = chat(state, 'What if I increase my budget to RM15?');
  assert.equal(state.sessions.alex.prefs.budget, 1200);
  assert.equal(state.sessions.alex.task.constraints.budget.value, 1200);
  assert.deepEqual(trial.quotes, []);
  assert.deepEqual(trial.orders, []);
  assert.ok(trial.preview);
  assert.equal(trial.preview.before ?? null, null);
  assert.equal(trial.preview.after.pay, 1300);
  assert.equal(trial.preview.after.time, '18:30');
  assert.equal(trial.preview.after.type, 'join');

  // discard-preview clears preview without modifying prefs or task
  state = reload(state);
  const discarded = actDemo(state, {op: 'discard-preview'});
  assert.equal(discarded.preview ?? null, null);
  assert.equal(state.sessions.alex.prefs.budget, 1200);
  assert.equal(state.sessions.alex.task.constraints.budget.value, 1200);
  assert.deepEqual(discarded.orders, []);
  assert.equal(viewDemo(reload(state)).preview ?? null, null);

  // Re-run preview then apply-preview: updates prefs/task to 1500, clears preview, creates 0 orders
  const retrial = chat(state, 'What if I increase my budget to RM15?');
  assert.ok(retrial.preview);
  state = reload(state);
  const applied = actDemo(state, {op: 'apply-preview'});
  assert.equal(applied.preview ?? null, null);
  assert.equal(state.sessions.alex.prefs.budget, 1500);
  assert.equal(state.sessions.alex.task.constraints.budget.value, 1500);
  assert.deepEqual(applied.orders, [], 'apply-preview must not place any order');
  assert.ok(applied.quotes.some(q => q.pay === 1300 && q.time === '18:30' && q.type === 'join'));

  const restored = reload(state);
  assert.equal(restored.sessions.alex.prefs.budget, 1500);
  assert.equal(viewDemo(restored).preview ?? null, null);
  assert.deepEqual(viewDemo(restored).orders, []);
});

test('normal chat edit supersedes stale preview and apply-preview on missing/stale preview throws 409', () => {
  const fresh = createDemo();
  assert.throws(() => actDemo(fresh, {op: 'apply-preview'}), {status: 409});

  const state = createDemo();
  chat(state, 'One Milk Tea at 18:30 under RM12');
  const trial = chat(state, 'What if I increase my budget to RM15?');
  assert.ok(trial.preview);

  const edited = chat(state, 'Change the budget to RM10');
  assert.equal(edited.preview ?? null, null, 'normal chat edit must clear stale preview');
  assert.equal(state.sessions.alex.prefs.budget, 1000);

  assert.throws(() => actDemo(state, {op: 'apply-preview'}), {status: 409});
  assert.equal(state.sessions.alex.prefs.budget, 1000);
  assert.deepEqual(viewDemo(state).orders, []);
});

/* ============================================================================
 * 5. No-Solution Explanations, Ambiguity, Privacy, & Student Isolation
 * ========================================================================== */

test('impossible deadline before earliest shop slot returns 0 quotes and explains cutoff/time reason', () => {
  const state = createDemo();
  const view = chat(state, 'One Milk Tea at 11:30, no later than 12:00 under RM12');
  assert.deepEqual(view.quotes, []);
  assert.deepEqual(view.orders, []);
  assert.match(lastReply(view), /12:00|13:00|cutoff|deadline|slot|time|later|earliest/i);
});

test('insufficient stock (15 Milk Tea vs stock 12) returns 0 quotes and explains stock/quantity issue', () => {
  const state = createDemo();
  const view = chat(state, '15 Milk Tea at 18:30 under RM200');
  assert.deepEqual(view.quotes, []);
  assert.deepEqual(view.orders, []);
  assert.match(lastReply(view), /stock|inventory|quantity|available|12|15/i);
});

test('missing item/store (Under RM10) keeps budget 1000, returns 0 quotes, asks concrete question, creates 0 orders', () => {
  const state = createDemo();
  const view = chat(state, 'Under RM10');
  const session = state.sessions.alex;
  assert.equal(session.prefs.budget, 1000);
  assert.equal(session.task.constraints.budget.value, 1000);
  assert.equal(session.prefs.product, undefined);
  assert.equal(session.prefs.merchant, undefined);
  assert.deepEqual(view.quotes, []);
  assert.deepEqual(view.orders, []);
  assert.match(lastReply(view), /item|menu|store|shop|which|what/i);
});

test('privacy: raw free-form notes alongside refusals are never persisted in state', () => {
  let state = createDemo();
  chat(state, 'One Milk Tea at 18:30 under RM12');
  chat(state, 'No add-ons this time, secret-note-xyz');
  chat(state, 'No store changes, top-secret-diary-999');

  assert.doesNotMatch(JSON.stringify(state), /secret-note-xyz/);
  assert.doesNotMatch(JSON.stringify(state), /top-secret-diary-999/);
  state = reload(state);
  assert.doesNotMatch(JSON.stringify(state), /secret-note-xyz/);
  assert.doesNotMatch(JSON.stringify(state), /top-secret-diary-999/);
  assert.deepEqual(rejectionIds(state.sessions.alex), ['addon:all', 'cross_store:all']);
});

test('privacy: contact info (email, phone, URL, student ID) throws 400 and leaves state byte-for-byte unchanged', () => {
  const state = createDemo();
  chat(state, 'One Milk Tea at 18:30 under RM12');
  for (const [lang, input] of [
    ['en', 'Milk Tea email me at alex.lim@campus.edu'],
    ['en', 'Milk Tea call +60 12-345 6789'],
    ['en', 'Milk Tea https://wa.me/60123456789'],
    ['en', 'Milk Tea student ID SWE2309123'],
    ['zh', '奶茶 学号 202600123'],
  ]) {
    const before = JSON.stringify(state);
    assert.throws(() => actDemo(state, {op: 'chat', text: input, lang}), {status: 400});
    assert.equal(JSON.stringify(state), before);
  }
});

test('student isolation: Alex constraints, rejections, and preview never leak to Emma or Daniel', () => {
  let state = createDemo();
  chat(state, 'One Milk Tea at 18:30, no later than 18:45, under RM12');
  chat(state, 'No add-ons this time');
  chat(state, 'No store changes');
  const alexPreview = chat(state, 'What if I increase my budget to RM15?');
  assert.ok(alexPreview.preview);

  // Switch to Emma: clean slate
  const emmaInit = actDemo(state, {op: 'switch', student: 'emma'});
  assert.equal(emmaInit.preview ?? null, null);
  assert.deepEqual(emmaInit.quotes, []);
  assert.equal(state.sessions.emma.prefs?.budget, undefined);
  assert.deepEqual(rejectionIds(state.sessions.emma), []);
  const emmaSearch = chat(state, 'Chicken Rice at 12:30 under RM20');
  assert.ok(emmaSearch.quotes.some(q => q.product === 'Chicken Rice'));
  assert.equal(emmaSearch.preview ?? null, null);

  // Switch to Daniel: clean slate
  const danielInit = actDemo(state, {op: 'switch', student: 'daniel'});
  assert.equal(danielInit.preview ?? null, null);
  assert.deepEqual(danielInit.quotes, []);
  assert.equal(state.sessions.daniel.prefs?.budget, undefined);
  assert.deepEqual(rejectionIds(state.sessions.daniel), []);
  const danielSearch = chat(state, 'Fries at 17:00 under RM10');
  assert.ok(danielSearch.quotes.some(q => q.product === 'Fries'));
  assert.equal(danielSearch.preview ?? null, null);

  // Reload and switch back to Alex: Alex state completely intact
  state = reload(state);
  const alexBack = actDemo(state, {op: 'switch', student: 'alex'});
  assert.equal(state.sessions.alex.prefs.budget, 1200);
  assert.equal(state.sessions.alex.task.constraints.deadline.value, '18:45');
  assert.deepEqual(rejectionIds(state.sessions.alex), ['addon:all', 'cross_store:all']);
  assert.ok(alexBack.preview);
  assert.equal(alexBack.preview.prefs.budget, 1500);
});
