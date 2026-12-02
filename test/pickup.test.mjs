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

test('1. 引擎：取餐人这一单不分摊配送费，其他成员金额不变，组内记录取餐人与取餐补贴', () => {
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

  const picked = evaluate({
    merchants: [merchant],
    requests: [
      {...requestBase, id: 'r1', owner: 'u1', alias: '阿狸', date: '2026-12-01', willPickup: true},
      {...requestBase, id: 'r2', owner: 'u2', alias: '大熊', date: '2026-12-01'},
    ],
    now: engineNow,
  });
  const group = picked.groups[0];
  assert.equal(group.runner, 'r1');
  assert.equal(group.feeSubsidy, 150);
  assert.equal(group.rows.find(row => row.id === 'r1').pay, 650);
  assert.equal(group.rows.find(row => row.id === 'r2').pay, 800);
  assert.equal(group.total, 1450);
  // 补贴只是平台少收的部分，成员合计与实际收款一致
  assert.equal(group.total, group.rows.reduce((sum, row) => sum + row.pay, 0));
});

test('2. 看板：取餐意愿只接受布尔值，认领后成团按取餐人免配送费分摊', () => {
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
  assert.equal(group.feeSubsidy, 150);
  assert.equal(group.rows.find(row => row.id === 'req-a').pay, 650);
  assert.equal(group.rows.find(row => row.id === 'req-b').pay, 800);
  assert.equal(group.total, 1450);
});

test('3. 看板：已成一单的拼单再有人认领时不改动任何金额，只登记取餐人', () => {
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
  assert.equal(after.feeSubsidy, undefined);
  assert.deepEqual(after.rows.map(row => row.pay), paysBefore);
  assert.equal(harness.state.members.demo.requests.find(r => r.id === 'req-b').willPickup, true);
});

test('4. 助手：claim_pickup 把取餐意愿写进自己的订单；明确拒绝时记下不再追问', async () => {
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
        toolCalls: [{id: 'r1', name: 'reply_to_user', arguments: JSON.stringify({message: '行，这单你去拿，你不用分摊配送费。', follow_up_question: '还有想拼的吗？'})}],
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

test('5. 上下文：订单状态带取餐信息；成单后没人认领时通知同学去认领', () => {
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
