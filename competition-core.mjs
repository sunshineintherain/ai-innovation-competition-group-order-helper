import {seedDemo} from './competition-data.mjs';
import {availableMerchants} from './board.mjs';
import {memberAction} from './member-board.mjs';
import {availableSlots, listOptions, revalidate} from './optimizer.mjs';

const money = value => 'RM' + (value / 100).toFixed(2);
const fail = (message, status = 400) => { throw Object.assign(Error(message), {status}); };
const groupFor = (board, id) => board.groups.find(g => g.ids.includes(id));
const current = state => state.accounts.find(a => a.id === state.student);

export function createDemo(scenario = 0) {
  if (![0,1,2].includes(scenario)) fail('Unknown scenario.');
  const seed = seedDemo(scenario);
  const sessions = Object.fromEntries(seed.accounts.map(a => [a.id, {history: [], quotes: []}]));
  return {...seed, scenario, student: 'alex', sessions};
}

function describe(board, request) {
  const shop = board.directories.demo.find(m => m.id === request.merchant);
  const item = shop.items.find(i => i.id === request.item);
  const group = groupFor(board, request.id);
  const partner = board.requests.find(r => r.id !== request.id && group?.ids.includes(r.id));
  return {
    student: request.alias, store: shop.name, product: item.name, quantity: request.qty,
    time: request.earliest, point: shop.point, partner: partner?.alias,
    pay: group?.rows.find(row => row.id === request.id)?.pay ?? null,
    status: !group ? 'waiting' : group.status === 'complete' ? 'complete' :
      group.confirmed.includes(request.id) ? 'pending' : 'confirm',
  };
}

export function viewDemo(state) {
  const {student, scenario, members: {demo: board}} = state;
  const {history, quotes} = state.sessions[student];
  const orders = board.requests.filter(r => r.owner === student).map(r => describe(board, r)).reverse();
  const waiting = board.requests.filter(r => !r.targetPeer && !groupFor(board, r.id) && r.owner !== student)
    .map(r => describe(board, r));
  const shops = availableMerchants(board).map(shop => ({...shop, pickupSlots: availableSlots(shop, board.now)}));
  return structuredClone({
    student, scenario, history, orders, waiting, shops,
    students: state.accounts.map(({id,name}) => ({id,name})),
    quotes: quotes.filter(q => revalidate(state,current(state),q).status === 'available')
      .map(({ref,type,store,product,quantity,time,point,pay,partner,saving,soloPay,underMinimum,minimum,appliedOffer}) =>
        ({ref,type,store,product,quantity,time,point,pay,partner,saving,soloPay,underMinimum,minimum,appliedOffer})),
  });
}

const aliases = {奶茶:'Milk Tea',柠檬茶:'Lemon Tea',冰可可:'Iced Cocoa',鸡饭:'Chicken Rice',
  豆腐:'Tofu Bowl',鸡蛋:'Egg',薯条:'Fries',鸡块:'Nuggets',玉米:'Corn Cup'};
function search(state, session, raw, zh) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 240) fail('Enter a short menu request.');
  let text = raw.normalize('NFKC').toLowerCase();
  if (/@|https?:|www\.|whats\s*app|phone|e-?mail|address|passport|student\s*id|my name|电话|微信|邮箱|地址|学号|我叫|(?:\d[\s.()+-]*){7}/iu.test(text))
    fail(zh ? '请只输入菜品、数量、时间和预算。' : 'Use only menu items, quantity, time and budget. No personal details.');
  for (const [alias,name] of Object.entries(aliases)) text = text.replaceAll(alias, ' '+name.toLowerCase()+' ');
  const board = state.members.demo;
  const shops = availableMerchants(board);
  const explicit = shops.find(s => text.includes(s.name.toLowerCase()));
  const named = explicit ?? shops.find(s => s.items.some(i => text.includes(i.name.toLowerCase())));
  const previous = !named && /\d|\b(?:one|two|three|four|five|same|earlier|later)\b|改|份|杯|碗/.test(text)
    ? session.prefs : undefined;
  const shop = named ?? shops.find(s => s.name === previous?.merchant);
  const item = shop?.items.find(i => text.includes(i.name.toLowerCase()) || i.name === previous?.product);
  const clock = text.match(/(\d{1,2}):(\d\d)\s*(am|pm)?/);
  const amount = text.match(/(?:rm\s*|预算\s*|under\s+)(\d{1,4}(?:\.\d{1,2})?)/);
  const count = text.replace(clock?.[0] ?? '', '').replace(amount?.[0] ?? '', '')
    .match(/\b(one|two|three|four|five|\d{1,2})\b|([一二两三四五])\s*[杯份碗]/);
  const qty = count?.[1] ?? count?.[2] ?? previous?.quantity ?? '1';
  const quantity = ({one:1,two:2,three:3,four:4,five:5,一:1,二:2,两:2,三:3,四:4,五:5})[qty] ?? Number(qty);
  if (quantity < 1 || quantity > 20) fail('Choose 1–20 items.');
  if (clock && (+clock[2] > 59 || (clock[3] ? +clock[1] > 12 || !+clock[1] : +clock[1] > 23))) fail('Invalid time.');
  const hour = clock && (clock[3] ? +clock[1] % 12 + (clock[3] === 'pm' ? 12 : 0) : +clock[1]);
  const peer = board.requests.find(r => r.owner !== state.student && !groupFor(board,r.id) &&
    !r.targetPeer && (!shop || r.merchant === shop.id));
  const time = clock ? String(hour).padStart(2,'0') + ':' + clock[2] :
    previous?.time ?? peer?.earliest ?? (shop && availableSlots(shop,board.now)[0]);
  const budget = amount ? Math.round(Number(amount[1])*100) : previous?.budget;
  const prefs = {merchant:shop?.name,product:item?.name,quantity,time,budget,dorm:'LY1'};
  session.prefs = prefs;
  // Keep only catalog-derived terms and bounded numbers, never the submitted text.
  const summary = [item ? quantity+' × '+item.name : (zh?'查找拼单':'Find a group'),shop?.name,time,
    budget != null ? '≤ '+money(budget) : null].filter(Boolean).join(' · ');
  session.history.push({role:'user', text:summary});
  session.quotes = listOptions(state, current(state), prefs, {limit:12})
    .filter(q => !q.overBudget).slice(0,5);
  const best = session.quotes[0];
  if (!best) return zh ? '没有符合条件的报价。试试其他菜品、预算或时间。' :
    'No matching quote. Try another item, budget or pickup time.';
  const reason = best.partner ? (zh ? '与 '+best.partner+' 拼单' : 'Join '+best.partner) :
    (zh ? '发起拼单' : 'Start a group');
  return [reason, best.quantity+' × '+best.product, best.store, best.time, money(best.pay),
    best.saving ? (zh?'节省 ':'save ')+money(best.saving) : null, best.appliedOffer,
    best.underMinimum ? (zh?'起送金额 ':'minimum subtotal ')+money(best.minimum) : null].filter(Boolean).join(' · ');
}

function changeOrder(state, session, body, zh) {
  const board = state.members.demo;
  const user = current(state);
  const active = board.requests.find(r => r.owner === user.id && groupFor(board,r.id)?.status !== 'complete');
  const perform = action => memberAction(state.members,user,action,{assistant:true,requireDelivery:true});
  if (body.op === 'cancel' || body.op === 'confirm') {
    if (!active) fail('No active request.',409);
    const group = groupFor(board,active.id);
    if (body.op === 'cancel') {
      const applicant = board.requests.find(r => r.targetPeer === active.id);
      perform({type:'withdraw',id:active.id});
      // A join consent applies only to this host. Never silently republish an applicant's order.
      if (applicant) {
        const peer = state.accounts.find(a => a.id === applicant.owner);
        memberAction(state.members,peer,{type:'withdraw',id:applicant.id});
        const inbox = state.sessions[peer.id];
        inbox.history = [...inbox.history,{role:'assistant',text:zh ?
          user.name+' 已取消 '+active.earliest+' 的拼单。' :
          user.name+' cancelled the '+active.earliest+' group.'}].slice(-30);
      }
      return (zh?'已取消 ':'Cancelled ')+active.earliest;
    }
    if (!group || group.confirmed.includes(active.id)) fail('No pending approval.',409);
    perform({type:'confirm',id:active.id,key:group.key});
    const info = describe(board,active);
    return [zh?'已确认':'Confirmed',info.product,info.partner,info.point,info.time,money(info.pay)].join(' · ');
  }
  if (active) fail(zh?'请先完成或取消当前请求。':'Complete or cancel your active request first.',409);
  if (board.requests.length >= 30) fail('Scenario limit reached. Reset Demo.',409);
  const joining = body.op === 'join';
  const snap = session.quotes.find(q => q.ref === body.ref && q.type === (joining?'join':'publish'));
  if (!snap) fail('Select a current quote.',409);
  const {option,status} = revalidate(state,user,snap);
  if (status !== 'available') fail('Quote changed. Search again.',409);
  const request = {...option.order,willPickup:false,awaitHost:joining,offerSelection:option.bill};
  delete request.id;
  perform({type:'save',request});
  const saved = board.requests.find(r => r.owner === user.id && groupFor(board,r.id)?.status !== 'complete');
  if (joining) {
    const group = groupFor(board,saved.id);
    if (!group?.ids.includes(option.target) || group.rows.find(r => r.id === saved.id)?.pay !== option.pay)
      fail('Quote changed. Search again.',409);
    perform({type:'confirm',id:saved.id,key:group.key});
  }
  return [joining ? (zh?'等待确认':'Awaiting approval') : (zh?'等待其他同学':'Waiting for a partner'),
    option.partner,option.store,option.product,option.time,money(option.pay)].filter(Boolean).join(' · ');
}

export function actDemo(state,body) {
  if (!body || typeof body !== 'object') fail('Invalid action.');
  if (body.expectedStudent !== undefined && body.expectedStudent !== state.student) fail('Student changed. Refresh.',409);
  if (body.op === 'switch') {
    if (!state.accounts.some(a=>a.id===body.student)) fail('Unknown student.');
    state.student = body.student;
  } else if (body.op === 'reset' || body.op === 'scenario') {
    Object.assign(state,createDemo(body.op === 'reset' ? state.scenario : (state.scenario+1)%3));
  } else {
    const session = state.sessions[state.student];
    const zh = body.lang === 'zh';
    let reply;
    if (body.op === 'chat') reply = search(state,session,body.text,zh);
    else if (['join','start','cancel','confirm'].includes(body.op)) {
      const next = structuredClone(state);
      reply = changeOrder(next,session,body,zh);
      state.members = next.members;
      for (const {id} of state.accounts) {
        if (id !== state.student) state.sessions[id] = next.sessions[id];
      }
      session.quotes = [];
    } else fail('Unknown action.');
    session.history.push({role:'assistant',text:reply});
    session.history = session.history.slice(-30);
  }
  return viewDemo(state);
}
