import test from 'node:test';
import assert from 'node:assert/strict';
import {createDemo, actDemo, viewDemo} from '../competition-core.mjs';
import {parseWhatIf} from '../what-if.mjs';
import {memberAction, syncMemberCatalog} from '../member-board.mjs';

const chat = (state, text, lang = 'en', extra = {}) => actDemo(state, {op: 'chat', text, lang, ...extra});
const reload = state => JSON.parse(JSON.stringify(state));
const boardSnapshot = state => JSON.stringify(state.members);
const rejectionIds = session => (session.task?.rejections ?? []).map(r => r.id).sort();

function addCompetingTeaStore(state, {withPartner = true} = {}) {
  const day = state.members.demo.now.slice(0, 10);
  syncMemberCatalog(state.members, {
    id: 'tea-cove',
    name: 'Tea Cove',
    point: 'South Gate',
    open: '11:00',
    close: '20:00',
    cutoff: '19:45',
    prep: 5,
    fee: 200,
    pickupSlots: ['18:00', '18:30', '19:00'],
    items: [
      {id: 'cove-milk-tea', name: 'Milk Tea', price: 500, stock: 10, category: 'Drinks'},
    ],
    demo: true,
    deliveryClass: 1,
    offers: [{
      id: 'cove-waiver',
      name: 'Free delivery from RM10',
      type: 'fee-waiver',
      threshold: 1000,
      scope: 'any',
      thresholdBasis: 'eligible-subtotal',
      stack: false,
      eligible: ['cove-milk-tea'],
      start: `${day}T11:00`,
      end: `${day}T20:00`,
    }],
  });
  if (withPartner) {
    const daniel = state.accounts.find(a => a.id === 'daniel');
    memberAction(state.members, daniel, {
      type: 'save',
      request: {
        merchant: 'tea-cove',
        item: 'cove-milk-tea',
        qty: 1,
        earliest: '18:30',
        latest: '18:30',
        dorm: 'LY1',
        manualMatch: true,
      },
    }, {assistant: true, requireDelivery: true});
  }
}

/* ============================================================================
 * 1. Parser Coverage for All Required EN & ZH What-If Phrases
 * ========================================================================== */

test('parseWhatIf recognizes all required EN/ZH hypothetical phrases and rejects unsafe order phrases', () => {
  const withTarget = {allowTargetBudget: true};
  assert.deepEqual(parseWhatIf('What if I increase my budget to RM15?', withTarget), {kind: 'set_budget', value: 1500});
  assert.deepEqual(parseWhatIf('What if I increase my budget by RM3?'), {kind: 'raise_budget', value: 300});
  assert.deepEqual(parseWhatIf('What if I wait ten more minutes?'), {kind: 'wait_longer', value: 10});
  assert.deepEqual(parseWhatIf('What if I wait 30 minutes?'), {kind: 'wait_longer', value: 30});
  assert.deepEqual(parseWhatIf('What if I change stores?'), {kind: 'allow_store'});
  assert.deepEqual(parseWhatIf('Would adding a snack make it cheaper?'), {kind: 'allow_snack'});

  assert.deepEqual(parseWhatIf('如果把预算提高到15元？', withTarget), {kind: 'set_budget', value: 1500});
  assert.deepEqual(parseWhatIf('如果我把预算提高到15元？', withTarget), {kind: 'set_budget', value: 1500});
  assert.deepEqual(parseWhatIf('如果我再等十分钟呢？'), {kind: 'wait_longer', value: 10});
  assert.deepEqual(parseWhatIf('如果我换一家店呢？'), {kind: 'allow_store'});
  assert.deepEqual(parseWhatIf('加个小食会更便宜吗？'), {kind: 'allow_snack'});

  // Unsafe compound order-execution hypotheticals must not parse as safe previews.
  assert.equal(parseWhatIf('What if I increase my budget to RM15 and confirm the order?', withTarget), null);
  assert.equal(parseWhatIf('What if I immediately place the order?', withTarget), null);
  assert.equal(parseWhatIf('如果我把预算提高到15元并直接下单？', withTarget), null);
});

/* ============================================================================
 * 2. Reported Bug Fix & Budget Hypotheticals (Set, Unlock, Delta)
 * ========================================================================== */

test('reported bug fix: "What if I increase my budget to RM15?" preserves formal task, quotes, board and returns real engine price', () => {
  const state = createDemo();
  const original = chat(state, 'One Milk Tea at 18:30 under RM12.');
  const taskBefore = JSON.stringify(state.sessions.alex.task);
  const prefsBefore = JSON.stringify(state.sessions.alex.prefs);
  const membersBefore = boardSnapshot(state);

  const trial = chat(state, 'What if I increase my budget to RM15?');

  // Formal state completely preserved
  assert.equal(JSON.stringify(state.sessions.alex.task), taskBefore);
  assert.equal(JSON.stringify(state.sessions.alex.prefs), prefsBefore);
  assert.equal(boardSnapshot(state), membersBefore, 'preview must perform zero board/order writes');
  assert.deepEqual(trial.prefs, original.prefs);
  assert.equal(trial.prefs.budget, 1200);
  assert.equal(trial.requirements.budget, 1200);
  for (const key of ['quotes', 'orders', 'waiting', 'shops']) {
    assert.deepEqual(trial[key], original[key]);
  }
  assert.deepEqual(trial.orders, []);

  // Independent preview with real engine numbers
  const p = trial.preview;
  assert.ok(p && typeof p.id === 'string' && p.id.length > 0);
  assert.equal(p.requiresApproval, true);
  assert.equal(p.scenario.kind, 'set_budget');
  assert.equal(p.scenario.value, 1500);
  assert.equal(p.prefs.budget, 1500);
  assert.equal(p.originalRequirements.budget, 1200);
  assert.equal(p.requirements.budget, 1500);
  assert.equal(p.before.pay, 650);
  assert.equal(p.before.time, '18:30');
  assert.equal(p.before.type, 'join');
  assert.equal(p.before.matchingStatus, 'joinable');
  assert.equal(p.after.pay, 650);
  assert.equal(p.after.time, '18:30');
  assert.equal(p.after.type, 'join');
  assert.equal(p.after.matchingStatus, 'joinable');
});

test('budget unlock (2 Milk Tea RM12 -> RM15): preview unlocks RM13.00 join while formal quotes stay empty', () => {
  const state = createDemo();
  const original = chat(state, 'Two Milk Tea at 18:30 under RM12.');
  assert.deepEqual(original.quotes, []);
  const membersBefore = boardSnapshot(state);

  const trial = chat(state, 'What if I increase my budget to RM15?');
  assert.equal(state.sessions.alex.prefs.budget, 1200);
  assert.equal(state.sessions.alex.task.constraints.budget.value, 1200);
  assert.deepEqual(trial.quotes, []);
  assert.equal(boardSnapshot(state), membersBefore);

  assert.ok(trial.preview);
  assert.equal(trial.preview.prefs.budget, 1500);
  assert.equal(trial.preview.before, null);
  assert.equal(trial.preview.after.pay, 1300);
  assert.equal(trial.preview.after.time, '18:30');
  assert.equal(trial.preview.after.type, 'join');
  assert.equal(trial.preview.after.matchingStatus, 'joinable');
  assert.equal(trial.preview.after.quantity, 2);
});

test('budget unlock (1 Milk Tea RM5 -> RM15): before null, after unlocks RM6.50 join at 18:30', () => {
  const state = createDemo();
  const original = chat(state, 'One Milk Tea at 18:30 under RM5.');
  assert.deepEqual(original.quotes, []);

  const trial = chat(state, 'What if I increase my budget to RM15?');
  assert.equal(trial.prefs.budget, 500);
  assert.equal(trial.preview.prefs.budget, 1500);
  assert.equal(trial.preview.before, null);
  assert.equal(trial.preview.after.pay, 650);
  assert.equal(trial.preview.after.time, '18:30');
  assert.equal(trial.preview.after.type, 'join');
});

test('delta budget ("What if I increase my budget by RM3?"): computes RM12 -> RM15 and unlocks 2 Milk Tea', () => {
  const state = createDemo();
  chat(state, 'Two Milk Tea at 18:30 under RM12.');
  const membersBefore = boardSnapshot(state);

  const trial = chat(state, 'What if I increase my budget by RM3?');
  assert.equal(state.sessions.alex.prefs.budget, 1200);
  assert.equal(boardSnapshot(state), membersBefore);
  assert.equal(trial.preview.scenario.kind, 'raise_budget');
  assert.equal(trial.preview.scenario.value, 300);
  assert.equal(trial.preview.prefs.budget, 1500);
  assert.equal(trial.preview.before, null);
  assert.equal(trial.preview.after.pay, 1300);
  assert.equal(trial.preview.after.type, 'join');
});

/* ============================================================================
 * 3. Wait Longer Hypotheticals
 * ========================================================================== */

test('wait ten more minutes when no later slot exists in 18:31-18:40 reports honest conflict without mutating formal deadline', () => {
  const state = createDemo();
  const original = chat(state, 'One Milk Tea at 18:30, no later than 18:30, under RM12.');
  const taskBefore = JSON.stringify(state.sessions.alex.task);
  const membersBefore = boardSnapshot(state);

  const trial = chat(state, 'What if I wait ten more minutes?');
  assert.equal(JSON.stringify(state.sessions.alex.task), taskBefore);
  assert.equal(boardSnapshot(state), membersBefore);
  assert.deepEqual(trial.quotes, original.quotes);

  assert.ok(trial.preview);
  assert.equal(trial.preview.scenario.kind, 'wait_longer');
  assert.equal(trial.preview.scenario.value, 10);
  assert.equal(trial.preview.originalRequirements.deadline, '18:30');
  assert.equal(trial.preview.requirements.deadline, '18:40');
  assert.equal(trial.preview.before.time, '18:30');
  assert.equal(trial.preview.before.pay, 650);
  assert.equal(trial.preview.after, null);
  assert.ok(trial.preview.conflicts.some(c => c.code === 'no_verified_later_pickup'));
});

test('wait ten more minutes unlocks 18:30 join (deadline 18:20 -> 18:30, RM9.50 publish -> RM6.50 join) and applies cleanly', () => {
  const state = createDemo();
  const original = chat(state, 'One Milk Tea at 18:00, no later than 18:20, under RM12.');
  assert.ok(original.quotes.every(q => q.time <= '18:20'));
  const membersBefore = boardSnapshot(state);

  const trial = chat(state, 'What if I wait ten more minutes?');
  assert.equal(state.sessions.alex.task.constraints.deadline.value, '18:20');
  assert.equal(trial.requirements.deadline, '18:20');
  assert.equal(boardSnapshot(state), membersBefore);

  assert.ok(trial.preview);
  assert.equal(trial.preview.originalRequirements.deadline, '18:20');
  assert.equal(trial.preview.requirements.deadline, '18:30');
  assert.equal(trial.preview.before.time, '18:00');
  assert.equal(trial.preview.before.pay, 950);
  assert.equal(trial.preview.before.type, 'publish');
  assert.equal(trial.preview.before.matchingStatus, 'waiting');
  assert.equal(trial.preview.after.time, '18:30');
  assert.equal(trial.preview.after.pay, 650);
  assert.equal(trial.preview.after.type, 'join');
  assert.equal(trial.preview.after.matchingStatus, 'joinable');

  const applied = actDemo(state, {op: 'apply_preview', id: trial.preview.id, expectedStudent: 'alex'});
  assert.equal(applied.preview, null);
  assert.equal(state.sessions.alex.task.constraints.deadline.value, '18:30');
  assert.equal(state.sessions.alex.prefs.budget, 1200);
  assert.equal(state.sessions.alex.prefs.product, 'Milk Tea');
  assert.ok(applied.quotes.some(q => q.time === '18:30' && q.type === 'join' && q.pay === 650));
  assert.equal(boardSnapshot(state), membersBefore, 'apply_preview must not write orders');
});

test('wait 30 minutes from 18:00 deadline unlocks 18:30 RM6.50 join', () => {
  const state = createDemo();
  chat(state, 'One Milk Tea at 18:00, no later than 18:00, under RM12.');
  const trial = chat(state, 'What if I wait 30 minutes?');
  assert.equal(trial.preview.before.time, '18:00');
  assert.equal(trial.preview.before.pay, 950);
  assert.equal(trial.preview.before.type, 'publish');
  assert.equal(trial.preview.after.time, '18:30');
  assert.equal(trial.preview.after.pay, 650);
  assert.equal(trial.preview.after.type, 'join');
});

/* ============================================================================
 * 4. Change Stores Hypotheticals (Default Honest Conflict & Synthetic Second Store)
 * ========================================================================== */

test('change stores without another matching store reports no_verified_other_store and keeps cross_store rejection', () => {
  const state = createDemo();
  chat(state, 'One Milk Tea at 18:30 under RM12.');
  chat(state, 'No store changes');
  const taskBefore = JSON.stringify(state.sessions.alex.task);
  const membersBefore = boardSnapshot(state);

  const trial = chat(state, 'What if I change stores?');
  assert.equal(JSON.stringify(state.sessions.alex.task), taskBefore);
  assert.deepEqual(rejectionIds(state.sessions.alex), ['cross_store:all']);
  assert.equal(boardSnapshot(state), membersBefore);

  assert.ok(trial.preview);
  assert.equal(trial.preview.scenario.kind, 'allow_store');
  assert.equal(trial.preview.before.store, 'Palm Tea');
  assert.equal(trial.preview.before.pay, 650);
  assert.equal(trial.preview.after, null);
  assert.ok(trial.preview.conflicts.some(c => c.code === 'no_verified_other_store'));
});

test('change stores with a competing store carrying Milk Tea compares real engine pricing and preserves lock until Apply Changes', () => {
  const state = createDemo();
  addCompetingTeaStore(state, {withPartner: true});

  chat(state, 'One Milk Tea at Palm Tea 18:30 under RM12.');
  chat(state, 'No store changes');
  assert.deepEqual(rejectionIds(state.sessions.alex), ['cross_store:all']);
  const membersBefore = boardSnapshot(state);

  const trial = chat(state, 'What if I change stores?');
  // Formal store lock still intact before approval
  assert.equal(state.sessions.alex.prefs.merchant, 'Palm Tea');
  assert.deepEqual(rejectionIds(state.sessions.alex), ['cross_store:all']);
  assert.ok(trial.quotes.every(q => q.store === 'Palm Tea'));
  assert.equal(boardSnapshot(state), membersBefore);

  // Preview shows real engine cross-store option at Tea Cove (RM5.00 join with Daniel vs RM6.50 at Palm Tea)
  assert.ok(trial.preview);
  assert.equal(trial.preview.scenario.kind, 'allow_store');
  assert.equal(trial.preview.before.store, 'Palm Tea');
  assert.equal(trial.preview.before.pay, 650);
  assert.equal(trial.preview.before.type, 'join');
  assert.equal(trial.preview.after.store, 'Tea Cove');
  assert.equal(trial.preview.after.product, 'Milk Tea');
  assert.equal(trial.preview.after.time, '18:30');
  assert.equal(trial.preview.after.pay, 500);
  assert.equal(trial.preview.after.type, 'join');
  assert.equal(trial.preview.after.matchingStatus, 'joinable');

  // Apply Changes relaxes store constraint and unlocks Tea Cove in formal quotes with zero order writes
  const applied = actDemo(state, {op: 'apply_preview', id: trial.preview.id, expectedStudent: 'alex'});
  assert.equal(applied.preview, null);
  assert.deepEqual(rejectionIds(state.sessions.alex), []);
  assert.equal(state.sessions.alex.task.constraints.merchant.level, 'soft');
  assert.equal(state.sessions.alex.task.constraints.merchant.allowAny, true);
  assert.ok(applied.quotes.some(q => q.store === 'Tea Cove' && q.pay === 500 && q.type === 'join'));
  assert.equal(boardSnapshot(state), membersBefore);
});

/* ============================================================================
 * 5. Snack Add-On Hypotheticals (Palm Tea Honest Conflict & Grove Kitchen RM5 Off)
 * ========================================================================== */

test('adding a snack on Scenario 0 Palm Tea reports honest no_verified_snack and preserves addon rejection', () => {
  const state = createDemo(0);
  chat(state, 'One Milk Tea at 18:30 under RM12.');
  chat(state, 'No add-ons this time');
  const taskBefore = JSON.stringify(state.sessions.alex.task);
  const membersBefore = boardSnapshot(state);

  const trial = chat(state, 'Would adding a snack make it cheaper?');
  assert.equal(JSON.stringify(state.sessions.alex.task), taskBefore);
  assert.deepEqual(rejectionIds(state.sessions.alex), ['addon:all']);
  assert.equal(state.sessions.alex.task.constraints.acceptAddons.value, false);
  assert.equal(boardSnapshot(state), membersBefore);

  assert.ok(trial.preview);
  assert.equal(trial.preview.scenario.kind, 'allow_snack');
  assert.equal(trial.preview.before.pay, 650);
  assert.equal(trial.preview.after, null);
  assert.ok(trial.preview.conflicts.some(c => c.code === 'no_verified_snack'));
});

test('adding a snack on Scenario 1 Grove Kitchen triggers real RM5-off discount (2 Tofu Bowl RM23.00 -> +Egg RM20.00, save RM3.00)', () => {
  const state = createDemo(1);
  const base = chat(state, 'Two Tofu Bowl at 13:00 under RM25.');
  assert.ok(base.quotes.some(q => q.product === 'Tofu Bowl' && q.quantity === 2 && q.pay === 2300));
  chat(state, 'No add-ons this time');
  const taskBefore = JSON.stringify(state.sessions.alex.task);
  const membersBefore = boardSnapshot(state);

  const trial = chat(state, 'Would adding a snack make it cheaper?');
  // Formal task still forbids add-ons until approval
  assert.equal(JSON.stringify(state.sessions.alex.task), taskBefore);
  assert.equal(state.sessions.alex.task.constraints.acceptAddons.value, false);
  assert.deepEqual(rejectionIds(state.sessions.alex), ['addon:all']);
  assert.equal(boardSnapshot(state), membersBefore);

  // Real engine pricing: 2*950 + 400 fee = 2300; adding Egg (200) -> 2100 - 500 offer + 400 fee = 2000 (saves 300 sen)
  assert.ok(trial.preview);
  assert.equal(trial.preview.scenario.kind, 'allow_snack');
  assert.equal(trial.preview.before.store, 'Grove Kitchen');
  assert.equal(trial.preview.before.product, 'Tofu Bowl');
  assert.equal(trial.preview.before.quantity, 2);
  assert.equal(trial.preview.before.time, '13:00');
  assert.equal(trial.preview.before.pay, 2300);
  assert.equal(trial.preview.before.type, 'publish');

  assert.equal(trial.preview.after.store, 'Grove Kitchen');
  assert.equal(trial.preview.after.product, 'Tofu Bowl');
  assert.equal(trial.preview.after.quantity, 2);
  assert.equal(trial.preview.after.time, '13:00');
  assert.equal(trial.preview.after.pay, 2000);
  assert.equal(trial.preview.after.type, 'publish');
  assert.ok(trial.preview.after.pay < trial.preview.before.pay);
  assert.equal(trial.preview.before.pay - trial.preview.after.pay, 300);
  assert.ok(trial.preview.after.addons.some(a => a.item === 'egg' && a.name === 'Egg' && a.qty === 1));

  // Keep Original preserves refusal
  const kept = actDemo(state, {op: 'keep_original', id: trial.preview.id, expectedStudent: 'alex'});
  assert.equal(kept.preview, null);
  assert.equal(state.sessions.alex.task.constraints.acceptAddons.value, false);
  assert.deepEqual(rejectionIds(state.sessions.alex), ['addon:all']);
  assert.equal(boardSnapshot(state), membersBefore);

  // Re-preview and Apply Changes enables add-ons while preserving untouched constraints and writing zero orders
  const retrial = chat(state, 'Would adding a snack make it cheaper?');
  const applied = actDemo(state, {op: 'apply_preview', id: retrial.preview.id, expectedStudent: 'alex'});
  assert.equal(applied.preview, null);
  assert.equal(state.sessions.alex.task.constraints.acceptAddons.value, true);
  assert.deepEqual(rejectionIds(state.sessions.alex), []);
  assert.equal(state.sessions.alex.prefs.product, 'Tofu Bowl');
  assert.equal(state.sessions.alex.prefs.quantity, 2);
  assert.equal(state.sessions.alex.prefs.budget, 2500);
  assert.equal(state.sessions.alex.prefs.time, '13:00');
  assert.equal(boardSnapshot(state), membersBefore);
});

/* ============================================================================
 * 6. Apply Changes vs Keep Original, Aliases, and Untouched Field Preservation
 * ========================================================================== */

for (const [applyOp, keepOp] of [
  ['apply_preview', 'keep_original'],
  ['apply-preview', 'discard-preview'],
]) {
  test(`preview action ops (${keepOp} / ${applyOp}) preserve untouched fields and perform zero order writes`, () => {
    const state = createDemo();
    chat(state, 'Two Milk Tea at 18:30, no later than 18:45, under RM12.');
    chat(state, 'No store changes');
    const membersBefore = boardSnapshot(state);

    const first = chat(state, 'What if I increase my budget to RM15?');
    const kept = actDemo(state, {op: keepOp, id: first.preview.id, expectedStudent: 'alex'});
    assert.equal(kept.preview, null);
    assert.equal(state.sessions.alex.prefs.budget, 1200);
    assert.equal(state.sessions.alex.task.constraints.deadline.value, '18:45');
    assert.deepEqual(rejectionIds(state.sessions.alex), ['cross_store:all']);
    assert.equal(boardSnapshot(state), membersBefore);

    const second = chat(state, 'What if I increase my budget to RM15?');
    const applied = actDemo(state, {op: applyOp, id: second.preview.id, expectedStudent: 'alex'});
    assert.equal(applied.preview, null);
    assert.equal(state.sessions.alex.prefs.budget, 1500);
    assert.equal(state.sessions.alex.prefs.product, 'Milk Tea');
    assert.equal(state.sessions.alex.prefs.quantity, 2);
    assert.equal(state.sessions.alex.prefs.time, '18:30');
    assert.equal(state.sessions.alex.task.constraints.deadline.value, '18:45');
    assert.deepEqual(rejectionIds(state.sessions.alex), ['cross_store:all']);
    assert.ok(applied.quotes.some(q => q.pay === 1300 && q.time === '18:30' && q.type === 'join'));
    assert.equal(boardSnapshot(state), membersBefore);
  });
}

/* ============================================================================
 * 7. Stale Invalidation (Stock Change, Board Order Change, Constraint Edit, Wrong ID)
 * ========================================================================== */

test('stale invalidation: stock drop hides preview in viewDemo and rejects apply_preview with 409', () => {
  const state = createDemo();
  chat(state, 'Two Milk Tea at 18:30 under RM12.');
  const trial = chat(state, 'What if I increase my budget to RM15?');
  const previewId = trial.preview.id;
  assert.ok(previewId);

  // Deplete Milk Tea stock below requested quantity
  const palmTea = state.members.demo.directories.demo.find(s => s.id === 'palm-tea');
  palmTea.items.find(i => i.id === 'milk-tea').stock = 0;

  assert.equal(viewDemo(state).preview, null, 'stale preview must disappear when stock changes');
  assert.throws(
    () => actDemo(state, {op: 'apply_preview', id: previewId, expectedStudent: 'alex'}),
    {status: 409},
  );
  assert.equal(state.sessions.alex.prefs.budget, 1200, 'failed stale apply must not mutate task');
  assert.deepEqual(viewDemo(state).orders, []);
});

test('stale invalidation: another student taking Emma open seat & confirming invalidates Alex preview', () => {
  const state = createDemo();
  chat(state, 'One Milk Tea at 18:30 under RM12.');
  const trial = chat(state, 'What if I increase my budget to RM15?');
  const previewId = trial.preview.id;

  // Daniel takes Emma's open 18:30 Milk Tea seat and Emma confirms
  actDemo(state, {op: 'switch', student: 'daniel'});
  const danielQuotes = chat(state, 'One Milk Tea at 18:30');
  const joinRef = danielQuotes.quotes.find(q => q.type === 'join' && q.time === '18:30').ref;
  actDemo(state, {op: 'join', ref: joinRef});
  actDemo(state, {op: 'switch', student: 'emma'});
  actDemo(state, {op: 'confirm'});

  // Switch back to Alex: board orders & stock changed -> preview invalidated
  const back = actDemo(state, {op: 'switch', student: 'alex'});
  assert.equal(back.preview, null);
  assert.throws(
    () => actDemo(state, {op: 'apply_preview', id: previewId, expectedStudent: 'alex'}),
    {status: 409},
  );
  assert.equal(state.sessions.alex.prefs.budget, 1200);
  assert.deepEqual(back.orders, []);
});

test('stale invalidation: normal chat edit clears preview and rejects old preview ID with 409', () => {
  const state = createDemo();
  chat(state, 'One Milk Tea at 18:30 under RM12.');
  const trial = chat(state, 'What if I increase my budget to RM15?');
  const previewId = trial.preview.id;

  const edited = chat(state, 'Change the budget to RM10');
  assert.equal(edited.preview, null);
  assert.equal(state.sessions.alex.prefs.budget, 1000);

  assert.throws(
    () => actDemo(state, {op: 'apply_preview', id: previewId, expectedStudent: 'alex'}),
    {status: 409},
  );
  assert.equal(state.sessions.alex.prefs.budget, 1000);
});

test('mismatched preview ID throws 409 without discarding or applying the active preview', () => {
  const state = createDemo();
  chat(state, 'One Milk Tea at 18:30 under RM12.');
  const trial = chat(state, 'What if I increase my budget to RM15?');

  assert.throws(
    () => actDemo(state, {op: 'apply_preview', id: 'nonexistent-preview-id', expectedStudent: 'alex'}),
    {status: 409},
  );
  assert.throws(
    () => actDemo(state, {op: 'keep_original', id: 'nonexistent-preview-id', expectedStudent: 'alex'}),
    {status: 409},
  );
  assert.equal(state.sessions.alex.prefs.budget, 1200);
  assert.equal(viewDemo(state).preview?.id, trial.preview.id);
});

/* ============================================================================
 * 8. Duplicate Clicks & Replay Protection
 * ========================================================================== */

test('duplicate apply_preview on delta +RM3 preview: first applies RM12->RM15, second throws 409 (never RM18)', () => {
  const state = createDemo();
  chat(state, 'One Milk Tea at 18:30 under RM12.');
  const trial = chat(state, 'What if I increase my budget by RM3?');
  const previewId = trial.preview.id;

  const first = actDemo(state, {op: 'apply_preview', id: previewId, expectedStudent: 'alex'});
  assert.equal(first.preview, null);
  assert.equal(state.sessions.alex.prefs.budget, 1500);

  assert.throws(
    () => actDemo(state, {op: 'apply_preview', id: previewId, expectedStudent: 'alex'}),
    {status: 409},
  );
  assert.equal(state.sessions.alex.prefs.budget, 1500, 'duplicate click must not double-apply delta budget');
});

test('duplicate keep_original and apply-after-keep throw 409 without mutating task', () => {
  const state = createDemo();
  chat(state, 'One Milk Tea at 18:30 under RM12.');
  const trial = chat(state, 'What if I increase my budget by RM3?');
  const previewId = trial.preview.id;

  const kept = actDemo(state, {op: 'keep_original', id: previewId, expectedStudent: 'alex'});
  assert.equal(kept.preview, null);
  assert.equal(state.sessions.alex.prefs.budget, 1200);

  assert.throws(
    () => actDemo(state, {op: 'keep_original', id: previewId, expectedStudent: 'alex'}),
    {status: 409},
  );
  assert.throws(
    () => actDemo(state, {op: 'apply_preview', id: previewId, expectedStudent: 'alex'}),
    {status: 409},
  );
  assert.equal(state.sessions.alex.prefs.budget, 1200);
});

/* ============================================================================
 * 9. Multi-Student Switching Isolation & expectedStudent Guard
 * ========================================================================== */

test('multi-student switching isolates previews across Alex/Emma/Daniel and preserves Alex preview when board unchanged', () => {
  let state = createDemo();
  chat(state, 'One Milk Tea at 18:30 under RM12.');
  const trial = chat(state, 'What if I increase my budget to RM15?');
  const previewId = trial.preview.id;

  // Switch to Emma & Daniel: preview must not leak
  const emma = actDemo(state, {op: 'switch', student: 'emma'});
  assert.equal(emma.preview, null);
  // Stale tab still thinking it is Alex cannot apply/keep while active student is Emma
  assert.throws(
    () => actDemo(state, {op: 'apply_preview', id: previewId, expectedStudent: 'alex'}),
    {status: 409},
  );
  assert.throws(
    () => actDemo(state, {op: 'keep_original', id: previewId, expectedStudent: 'alex'}),
    {status: 409},
  );

  const daniel = actDemo(state, {op: 'switch', student: 'daniel'});
  assert.equal(daniel.preview, null);

  // Reload and switch back to Alex: preview still intact because board did not change
  state = reload(state);
  const alexBack = actDemo(state, {op: 'switch', student: 'alex'});
  assert.equal(alexBack.preview?.id, previewId);
  assert.equal(alexBack.preview.prefs.budget, 1500);
  assert.equal(alexBack.prefs.budget, 1200);

  // Wrong expectedStudent while active student is Alex also throws 409
  assert.throws(
    () => actDemo(state, {op: 'apply_preview', id: previewId, expectedStudent: 'emma'}),
    {status: 409},
  );
  assert.throws(
    () => actDemo(state, {op: 'keep_original', id: previewId, expectedStudent: 'daniel'}),
    {status: 409},
  );
  assert.throws(
    () => chat(state, 'What if I wait ten more minutes?', 'en', {expectedStudent: 'emma'}),
    {status: 409},
  );
  assert.equal(viewDemo(state).preview?.id, previewId);
});

/* ============================================================================
 * 10. Unsafe Hypotheticals & PII Privacy Guardrails
 * ========================================================================== */

test('unsafe hypotheticals with order/confirm words do not mutate task, create preview, or write orders', () => {
  const state = createDemo();
  chat(state, 'One Milk Tea at 18:30 under RM12.');
  const taskBefore = JSON.stringify(state.sessions.alex.task);
  const prefsBefore = JSON.stringify(state.sessions.alex.prefs);
  const membersBefore = boardSnapshot(state);

  for (const [lang, phrase] of [
    ['en', 'What if I increase my budget to RM15 and confirm the order?'],
    ['en', 'What if I immediately place the order?'],
    ['zh', '如果我把预算提高到15元并直接下单？'],
  ]) {
    const view = chat(state, phrase, lang);
    assert.equal(view.preview, null, `unsafe phrase must not create preview: ${phrase}`);
    assert.equal(JSON.stringify(state.sessions.alex.task), taskBefore);
    assert.equal(JSON.stringify(state.sessions.alex.prefs), prefsBefore);
    assert.equal(boardSnapshot(state), membersBefore);
  }
});

test('hypotheticals containing PII (email, phone, URL) fail with 400 and leave state untouched', () => {
  const state = createDemo();
  chat(state, 'One Milk Tea at 18:30 under RM12.');
  for (const [lang, phrase] of [
    ['en', 'What if I increase my budget to RM15? email alex@campus.edu'],
    ['en', 'What if I increase my budget to RM15? call +60 12 345 6789'],
    ['en', 'What if I wait ten more minutes? https://wa.me/60123456789'],
    ['zh', '如果把预算提高到15元？微信 13800138000'],
  ]) {
    const before = JSON.stringify(state);
    assert.throws(() => chat(state, phrase, lang), {status: 400});
    assert.equal(JSON.stringify(state), before);
  }
});

/* ============================================================================
 * 11. Bilingual Chinese Queries & Reload Recovery
 * ========================================================================== */

test('Chinese what-if queries (budget, wait longer, change stores, add snack) work and recover cleanly across reload', () => {
  // 1. Budget (unlocking 2 Milk Tea RM12 -> RM15)
  let s1 = createDemo(0);
  chat(s1, '两杯奶茶，18:30，预算12元', 'zh');
  const bTrial = chat(s1, '如果把预算提高到15元？', 'zh');
  assert.equal(bTrial.prefs.budget, 1200);
  assert.equal(bTrial.preview.prefs.budget, 1500);
  assert.equal(bTrial.preview.before, null);
  assert.equal(bTrial.preview.after.pay, 1300);
  s1 = reload(s1);
  assert.deepEqual(viewDemo(s1).preview, bTrial.preview);
  const bApplied = actDemo(s1, {op: 'apply_preview', id: bTrial.preview.id, lang: 'zh', expectedStudent: 'alex'});
  assert.equal(bApplied.preview, null);
  assert.equal(bApplied.prefs.budget, 1500);
  assert.deepEqual(bApplied.orders, []);

  // 2. Wait longer (deadline 18:20 -> +10m unlocks 18:30 join RM6.50)
  let s2 = createDemo(0);
  chat(s2, '一杯奶茶，18:00，最晚18:20，预算12元', 'zh');
  const wTrial = chat(s2, '如果我再等十分钟呢？', 'zh');
  assert.equal(wTrial.requirements.deadline, '18:20');
  assert.equal(wTrial.preview.requirements.deadline, '18:30');
  assert.equal(wTrial.preview.before.time, '18:00');
  assert.equal(wTrial.preview.before.pay, 950);
  assert.equal(wTrial.preview.after.time, '18:30');
  assert.equal(wTrial.preview.after.pay, 650);
  assert.equal(wTrial.preview.after.type, 'join');
  s2 = reload(s2);
  assert.deepEqual(viewDemo(s2).preview, wTrial.preview);

  // 3. Change stores (with competing Tea Cove)
  let s3 = createDemo(0);
  addCompetingTeaStore(s3, {withPartner: true});
  chat(s3, 'Palm Tea 一杯奶茶，18:30，预算12元', 'zh');
  chat(s3, '不换店', 'zh');
  const stTrial = chat(s3, '如果我换一家店呢？', 'zh');
  assert.equal(stTrial.preview.before.store, 'Palm Tea');
  assert.equal(stTrial.preview.after.store, 'Tea Cove');
  assert.equal(stTrial.preview.after.pay, 500);
  s3 = reload(s3);
  assert.deepEqual(viewDemo(s3).preview, stTrial.preview);

  // 4. Add snack (Grove Kitchen RM23.00 -> RM20.00)
  let s4 = createDemo(1);
  chat(s4, '两份豆腐，13:00，预算25元', 'zh');
  const snTrial = chat(s4, '加个小食会更便宜吗？', 'zh');
  assert.equal(snTrial.preview.before.pay, 2300);
  assert.equal(snTrial.preview.after.pay, 2000);
  assert.ok(snTrial.preview.after.addons.some(a => a.item === 'egg'));
  s4 = reload(s4);
  assert.deepEqual(viewDemo(s4).preview, snTrial.preview);
  const snKept = actDemo(s4, {op: 'keep_original', id: snTrial.preview.id, lang: 'zh', expectedStudent: 'alex'});
  assert.equal(snKept.preview, null);
  assert.deepEqual(snKept.orders, []);
});
