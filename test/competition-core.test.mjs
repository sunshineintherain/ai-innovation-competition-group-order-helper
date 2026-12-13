import test from 'node:test';
import assert from 'node:assert/strict';
import {seedDemo} from '../competition-data.mjs';
import {listOptions} from '../optimizer.mjs';
import {availableMerchants} from '../board.mjs';

const cases = [
  ['emma', 'Palm Tea', 'Milk Tea', '18:30'],
  ['daniel', 'Grove Kitchen', 'Chicken Rice', '12:30'],
  ['emma', 'Snack Lab', 'Fries', '17:00'],
];

for (const [scenario, [host, merchant, product, time]] of cases.entries()) {
  test('competition seed has an engine-backed join at ' + merchant, () => {
    const state = seedDemo(scenario);
    assert.deepEqual(state.members.live.directories.live, []);
    assert.deepEqual(state.accounts.map(a => a.id), ['alex','emma','daniel']);
    assert.equal(state.members.demo.requests[0].owner, host);
    const quote = listOptions(state, state.accounts[0], {merchant, product, time, quantity:1})
      .find(o => o.type === 'join');
    assert.ok(quote && quote.pay > 0 && quote.pay < quote.soloPay);
  });
}

async function core() {
  return import('../competition-core.mjs');
}

test('competition workspace survives JSON storage and keeps three histories and inventories separate', async () => {
  const {createDemo,actDemo,viewDemo} = await core();
  let state = createDemo();
  const second = createDemo();
  const untouched = JSON.stringify(second);
  const action = async body => {
    await actDemo(state,body);
    state = JSON.parse(JSON.stringify(state));
    return viewDemo(state);
  };
  const before = availableMerchants(state.members.demo)[0].items[0].stock;
  const alex = await action({op:'chat',text:'One Milk Tea at 18:30',lang:'en'});
  const quote = alex.quotes.find(q => q.type === 'join' && q.product === 'Milk Tea');
  assert.ok(quote);
  const joined = await action({op:'join',ref:quote.ref});
  assert.equal(joined.orders[0].status,'pending');
  const daniel = await action({op:'switch',student:'daniel'});
  assert.deepEqual(daniel.orders,[]);
  assert.ok(!daniel.history.some(m => m.role === 'user'));
  const other = await action({op:'chat',text:'Chicken Rice at 12:30',lang:'en'});
  assert.ok(other.quotes.some(q=>q.product==='Chicken Rice'));
  const emma = await action({op:'switch',student:'emma'});
  assert.equal(emma.orders[0].status,'confirm');
  assert.ok(!emma.history.some(m => m.role === 'user'));
  const confirmed = await action({op:'confirm'});
  assert.equal(confirmed.orders[0].status,'complete');
  const restored = await action({op:'switch',student:'alex'});
  assert.equal(restored.orders[0].status,'complete');
  assert.equal(restored.orders[0].pay,quote.pay);
  assert.deepEqual(restored.history.filter(m=>m.role==='user'),alex.history.filter(m=>m.role==='user'));
  assert.equal(availableMerchants(state.members.demo)[0].items[0].stock,before-2);
  const reset = await action({op:'reset'});
  assert.equal(availableMerchants(state.members.demo)[0].items[0].stock,before);
  assert.ok(!reset.history.some(m=>m.role==='user'));
  assert.equal(JSON.stringify(second),untouched);
});

test('competition chat rejects contact details without retaining them in state', async () => {
  const {createDemo,actDemo} = await core();
  const state = createDemo();
  for (const value of ['alex@example.org','+60 12 345 6789','https://wa.me/60123456789']) {
    const before = JSON.stringify(state);
    await assert.rejects(async () => actDemo(state,{op:'chat',text:'Milk Tea ' + value}));
    assert.equal(JSON.stringify(state),before);
  }
});

test('three students can settle consecutive groups and a stale quote cannot take a filled seat', async () => {
  const {createDemo,actDemo} = await core();
  const state = createDemo();
  const use = student => actDemo(state,{op:'switch',student});
  const find = (text,type) => actDemo(state,{op:'chat',text,lang:'zh'}).quotes.find(q=>q.type===type).ref;
  const tea = '奶茶 18:30';
  const ref = find(tea,'join');
  use('daniel');
  const stale = find(tea,'join');
  use('alex');
  actDemo(state,{op:'join',ref});
  use('daniel');
  assert.throws(()=>actDemo(state,{op:'join',ref:stale}),{status:409});
  use('emma');
  actDemo(state,{op:'confirm'});
  use('daniel');
  const rice = 'Chicken Rice at 12:30';
  const publish = find(rice,'publish');
  actDemo(state,{op:'start',ref:publish});
  use('alex');
  actDemo(state,{op:'join',ref:find(rice,'join')});
  use('daniel');
  actDemo(state,{op:'confirm'});
  assert.deepEqual(state.members.demo.groups.map(g=>g.status),['complete','complete']);
  assert.equal(use('alex').orders.length,2);
  assert.equal(use('emma').orders.length,1);
  assert.equal(use('daniel').orders.length,1);
});
