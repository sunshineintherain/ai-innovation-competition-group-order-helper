import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {seed, transact} from '../board.mjs';
import {initialBoard, memberAction} from '../member-board.mjs';
import {initialAgent, resolveChatPrompt} from '../agent.mjs';
import {runNaturalTurn, applyReplanResult, naturalView} from '../natural-assistant.mjs';
import {createSpace, getSpace, scopedState} from '../demo-space.mjs';
import {applyEvent} from '../demo-scenario.mjs';
import {analyzeImpact, planReplan, createReplanGuard, summaryFingerprint} from '../replanner.mjs';
import {listOptions} from '../optimizer.mjs';

const userA = {id: 'u-alice', name: 'Alex', role: 'user', whatsappBound: true};
const userB = {id: 'u-bob', name: 'Bo', role: 'user', whatsappBound: true};

const COURTYARD = 'courtyard-tea-house';
const OOLONG = 'oolong-milk-tea';
const JASMINE = 'jasmine-milk-tea';
const PICKUP = '18:30';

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

function makeSpace(state, label = 'Judge A') {
  const space = createSpace(state, {label, createdBy: 'admin', now: '2026-12-01T12:10'});
  state.spaceMembers[userA.id] = space.id;
  state.spaceMembers[userB.id] = space.id;
  return space;
}

/** 与 server.mjs 相同的空间作用域：读写都只落在空间看板上。 */
function scopedWrite(state, spaceId, fn) {
  const next = structuredClone(state);
  const view = scopedState(next, spaceId);
  const out = fn(view) ?? {};
  if (out.commit) {
    next.spaces[spaceId].board = view.members.demo;
    Object.assign(state, next);
  }
  return out.result;
}

async function chat(state, spaceId, user, text, model, action = null) {
  return runNaturalTurn({
    user,
    text,
    messageId: randomUUID(),
    action,
    promptConfig: resolveChatPrompt(state.agent),
    language: 'en',
    requireCheckout: true,
    read: () => scopedState(state, spaceId),
    write: fn => scopedWrite(state, spaceId, fn),
    model,
  });
}

/** 结算信息：同一栋宿舍楼 + 取餐方式（正式站点会弹窗让用户选）。 */
const CHECKOUT = {
  time: PICKUP,
  point: 'Courtyard Tea House counter',
  deliveryClass: 2,
  dorm: 'LY1',
  willPickup: true,
};

/** 先查真实目录，再把真实报价挂出来。 */
function searchModel({args, pick, reply, showCount = 1}) {
  return {
    step: async messages => {
      const toolMsg = [...messages].reverse().find(m => m.role === 'tool');
      if (!toolMsg) {
        return {
          content: '',
          toolCalls: [{id: 'c1', name: 'search_options', arguments: JSON.stringify(args)}],
          model: 'mock',
        };
      }
      const data = JSON.parse(toolMsg.content);
      const options = data.options ?? [];
      const chosen = pick ? pick(options, data) : options[0];
      // 真实模型会把查到的多个方案一起挂出来。只挂一张卡再指望服务端「补牌」，
      // 测的就不是模型行为而是补牌逻辑了，所以需要几个方案就挂几张。
      const show = chosen ? options.slice(0, Math.max(1, showCount)).map(option => option.ref) : [];
      return {
        content: '',
        toolCalls: [{
          id: 'r1',
          name: 'reply_to_user',
          arguments: JSON.stringify({
            message: reply(options, data),
            show_refs: show,
            pending_ref: show[0],
          }),
        }],
        model: 'mock',
      };
    },
    authorize: async () => ({authorized: true, reason: 'test'}),
  };
}

/** 直接调用某个写工具（加入/发起），user_words 摘自本轮用户原话。 */
function writeModel(tool, ref, words, message) {
  return {
    step: async messages => {
      const toolMsg = [...messages].reverse().find(m => m.role === 'tool');
      if (!toolMsg) {
        return {
          content: '',
          toolCalls: [{
            id: 'c1',
            name: tool,
            arguments: JSON.stringify(ref ? {ref, user_words: words} : {user_words: words}),
          }],
          model: 'mock',
        };
      }
      return {
        content: '',
        toolCalls: [{id: 'r1', name: 'reply_to_user', arguments: JSON.stringify({message})}],
        model: 'mock',
      };
    },
    authorize: async () => ({authorized: true, reason: 'test'}),
  };
}

/** 和 server.mjs 一样跑一次重新规划，并把结果落到草稿里。 */
function replan(state, spaceId, user, event, guard) {
  const draft = state.assistant?.[user.id];
  if (!draft) return null;
  const scoped = scopedState(state, spaceId);
  const impact = analyzeImpact({state: scoped, user, draft, effects: event.effects});
  if (!impact.affected) return null;
  const key = spaceId + ':' + user.id;
  if (guard.seen(event.id, key)) return null;
  const begun = guard.begin(key, event.seq);
  if (!begun.ok) return null;
  try {
    const plan = planReplan({
      state: scoped,
      user,
      draft,
      effects: event.effects,
      event,
      limits: {maxTools: 8, timeoutMs: 4000},
    });
    if (!plan) return null;
    if (guard.isStale(key, event.seq)) return null;
    const change = {
      id: 'chg_' + event.seq + '_' + user.id,
      eventSeq: event.seq,
      language: plan.summary?.language ?? 'en',
      whatHappened: plan.summary?.whatHappened ?? '',
      previousPlan: plan.previousPlan ?? null,
      newPlan: plan.newPlan ?? null,
      whatChanged: plan.whatChanged ?? [],
      whatStayedTheSame: plan.whatStayedTheSame ?? [],
      nextActions: plan.nextActions ?? [],
      options: (plan.options ?? []).map(option => ({
        ref: option.ref, store: option.store, product: option.product, quantity: option.quantity,
        pickup: option.pickup, pay: option.pay, savings: option.savings,
        matchStatus: option.matchStatus, type: option.type,
      })),
    };
    const next = structuredClone(state);
    applyReplanResult(next, user, {...plan, change});
    Object.assign(state, next);
    guard.markSeen(event.id, key);
    return plan;
  } finally {
    guard.finish(key, begun.token);
  }
}

function changeCards(state, user) {
  return (state.assistant?.[user.id]?.history ?? []).filter(entry => entry.role === 'change');
}

test('1. 连续比赛场景：报价 → 拒绝加购 → 收紧时间 → 伙伴退出 → 售罄 → 新伙伴 → 确认成单', async () => {
  const state = createState();
  const space = makeSpace(state);
  const guard = createReplanGuard();
  const board = () => state.spaces[space.id].board;

  // ① 用户提出需求：一份奶茶，预算 12 块以内，最好 6:30、最晚 6:45。
  await chat(state, space.id, userA,
    'One milk tea, under RM12, preferably at 6:30 PM and no later than 6:45 PM.',
    searchModel({
      args: {product: 'Milk Tea', merchant: 'Courtyard Tea House', time: PICKUP, quantity: 1, budget_rm: 12},
      showCount: 3,
      reply: options => `Courtyard Tea House Oolong Milk Tea is RM${(options[0].your_pay ?? 0).toFixed?.(2) ?? '9.50'} — here are the options.`,
    }));

  let draft = state.assistant[userA.id];
  let last = draft.history.filter(entry => entry.role === 'assistant').at(-1);
  assert.ok(last.cards.length >= 2, '应给出多个真实计算的方案，实际：' + last.cards.length);
  const first = last.cards[0];
  assert.equal(first.store, 'Courtyard Tea House');
  assert.equal(first.pay, 950, '单人应付应为 RM9.50（商品 6.50 + 配送 3.00）');
  assert.equal(draft.prefs.budget, 1200, '预算必须是硬约束 RM12');
  assert.equal(draft.task.constraints.deadline?.value, '18:45', '「最晚 6:45」必须记成硬截止时间');
  assert.ok(
    (draft.plan?.selected ?? []).some(option => option.time === PICKUP),
    '方案里必须有 18:30 的取货选项',
  );

  // ② 用户拒绝加购。
  await chat(state, space.id, userA, 'No add-ons please, I do not want to buy extra stuff.',
    searchModel({
      args: {product: 'Milk Tea', merchant: 'Courtyard Tea House', time: PICKUP, quantity: 1},
      reply: () => 'Understood, no add-ons.',
    }));
  draft = state.assistant[userA.id];
  assert.equal(draft.prefs.noAddons, true, '拒绝加购必须被记住');

  // ③ 用户收紧时间：只能是 6:30。
  await chat(state, space.id, userA, 'It has to be 6:30 PM exactly, nothing later.',
    searchModel({
      args: {product: 'Milk Tea', merchant: 'Courtyard Tea House', time: PICKUP, quantity: 1},
      reply: () => 'Locked to 6:30 PM.',
    }));
  draft = state.assistant[userA.id];
  assert.equal(draft.task.constraints.time?.value, PICKUP, '收紧后取货时间必须锁死在 18:30');

  // ④ 真实业务事件：另一位同学（小博）在等同一单。
  const partnerRequest = {
    id: 'req-partner',
    alias: 'Bo',
    merchant: COURTYARD,
    item: OOLONG,
    qty: 1,
    point: 'Courtyard Tea House counter',
    date: '2026-12-01',
    earliest: PICKUP,
    latest: PICKUP,
    text: 'One milk tea at 6:30 PM',
    dorm: 'LY1',
    willPickup: true,
    assistant: true,
    manualMatch: true,
  };
  transact(state.spaces[space.id].board, {type: 'save', request: partnerRequest}, {id: userB.id, name: 'Bo'});

  const scoped = scopedState(state, space.id);
  const joinOptions = listOptions(scoped, userA, {product: 'Milk Tea', merchant: 'Courtyard Tea House', time: PICKUP, quantity: 1});
  const joinOption = joinOptions.find(option => option.type === 'join');
  assert.ok(joinOption, '应能找到可加入的拼单');

  // ⑤ 用户先看到这张报价卡（服务端要求「已展示过报价」才允许写入）。
  await chat(state, space.id, userA, 'Is anyone waiting for the same thing?',
    searchModel({
      args: {product: 'Milk Tea', merchant: 'Courtyard Tea House', time: PICKUP, quantity: 1},
      pick: options => options.find(option => option.type === 'join') ?? options[0],
      reply: () => 'Someone is already waiting at 6:30 PM — joining now makes it two.',
    }));
  draft = state.assistant[userA.id];
  assert.ok(draft.presented.includes(joinOption.ref), '有伙伴的报价卡必须先展示给用户');

  // ⑥ 用户明确同意后加入：先由模型发起，缺结算信息时服务端会要求补齐，
  //    用户在确认页选了宿舍楼与取餐方式之后才真正写入。
  const joinTurn = await chat(state, space.id, userA, 'Yes, join that one please.',
    writeModel('join_group', joinOption.ref, 'join', 'Joined. Waiting for the group to settle.'));
  const joinStep = joinTurn.steps.find(step => step.tool === 'join_group');
  assert.ok(joinStep, '应当记录 join_group 的尝试');
  assert.ok(
    String(joinStep.result).includes('checkout_required'),
    '缺少结算信息时不能直接下单，实际返回：' + joinStep.result,
  );
  await chat(state, space.id, userA, 'Yes, join that one please.', null,
    {op: 'join', ref: joinOption.ref, checkout: CHECKOUT});
  draft = state.assistant[userA.id];
  assert.ok(draft.orderId, '用户应有自己的订单');
  assert.ok(state.spaces[space.id].board.groups.some(group => group.ids.includes(draft.orderId)), '应落在真实拼单组里');

  // ⑦ 事件：伙伴退出。
  const leaveEvent = applyEvent(state, space.id, {
    type: 'partner-leaves',
    target: {requestId: 'req-partner'},
  }, {actorId: 'admin', now: '2026-12-01T12:20'});
  assert.equal(leaveEvent.ok, true, '伙伴退出应当成功：' + JSON.stringify(leaveEvent));
  const plan1 = replan(state, space.id, userA, leaveEvent.event, guard);
  assert.ok(plan1, '伙伴退出后必须重新规划');

  draft = state.assistant[userA.id];
  assert.ok(
    (draft.invalidated ?? []).some(entry => entry.ref === joinOption.ref),
    '旧的加入报价必须失效',
  );
  assert.equal(changeCards(state, userA).length, 1, '应产生一张变化说明卡片');
  const card = changeCards(state, userA)[0].change;
  assert.ok(card.whatChanged.length >= 1, '变化卡片要说明变了什么');
  assert.ok(
    card.whatStayedTheSame.some(item => item.field === 'budget'),
    '预算必须原样保留',
  );
  assert.ok(
    card.options.every(option => option.pay <= 1200),
    '新方案不能突破 RM12 预算',
  );
  assert.ok(
    card.options.every(option => !(option.addons ?? []).length),
    '用户拒绝加购后不能再推加购',
  );
  assert.ok(
    card.options.every(option => String(option.pickup).startsWith(PICKUP)),
    '用户收紧到 18:30 后不能偷偷推荐别的时段：' + JSON.stringify(card.options.map(o => o.pickup)),
  );
  assert.ok(
    card.options.every(option => !(option.addons ?? []).length),
    '用户拒绝加购后不能再推加购',
  );
  const groupsAfter = state.spaces[space.id].board.groups.filter(group => group.status === 'complete');
  assert.ok(!groupsAfter.some(group => group.ids.includes(draft.orderId) && group.ids.length > 1),
    '重新规划不能自动产生新的成单');

  // 失效的旧卡再提交一次，必须被服务端驳回。
  const staleTurn = await chat(state, space.id, userA, 'Join that one please.',
    writeModel('join_group', joinOption.ref, 'join', 'Joining.'));
  const staleStep = staleTurn.steps.find(step => step.tool === 'join_group');
  assert.ok(staleStep, '应当记录 join_group 的尝试');
  assert.ok(
    String(staleStep.result).includes('quote_invalidated'),
    '失效的报价必须不可提交，实际返回：' + staleStep.result,
  );

  // ⑧ 事件：备选商品售罄。
  const soldOutEvent = applyEvent(state, space.id, {
    type: 'product-sold-out',
    target: {merchantId: COURTYARD, itemId: JASMINE},
  }, {actorId: 'admin', now: '2026-12-01T12:25'});
  assert.equal(soldOutEvent.ok, true);
  const plan2 = replan(state, space.id, userA, soldOutEvent.event, guard);
  assert.ok(plan2, '售罄后必须重新规划');
  const card2 = changeCards(state, userA).at(-1).change;
  assert.ok(
    card2.options.every(option => option.product !== 'Jasmine Milk Tea'),
    '售罄的商品不能再出现在方案里',
  );
  assert.ok(
    state.spaces[space.id].board.directories.demo
      .find(merchant => merchant.id === COURTYARD).items.find(item => item.id === JASMINE).stock === 0,
    '售罄必须真的改库存',
  );

  // ⑨ 事件：出现新的兼容伙伴。
  const newPartnerEvent = applyEvent(state, space.id, {
    type: 'new-partner-joins',
    target: {merchantId: COURTYARD, itemId: OOLONG, qty: 1, time: PICKUP},
  }, {actorId: 'admin', now: '2026-12-01T12:30'});
  assert.equal(newPartnerEvent.ok, true, JSON.stringify(newPartnerEvent));
  const plan3 = replan(state, space.id, userA, newPartnerEvent.event, guard);
  assert.ok(plan3, '出现新伙伴后必须重新规划');
  const card3 = changeCards(state, userA).at(-1).change;
  assert.ok(
    card3.options.some(option => option.type === 'join' || /partner/i.test(option.matchStatus ?? '')),
    '新伙伴出现后应该有可加入的方案：' + JSON.stringify(card3.options),
  );

  // ⑩ 用户明确确认后完成拼单。
  const joinRef = card3.options.find(option => option.type === 'join')?.ref;
  assert.ok(joinRef, '应有一个可加入的方案');
  await chat(state, space.id, userA, 'Yes, join that one.',
    writeModel('join_group', joinRef, 'join', 'Joined.'));
  await chat(state, space.id, userA, 'Yes, join that one.', null,
    {op: 'join', ref: joinRef, checkout: CHECKOUT});

  // 伙伴确认后成单（走正常业务路径）。
  const spaceBoard = state.spaces[space.id].board;
  const pending = spaceBoard.groups.find(group => group.status !== 'complete' && group.ids.length > 1);
  if (pending) {
    const partnerRequestId = pending.ids.find(id => id !== state.assistant[userA.id].orderId);
    const partnerReq = spaceBoard.requests.find(request => request.id === partnerRequestId);
    assert.ok(partnerReq, '待确认的组里应该有伙伴的请求');
    assert.notEqual(partnerReq.owner, userA.id, '伙伴应该是另一个人');
    const partner = {id: partnerReq.owner, name: partnerReq.alias, role: 'user', whatsappBound: true};
    memberAction({demo: spaceBoard, live: state.members.live}, partner,
      {type: 'confirm', id: partnerRequestId, key: pending.key});
  }
  const settled = spaceBoard.groups.filter(group => group.status === 'complete');
  assert.ok(settled.length >= 1, '用户明确确认后应当成单');
});

test('2. 无关事件不触发重新规划', () => {
  const state = createState();
  const space = makeSpace(state);
  const guard = createReplanGuard();
  const draft = {prefs: {merchant: 'Courtyard Tea House', product: 'Oolong Milk Tea', time: PICKUP}, known: {}, presented: [], history: []};
  state.assistant[userA.id] = draft;

  const event = applyEvent(state, space.id, {
    type: 'price-increases',
    target: {merchantId: 'dorm-milk-tea-stall', itemId: 'roasted-milk-tea', price: 900},
  }, {actorId: 'admin', now: '2026-12-01T12:20'});
  assert.equal(event.ok, true);
  const impact = analyzeImpact({
    state: scopedState(state, space.id),
    user: userA,
    draft,
    effects: event.event.effects,
  });
  assert.equal(impact.affected, false, '与当前任务无关的事件不应触发重新规划');
});

test('3. 重复事件不重复通知；旧报价不可提交', () => {
  const state = createState();
  const space = makeSpace(state);
  const guard = createReplanGuard();

  const first = applyEvent(state, space.id, {
    type: 'price-increases',
    target: {merchantId: COURTYARD, itemId: OOLONG, price: 800},
  }, {actorId: 'admin', now: '2026-12-01T12:20'});
  assert.equal(first.ok, true);
  const duplicate = applyEvent(state, space.id, {
    type: 'price-increases',
    target: {merchantId: COURTYARD, itemId: OOLONG, price: 800},
  }, {actorId: 'admin', now: '2026-12-01T12:21'});
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.error, 'duplicate_event');
  assert.equal(state.spaces[space.id].seq, first.event.seq, '重复事件不应推进事件序号');

  const stale = applyEvent(state, space.id, {
    type: 'stock-reduced',
    target: {merchantId: COURTYARD, itemId: OOLONG, stock: 5},
    expectedSeq: 0,
  }, {actorId: 'admin', now: '2026-12-01T12:22'});
  assert.equal(stale.ok, false);
  assert.equal(stale.error, 'stale_event');

  // 同一次事件只通知一次：再跑一遍重新规划，不会多出一张变化卡片。
  const draft = {prefs: {merchant: 'Courtyard Tea House', product: 'Oolong Milk Tea', time: PICKUP, quantity: 1}, known: {}, presented: [], history: []};
  state.assistant[userA.id] = draft;
  const scoped = scopedState(state, space.id);
  const options = listOptions(scoped, userA, {merchant: 'Courtyard Tea House', product: 'Oolong Milk Tea', time: PICKUP, quantity: 1});
  draft.known = Object.fromEntries(options.map(option => [option.ref, option]));
  draft.presented = options.map(option => option.ref);

  const firstPlan = replan(state, space.id, userA, first.event, guard);
  assert.ok(firstPlan);
  const cardsAfterFirst = changeCards(state, userA).length;
  assert.equal(cardsAfterFirst, 1);

  const secondPlan = replan(state, space.id, userA, first.event, guard);
  assert.equal(secondPlan, null, '同一个事件不应再规划一次');
  assert.equal(changeCards(state, userA).length, cardsAfterFirst, '重复事件不重复通知');
});

test('4. 两个演示空间互不干扰', () => {
  const state = createState();
  const spaceA = makeSpace(state, 'Judge A');
  const spaceB = createSpace(state, {label: 'Judge B', createdBy: 'admin', now: '2026-12-01T12:10'});
  const before = JSON.stringify(state.spaces[spaceB.id].board);
  const mainBefore = JSON.stringify(state.members.demo.directories.demo);

  applyEvent(state, spaceA.id, {
    type: 'price-increases',
    target: {merchantId: COURTYARD, itemId: OOLONG, price: 1200},
  }, {actorId: 'admin', now: '2026-12-01T12:20'});

  assert.equal(JSON.stringify(state.spaces[spaceB.id].board), before, '另一个空间的看板不能被改');
  assert.equal(JSON.stringify(state.members.demo.directories.demo), mainBefore, '正式网站目录不能被演示事件改掉');
  const priceA = state.spaces[spaceA.id].board.directories.demo
    .find(merchant => merchant.id === COURTYARD).items.find(item => item.id === OOLONG).price;
  const priceB = state.spaces[spaceB.id].board.directories.demo
    .find(merchant => merchant.id === COURTYARD).items.find(item => item.id === OOLONG).price;
  assert.equal(priceA, 1200);
  assert.equal(priceB, 650, '正式目录的价格不能被演示事件改掉');
  assert.equal(
    state.members.demo.directories.demo.some(merchant => merchant.id === COURTYARD),
    false,
    '正式网站目录里本来就没有比赛店铺，演示事件更不该往里写',
  );
});

test('5. 无解场景：预算与时间都不放宽时如实报告无解', () => {
  const state = createState();
  const space = makeSpace(state);
  const guard = createReplanGuard();
  const draft = {
    prefs: {merchant: 'Courtyard Tea House', product: 'Oolong Milk Tea', time: PICKUP, quantity: 1, budget: 700, noAddons: true},
    known: {},
    presented: [],
    history: [],
  };
  state.assistant[userA.id] = draft;

  const event = applyEvent(state, space.id, {
    type: 'price-increases',
    target: {merchantId: COURTYARD, itemId: OOLONG, price: 1200},
  }, {actorId: 'admin', now: '2026-12-01T12:20'});
  assert.equal(event.ok, true);

  const plan = planReplan({
    state: scopedState(state, space.id),
    user: userA,
    draft,
    effects: event.event.effects,
    event: event.event,
    limits: {maxTools: 8, timeoutMs: 4000},
  });
  assert.ok(plan, '即使无解也要给出一份结论');
  assert.equal(plan.newPlan, null, '没有满足硬约束的方案就不能硬凑一个');
  assert.ok(plan.nextActions.some(action => action.kind === 'no_plan'), '应提示无解');
  assert.ok(
    (plan.options ?? []).every(option => option.pay <= 700),
    '预算不能被放宽',
  );
});

test('6. 变化说明的金额与引擎一致，刷新后仍在', () => {
  const state = createState();
  const space = makeSpace(state);
  const guard = createReplanGuard();
  const draft = {prefs: {merchant: 'Courtyard Tea House', product: 'Oolong Milk Tea', time: PICKUP, quantity: 1}, known: {}, presented: [], history: []};
  state.assistant[userA.id] = draft;

  const event = applyEvent(state, space.id, {
    type: 'price-increases',
    target: {merchantId: COURTYARD, itemId: OOLONG, price: 800},
  }, {actorId: 'admin', now: '2026-12-01T12:20'});
  const plan = replan(state, space.id, userA, event.event, guard);
  assert.ok(plan);
  const card = changeCards(state, userA)[0].change;

  const truth = listOptions(scopedState(state, space.id), userA,
    {merchant: 'Courtyard Tea House', product: 'Oolong Milk Tea', time: PICKUP, quantity: 1});
  const best = truth.sort((a, b) => a.pay - b.pay)[0];
  assert.equal(card.newPlan.total, best.pay, '变化卡片上的金额必须等于引擎算出的金额');

  // 刷新页面 = 重新从状态里读一次对话视图。
  const view = naturalView(scopedState(state, space.id), userA, state.assistant[userA.id]);
  const changes = view.history.filter(entry => entry.role === 'change');
  assert.equal(changes.length, 1, '刷新后变化卡片还在');
  assert.ok(changes[0].change.whatChanged.length >= 1);
});
