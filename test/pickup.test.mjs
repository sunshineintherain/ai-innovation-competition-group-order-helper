import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {seed} from '../board.mjs';
import {evaluate} from '../engine.mjs';
import {initialBoard, memberAction, syncMemberCatalog} from '../member-board.mjs';
import {runNaturalTurn, syncNatural, orderStatus, ensureDraft} from '../natural-assistant.mjs';
import {resolveChatPrompt, initialAgent} from '../agent.mjs';

const userA = {id: 'u-alice', name: '阿狸', role: 'user', whatsappBound: true};
const userB = {id: 'u-bob', name: '大熊', role: 'user', whatsappBound: true};

const merchant = {
  id: 'pickup-tea',
  name: '取餐测试茶铺',
  demo: true,
  point: '取餐测试茶铺柜台',
  open: '12:00',
  close: '20:00',
  cutoff: '19:30',
  prep: 5,
  fee: 300,
  items: [{id: 'tea', name: '测试奶茶', price: 650}],
  offers: [],
};

const requestBase = {
  merchant: 'pickup-tea',
  item: 'tea',
  qty: 1,
  point: '取餐测试茶铺柜台',
  earliest: '18:30',
  latest: '18:30',
};

const engineNow = '2026-12-01T12:00';

function createHarness() {
  const legacy = seed();
  let state = {
    legacy,
    accounts: [],
    members: initialBoard(legacy),
    agent: initialAgent(),
    assistant: {},
  };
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

test('1. 引擎：主动认领只派活不补贴；平台补贴只在「本来没人愿意」时生效', () => {
  const plain = evaluate({
    merchants: [merchant],
    requests: [
      {...requestBase, id: 'r1', owner: 'u1', alias: '阿狸', date: '2026-12-01'},
      {...requestBase, id: 'r2', owner: 'u2', alias: '大熊', date: '2026-12-01'},
    ],
    now: engineNow,
  });
  assert.equal(plain.groups.length, 1);
  assert.equal(plain.groups[0].total, 1600);
  assert.equal(plain.groups[0].runner, undefined);
  assert.deepEqual(plain.groups[0].rows.map(row => row.pay), [800, 800]);

  // 主动认领：记下取餐人，配送费照旧大家一起分
  const proactive = evaluate({
    merchants: [merchant],
    requests: [
      {...requestBase, id: 'r1', owner: 'u1', alias: '阿狸', date: '2026-12-01', willPickup: true},
      {...requestBase, id: 'r2', owner: 'u2', alias: '大熊', date: '2026-12-01'},
    ],
    now: engineNow,
  });
  assert.equal(proactive.groups[0].runner, 'r1');
  assert.equal(proactive.groups[0].feeSubsidy, undefined);
  assert.deepEqual(proactive.groups[0].rows.map(row => row.pay), [800, 800]);
  assert.equal(proactive.groups[0].total, 1600);

  // 平台补贴请人：取餐人这一单不分摊配送费，其他人金额不变
  const incentivized = evaluate({
    merchants: [merchant],
    requests: [
      {...requestBase, id: 'r1', owner: 'u1', alias: '阿狸', date: '2026-12-01', willPickup: true, pickupIncentive: true},
      {...requestBase, id: 'r2', owner: 'u2', alias: '大熊', date: '2026-12-01'},
    ],
    now: engineNow,
  });
  const group = incentivized.groups[0];
  assert.equal(group.runner, 'r1');
  assert.equal(group.feeSubsidy, 150);
  assert.equal(group.rows.find(row => row.id === 'r1').pay, 650);
  assert.equal(group.rows.find(row => row.id === 'r2').pay, 800);
  assert.equal(group.total, 1450);
  assert.equal(group.total, group.rows.reduce((sum, row) => sum + row.pay, 0));
});

test('2. 看板：取餐意愿只接受布尔值；主动认领后成团不产生补贴', () => {
  const harness = createHarness();
  syncMemberCatalog(harness.state.members, merchant);

  assert.throws(
    () => memberAction(harness.state.members, userA, {
      type: 'save',
      request: {...requestBase, willPickup: 'yes'},
    }, {assistant: true, newId: 'req-a'}),
    /取餐意愿/,
  );

  memberAction(harness.state.members, userA, {
    type: 'save',
    request: {...requestBase, willPickup: true},
  }, {assistant: true, newId: 'req-a'});
  assert.equal(harness.state.members.demo.requests.find(r => r.id === 'req-a').willPickup, true);

  memberAction(harness.state.members, userB, {
    type: 'save',
    request: {...requestBase},
  }, {assistant: true, newId: 'req-b'});

  const group = harness.state.members.demo.groups.find(g => g.ids.includes('req-a'));
  assert.ok(group);
  assert.equal(group.status, 'complete');
  assert.equal(group.runner, 'req-a');
  assert.equal(group.feeSubsidy, undefined);
  assert.deepEqual(group.rows.map(row => row.pay), [800, 800]);
  assert.equal(group.total, 1600);
});

test('3. 看板：本来没人愿意、成单后才有人认领时，平台按配送费份额报销且不改任何金额', () => {
  const harness = createHarness();
  syncMemberCatalog(harness.state.members, merchant);

  memberAction(harness.state.members, userA, {
    type: 'save',
    request: {...requestBase},
  }, {assistant: true, newId: 'req-a'});
  memberAction(harness.state.members, userB, {
    type: 'save',
    request: {...requestBase},
  }, {assistant: true, newId: 'req-b'});

  const settled = harness.state.members.demo.groups.find(g => g.status === 'complete');
  assert.ok(settled);
  assert.equal(settled.runner, undefined);
  const paysBefore = settled.rows.map(row => row.pay);

  memberAction(harness.state.members, userB, {type: 'pickup-volunteer', id: 'req-b'});

  const after = harness.state.members.demo.groups.find(g => g.status === 'complete');
  assert.equal(after.runner, 'req-b');
  assert.equal(after.pickupRebate, 150);
  assert.equal(after.feeSubsidy, undefined);
  assert.deepEqual(after.rows.map(row => row.pay), paysBefore);
  assert.equal(harness.state.members.demo.requests.find(r => r.id === 'req-b').willPickup, true);
});

test('4. 看板：还没成单时有人接手取餐，平台补贴生效且只影响取餐人', () => {
  const harness = createHarness();
  syncMemberCatalog(harness.state.members, merchant);

  // awaitHost 让这一单停在「等发起人确认」，不会自动成单
  memberAction(harness.state.members, userA, {
    type: 'save',
    request: {...requestBase, awaitHost: true},
  }, {assistant: true, newId: 'req-a'});
  memberAction(harness.state.members, userB, {
    type: 'save',
    request: {...requestBase},
  }, {assistant: true, newId: 'req-b'});

  const pending = harness.state.members.demo.groups.find(g => g.ids.includes('req-a'));
  assert.ok(pending);
  assert.equal(pending.status, 'proposed');
  assert.equal(pending.runner, undefined);
  assert.equal(pending.feeSubsidy, undefined);

  memberAction(harness.state.members, userB, {type: 'pickup-volunteer', id: 'req-b'});

  const after = harness.state.members.demo.groups.find(g => g.ids.includes('req-a'));
  assert.equal(after.runner, 'req-b');
  assert.equal(after.feeSubsidy, 150);
  assert.equal(after.rows.find(row => row.id === 'req-a').pay, 800);
  assert.equal(after.rows.find(row => row.id === 'req-b').pay, 650);
  assert.equal(after.total, 1450);
  assert.equal(harness.state.members.demo.requests.find(r => r.id === 'req-b').pickupIncentive, true);
});

test('5. 助手：claim_pickup 把取餐意愿写进自己的订单；明确拒绝时记下不再追问', async () => {
  const harness = createHarness();
  syncMemberCatalog(harness.state.members, merchant);
  memberAction(harness.state.members, userA, {
    type: 'save',
    request: {...requestBase},
  }, {assistant: true, newId: 'req-a'});
  ensureDraft(harness.state, userA).draft.orderId = 'req-a';

  const claimModel = {
    step: async messages => {
      const toolMsg = messages.find(m => m.role === 'tool');
      if (!toolMsg) {
        return {
          content: '',
          toolCalls: [{id: 'c1', name: 'claim_pickup', arguments: JSON.stringify({willing: true, user_words: '我来帮忙拿'})}],
          model: 'mock',
        };
      }
      return {
        content: '',
        toolCalls: [{id: 'r1', name: 'reply_to_user', arguments: JSON.stringify({message: '行，这单你去拿。', follow_up_question: '还有想拼的吗？'})}],
        model: 'mock',
      };
    },
    authorize: async () => ({authorized: true, reason: '用户明确答应'}),
  };

  await runNaturalTurn({
    user: userA,
    text: '这单我来帮忙拿',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(harness.state.agent),
    read: harness.read,
    write: harness.write,
    model: claimModel,
  });

  assert.equal(harness.state.members.demo.requests.find(r => r.id === 'req-a').willPickup, true);
  assert.equal(harness.state.assistant[userA.id].willPickup, true);

  const declineModel = {
    step: async messages => {
      const toolMsg = messages.find(m => m.role === 'tool');
      if (!toolMsg) {
        return {
          content: '',
          toolCalls: [{id: 'c2', name: 'claim_pickup', arguments: JSON.stringify({willing: false, user_words: '我今天不方便'})}],
          model: 'mock',
        };
      }
      return {
        content: '',
        toolCalls: [{id: 'r2', name: 'reply_to_user', arguments: JSON.stringify({message: '好，那这单你自己去拿。', follow_up_question: '还要看点别的吗？'})}],
        model: 'mock',
      };
    },
    authorize: async () => ({authorized: true, reason: '用户明确拒绝'}),
  };

  await runNaturalTurn({
    user: userA,
    text: '我今天不方便',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(harness.state.agent),
    read: harness.read,
    write: harness.write,
    model: declineModel,
  });

  assert.equal(harness.state.assistant[userA.id].pickupDeclined, true);
  assert.equal(harness.state.assistant[userA.id].willPickup, false);
});

test('6. 上下文：订单状态带取餐信息；成单后没人认领时通知同学去认领', () => {
  const harness = createHarness();
  syncMemberCatalog(harness.state.members, merchant);
  ensureDraft(harness.state, userA);
  ensureDraft(harness.state, userB);

  memberAction(harness.state.members, userA, {
    type: 'save',
    request: {...requestBase},
  }, {assistant: true, newId: 'req-a'});
  memberAction(harness.state.members, userB, {
    type: 'save',
    request: {...requestBase},
  }, {assistant: true, newId: 'req-b'});

  const status = orderStatus(harness.state, userA.id, 'req-a');
  assert.equal(status.state, 'complete');
  assert.equal(status.pickupNeeded, true);
  assert.equal(status.pickupRunner, null);
  assert.deepEqual(status.pickupMembers, ['阿狸', '大熊']);

  // 助手的对话草稿记下各自订单后，状态变化会推送到对方聊天里
  harness.state.assistant[userA.id].orderId = 'req-a';
  harness.state.assistant[userB.id].orderId = 'req-b';
  syncNatural(harness.state, userA.id);

  const notices = harness.state.assistant[userB.id].history.filter(entry => entry.role === 'notice');
  assert.ok(
    notices.some(entry => /拿回来|愿意帮忙|取餐/.test(entry.text)),
    '应提示同学认领取餐，实际通知：' + notices.map(entry => entry.text).join(' | '),
  );
});
