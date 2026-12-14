import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// 比赛演示模式（Competition Demo Mode）的 HTTP 接口验证：
// 鉴权、空间隔离、事件只改空间看板、变更卡片能通过接口读到。

async function installation(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'campus-demo-'));
  const file = path.join(dir, 'board.json');
  const env = {...process.env, PORT: '0', CAMPUS_STATE: file, CAMPUS_DEMO_MODE: '1'};
  const password = execFileSync(process.execPath, ['create-admin.mjs'], {env, encoding: 'utf8'}).trim().split(/\s+/).at(-1);
  const child = spawn(process.execPath, ['server.mjs'], {env, stdio: ['ignore', 'pipe', 'inherit']});
  const url = await Promise.race([
    once(child.stdout, 'data').then(([message]) => message.toString().trim().split(' ').at(-1)),
    once(child, 'exit').then(() => { throw Error('Server exited before startup'); }),
  ]);
  t.after(async () => {
    child.kill();
    await once(child, 'exit');
    await rm(dir, {recursive: true, force: true});
  });
  function client() {
    let token = '';
    return async (route, body, status = 200) => {
      const response = await fetch(url + route, {
        method: body ? 'POST' : 'GET',
        headers: {Authorization: token ? 'Bearer ' + token : '', 'Content-Type': 'application/json'},
        body: body && JSON.stringify(body),
      });
      const result = await response.json();
      if (result.token) token = result.token;
      assert.equal(response.status, status, route + ' ' + (result.error || ''));
      return result;
    };
  }
  return {client, file, password, url};
}

test('演示接口：鉴权、空间隔离、事件生效与变更卡片', async t => {
  const {client, file, password} = await installation(t);
  const admin = client();
  await admin('/api/login', {name: 'admin', password});

  const member = client();
  const registered = await member('/api/register', {name: 'Alex', password: 'demo-pass-1234', whatsapp: '+60123456789'}, 201);
  assert.ok(registered.token);

  // 未登录访问演示接口 → 401
  await client()('/api/demo/session', null, 401);

  // 普通同学不能创建空间、不能触发事件 → 403
  await member('/api/demo/spaces', {label: 'nope'}, 403);
  await member('/api/demo/spaces/whatever/events', {type: 'reset-scenario'}, 403);

  // 管理员创建空间
  const created = await admin('/api/demo/spaces', {label: 'Judge A'}, 201);
  assert.ok(created.space?.id);
  assert.match(created.space.code, /^[A-Z0-9]{6}$/);
  const spaceId = created.space.id;

  // 管理员的控制台视图
  const session = await admin('/api/demo/session');
  assert.equal(session.enabled, true);
  assert.equal(session.isAdmin, true);
  assert.equal(session.space.id, spaceId);
  assert.ok(session.merchants.length >= 3, '控制台应列出比赛目录的店铺');
  assert.ok(session.eventTypes.length === 10, '应有十种演示事件');

  // 普通同学看不到事件按钮
  const memberSession = await member('/api/demo/session');
  assert.equal(memberSession.isAdmin, false);
  assert.deepEqual(memberSession.merchants, []);
  assert.deepEqual(memberSession.eventTypes, []);
  assert.deepEqual(memberSession.spaces, []);
  const message = text => member('/api/assistant', {type:'message', messageId:crypto.randomUUID(), text});
  const original = await message('Lunch Set from Demo Café, budget RM25, preferred pickup 12:30');
  await member('/api/demo/enter', {code:123}, 400);
  await member('/api/demo/enter', {code:'000000'}, 404);
  assert.equal((await member('/api/demo/session')).space, null);

  // 同学进入空间
  await member('/api/demo/enter', {code:' '+created.space.code.toLowerCase()+' '});
  await member('/api/demo/enter', {code:'000000'}, 404);
  const entered = await member('/api/demo/session');
  assert.equal(entered.space.id, spaceId);
  assert.deepEqual(entered.spaces, []);
  assert.equal((await member('/api/assistant')).chat, null);
  const demo = await message('One milk tea under RM12 at 18:30');
  assert.ok(original.chat.id);
  assert.notEqual(demo.chat.id, original.chat.id);

  // 真实事件：庭院茶屋 Oolong Milk Tea 涨价到 RM8.00
  const before = JSON.parse(await readFile(file, 'utf8'));
  const priceBefore = before.spaces[spaceId].board.directories.demo
    .find(merchant => merchant.id === 'courtyard-tea-house').items
    .find(item => item.id === 'oolong-milk-tea').price;
  const liveBefore = JSON.stringify(before.members);

  const event = await admin(`/api/demo/spaces/${spaceId}/events`, {
    type: 'price-increases',
    target: {merchantId: 'courtyard-tea-house', itemId: 'oolong-milk-tea', price: 800},
  });
  assert.equal(event.ok, true, JSON.stringify(event));
  assert.equal(event.event.type, 'price-increases');
  assert.ok(event.event.seq >= 1);

  const after = JSON.parse(await readFile(file, 'utf8'));
  const priceAfter = after.spaces[spaceId].board.directories.demo
    .find(merchant => merchant.id === 'courtyard-tea-house').items
    .find(item => item.id === 'oolong-milk-tea').price;
  assert.equal(priceBefore, 650);
  assert.equal(priceAfter, 800, '事件必须真的改掉空间里的目录价格');
  assert.equal(JSON.stringify(after.members), liveBefore, '正式网站目录不能被演示事件改掉');

  // 重复同一事件 → 被判为重复
  const duplicate = await admin(`/api/demo/spaces/${spaceId}/events`, {
    type: 'price-increases',
    target: {merchantId: 'courtyard-tea-house', itemId: 'oolong-milk-tea', price: 800},
  });
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.error, 'duplicate_event');

  // 事件日志出现在控制台
  const log = await admin('/api/demo/session');
  assert.equal(log.events.length, 1);
  assert.equal(log.events[0].type, 'price-increases');

  // 同学的空间视图里只剩这个空间的目录
  const board = await member('/api/my-board');
  assert.ok(board.merchants.some(merchant => merchant.id === 'courtyard-tea-house'),
    '进入空间后应看到比赛目录');
  assert.ok(!board.merchants.some(merchant => merchant.id === 'cafe'),
    '不该看到正式网站的目录');

  await member('/api/demo/leave', {});
  await member('/api/demo/leave', {});
  await member('/api/logout', {});
  const again = client();
  await again('/api/login', {name:'Alex', password:'demo-pass-1234'});
  const restored = await again('/api/assistant');
  assert.equal(restored.space, null);
  assert.equal(restored.chat.id, original.chat.id);
  assert.deepEqual(restored.merchants.map(m=>m.id), original.merchants.map(m=>m.id));
  assert.equal((await admin('/api/demo/session')).space.id, spaceId);
  await admin('/api/demo/leave', {});
  assert.equal((await admin('/api/demo/session')).space, null);
  await again(`/api/demo/spaces/${spaceId}/enter`, {});
  assert.equal((await again('/api/assistant')).chat.id, demo.chat.id);
});
