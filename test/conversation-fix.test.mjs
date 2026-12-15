import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {seed} from '../board.mjs';
import {initialBoard, memberAction, syncMemberCatalog} from '../member-board.mjs';
import {runNaturalTurn} from '../natural-assistant.mjs';
import {resolveChatPrompt, initialAgent} from '../agent.mjs';

const userA = {id: 'u-alice', name: '阿狸', role: 'user', whatsappBound: true};
const userB = {id: 'u-bob', name: '大熊', role: 'user', whatsappBound: true};

const merchant = {
  id: 'chat-tea',
  name: '对话测试茶铺',
  demo: true,
  point: '对话测试茶铺柜台',
  open: '12:00',
  close: '20:00',
  cutoff: '19:30',
  prep: 5,
  fee: 300,
  items: [{id: 'tea', name: '测试奶茶', price: 650}],
  offers: [],
};

const requestBase = {
  merchant: 'chat-tea',
  item: 'tea',
  qty: 1,
  point: '对话测试茶铺柜台',
  earliest: '18:30',
  latest: '18:30',
  dorm: 'LY1',
  willPickup: false,
};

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
        state = next;
      }
      return out.result;
    },
  };
}

function harnessWithWaitingPeer() {
  const harness = createHarness();
  syncMemberCatalog(harness.state.members, merchant);
  // 小博先开了单，组里有人在等，小艾就能搜到「加入已有拼单」的报价
  memberAction(harness.state.members, userB, {
    type: 'save',
    request: {...requestBase},
  }, {assistant: true, newId: 'req-b'});
  return harness;
}

const searchArgs = JSON.stringify({
  merchant: '对话测试茶铺',
  product: '测试奶茶',
  time: '18:30',
  quantity: 1,
});

test('1. 报价只写在正文里（中文数字）也算已展示：下一轮「同意」能直接加入', async () => {
  const harness = harnessWithWaitingPeer();

  const quoteModel = {
    step: async messages => {
      const toolMsg = messages.find(m => m.role === 'tool');
      if (!toolMsg) {
        return {
          content: '',
          toolCalls: [{id: 'c1', name: 'search_options', arguments: searchArgs}],
          model: 'mock',
        };
      }
      // 模型只在话里报了价，没挂 show_refs 报价卡
      return {
        content: '',
        toolCalls: [{
          id: 'r1',
          name: 'reply_to_user',
          arguments: JSON.stringify({message: '对话测试茶铺的测试奶茶，你加入付八块，要我加上吗？'}),
        }],
        model: 'mock',
      };
    },
    authorize: async () => ({authorized: true, reason: '用户明确同意'}),
  };

  await runNaturalTurn({
    user: userA,
    text: '我也想喝对话测试茶铺的测试奶茶，18:30 取',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(harness.state.agent),
    read: harness.read,
    write: harness.write,
    model: quoteModel,
  });

  const draft = harness.state.assistant[userA.id];
  const joinOption = Object.values(draft.known).find(option => option.type === 'join');
  assert.ok(joinOption, '应搜到加入已有拼单的报价');
  assert.ok(
    draft.presented.includes(joinOption.ref),
    '正文里报了价就该算已展示，实际 presented：' + JSON.stringify(draft.presented),
  );
  const lastReply = draft.history.filter(entry => entry.role === 'assistant').at(-1);
  assert.ok(
    (lastReply.cards ?? []).some(card => card.ref === joinOption.ref),
    '正文里报了价就应该把报价卡补出来',
  );

  // 用户核对宿舍和取餐意愿后提交，正文报价应仍可直接使用。
  await runNaturalTurn({
    user: userA,
    messageId: randomUUID(),
    action: {op: 'select', ref: joinOption.ref},
    promptConfig: resolveChatPrompt(harness.state.agent),
    read: harness.read,
    write: harness.write,
  });
  const trace = await runNaturalTurn({
    user: userA,
    text: '同意，算我一个',
    messageId: randomUUID(),
    action: {op: 'join', ref: joinOption.ref, checkout: {
      time: joinOption.time, point: joinOption.point,
      deliveryClass: joinOption.deliveryClass, dorm: 'LY1', willPickup: false,
    }},
    requireCheckout: true,
    promptConfig: resolveChatPrompt(harness.state.agent),
    read: harness.read,
    write: harness.write,
  });

  const joinStep = trace.steps.find(step => step.tool === 'join_group');
  assert.ok(joinStep, '应调用 join_group，实际步骤：' + JSON.stringify(trace.steps.map(s => s.tool)));
  assert.ok(
    String(joinStep.result).includes('"ok":true'),
    '加入应成功，实际返回：' + joinStep.result,
  );
});

test('2. 内部标注（[报价卡：…]）不会漏到给用户看的回复里', async () => {
  const harness = harnessWithWaitingPeer();

  const leakyModel = {
    step: async messages => {
      const toolMsg = messages.find(m => m.role === 'tool');
      if (!toolMsg) {
        return {
          content: '',
          toolCalls: [{id: 'c1', name: 'search_options', arguments: searchArgs}],
          model: 'mock',
        };
      }
      return {
        content: '',
        toolCalls: [{
          id: 'r1',
          name: 'reply_to_user',
          arguments: JSON.stringify({message: '对话测试茶铺的测试奶茶，加入付 RM8.00。[报价卡：qabc12 对话测试茶铺 测试奶茶]'}),
        }],
        model: 'mock',
      };
    },
    authorize: async () => ({authorized: true, reason: '用户明确同意'}),
  };

  await runNaturalTurn({
    user: userA,
    text: '我也想喝对话测试茶铺的测试奶茶，18:30 取',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(harness.state.agent),
    read: harness.read,
    write: harness.write,
    model: leakyModel,
  });

  const lastReply = harness.state.assistant[userA.id].history
    .filter(entry => entry.role === 'assistant')
    .at(-1);
  assert.ok(!lastReply.text.includes('报价卡'), '内部标注漏给用户了：' + lastReply.text);
  assert.ok(lastReply.text.includes('RM8.00'), '正文金额应保留：' + lastReply.text);
});

test('3. 模型把本轮查询次数用完时，用已查到的报价回话而不是报错', async () => {
  const harness = harnessWithWaitingPeer();

  const stuckModel = {
    step: async messages => ({
      content: '',
      toolCalls: [{id: 'c' + messages.length, name: 'search_options', arguments: searchArgs}],
      model: 'mock',
    }),
    authorize: async () => ({authorized: false, reason: '仅查询'}),
  };

  const trace = await runNaturalTurn({
    user: userA,
    text: '我也想喝对话测试茶铺的测试奶茶，18:30 取',
    messageId: randomUUID(),
    promptConfig: resolveChatPrompt(harness.state.agent),
    read: harness.read,
    write: harness.write,
    model: stuckModel,
  });

  assert.equal(trace.status, 'ready', '步数耗尽时不应降级为报错');
  const lastReply = harness.state.assistant[userA.id].history
    .filter(entry => entry.role === 'assistant')
    .at(-1);
  assert.ok(lastReply.text.includes('对话测试茶铺'), '应拿已查到的报价回话：' + lastReply.text);
  assert.ok((lastReply.cards ?? []).length > 0, '应把报价卡一起给出来');
});
test('member quote cannot claim completion, even under a misleading model response',async()=>{
  const h=harnessWithWaitingPeer();
  const model={step:async messages=>messages.some(m=>m.role==='tool')
    ?{content:'The group forms right away.',toolCalls:[],model:'mock'}
    :{content:'',toolCalls:[{id:'s',name:'search_options',arguments:searchArgs}],model:'mock'}};
  await runNaturalTurn({user:userA,text:'测试奶茶 18:30 How much would I pay?',language:'en',
    messageId:randomUUID(),promptConfig:resolveChatPrompt(h.state.agent),read:h.read,write:h.write,model});
  const msg=h.state.assistant[userA.id].history.at(-1).text;
  assert.match(msg,/host.*approv/i);
  assert.doesNotMatch(msg,/right away/);
});
