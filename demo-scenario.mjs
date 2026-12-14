import {randomUUID} from 'node:crypto';
import {transact} from './board.mjs';
import {getSpace, resetSpace} from './demo-space.mjs';
import {rm} from './optimizer.mjs';

export const EVENT_TYPES = [
  {id: 'partner-leaves', label: 'Partner leaves', target: 'participant'},
  {id: 'product-sold-out', label: 'Product sold out', target: 'item'},
  {id: 'stock-reduced', label: 'Product stock reduced', target: 'item'},
  {id: 'price-increases', label: 'Price increases', target: 'item'},
  {id: 'delivery-fee-changes', label: 'Delivery fee changes', target: 'merchant'},
  {id: 'new-partner-joins', label: 'New partner joins waiting list', target: 'new-partner'},
  {id: 'pickup-window-changes', label: 'Pickup window changes', target: 'merchant'},
  {id: 'promotion-expires', label: 'Promotion expires', target: 'offer'},
  {id: 'store-becomes-unavailable', label: 'Store becomes unavailable', target: 'merchant'},
  {id: 'reset-scenario', label: 'Reset scenario', target: 'none'},
];

const EVENT_IDS = new Set(EVENT_TYPES.map(type => type.id));
const MAX_EVENTS = 50;
// 正式业务里，只有同一栋宿舍楼的同学才会被配对（主仓新增的配送规则）。
// 演示空间是合成世界，固定一栋楼，评委在确认页选同一栋即可成团。
export const DEMO_DORM = 'LY1';
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
const clock = value => [Math.floor(value / 60), value % 60].map(n => String(n).padStart(2, '0')).join(':');
const fail = (error, reason) => ({ok: false, error, reason});

function canonical(target) {
  if (!target || typeof target !== 'object') return '';
  return JSON.stringify(Object.keys(target).sort().map(key => [key, target[key]]));
}

function isEvent(id) {
  return EVENT_IDS.has(id);
}

function merchantOf(board, merchantId) {
  return board.directories.demo.find(merchant => merchant.id === merchantId) ?? null;
}

function cloneMerchant(merchant) {
  return structuredClone(merchant);
}

// 目录改动后要让引擎重新配对；这里复用 board.mjs 的目录通道触发 refresh。
function refreshBoard(board) {
  const anchor = board.directories.demo[0];
  if (anchor) {
    transact(board, {type: 'catalog', raw: anchor});
    return;
  }
  transact(board, {type: 'clock', now: board.now});
}

function lastMatches(space, type, target, keys) {
  const last = space.events[space.events.length - 1];
  if (!last || last.type !== type) return false;
  const pick = source => canonical(Object.fromEntries(keys.map(key => [key, source?.[key]])));
  return pick(last.target) === pick(target);
}

function expiredStamp(now, start) {
  const nowMin = minutes(now.slice(11));
  const startMin = minutes(start.slice(11));
  if (now.slice(0, 10) === start.slice(0, 10)) {
    if (nowMin - 1 <= startMin) return null;
    return now.slice(0, 10) + 'T' + clock(nowMin - 1);
  }
  if (nowMin > 0) return now.slice(0, 10) + 'T' + clock(nowMin - 1);
  const yesterday = new Date(Date.parse(now.slice(0, 10)) - 86400000).toISOString().slice(0, 10);
  return yesterday + 'T23:59';
}

function partnerLeaves(state, space, board, input) {
  const requestId = input.target?.requestId;
  const request = board.requests.find(item => item.id === requestId);
  if (!request) return {error: 'invalid_target', reason: '这条拼单请求不存在。'};
  if (board.groups.some(group => group.status === 'complete' && group.ids.includes(request.id)))
    return {error: 'locked_order', reason: '成单的拼单不能撤回。'};
  const target = {requestId: request.id};
  if (lastMatches(space, 'partner-leaves', target, ['requestId']))
    return {error: 'duplicate_event', reason: '这位伙伴已经离队了。'};
  transact(board, {type: 'withdraw', id: request.id});
  const shop = merchantOf(board, request.merchant);
  return {
    target,
    summary: `${request.alias} left the order at ${shop?.name ?? request.merchant}.`,
    effects: [{
      kind: 'partner-left',
      requestId: request.id,
      alias: request.alias,
      merchantId: request.merchant,
      itemId: request.item,
      time: request.earliest,
    }],
  };
}

function productSoldOut(state, space, board, input) {
  const {merchantId, itemId} = input.target ?? {};
  const merchant = merchantOf(board, merchantId);
  if (!merchant) return {error: 'invalid_target', reason: '目录里没有这家店。'};
  const item = merchant.items.find(product => product.id === itemId);
  if (!item) return {error: 'invalid_target', reason: '目录里没有这件商品。'};
  if (item.stock === 0) return {error: 'duplicate_event', reason: '这件商品已经售罄。'};
  const before = item.stock ?? 0;
  const next = cloneMerchant(merchant);
  next.items = next.items.map(product => product.id === itemId ? {...product, stock: 0} : product);
  transact(board, {type: 'catalog', raw: next});
  return {
    target: {merchantId, itemId},
    summary: `${item.name} at ${merchant.name} is sold out.`,
    effects: [{kind: 'sold-out', merchantId, itemId, before}],
  };
}

function stockReduced(state, space, board, input) {
  const {merchantId, itemId, stock} = input.target ?? {};
  const merchant = merchantOf(board, merchantId);
  if (!merchant) return {error: 'invalid_target', reason: '目录里没有这家店。'};
  const item = merchant.items.find(product => product.id === itemId);
  if (!item) return {error: 'invalid_target', reason: '目录里没有这件商品。'};
  if (!Number.isSafeInteger(stock) || stock < 0 || stock > 1000000)
    return {error: 'invalid_target', reason: '库存必须是 0 以上的整数份数。'};
  const before = item.stock ?? 0;
  if (before === stock) return {error: 'duplicate_event', reason: '库存已经是这个数量。'};
  const next = cloneMerchant(merchant);
  next.items = next.items.map(product => product.id === itemId ? {...product, stock} : product);
  transact(board, {type: 'catalog', raw: next});
  return {
    target: {merchantId, itemId, stock},
    summary: `Stock of ${item.name} at ${merchant.name} is now ${stock} portions.`,
    effects: [{kind: 'stock', merchantId, itemId, before, after: stock}],
  };
}

function priceIncreases(state, space, board, input) {
  const {merchantId, itemId, price} = input.target ?? {};
  const merchant = merchantOf(board, merchantId);
  if (!merchant) return {error: 'invalid_target', reason: '目录里没有这家店。'};
  const item = merchant.items.find(product => product.id === itemId);
  if (!item) return {error: 'invalid_target', reason: '目录里没有这件商品。'};
  if (!Number.isSafeInteger(price) || price < 1 || price > 1000000)
    return {error: 'invalid_target', reason: '价格必须是 1 sen 以上的整数。'};
  if (item.price === price) return {error: 'duplicate_event', reason: '价格已经是这个金额。'};
  const before = item.price;
  const next = cloneMerchant(merchant);
  next.items = next.items.map(product => product.id === itemId ? {...product, price} : product);
  transact(board, {type: 'catalog', raw: next});
  return {
    target: {merchantId, itemId, price},
    summary: `${item.name} at ${merchant.name} now costs ${rm(price)}.`,
    effects: [{kind: 'price', merchantId, itemId, before, after: price}],
  };
}

function deliveryFeeChanges(state, space, board, input) {
  const {merchantId, fee} = input.target ?? {};
  const merchant = merchantOf(board, merchantId);
  if (!merchant) return {error: 'invalid_target', reason: '目录里没有这家店。'};
  if (!Number.isSafeInteger(fee) || fee < 0 || fee > 1000000)
    return {error: 'invalid_target', reason: '配送费必须是 0 以上的整数。'};
  if (merchant.fee === fee) return {error: 'duplicate_event', reason: '配送费已经是这个金额。'};
  const before = merchant.fee;
  const next = cloneMerchant(merchant);
  next.fee = fee;
  transact(board, {type: 'catalog', raw: next});
  return {
    target: {merchantId, fee},
    summary: `The delivery fee at ${merchant.name} is now ${rm(fee)}.`,
    effects: [{kind: 'fee', merchantId, before, after: fee}],
  };
}

function pickupWindowChanges(state, space, board, input) {
  const {merchantId, slots} = input.target ?? {};
  const merchant = merchantOf(board, merchantId);
  if (!merchant) return {error: 'invalid_target', reason: '目录里没有这家店。'};
  if (!Array.isArray(slots) || !slots.length || slots.length > 96)
    return {error: 'invalid_target', reason: '请提供 1 至 96 个取货时段。'};
  const seen = new Set();
  for (const slot of slots) {
    if (typeof slot !== 'string' || !TIME_PATTERN.test(slot) || slot < merchant.open || slot > merchant.close || seen.has(slot))
      return {error: 'invalid_target', reason: '取货时段必须唯一且在营业时间内。'};
    seen.add(slot);
  }
  const before = [...(merchant.pickupSlots ?? [])];
  if (before.length === slots.length && before.every((slot, index) => slot === slots[index]))
    return {error: 'duplicate_event', reason: '取货时段已经是这个安排。'};
  const next = cloneMerchant(merchant);
  next.pickupSlots = [...slots];
  transact(board, {type: 'catalog', raw: next});
  return {
    target: {merchantId, slots: [...slots]},
    summary: `The pickup window at ${merchant.name} is now ${slots.join(', ')}.`,
    effects: [{kind: 'window', merchantId, before, after: [...slots]}],
  };
}

function promotionExpires(state, space, board, input) {
  const {merchantId, offerId} = input.target ?? {};
  const merchant = merchantOf(board, merchantId);
  if (!merchant) return {error: 'invalid_target', reason: '目录里没有这家店。'};
  const offer = merchant.offers.find(entry => entry.id === offerId);
  if (!offer) return {error: 'invalid_target', reason: '目录里没有这个优惠。'};
  if (offer.end < board.now) return {error: 'duplicate_event', reason: '这个优惠已经过期了。'};
  const end = expiredStamp(board.now, offer.start);
  if (!end) return {error: 'invalid_target', reason: '无法把优惠设成已过期。'};
  const next = cloneMerchant(merchant);
  next.offers = next.offers.map(entry => entry.id === offerId ? {...entry, end} : entry);
  transact(board, {type: 'catalog', raw: next});
  return {
    target: {merchantId, offerId},
    summary: `The promotion ${offer.name} at ${merchant.name} has expired.`,
    effects: [{kind: 'offer-expired', merchantId, offerId, offerName: offer.name}],
  };
}

function storeBecomesUnavailable(state, space, board, input) {
  const {merchantId} = input.target ?? {};
  const merchant = merchantOf(board, merchantId);
  if (!merchant) {
    const known = space.pristine.find(entry => entry.id === merchantId);
    if (known) return {error: 'duplicate_event', reason: '这家店已经下架了。'};
    return {error: 'invalid_target', reason: '目录里没有这家店。'};
  }
  board.directories.demo = board.directories.demo.filter(entry => entry.id !== merchantId);
  refreshBoard(board);
  return {
    target: {merchantId},
    summary: `${merchant.name} is no longer available.`,
    effects: [{kind: 'store-unavailable', merchantId, merchantName: merchant.name}],
  };
}

function newPartnerJoins(state, space, board, input) {
  const {merchantId, itemId, qty, time, alias} = input.target ?? {};
  const merchant = merchantOf(board, merchantId);
  if (!merchant) return {error: 'invalid_target', reason: '目录里没有这家店。'};
  const item = merchant.items.find(product => product.id === itemId);
  if (!item) return {error: 'invalid_target', reason: '目录里没有这件商品。'};
  if (!Number.isSafeInteger(qty) || qty < 1 || qty > 20)
    return {error: 'invalid_target', reason: '数量必须是 1 至 20 的整数。'};
  if (merchant.pickupSlots && !merchant.pickupSlots.includes(time))
    return {error: 'invalid_target', reason: '请选择店铺可用的取货时段。'};
  const target = {merchantId, itemId, qty, time};
  if (lastMatches(space, 'new-partner-joins', target, ['merchantId', 'itemId', 'qty', 'time']))
    return {error: 'duplicate_event', reason: '这位伙伴已经在等待名单里了。'};
  if (board.requests.some(request => request.owner?.startsWith('demo-partner-') &&
    request.merchant === merchantId && request.item === itemId && request.qty === qty && request.earliest === time))
    return {error: 'duplicate_event', reason: '这位伙伴已经在等待名单里了。'};
  const usedAliases = new Set(board.requests.map(request => request.alias));
  let partnerIndex = 1;
  while (usedAliases.has('Partner ' + String.fromCharCode(64 + partnerIndex))) partnerIndex++;
  if (partnerIndex > 26) return {error: 'invalid_target', reason: '等待名单里的伙伴太多了。'};
  const partnerAlias = alias && !usedAliases.has(alias) ? alias : 'Partner ' + String.fromCharCode(64 + partnerIndex);
  let ownerNumber = 1;
  while (board.requests.some(request => request.owner === 'demo-partner-' + ownerNumber ||
    request.id === 'demo-req-' + ownerNumber)) ownerNumber++;
  const ownerId = 'demo-partner-' + ownerNumber;
  const requestId = 'demo-req-' + ownerNumber;
  transact(board, {
    type: 'save',
    request: {
      id: requestId,
      alias: partnerAlias,
      merchant: merchantId,
      item: itemId,
      qty,
      point: merchant.point,
      date: board.now.slice(0, 10),
      earliest: time,
      latest: time,
      text: '',
      dorm: DEMO_DORM,
      willPickup: true,
      assistant: true,
      manualMatch: true,
    },
  }, {id: ownerId, name: partnerAlias});
  return {
    target: {...target, alias: partnerAlias},
    summary: `${partnerAlias} joined the waiting list for ${item.name} at ${merchant.name}.`,
    effects: [{
      kind: 'new-partner',
      requestId,
      alias: partnerAlias,
      merchantId,
      itemId,
      time,
    }],
  };
}

function resetScenario(state, space, board, input, ctx) {
  const before = {
    merchants: board.directories.demo.length,
    requests: board.requests.length,
    groups: board.groups.length,
    events: space.events.length,
  };
  resetSpace(state, space.id, {now: ctx.now});
  const after = {
    merchants: space.board.directories.demo.length,
    requests: space.board.requests.length,
    groups: space.board.groups.length,
    events: space.events.length,
  };
  return {
    target: null,
    summary: 'The scenario was reset to the starting catalogue.',
    effects: [{kind: 'reset', before, after}],
  };
}

const HANDLERS = {
  'partner-leaves': partnerLeaves,
  'product-sold-out': productSoldOut,
  'stock-reduced': stockReduced,
  'price-increases': priceIncreases,
  'delivery-fee-changes': deliveryFeeChanges,
  'new-partner-joins': newPartnerJoins,
  'pickup-window-changes': pickupWindowChanges,
  'promotion-expires': promotionExpires,
  'store-becomes-unavailable': storeBecomesUnavailable,
  'reset-scenario': resetScenario,
};

export function applyEvent(state, spaceId, input, {actorId, now} = {}) {
  const space = getSpace(state, spaceId);
  if (!space) return fail('unknown_space', '演示空间不存在。');
  const type = input?.type;
  if (!isEvent(type)) return fail('unknown_event', '未知的场景事件。');
  if (input.expectedSeq != null && input.expectedSeq !== space.seq)
    return fail('stale_event', '场景状态已经更新，请刷新后重试。');
  if (input.target != null && (typeof input.target !== 'object' || Array.isArray(input.target)))
    return fail('invalid_target', '事件目标格式不正确。');
  const ctx = {actorId: actorId ?? null, now: now ?? new Date().toISOString()};
  let outcome;
  try {
    outcome = HANDLERS[type](state, space, space.board, input, ctx);
  } catch (err) {
    const message = String(err?.message ?? err);
    if (message.includes('锁定')) return fail('locked_order', '成单的拼单不能撤回。');
    return fail('invalid_target', message);
  }
  if (!outcome || outcome.error) return fail(outcome?.error ?? 'invalid_target', outcome?.reason ?? '事件无法执行。');
  const event = {
    id: randomUUID(),
    seq: ++space.seq,
    type,
    target: outcome.target ?? null,
    at: ctx.now,
    actorId: ctx.actorId,
    summary: outcome.summary,
    effects: outcome.effects ?? [],
  };
  space.events.push(event);
  if (space.events.length > MAX_EVENTS) space.events.splice(0, space.events.length - MAX_EVENTS);
  return {ok: true, event};
}
