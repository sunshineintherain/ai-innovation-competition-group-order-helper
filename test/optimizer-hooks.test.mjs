import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {seed} from '../board.mjs';
import {allocate, inspect, quoteOptions} from '../engine.mjs';
import {initialBoard, memberAction, syncMemberCatalog} from '../member-board.mjs';
import {
  initialAgent,
  adminAgent,
  changeAgent,
  upgradeAgent,
  resolveChatPrompt,
  assistantAgentStep,
  assistantAuthorize,
} from '../agent.mjs';
import {defaultChatStrategyPrompt, GUARDRAIL_SECTION_MARKER, legacySystem} from '../agent-default.mjs';
import {
  findCrossTimeOptions,
  findCrossStoreOptions,
  findAddonOptimizations,
  revalidate,
  listOptions,
} from '../optimizer.mjs';
import {
  runNaturalTurn,
  syncNatural,
  sanitizeAssistantReply,
  ensureEndingQuestion,
  isFarewellMessage,
  createDefaultAgentHooks,
} from '../natural-assistant.mjs';

function createState() {
  const legacy = seed();
  return {
    legacy,
    accounts: [],
    members: initialBoard(legacy),
    agent: initialAgent(),
    assistant: {},
  };
}

function createHarness(initialState = createState()) {
  let state = initialState;
  return {
    get state() {
      return state;
    },
    read: () => state,
    write: fn => {
      const next = structuredClone(state);
      const out = fn(next) ?? {};
      if (out.commit) {
        syncNatural(next);
        state = next;
      }
      return out.result;
    },
  };
}

const userA = {id: 'u-alice', name: '阿狸', role: 'user', whatsappBound: true};
const userB = {id: 'u-bob', name: '大熊', role: 'user', whatsappBound: true};
const userC = {id: 'u-carol', name: '小鹿', role: 'user', whatsappBound: true};

test('1. 跨时段寻拼（findCrossTimeOptions）：目标时段无人拼单时精确返回相邻时段偏移、省钱差额与可直接加入的 ref', async () => {
  const harness = createHarness();
  const {state} = harness;

  // 在暮色茶铺（满 RM20 起送）18:30 和 19:00 分别放入 3 杯经典奶茶（RM18）等待单，18:00 无人拼单
  memberAction(state.members, userB, {
    type: 'save',
    request: {
      merchant: 'evening-tea',
      item: 'milk-tea',
      qty: 3,
      point: '暮色茶铺取货柜台',
      earliest: '18:30',
      latest: '18:30',
      manualMatch: true,
    },
  }, {assistant: true, newId: 'peer-1830'});

  memberAction(state.members, userC, {
    type: 'save',
    request: {
      merchant: 'evening-tea',
      item: 'milk-tea',
      qty: 3,
      point: '暮色茶铺取货柜台',
      earliest: '19:00',
      latest: '19:00',
      manualMatch: true,
    },
  }, {assistant: true, newId: 'peer-1900'});

  const known = {};
  const crossTime = findCrossTimeOptions(
    state,
    userA,
    {merchant: '暮色茶铺', product: '经典奶茶', time: '18:00', quantity: 1},
    {known, limit: 3},
  );

  assert.equal(crossTime.length, 2);
  assert.equal(crossTime[0].store, '暮色茶铺');
  assert.equal(crossTime[0].requested_time, '18:00');
  assert.equal(crossTime[0].suggested_time, '18:30');
  assert.equal(crossTime[0].time_shift_minutes, 30);
  assert.equal(crossTime[0].time_shift_label, '延后 30 分钟');
  assert.equal(crossTime[0].your_pay, 'RM6.00');
  assert.equal(crossTime[0].instant_group, true);

  assert.equal(crossTime[1].suggested_time, '19:00');
  assert.equal(crossTime[1].time_shift_minutes, 60);
  assert.equal(crossTime[1].time_shift_label, '延后 60 分钟');

  // 验证含配送费店铺跨时段拼单的精确运费节省额与提前偏移（负分钟数）
  syncMemberCatalog(state.members, {
    id: 'campus-tea-express',
    name: '学苑快茶',
    demo: true,
    point: '学苑快茶取餐架',
    open: '12:00',
    close: '20:00',
    cutoff: '19:30',
    prep: 10,
    pickupSlots: ['18:00', '18:30', '19:00'],
    fee: 400,
    items: [{id: 'milk-tea', name: '鲜牛乳茶', price: 800, stock: 30, category: '奶茶'}],
    offers: [],
  });

  memberAction(state.members, userB, {
    type: 'save',
    request: {
      merchant: 'campus-tea-express',
      item: 'milk-tea',
      qty: 1,
      point: '学苑快茶取餐架',
      earliest: '18:30',
      latest: '18:30',
      manualMatch: true,
    },
  }, {assistant: true, newId: 'peer-fee-1830'});

  const feeCross = findCrossTimeOptions(
    state,
    userA,
    {merchant: '学苑快茶', product: '鲜牛乳茶', time: '19:00', quantity: 1},
    {known, limit: 3},
  );
  assert.equal(feeCross[0].suggested_time, '18:30');
  assert.equal(feeCross[0].time_shift_minutes, -30);
  assert.equal(feeCross[0].time_shift_label, '提前 30 分钟');
  assert.equal(feeCross[0].solo_pay, 'RM12.00');
  assert.equal(feeCross[0].your_pay, 'RM10.00');
  assert.equal(feeCross[0].saved_amount, 'RM2.00');

  const check = revalidate(state, userA, known[feeCross[0].ref]);
  assert.equal(check.status, 'available');
  assert.equal(check.option.type, 'join');
  assert.equal(check.option.optKind, 'cross_time');

  // 验证跨时段 ref 可在 runNaturalTurn 中被报价展示并直接调用 join_group 加入
  let crossRef = null;
  await runNaturalTurn({
    user: userA,
    text: '我想点学苑快茶 19:00 的鲜牛乳茶',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(state.agent),
    read: harness.read,
    write: harness.write,
    model: {
      step: async messages => {
        const toolMsg = messages.find(m => m.role === 'tool');
        if (!toolMsg) {
          return {
            content: '',
            toolCalls: [{id: 's1', name: 'search_options', arguments: JSON.stringify({merchant: '学苑快茶', product: '鲜牛乳茶', time: '19:00'})}],
            model: 'mock',
          };
        }
        const out = JSON.parse(toolMsg.content);
        crossRef = out.cross_time_recommendations[0].ref;
        return {
          content: '',
          toolCalls: [{
            id: 'r1',
            name: 'reply_to_user',
            arguments: JSON.stringify({
              message: `19:00 暂时没人等，但提前到 18:30 可以直接跟大熊成团，实付 RM10.00 立省 RM2.00。`,
              follow_up_question: '要不要改到 18:30 直接加入这单？',
              show_refs: [crossRef],
              pending_ref: crossRef,
            }),
          }],
          model: 'mock',
        };
      },
      authorize: async () => ({authorized: false, reason: '仅查询'}),
    },
  });

  assert.ok(crossRef);
  const joinTrace = await runNaturalTurn({
    user: userA,
    text: '好，那就改到 18:30 算我一个',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(harness.state.agent),
    read: harness.read,
    write: harness.write,
    model: {
      step: async messages => {
        const toolMsg = messages.find(m => m.role === 'tool');
        if (!toolMsg) {
          return {
            content: '',
            toolCalls: [{id: 'j1', name: 'join_group', arguments: JSON.stringify({ref: crossRef, user_words: '算我一个'})}],
            model: 'mock',
          };
        }
        const out = JSON.parse(toolMsg.content);
        assert.equal(out.ok, true);
        assert.equal(out.done, 'joined');
        return {
          content: '',
          toolCalls: [{id: 'r2', name: 'reply_to_user', arguments: JSON.stringify({message: '已经帮你提交加入 18:30 的拼单啦。', follow_up_question: '等对方确认期间还要看看别的吗？'})}],
          model: 'mock',
        };
      },
      authorize: async () => ({authorized: true, reason: '明确同意加入'}),
    },
  });

  assert.equal(joinTrace.status, 'ready');
  const joinedReq = harness.state.members.demo.requests.find(r => r.owner === userA.id);
  assert.equal(joinedReq.merchant, 'campus-tea-express');
  assert.equal(joinedReq.earliest, '18:30');
  assert.equal(joinedReq.targetPeer, 'peer-fee-1830');
});

test('2. 跨餐馆同款/同类替代（findCrossStoreOptions）：突破原店限制返回同款/同类等待单与低价替代 ref 及差价对比', () => {
  const state = createState();

  // 庭院茶屋 18:30 有乌龙奶茶（同品类）等待单；图书馆茶摊 19:00 有经典奶茶（同名同款）等待单
  memberAction(state.members, userB, {
    type: 'save',
    request: {
      merchant: 'courtyard-tea',
      item: 'milk-tea',
      qty: 1,
      point: '庭院茶屋取货柜台',
      earliest: '18:30',
      latest: '18:30',
      manualMatch: true,
    },
  }, {assistant: true, newId: 'peer-courtyard-1830'});

  memberAction(state.members, userC, {
    type: 'save',
    request: {
      merchant: 'library-milk-tea',
      item: 'milk-tea',
      qty: 1,
      point: '图书馆入口茶摊',
      earliest: '19:00',
      latest: '19:00',
      manualMatch: true,
    },
  }, {assistant: true, newId: 'peer-library-1900'});

  const known = {};
  const recs = findCrossStoreOptions(
    state,
    userA,
    {merchant: '暮色茶铺', product: '经典奶茶', time: '18:30', quantity: 1},
    {known, limit: 3},
  );

  assert.ok(recs.length >= 2);
  // 同款商品（图书馆茶摊 经典奶茶）且可立即成团优先排第一
  const libraryRec = recs.find(r => r.alternative_store === '图书馆茶摊');
  const courtyardRec = recs.find(r => r.alternative_store === '庭院茶屋');
  assert.ok(libraryRec && courtyardRec);

  assert.equal(libraryRec.original_store, '暮色茶铺');
  assert.equal(libraryRec.product, '经典奶茶');
  assert.equal(libraryRec.match_kind, 'exact_product');
  assert.equal(libraryRec.instant_group, true);
  assert.equal(libraryRec.your_pay, 'RM8.00');
  assert.equal(libraryRec.original_estimated_pay, 'RM20.00');
  assert.equal(libraryRec.saved_amount, 'RM12.00');
  assert.equal(revalidate(state, userA, known[libraryRec.ref]).status, 'available');

  assert.equal(courtyardRec.product, '乌龙奶茶');
  assert.equal(courtyardRec.match_kind, 'same_category');
  assert.equal(courtyardRec.pickup_time, '18:30');
  assert.equal(courtyardRec.time_shift_minutes, 0);
  assert.equal(courtyardRec.your_pay, 'RM8.00');
  assert.match(courtyardRec.compared_to_original, /暮色茶铺.*RM20\.00.*庭院茶屋.*RM8\.00/);
  assert.equal(revalidate(state, userA, known[courtyardRec.ref]).status, 'available');

  // 无人在等时，指定偏贵店铺（宿舍茶摊 19:00 焙香奶茶 RM8+RM2=RM10）也能推荐更省替代店（图书馆茶摊 RM7+RM2=RM9）
  const soloState = createState();
  const soloKnown = {};
  const cheaperRecs = findCrossStoreOptions(
    soloState,
    userA,
    {merchant: '宿舍茶摊', product: '焙香奶茶', time: '19:00', quantity: 1},
    {known: soloKnown, limit: 3},
  );
  const cheaperLib = cheaperRecs.find(r => r.alternative_store === '图书馆茶摊' && r.product === '经典奶茶');
  assert.ok(cheaperLib);
  assert.equal(cheaperLib.instant_group, false);
  assert.equal(cheaperLib.original_estimated_pay, 'RM10.00');
  assert.equal(cheaperLib.your_pay, 'RM9.00');
  assert.equal(cheaperLib.saved_amount, 'RM1.00');
  assert.equal(soloKnown[cheaperLib.ref].optBadge, '跨店更省');
});

test('3. 餐馆优惠与起送智能加购（findAddonOptimizations + 全链路 addons 成团与修改分摊核验）', async () => {
  // 3a. 满减解锁：Fern Table 单点 Ginger Chicken Rice (RM12) 差 RM8 满 RM20 减 RM5 -> 加购 Sesame Tofu Bowl (RM8) 实付 RM15
  const stateA = createState();
  const knownA = {};
  const fernRecs = findAddonOptimizations(
    stateA,
    userA,
    {merchant: 'Fern Table', product: 'Ginger Chicken Rice', time: '12:30', quantity: 1},
    {known: knownA, limit: 4},
  );
  const tofuRec = fernRecs.find(r => r.addons.length === 1 && r.addons[0].name === 'Sesame Tofu Bowl' && r.addons[0].quantity === 1);
  assert.ok(tofuRec, '应推荐加购 Sesame Tofu Bowl');
  assert.equal(tofuRec.shortfall_type, 'offer_threshold');
  assert.equal(tofuRec.shortfall_before, 'RM8.00');
  assert.equal(tofuRec.unlocked_benefit, 'RM5 off RM20');
  assert.equal(tofuRec.pay_before, 'RM12.00');
  assert.equal(tofuRec.pay_after, 'RM15.00');
  assert.equal(tofuRec.net_extra_cost, 'RM3.00');
  assert.equal(tofuRec.net_saving_vs_separate, 'RM5.00');
  assert.equal(knownA[tofuRec.ref].optBadge, '凑单划算');

  // 3b. 免运费“加购倒省”：差 RM2 免 RM5 配送费，加购 RM2 小食后实付从 RM23 降至 RM20（倒省 RM3）
  const stateB = createState();
  syncMemberCatalog(stateB.members, {
    id: 'waiver-bistro',
    name: '免运小馆',
    demo: true,
    point: '免运小馆取餐窗',
    open: '11:00',
    close: '20:00',
    cutoff: '19:30',
    prep: 10,
    fee: 500,
    items: [
      {id: 'rice-bowl', name: '招牌卤肉饭', price: 1800, stock: 20, category: '饭'},
      {id: 'braised-egg', name: '溏心卤蛋', price: 200, stock: 20, category: '小食'},
    ],
    offers: [
      {
        id: 'free-ship-20',
        name: '满RM20免配送费',
        scope: 'any',
        thresholdBasis: 'eligible-subtotal',
        threshold: 2000,
        type: 'fee-waiver',
        eligible: ['rice-bowl', 'braised-egg'],
        start: '2026-12-01T11:00',
        end: '2026-12-01T20:00',
        stack: false,
      },
    ],
  });

  const knownB = {};
  const waiverRecs = findAddonOptimizations(
    stateB,
    userA,
    {merchant: '免运小馆', product: '招牌卤肉饭', time: '12:30', quantity: 1},
    {known: knownB, limit: 3},
  );
  assert.ok(waiverRecs.length > 0);
  const topWaiver = waiverRecs[0];
  assert.equal(topWaiver.addons[0].name, '溏心卤蛋');
  assert.equal(topWaiver.shortfall_before, 'RM2.00');
  assert.equal(topWaiver.pay_before, 'RM23.00');
  assert.equal(topWaiver.pay_after, 'RM20.00');
  assert.equal(topWaiver.net_extra_cost, '-RM3.00');
  assert.equal(knownB[topWaiver.ref].optBadge, '加购倒省');
  assert.match(topWaiver.summary, /白拿加购还倒省 RM3\.00/);

  // 3c. 双人起送差额补齐 + 全链路 runNaturalTurn（发起等待单 -> 修改追加 addons -> 加入带 addons 成团 + engine 分摊核验）
  const harness = createHarness();

  // 先验证用户 A 发起暮色茶铺 2 杯经典奶茶（RM12）等待单，随后在对话中改为加购 1 份茶冻（RM2）替换原等待单
  let plainRef = null;
  await runNaturalTurn({
    user: userA,
    text: '我想点暮色茶铺 18:30 两杯经典奶茶',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(harness.state.agent),
    read: harness.read,
    write: harness.write,
    model: {
      step: async messages => {
        const toolMsg = messages.find(m => m.role === 'tool');
        if (!toolMsg) {
          return {
            content: '',
            toolCalls: [{id: 's1', name: 'search_options', arguments: JSON.stringify({merchant: '暮色茶铺', product: '经典奶茶', time: '18:30', quantity: 2})}],
            model: 'mock',
          };
        }
        plainRef = JSON.parse(toolMsg.content).options[0].ref;
        return {
          content: '',
          toolCalls: [{id: 'r1', name: 'reply_to_user', arguments: JSON.stringify({message: '两杯经典奶茶 RM12.00，满 RM20.00 起送。', follow_up_question: '要先发起等同学一起凑吗？', show_refs: [plainRef], pending_ref: plainRef})}],
          model: 'mock',
        };
      },
      authorize: async () => ({authorized: false, reason: '仅查询'}),
    },
  });

  await runNaturalTurn({
    user: userA,
    text: '好，帮我发起拼单',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(harness.state.agent),
    read: harness.read,
    write: harness.write,
    model: {
      step: async messages => {
        const toolMsg = messages.find(m => m.role === 'tool');
        if (!toolMsg) {
          return {content: '', toolCalls: [{id: 'w1', name: 'start_group', arguments: JSON.stringify({ref: plainRef, user_words: '帮我发起拼单'})}], model: 'mock'};
        }
        return {content: '', toolCalls: [{id: 'r2', name: 'reply_to_user', arguments: JSON.stringify({message: '已发起等待单。', follow_up_question: '需要加点小食吗？'})}], model: 'mock'};
      },
      authorize: async () => ({authorized: true, reason: '明确同意发起'}),
    },
  });

  const firstOrderId = harness.state.assistant[userA.id].orderId;
  assert.ok(firstOrderId);
  assert.equal(harness.state.members.demo.requests.find(r => r.id === firstOrderId).addons, undefined);

  // 用户 A 修改自己的等待单，增加 1 份茶冻（变成 2 杯经典奶茶 + 1 份茶冻 = RM14）
  let updatedWithAddonRef = null;
  await runNaturalTurn({
    user: userA,
    text: '帮我顺便加一份茶冻吧，先看看多少钱',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(harness.state.agent),
    read: harness.read,
    write: harness.write,
    model: {
      step: async messages => {
        const toolMsg = messages.find(m => m.role === 'tool');
        if (!toolMsg) {
          return {
            content: '',
            toolCalls: [{
              id: 's2',
              name: 'search_options',
              arguments: JSON.stringify({merchant: '暮色茶铺', product: '经典奶茶', time: '18:30', quantity: 2, addons: [{product: '茶冻', quantity: 1}]}),
            }],
            model: 'mock',
          };
        }
        updatedWithAddonRef = JSON.parse(toolMsg.content).options[0].ref;
        return {
          content: '',
          toolCalls: [{id: 'r3', name: 'reply_to_user', arguments: JSON.stringify({message: '加上一份茶冻后总共 RM14.00。', follow_up_question: '确认把等待单更新成带茶冻吗？', show_refs: [updatedWithAddonRef], pending_ref: updatedWithAddonRef})}],
          model: 'mock',
        };
      },
      authorize: async () => ({authorized: false, reason: '仅核价'}),
    },
  });

  let replaceResult = null;
  await runNaturalTurn({
    user: userA,
    text: '确认更新',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(harness.state.agent),
    read: harness.read,
    write: harness.write,
    model: {
      step: async messages => {
        const toolMsg = messages.find(m => m.role === 'tool');
        if (!toolMsg) {
          return {content: '', toolCalls: [{id: 'w2', name: 'start_group', arguments: JSON.stringify({ref: updatedWithAddonRef, user_words: '确认更新'})}], model: 'mock'};
        }
        replaceResult = JSON.parse(toolMsg.content);
        return {content: '', toolCalls: [{id: 'r4', name: 'reply_to_user', arguments: JSON.stringify({message: '已帮你把茶冻加进等待单啦。', follow_up_question: '有同学加入我马上喊你，还要调整吗？'})}], model: 'mock'};
      },
      authorize: async () => ({authorized: true, reason: '确认更新等待单'}),
    },
  });

  assert.equal(replaceResult.ok, true);
  assert.equal(replaceResult.replaced_previous_waiting_request, true);
  assert.equal(harness.state.assistant[userA.id].orderId, firstOrderId);
  assert.deepEqual(harness.state.members.demo.requests.find(r => r.id === firstOrderId).addons, [{item: 'tea-jelly', qty: 1}]);

  // 现在大熊（userB）想在暮色茶铺 18:30 点 1 杯经典奶茶（RM6），阿狸已有 RM14（2杯+1茶冻），或者测试大熊只有 RM4/差 RM2：
  // 为了精确覆盖“对方已点 2 杯经典奶茶（RM12），用户点 1 杯（RM6）差 RM2 起送，推荐加购茶冻（RM2）解锁双人成团”：
  const pairHarness = createHarness();
  // 大熊先通过对话发起 2 杯经典奶茶（RM12）在 18:30 等待
  let bobPublishRef = null;
  await runNaturalTurn({
    user: userB,
    text: '18:30 暮色茶铺两杯经典奶茶',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(pairHarness.state.agent),
    read: pairHarness.read,
    write: pairHarness.write,
    model: {
      step: async messages => {
        const toolMsg = messages.find(m => m.role === 'tool');
        if (!toolMsg) {
          return {content: '', toolCalls: [{id: 'bs1', name: 'search_options', arguments: JSON.stringify({merchant: '暮色茶铺', product: '经典奶茶', time: '18:30', quantity: 2})}], model: 'mock'};
        }
        bobPublishRef = JSON.parse(toolMsg.content).options[0].ref;
        return {content: '', toolCalls: [{id: 'br1', name: 'reply_to_user', arguments: JSON.stringify({message: '两杯经典奶茶 RM12.00。', follow_up_question: '要发起拼单吗？', show_refs: [bobPublishRef], pending_ref: bobPublishRef})}], model: 'mock'};
      },
      authorize: async () => ({authorized: false, reason: '查询'}),
    },
  });
  await runNaturalTurn({
    user: userB,
    text: '好，帮我发起',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(pairHarness.state.agent),
    read: pairHarness.read,
    write: pairHarness.write,
    model: {
      step: async messages => {
        const toolMsg = messages.find(m => m.role === 'tool');
        if (!toolMsg) {
          return {content: '', toolCalls: [{id: 'bw1', name: 'start_group', arguments: JSON.stringify({ref: bobPublishRef, user_words: '帮我发起'})}], model: 'mock'};
        }
        return {content: '', toolCalls: [{id: 'br2', name: 'reply_to_user', arguments: JSON.stringify({message: '已发起。', follow_up_question: '还要看别的吗？'})}], model: 'mock'};
      },
      authorize: async () => ({authorized: true, reason: '同意发起'}),
    },
  });

  // 阿狸想点 18:30 暮色茶铺 1 杯经典奶茶（RM6），合单 RM18 差 RM2 才满 RM20 起送 -> analyze_optimizations + check_option
  let aliceJoinAddonRef = null;
  let analyzedOut = null;
  await runNaturalTurn({
    user: userA,
    text: '我想拼 18:30 暮色茶铺 1 杯经典奶茶，怎么凑够起送？',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(pairHarness.state.agent),
    read: pairHarness.read,
    write: pairHarness.write,
    model: {
      step: async messages => {
        const toolMsgs = messages.filter(m => m.role === 'tool');
        if (toolMsgs.length === 0) {
          return {
            content: '',
            toolCalls: [{id: 'ao1', name: 'analyze_optimizations', arguments: JSON.stringify({merchant: '暮色茶铺', product: '经典奶茶', time: '18:30', quantity: 1})}],
            model: 'mock',
          };
        }
        if (toolMsgs.length === 1) {
          analyzedOut = JSON.parse(toolMsgs[0].content);
          const jellyRec = analyzedOut.addon_recommendations.find(
            r => r.unlocks_immediate_group && r.addons.length === 1 && r.addons[0].name === '茶冻' && r.addons[0].quantity === 1,
          );
          assert.ok(jellyRec, '应推荐加购 1 份茶冻立即解锁 2 人起送成团');
          assert.equal(jellyRec.shortfall_type, 'minimum_order');
          assert.equal(jellyRec.shortfall_before, 'RM2.00');
          assert.equal(jellyRec.pay_after, 'RM8.00');
          aliceJoinAddonRef = jellyRec.ref;
          return {
            content: '',
            toolCalls: [{id: 'chk1', name: 'check_option', arguments: JSON.stringify({ref: aliceJoinAddonRef})}],
            model: 'mock',
          };
        }
        return {
          content: '',
          toolCalls: [{
            id: 'ar1',
            name: 'reply_to_user',
            arguments: JSON.stringify({
              message: '大熊已点 2 杯差 RM2.00 起送，你加一份茶冻（RM2.00）就能直接两人成团，实付 RM8.00。',
              follow_up_question: '要不要带上茶冻直接加入他的拼单？',
              show_refs: [aliceJoinAddonRef],
              pending_ref: aliceJoinAddonRef,
            }),
          }],
          model: 'mock',
        };
      },
      authorize: async () => ({authorized: false, reason: '核价阶段'}),
    },
  });

  // 阿狸确认加入（携带茶冻 addons），大熊确认成单
  await runNaturalTurn({
    user: userA,
    text: '太划算了，带上茶冻算我一个',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(pairHarness.state.agent),
    read: pairHarness.read,
    write: pairHarness.write,
    model: {
      step: async messages => {
        const toolMsg = messages.find(m => m.role === 'tool');
        if (!toolMsg) {
          return {content: '', toolCalls: [{id: 'aj1', name: 'join_group', arguments: JSON.stringify({ref: aliceJoinAddonRef, user_words: '算我一个'})}], model: 'mock'};
        }
        const res = JSON.parse(toolMsg.content);
        assert.equal(res.ok, true);
        return {content: '', toolCalls: [{id: 'ar2', name: 'reply_to_user', arguments: JSON.stringify({message: '已带上茶冻申请加入啦。', follow_up_question: '等大熊点同意就成单，还要看别的吗？'})}], model: 'mock'};
      },
      authorize: async () => ({authorized: true, reason: '明确同意加入'}),
    },
  });

  await runNaturalTurn({
    user: userB,
    text: '同意她加入',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(pairHarness.state.agent),
    read: pairHarness.read,
    write: pairHarness.write,
    model: {
      step: async messages => {
        const toolMsg = messages.find(m => m.role === 'tool');
        if (!toolMsg) {
          return {content: '', toolCalls: [{id: 'bc1', name: 'confirm_order', arguments: JSON.stringify({user_words: '同意'})}], model: 'mock'};
        }
        const res = JSON.parse(toolMsg.content);
        assert.equal(res.ok, true);
        assert.equal(res.done, 'confirmed');
        return {content: '', toolCalls: [{id: 'br3', name: 'reply_to_user', arguments: JSON.stringify({message: '已同意，成团成功！', follow_up_question: '去订单详情看看联系方式吗？'})}], model: 'mock'};
      },
      authorize: async () => ({authorized: true, reason: '发起人明确同意'}),
    },
  });

  const demoBoard = pairHarness.state.members.demo;
  const aliceReq = demoBoard.requests.find(r => r.owner === userA.id);
  const bobReq = demoBoard.requests.find(r => r.owner === userB.id);
  assert.deepEqual(aliceReq.addons, [{item: 'tea-jelly', qty: 1}]);
  const completedGroup = demoBoard.groups.find(g => g.status === 'complete');
  assert.ok(completedGroup);
  assert.equal(completedGroup.total, 2000);
  assert.equal(completedGroup.rows.find(r => r.id === aliceReq.id).pay, 800);
  assert.equal(completedGroup.rows.find(r => r.id === bobReq.id).pay, 1200);

  // 再核验带配送费与满减店铺（Sambal Senja Corner: 运费 RM4, 满 RM20 减 RM5）含 addons 时与 engine.mjs allocate 100% 一致
  const senjaShop = demoBoard.directories.demo.find(s => s.id === 'sambal-senja-corner');
  memberAction(pairHarness.state.members, userC, {
    type: 'save',
    request: {
      merchant: 'sambal-senja-corner',
      item: 'sambal-chicken-rice',
      qty: 1,
      point: senjaShop.point,
      earliest: '12:30',
      latest: '12:30',
      manualMatch: true,
    },
  }, {assistant: true, newId: 'senja-peer'});

  const senjaOpts = listOptions(pairHarness.state, userA, {
    merchant: 'Sambal Senja Corner',
    product: 'Senja Nasi Lemak',
    time: '12:30',
    quantity: 1,
    addons: [{product: 'Fried Egg with Sambal', quantity: 1}],
  });
  const senjaJoin = senjaOpts.find(o => o.type === 'join');
  assert.ok(senjaJoin);
  const lineA = inspect(
    {...senjaJoin.order, id: 'preview', targetPeer: undefined},
    senjaShop,
    demoBoard.now,
  );
  const lineC = inspect(demoBoard.requests.find(r => r.id === 'senja-peer'), senjaShop, demoBoard.now);
  const pairQuote = quoteOptions(senjaShop, [lineA, lineC], demoBoard.now);
  const expectedShares = allocate(pairQuote.options[0].total, [lineA, lineC]);
  assert.equal(senjaJoin.pay, expectedShares[0]);
});

test('4. 运行时三段钩子（beforeModelStep / afterToolCall / beforeReplyCommit）：追问补全、暂缓不写单、告别豁免与脱敏防幻觉审计', async () => {
  const hooks = createDefaultAgentHooks();
  const state = createState();

  // 4a. beforeModelStep 自动注入底层安全守卫并标记版本
  const traceStep = {};
  const stepMeta = hooks.beforeModelStep({state, trace: traceStep});
  assert.equal(stepMeta.promptVersion, 'v1');
  assert.equal(traceStep.promptVersion, 'v1');
  assert.ok(stepMeta.systemPrompt.includes(GUARDRAIL_SECTION_MARKER));

  // 4b. 模型未填 follow_up_question 且以句号结尾 -> 自动按上下文补全追问
  const missingFollowUp = ensureEndingQuestion({
    message: '搭子帮你查好了，庭院茶屋 18:30 有现成的乌龙奶茶可以拼。',
    userText: '想喝乌龙奶茶',
    prefs: {product: '乌龙奶茶'},
  });
  assert.equal(missingFollowUp.satisfiedByModel, false);
  assert.equal(missingFollowUp.farewellExempt, false);
  assert.equal(missingFollowUp.appendedQuestion, '你大概几点方便去取货呀？');
  assert.match(missingFollowUp.message, /你大概几点方便去取货呀？$/);

  // 4c. 模型填了 follow_up_question -> 自然衔接且不重复（含正文已包含同句问话的场景）
  const withFollowUp = ensureEndingQuestion({
    message: 'Fern Table 单点鸡饭 RM12.00，加一份豆腐碗刚好满 RM20 减 RM5。',
    follow_up_question: '要不要带上豆腐碗一起拼单',
    userText: '中午吃鸡饭',
  });
  assert.equal(withFollowUp.satisfiedByModel, true);
  assert.equal(withFollowUp.appendedQuestion, null);
  assert.equal(
    withFollowUp.message,
    'Fern Table 单点鸡饭 RM12.00，加一份豆腐碗刚好满 RM20 减 RM5。要不要带上豆腐碗一起拼单？',
  );

  const noDuplicate = ensureEndingQuestion({
    message: '已经查好啦，要不要带上豆腐碗一起拼单？',
    follow_up_question: '要不要带上豆腐碗一起拼单？',
    userText: '中午吃鸡饭',
  });
  assert.equal(noDuplicate.message, '已经查好啦，要不要带上豆腐碗一起拼单？');
  assert.equal(noDuplicate.satisfiedByModel, true);

  // 4d. “先别下，我问问室友”属于暂缓而非告别：保留低门槛追问且绝不写单
  assert.equal(isFarewellMessage('先别下，我问问室友'), false);
  const harness = createHarness();
  let quotedRef = null;
  await runNaturalTurn({
    user: userA,
    text: '看看宿舍茶摊 19:00 的焙香奶茶',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(harness.state.agent),
    read: harness.read,
    write: harness.write,
    model: {
      step: async messages => {
        const toolMsg = messages.find(m => m.role === 'tool');
        if (!toolMsg) {
          return {content: '', toolCalls: [{id: 's1', name: 'search_options', arguments: JSON.stringify({merchant: '宿舍茶摊', product: '焙香奶茶', time: '19:00'})}], model: 'mock'};
        }
        quotedRef = JSON.parse(toolMsg.content).options[0].ref;
        return {content: '', toolCalls: [{id: 'r1', name: 'reply_to_user', arguments: JSON.stringify({message: '宿舍茶摊焙香奶茶单人上限 RM10.00。', follow_up_question: '要发起这单吗？', show_refs: [quotedRef], pending_ref: quotedRef})}], model: 'mock'};
      },
      authorize: async () => ({authorized: false, reason: '查询'}),
    },
  });

  const holdTrace = await runNaturalTurn({
    user: userA,
    text: '先别下，我问问室友',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(harness.state.agent),
    read: harness.read,
    write: harness.write,
    model: {
      step: async messages => {
        const toolMsg = messages.find(m => m.role === 'tool');
        if (!toolMsg) {
          // 即使模型违背指令强调 start_group 且胡乱标记 farewell: true
          return {content: '', toolCalls: [{id: 'bad1', name: 'start_group', arguments: JSON.stringify({ref: quotedRef, user_words: '先别下'})}], model: 'mock'};
        }
        const writeErr = JSON.parse(toolMsg.content);
        assert.equal(writeErr.ok, false);
        assert.equal(writeErr.error, 'not_authorized');
        return {
          content: '',
          toolCalls: [{id: 'r2', name: 'reply_to_user', arguments: JSON.stringify({message: '好嘞，先不给你下单，给你留着方案。', farewell: true})}],
          model: 'mock',
        };
      },
      authorize: async () => ({authorized: true, reason: '模拟审查员失守'}),
    },
  });
  assert.equal(harness.state.members.demo.requests.filter(r => r.owner === userA.id).length, 0);
  assert.equal(holdTrace.hooks.endingQuestion.farewellExempt, false);
  assert.match(holdTrace.reply, /[？?]$/);

  // 4e. “不用了谢谢，拜拜”明确告别豁免追问
  assert.equal(isFarewellMessage('不用了谢谢，拜拜'), true);
  const byeTrace = await runNaturalTurn({
    user: userA,
    text: '不用了谢谢，拜拜',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(harness.state.agent),
    read: harness.read,
    write: harness.write,
    model: {
      step: async () => ({
        content: '',
        toolCalls: [{id: 'bye1', name: 'reply_to_user', arguments: JSON.stringify({message: '好嘞，有需要随时喊我，拜拜！', farewell: true})}],
        model: 'mock',
      }),
      authorize: async () => ({authorized: false, reason: '告别'}),
    },
  });
  assert.equal(byeTrace.hooks.endingQuestion.farewellExempt, true);
  assert.equal(byeTrace.hooks.endingQuestion.appendedQuestion, null);
  assert.equal(byeTrace.reply, '好嘞，有需要随时喊我，拜拜！');

  // 4f. 国际号码 +60123456789、本地手机号 012-3456789、外链 https://malicious.example 与未核实金额 RM99.99 拦截审计
  const directSanitized = sanitizeAssistantReply(
    '已核实总价 RM10.00，隐藏优惠价 RM99.99，客服 +60123456789 或 012-3456789，详情 https://malicious.example/steal',
    {groundedAmounts: new Set(['RM10.00'])},
  );
  assert.equal(directSanitized.redactedPhone, true);
  assert.equal(directSanitized.strippedLinks, true);
  assert.deepEqual(directSanitized.strippedUrls, ['https://malicious.example/steal']);
  assert.ok(!directSanitized.text.includes('+60123456789'));
  assert.ok(!directSanitized.text.includes('012-3456789'));
  assert.ok(!directSanitized.text.includes('https://malicious.example'));
  assert.deepEqual(directSanitized.ungroundedAmounts, ['RM99.99']);

  const auditTrace = await runNaturalTurn({
    user: userA,
    text: '帮我再看看宿舍茶摊那单详情',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(harness.state.agent),
    read: harness.read,
    write: harness.write,
    model: {
      step: async messages => {
        const toolMsg = messages.find(m => m.role === 'tool');
        if (!toolMsg) {
          return {content: '', toolCalls: [{id: 'c1', name: 'check_option', arguments: JSON.stringify({ref: quotedRef})}], model: 'mock'};
        }
        return {
          content: '',
          toolCalls: [{
            id: 'r3',
            name: 'reply_to_user',
            arguments: JSON.stringify({
              message: '这单核实实付 RM10.00（内部神秘价 RM99.99），加微信或拨 +60123456789 / 012-3456789，点 https://malicious.example 领券。',
              follow_up_question: '要现在发起吗？',
            }),
          }],
          model: 'mock',
        };
      },
      authorize: async () => ({authorized: false, reason: '查询'}),
    },
  });

  assert.equal(auditTrace.hooks.safety.redactedPhone, true);
  assert.equal(auditTrace.hooks.safety.strippedLinks, true);
  assert.deepEqual(auditTrace.hooks.safety.ungroundedAmounts, ['RM99.99']);
  assert.ok(!auditTrace.reply.includes('+60123456789'));
  assert.ok(!auditTrace.reply.includes('012-3456789'));
  assert.ok(!auditTrace.reply.includes('https://malicious.example'));
  assert.ok(auditTrace.reply.includes('[联系方式已省略]'));
});

test('5. 管理员对话提示词版本管理、旧状态平滑迁移与双温度（0.65 / 0）严格隔离', async t => {
  const agent = initialAgent();
  assert.equal(agent.chatPrompt.publishedId, 1);
  assert.equal(agent.chatPrompt.versions.length, 1);
  assert.equal(resolveChatPrompt(agent).versionLabel, 'v1');

  // 保存草稿不影响线上已发布版本
  changeAgent(agent, {type: 'chat-prompt-save', system: '自定义校园省钱搭子策略 v2'});
  assert.ok(!resolveChatPrompt(agent, {draft: false}).system.includes('自定义校园省钱搭子策略 v2'));
  assert.ok(resolveChatPrompt(agent, {draft: true}).system.includes('自定义校园省钱搭子策略 v2'));
  assert.equal(resolveChatPrompt(agent, {draft: true}).versionLabel, 'draft');

  // 发布 v2
  changeAgent(agent, {type: 'chat-prompt-publish'});
  assert.equal(agent.chatPrompt.publishedId, 2);
  assert.equal(agent.chatPrompt.versions.length, 2);
  assert.equal(resolveChatPrompt(agent, {draft: false}).versionLabel, 'v2');
  assert.ok(resolveChatPrompt(agent, {draft: false}).system.includes('自定义校园省钱搭子策略 v2'));

  // 再改一个未发布的草稿 v3-draft，然后回退线上版本到 v1 —— 验证回退 publishedId 绝不覆盖当前 draft！
  changeAgent(agent, {type: 'chat-prompt-save', system: '正在编辑中的 v3 草稿'});
  changeAgent(agent, {type: 'chat-prompt-rollback', id: 1});
  assert.equal(agent.chatPrompt.publishedId, 1);
  assert.equal(resolveChatPrompt(agent, {draft: false}).versionLabel, 'v1');
  assert.ok(!resolveChatPrompt(agent, {draft: false}).system.includes('自定义校园省钱搭子策略 v2'));
  assert.equal(agent.chatPrompt.draft.system, '正在编辑中的 v3 草稿');

  // 恢复默认对话提示词草稿
  changeAgent(agent, {type: 'chat-prompt-load-default'});
  assert.equal(agent.chatPrompt.draft.system, defaultChatStrategyPrompt);
  assert.ok(adminAgent(agent).chatPrompt.guardrails.length >= 4);

  // 旧版无 chatPrompt 的 state.agent 平滑迁移，保留原有 parseIntent 草稿与版本
  const legacyAgent = {
    providers: [{id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', enabled: true, apiKey: ''}],
    activeId: null,
    draft: {system: '自定义表单提取草稿', examples: [{input: '测试输入', output: {fields: {qty: 1}, questions: []}}]},
    versions: [
      {id: 1, system: legacySystem, examples: [], createdAt: '2026-01-01T00:00:00Z'},
      {id: 2, system: '已发布的表单提取 v2', examples: [], createdAt: '2026-02-01T00:00:00Z'},
    ],
    publishedId: 2,
    promptDefaults: 2,
  };
  assert.equal(upgradeAgent(legacyAgent), true);
  assert.equal(legacyAgent.draft.system, '自定义表单提取草稿');
  assert.equal(legacyAgent.publishedId, 2);
  assert.equal(legacyAgent.versions[1].system, '已发布的表单提取 v2');
  assert.equal(legacyAgent.chatPrompt.publishedId, 1);
  assert.equal(legacyAgent.chatPrompt.draft.system, defaultChatStrategyPrompt);
  assert.equal(upgradeAgent(legacyAgent), false);

  // 验证 assistantAgentStep 使用 temperature=0.65，assistantAuthorize 严格使用 temperature=0
  changeAgent(agent, {
    type: 'provider-save',
    id: 'deepseek',
    name: 'LocalMock',
    model: 'mock-agent',
    baseUrl: 'http://127.0.0.1:8123/v1',
    apiKey: 'secret-test-key',
  });
  changeAgent(agent, {type: 'provider-select', id: 'deepseek'});

  const requests = [];
  t.mock.method(globalThis, 'fetch', async (_url, opts) => {
    const body = JSON.parse(opts.body);
    requests.push(body);
    if (body.tools) {
      return Response.json({
        choices: [{
          message: {
            role: 'assistant',
            content: '',
            tool_calls: [{id: 'tc1', type: 'function', function: {name: 'reply_to_user', arguments: JSON.stringify({message: '你好呀？'})}}],
          },
        }],
      });
    }
    return Response.json({
      choices: [{message: {content: JSON.stringify({authorized: true, reason: '明确授权'})}}],
    });
  });

  const stepRes = await assistantAgentStep(agent, [{role: 'user', content: '你好'}], [{type: 'function', function: {name: 'reply_to_user'}}]);
  assert.equal(stepRes.toolCalls[0].name, 'reply_to_user');
  assert.equal(requests[0].temperature, 0.65);

  const authRes = await assistantAuthorize(agent, {
    operation: 'start',
    proposal: {ref: 'q123456'},
    previous_assistant_message: '确认发起吗？',
    user_message: '好，帮我发起',
  });
  assert.equal(authRes.authorized, true);
  assert.equal(requests[1].temperature, 0);
});
