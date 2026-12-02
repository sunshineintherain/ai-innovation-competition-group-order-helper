import {randomUUID} from 'node:crypto';
import {seed, tick, transact, localNow, demoNow, addGroupDemos} from './board.mjs';
import {differentPickupDay, todayOnly} from './intent.mjs';

const modes = ['demo', 'live'];

export function initialBoard(legacyState = seed()) {
  // Import reviewed menus only. The legacy aliases have no verified account owner.
  const board = Object.fromEntries(modes.map(mode => [mode, {
    mode, now: mode === 'demo' ? demoNow : localNow(),
    directories: {[mode]: structuredClone(legacyState.directories[mode]), [mode === 'demo' ? 'live' : 'demo']: []},
    requests: [], groups: [], waiting: {}, activity: [], version: randomUUID(),
  }]));
  addGroupDemos(board.demo, board.live.directories.live, {member:true});
  return board;
}

export function syncMemberCatalog(board, merchant) {
  const target = merchant.demo ? board.demo : board.live;
  transact(target, {type: 'catalog', raw: merchant});
}

export function advanceMember(board, now) {
  return tick(board.live, now);
}

function ownRequest(board, user, id) {
  for (const mode of modes) {
    const request = board[mode].requests.find(r => r.id === id);
    if (request?.owner === user.id) return board[mode];
  }
  throw Object.assign(Error('只能操作自己的拼单请求。'), {status: 403});
}

export function memberPickup(board, user, input, {parsing = false} = {}) {
  const source = input.id == null ? null : ownRequest(board, user, input.id);
  const previous = source?.requests.find(r => r.id === input.id);
  const target = modes.map(mode => board[mode]).find(s =>
    s.directories[s.mode].some(m => m.id === input.merchant));
  if (!target) throw Error('请选择目录中的餐厅。');
  const date = previous?.date ?? target.now.slice(0,10);
  const observed = input.serviceDate ?? input.date;
  if (observed != null && observed !== date) {
    throw Object.assign(Error('取餐日期需要重新核对。请确认页面所示日期与取餐时间后再提交。'), {status:409, serviceDate:date});
  }
  if (input.date != null && input.date !== date) throw Error('不能更改取餐日期。');
  if (!parsing && input.text !== previous?.text && differentPickupDay(input.text, date)) throw Error(todayOnly);
  return {source, target, date};
}

export function memberAction(board, user, action, {assistant = false, newId} = {}) {
  if (action?.type === 'save') {
    const input = action.request;
    if (!input || typeof input !== 'object') throw Error('请填写拼单请求。');
    const {source, target, date} = memberPickup(board, user, input);
    const id = source ? input.id : newId ?? randomUUID();
    if (!assistant && source?.requests.find(r=>r.id===id)?.assistant)
      throw Error('请在 AI 拼单助手中修改这条请求。');
    transact(target, {type: 'save', request: {...input, id, date, assistant}}, user);
    if (source && source !== target) transact(source, {type: 'withdraw', id});
  } else if (action?.type === 'pickup-volunteer') {
    const source = ownRequest(board, user, action.id);
    transact(source, {type: 'volunteer', id: action.id});
  } else if (action?.type === 'withdraw' || action?.type === 'confirm') {
    const source = ownRequest(board, user, action.id);
    transact(source, action);
  } else {
    throw Error('未知的拼单操作。');
  }
  return memberView(board, user);
}

export function memberView(board, user, contacts) {
  const result = {now: board.live.now, demoNow: board.demo.now, merchants: [], requests: [], groups: [], waiting: {}};
  for (const mode of modes) {
    const s = board[mode];
    result.merchants.push(...s.directories[mode]);
    const own = new Set();
    for (const {owner, ...request} of s.requests) {
      if (owner !== user.id) continue;
      own.add(request.id);
      result.requests.push(request);
      if (s.waiting[request.id]) result.waiting[request.id] = s.waiting[request.id];
    }
    for (const {terms, contactConsent, ...group} of s.groups) {
      if (!group.ids.some(id => own.has(id))) continue;
      const firstReq = s.requests.find(r => r.id === group.ids[0]);
      const shop = firstReq ? s.directories[mode].find(m => m.id === firstReq.merchant) : null;
      const rows = group.rows.map(row => {
        const req = s.requests.find(r => r.id === row.id);
        const {alias, item, qty} = req;
        const addons = (req.addons ?? []).map(({item: addonId, qty: addonQty}) => {
          const addonItem = shop?.items.find(i => i.id === addonId);
          return {item: addonId, name: addonItem?.name ?? addonId, qty: addonQty, ...(addonItem ? {unitPrice: addonItem.price} : {})};
        });
        const products = row.products ?? [{item, qty}, ...(req.addons ?? [])].map(({item: pid, qty: pqty}) => ({
          name: shop?.items.find(i => i.id === pid)?.name ?? pid,
          qty: pqty,
        }));
        return {...row, alias, item, qty, addons, products, pickup: group.runner === row.id};
      });
      const runnerAlias = group.runner ? s.requests.find(r => r.id === group.runner)?.alias ?? null : null;
      result.groups.push({...group, rows, runnerAlias, ...(group.status === 'complete' && contacts ? {contacts: contacts(s, group)} : {})});
    }
  }
  return result;
}
