import {createHash} from 'node:crypto';
import {deliveryClassOf, isDorm} from './public/order-checkout.mjs';
import {catalogEnglish} from './public/catalog-language.mjs';
import {availableMerchants} from './board.mjs';
import {evaluate, hasStock, inspect, quoteOptions} from './engine.mjs';

export const modes = ['live', 'demo'];
export const rm = value => 'RM' + (value / 100).toFixed(2);
export const signedRm = value => (value < 0 ? '-RM' + ((-value) / 100).toFixed(2) : rm(value));
export const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const minutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
export const clock = value => [Math.floor(value / 60), value % 60].map(n => String(n).padStart(2, '0')).join(':');
function searchStopped(budget,deadline) {
  if(!budget)return false;
  if(budget.attempts>=budget.maxAttempts || Date.now()>=deadline) {
    budget.limited=true;
    return true;
  }
  budget.attempts++;
  return false;
}

const CATEGORY_GROUPS = [
  /奶茶|茶饮|果茶|乌龙|茉莉|红茶|milk\s*tea|boba|tea\b|fizz|limau|drink/i,
  /咖啡|拿铁|美式|kopi|coffee/i,
  /饭|米饭|鸡饭|椰浆饭|盖饭|rice|nasi|thali|set/i,
  /面|粉|拌面|汤面|意面|noodle|pasta/i,
  /水饺|饺子|dumpling/i,
  /面包|可颂|三明治|司康|烘焙|酥|bun|croissant|sandwich|scone|pastry|roll/i,
  /豆腐|小食|茶冻|布丁|薯角|tofu|pudding|jelly|wedges|side|dip|egg/i,
];

function inferGroupIndex(text) {
  if (!text) return -1;
  return CATEGORY_GROUPS.findIndex(rx => rx.test(text));
}

export function availableSlots(shop, now) {
  if (now.slice(11) < shop.open || now.slice(11) > shop.cutoff) return [];
  const first = minutes(now.slice(11)) + shop.prep;
  if (shop.pickupSlots) return shop.pickupSlots.filter(time => minutes(time) >= first);
  const times = [];
  for (let value = Math.ceil(first / 15) * 15; value <= minutes(shop.close); value += 15) {
    times.push(clock(value));
  }
  return times;
}

export function canPickAt(shop, now, time) {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) &&
    now.slice(11) >= shop.open && now.slice(11) <= shop.cutoff &&
    minutes(time) >= minutes(now.slice(11)) + shop.prep &&
    time <= shop.close && (!shop.pickupSlots || shop.pickupSlots.includes(time));
}

export function normalizeAddons(shop, rawAddons, baseItemId = null, baseQty = 0) {
  if (!shop || !Array.isArray(rawAddons) || !rawAddons.length) return [];
  const merged = new Map();
  for (const raw of rawAddons) {
    if (!raw || typeof raw !== 'object') continue;
    const rawQty = raw.qty ?? raw.quantity ?? 1;
    if (!Number.isInteger(rawQty) || rawQty <= 0) continue;
    let found = null;
    if (typeof raw.item === 'string' && raw.item.trim()) {
      const key = raw.item.trim();
      found = shop.items.find(i => i.id === key) ??
        shop.items.find(i => i.name.toLowerCase() === key.toLowerCase() || catalogEnglish(i.name).toLowerCase() === key.toLowerCase());
    } else if (typeof raw.product === 'string' && raw.product.trim()) {
      const key = raw.product.trim().toLowerCase();
      found = shop.items.find(i => i.id.toLowerCase() === key) ??
        shop.items.find(i => i.name.toLowerCase() === key || catalogEnglish(i.name).toLowerCase() === key) ??
        shop.items.find(i => i.name.toLowerCase().includes(key) || key.includes(i.name.toLowerCase()));
    }
    if (!found) continue;
    merged.set(found.id, (merged.get(found.id) ?? 0) + rawQty);
  }
  const used = new Map();
  if (baseItemId && baseQty > 0) used.set(baseItemId, baseQty);
  const normalized = [];
  for (const [itemId, totalQty] of merged) {
    if (normalized.length >= 20) break;
    if (totalQty > 20) continue;
    const product = shop.items.find(i => i.id === itemId);
    if (!product) continue;
    const nextUsed = (used.get(itemId) ?? 0) + totalQty;
    if (nextUsed > (product.stock ?? Infinity)) continue;
    used.set(itemId, nextUsed);
    normalized.push({item: itemId, qty: totalQty});
  }
  const checkBasket = [
    ...(baseItemId && baseQty > 0 ? [{item: baseItemId, qty: baseQty}] : []),
    ...normalized,
  ];
  if (!hasStock(shop, checkBasket)) return [];
  return normalized;
}

export function readableAddons(shop, addons) {
  if (!shop || !Array.isArray(addons) || !addons.length) return [];
  return addons
    .map(({item, qty}) => {
      const product = shop.items.find(i => i.id === item);
      return product ? {item: product.id, name: product.name, qty, unitPrice: product.price} : null;
    })
    .filter(Boolean);
}

export function itemFits(item, prefs = {}) {
  const product = prefs.product?.trim().toLowerCase();
  const matchesProduct = !product ||
    item.id.toLowerCase() === product ||
    item.name.toLowerCase().includes(product) ||
    item.category?.toLowerCase() === product ||
    product.includes(item.name.toLowerCase()) ||
    (/[a-z]/.test(product) && catalogEnglish(item.name).toLowerCase().includes(product));
  return matchesProduct &&
    (prefs.sugar !== 'none' || /无糖|零糖|sugar.?free/i.test(item.name) || item.category === 'Sugar-free drinks') &&
    (prefs.sugar !== 'less' || /少糖|半糖|微糖|less sugar/i.test(item.name)) &&
    (item.stock ?? Infinity) >= (prefs.quantity ?? 1);
}

export function merchantMatches(shop, merchantQuery) {
  if (!merchantQuery) return true;
  const q = merchantQuery.trim().toLowerCase();
  if (!q) return true;
  return shop.id.toLowerCase() === q ||
    shop.name.toLowerCase().includes(q) ||
    q.includes(shop.name.toLowerCase()) ||
    catalogEnglish(shop.name).toLowerCase() === q;
}

export function makeOrder(user, prefs = {}, shop, item, time, board, explicitAddons) {
  const qty = prefs.quantity ?? 1;
  const addons = normalizeAddons(shop, explicitAddons ?? prefs.addons, item.id, qty);
  return {
    id: 'preview',
    owner: user.id,
    alias: user.name,
    assistant: true,
    manualMatch: true,
    merchant: shop.id,
    item: item.id,
    qty,
    point: shop.point,
    ...(prefs.dorm ? {dorm: prefs.dorm} : {}),
    date: board.now.slice(0, 10),
    earliest: time,
    latest: time,
    minSaving: 0,
    ...(prefs.budget != null ? {budgetTotal: prefs.budget} : {}),
    ...(addons.length ? {addons} : {}),
  };
}

export function makeOption(mode, shop, item, order, peer, group, meta = {}) {
  const now = meta.now ?? (order.date + 'T' + shop.open);
  const orderAddons = normalizeAddons(shop, order.addons, item.id, order.qty);
  const cleanOrder = {...order};
  if (orderAddons.length) cleanOrder.addons = orderAddons;
  else delete cleanOrder.addons;
  delete cleanOrder.targetPeer;

  const inspectedLine = inspect(cleanOrder, shop, now);
  if (typeof inspectedLine === 'string') return null;

  const soloQuote = quoteOptions(shop, [inspectedLine], now);
  const soloOption = soloQuote.options[0];
  const soloTotal = soloOption.total;
  const addons = readableAddons(shop, orderAddons);
  const sumAddons = addons.reduce((acc, a) => acc + a.unitPrice * a.qty, 0);
  const rawTotal = item.price * cleanOrder.qty + sumAddons + shop.fee;

  const type = group ? 'join' : 'publish';
  const groupRow = group ? group.rows.find(row => row.id === cleanOrder.id) : null;
  if (group && !groupRow) return null;

  const pay = group ? groupRow.pay : soloTotal;
  const soloPay = soloTotal;
  const saving = group ? Math.max(0, soloTotal - pay) : Math.max(0, rawTotal - soloTotal);
  const appliedOffer = group
    ? (group.offerIds?.length ? group.offer : null)
    : (soloOption.offers.length ? soloOption.offers.map(o => o.name).join(' + ') : null);

  const minimum = shop.minimumSubtotal ?? 0;
  const underMinimum = !group && soloQuote.minimumShortfall > 0;
  const subtotal = item.price * cleanOrder.qty + sumAddons;
  const maxItem = Math.max(...shop.items.map(i => i.price));
  const pairSubtotal = subtotal * 2 >= minimum
    ? subtotal * 2
    : subtotal + maxItem >= minimum
      ? subtotal + maxItem
      : null;
  const estimate = group
    ? pay
    : pairSubtotal != null
      ? Math.min(pay, Math.round((pairSubtotal + shop.fee) * subtotal / pairSubtotal))
      : null;

  const optKind = meta.optKind !== undefined ? meta.optKind : (group ? 'direct_join' : null);
  const optBadge = meta.optBadge !== undefined ? meta.optBadge : (group ? '申请加入' : null);

  const addonText = addons.length
    ? '（含加购 ' + addons.map(a => a.name + (a.qty > 1 ? '×' + a.qty : '')).join('、') + '）'
    : '';
  const reason = meta.reason ?? (group
    ? `已有同学在等${addonText}，申请加入后须发起人批准，当前为预计分摊`
    : underMinimum
      ? `本店满 ${rm(minimum)} 起送，发起后需伙伴一起凑够起送金额`
      : appliedOffer
        ? `已触发「${appliedOffer}」优惠${addonText}，也可发起后等伙伴分摊`
        : '有库存和可用时段，可发起后等待伙伴分摊配送费');

  const key = digest([
    mode, shop.id, item.id, item.price, cleanOrder.date, cleanOrder.earliest, cleanOrder.qty,
    orderAddons, shop.point, deliveryClassOf(shop), peer?.dorm, minimum, shop.fee, pay,
    group?.choices?.[0]?.id, group?.total, peer?.id, soloTotal, soloQuote.minimumShortfall, soloOption.id,
  ]);

  return {
    key,
    ref: 'q' + key.slice(0, 6),
    mode,
    merchant: shop.id,
    item: item.id,
    store: shop.name,
    product: item.name,
    addons,
    type,
    time: cleanOrder.earliest,
    point: shop.point,
    pay,
    soloPay,
    soloFeasible: soloQuote.minimumShortfall === 0,
    saving,
    appliedOffer,
    optKind,
    optBadge,
    unitPrice: item.price,
    fee: shop.fee,
    estimate,
    deliveryClass: deliveryClassOf(shop),
    minimum,
    underMinimum,
    quantity: cleanOrder.qty,
    reason,
    order: {...cleanOrder, ...(peer ? {targetPeer: peer.id} : {})},
    target: peer?.id,
    peerDorm: peer?.dorm,
    partner: peer?.alias,
    bill: group?.choices?.[0]?.id,
    overBudget: cleanOrder.budgetTotal != null && pay > cleanOrder.budgetTotal,
  };
}

export function publicCard(option) {
  if (!option) return null;
  const {
    ref, type, store, product, quantity,
    time, point, pay, unitPrice, fee, estimate, mode, reason, overBudget,
  } = option;
  return {
    ref,
    type,
    store,
    product,
    quantity,
    addons: option.addons ?? [],
    time,
    point,
    deliveryClass: option.deliveryClass,
    pay,
    soloPay: option.soloPay ?? option.pay,
    saving: option.saving ?? 0,
    appliedOffer: option.appliedOffer ?? null,
    optKind: option.optKind ?? null,
    optBadge: option.optBadge ?? null,
    unitPrice,
    fee,
    estimate,
    mode,
    reason,
    overBudget: !!overBudget,
    taskRevision: option.taskRevision,
    matchStatus: option.matchStatus,
    retained: option.retained,
    changes: option.changes,
    invalid: option.invalid,
    ...(option.decision ? {decision: option.decision} : {}),
  };
}

function forPeer(order, peer) {
  // A provisional quote may use the host's dorm. Checkout verifies the member's own selection.
  return {...order, dorm: order.dorm ?? peer.dorm, targetPeer: peer.id};
}

export function revalidate(state, user, snap) {
  const board = state.members[snap.mode];
  if (!board) return {status: 'unavailable', why: '商品已下架'};
  const shop = availableMerchants(board).find(s => s.id === snap.merchant);
  const item = shop?.items.find(i => i.id === snap.item);
  if (!shop || !item) return {status: 'unavailable', why: '商品已下架'};

  const expectedAddons = snap.order?.addons ?? [];
  if (expectedAddons.length) {
    const normalized = normalizeAddons(shop, expectedAddons, item.id, snap.order.qty);
    if (JSON.stringify(normalized) !== JSON.stringify(expectedAddons)) {
      return {status: 'unavailable', why: '加购商品已下架或库存不足'};
    }
  }

  const order = {...snap.order, owner: user.id, alias: user.name};
  delete order.targetPeer;
  if (order.date !== board.now.slice(0,10) || !canPickAt(shop, board.now, order.earliest)) {
    return {status: 'unavailable', why: '该取货时段已过或已关闭'};
  }
  if (typeof inspect(order, shop, board.now) === 'string') {
    return {status: 'unavailable', why: '库存或取货条件已变化'};
  }

  const meta = {
    now: board.now,
    optKind: snap.optKind ?? null,
    optBadge: snap.optBadge ?? null,
    reason: snap.reason,
  };

  if (snap.type === 'publish') {
    const option = makeOption(snap.mode, shop, item, order, undefined, undefined, meta);
    if (!option) return {status: 'unavailable', why: '库存或取货条件已变化'};
    return {status: option.key === snap.key ? 'available' : 'price_changed', option};
  }

  const peer = board.requests.find(request => request.id === snap.target);
  if (!peer || peer.date !== board.now.slice(0, 10)) {
    return {status: 'withdrawn', why: '发起人已撤回这单'};
  }
  if (!isDorm(peer.dorm)) return {status: 'unavailable', why: '这条旧请求尚未填写宿舍楼'};
  if (board.groups.some(group => group.ids.includes(peer.id))) {
    return {status: 'full', why: '这单已经有人先加入，名额满了'};
  }
  const request = forPeer(order, peer);
  const group = evaluate({merchants: [shop], requests: [request, peer], now: board.now}).groups[0];
  if (!group?.ids.includes(peer.id)) {
    return {status: 'unavailable', why: '当前条件下无法加入'};
  }
  const option = makeOption(snap.mode, shop, item, order, peer, group, meta);
  if (!option) return {status: 'unavailable', why: '当前条件下无法加入'};
  return {status: option.key === snap.key ? 'available' : 'price_changed', option};
}

export function listOptions(state, user, prefs = {}, {joinOnly = false, limit = 8, budget, deadline = Infinity} = {}) {
  const matches = [], fresh = [], differentTime = [];
  search: for (const mode of modes) {
    const board = state.members[mode];
    const unavailable = new Set(board.groups.flatMap(group => group.ids));
    for (const shop of availableMerchants(board)) {
      if (!merchantMatches(shop, prefs.merchant)) continue;
      const times = availableSlots(shop, board.now);
      budget?.stage?.('finding_partners');
      const peers = board.requests.filter(peer =>
        peer.merchant === shop.id && peer.owner !== user.id &&
        peer.date === board.now.slice(0, 10) && !unavailable.has(peer.id) && !peer.targetPeer && isDorm(peer.dorm) &&
        (!prefs.dorm || peer.dorm === prefs.dorm));
      const fittingItems = shop.items.filter(item => itemFits(item, prefs));
      for (const item of fittingItems) {
        const namedItem = prefs.product &&
          item.category?.toLowerCase() !== prefs.product.toLowerCase() &&
          item.name.toLowerCase().includes(prefs.product.toLowerCase());
        for (const time of times) {
          if (searchStopped(budget,deadline)) break search;
          const order = makeOrder(user, prefs, shop, item, time, board);
          if (prefs.addons?.length && !(order.addons?.length)) continue;
          budget?.stage?.('calculating_prices');
          if (typeof inspect(order, shop, board.now) === 'string') continue;
          const rightTime = !prefs.time || prefs.time === time;
          if (!joinOnly && (prefs.product || prefs.merchant) && prefs.time) {
            const badge = order.addons?.length ? addonBadgeForPublish(shop, order, board.now) : null;
            const option = makeOption(mode, shop, item, order, undefined, undefined, {
              now: board.now,
              optKind: badge ? 'addon_unlock' : null,
              optBadge: badge,
            });
            if (option && (option.estimate != null || Boolean(prefs.merchant)) && option.pay <= (prefs.budget ?? Infinity)) {
              (rightTime ? fresh : differentTime).push(option);
            }
          }
          for (const peer of peers) {
            if (searchStopped(budget,deadline)) break search;
            if (peer.earliest > time || peer.latest < time) continue;
            if (!namedItem && !prefs.sugar && !order.addons?.length && peer.item !== item.id) {
              const sameOrder = makeOrder(user, prefs, shop, shop.items.find(i => i.id === peer.item) ?? item, time, board);
              const sameGroup = typeof inspect(sameOrder, shop, board.now) !== 'string' &&
                evaluate({merchants: [shop], requests: [forPeer(sameOrder, peer), peer], now: board.now}).groups[0];
              if (sameGroup) continue;
            }
            const request = forPeer(order, peer);
            const group = evaluate({merchants: [shop], requests: [request, peer], now: board.now}).groups[0];
            if (!group?.ids.includes(peer.id)) continue;
            const option = makeOption(mode, shop, item, order, peer, group, {
              now: board.now,
              optKind: rightTime ? (order.addons?.length ? 'addon_unlock' : 'direct_join') : 'cross_time',
              optBadge: rightTime ? (order.addons?.length ? '凑单划算' : '申请加入') : '跨时段立省',
            });
            if (option) (rightTime ? matches : differentTime).push(option);
          }
        }
      }
    }
  }
  const sort = (a, b) =>
    Number(a.mode === 'demo') - Number(b.mode === 'demo') ||
    Number(!!a.underMinimum) - Number(!!b.underMinimum) ||
    a.pay - b.pay ||
    a.time.localeCompare(b.time) ||
    a.store.localeCompare(b.store) ||
    a.key.localeCompare(b.key);
  return [
    ...matches.sort(sort),
    ...fresh.sort(sort),
    ...differentTime.sort((a, b) =>
      Math.abs(minutes(a.time) - minutes(prefs.time ?? a.time)) - Math.abs(minutes(b.time) - minutes(prefs.time ?? b.time)) || sort(a, b)),
  ].slice(0, limit);
}

function addonBadgeForPublish(shop, order, now) {
  const line = inspect(order, shop, now);
  if (typeof line === 'string') return null;
  const afterQ = quoteOptions(shop, [line], now);
  const plainOrder = {...order};
  delete plainOrder.addons;
  const plainLine = inspect(plainOrder, shop, now);
  if (typeof plainLine === 'string') return afterQ.options[0].offers.length ? '凑单划算' : null;
  const beforeQ = quoteOptions(shop, [plainLine], now);
  if (afterQ.options[0].total <= beforeQ.options[0].total && afterQ.options[0].offers.length) return '加购倒省';
  if (afterQ.options[0].offers.length > beforeQ.options[0].offers.length ||
      (beforeQ.minimumShortfall > 0 && afterQ.minimumShortfall === 0)) return '凑单划算';
  return '凑单划算';
}

function classifyProductMatch(sourceItem, queryProduct, candidateItem, prefs = {}) {
  if ((candidateItem.stock ?? Infinity) < (prefs.quantity ?? 1)) return null;
  if (prefs.sugar === 'none' && !itemFits(candidateItem, {sugar:'none'})) return null;
  if (prefs.sugar === 'less' && !/少糖|半糖|微糖|less sugar/i.test(candidateItem.name)) return null;

  const candName = candidateItem.name.trim().toLowerCase();
  const srcName = sourceItem?.name?.trim().toLowerCase();
  const qName = queryProduct?.trim().toLowerCase();

  if ((srcName && candName === srcName) || (!srcName && qName && candName === qName)) {
    return 'exact_product';
  }
  if (sourceItem?.category && candidateItem.category &&
      sourceItem.category.toLowerCase() === candidateItem.category.toLowerCase()) {
    return 'same_category';
  }
  if (qName && itemFits(candidateItem, {...prefs, product: queryProduct})) {
    return 'same_category';
  }
  const srcGroup = inferGroupIndex(sourceItem?.category || sourceItem?.name || queryProduct);
  const candGroup = inferGroupIndex(candidateItem.category || candidateItem.name);
  if (srcGroup >= 0 && srcGroup === candGroup) {
    return 'same_category';
  }
  return null;
}

function formatShiftLabel(diffMinutes) {
  if (diffMinutes === 0) return '同一时段';
  return diffMinutes > 0 ? `延后 ${diffMinutes} 分钟` : `提前 ${Math.abs(diffMinutes)} 分钟`;
}

/* ------------------------------------------------------------------ 1. 跨时段智能寻拼 */

export function findCrossTimeOptions(state, user, prefs = {}, {known = {}, baseOrder, limit = 3, budget, deadline = Infinity} = {}) {
  const requestedTime = baseOrder?.earliest ?? prefs.time;
  if (!requestedTime) return [];

  let sourceShop = null;
  let sourceItem = null;
  for (const mode of modes) {
    const board = state.members[mode];
    const shops = availableMerchants(board);
    const found = baseOrder?.merchant
      ? shops.find(s => s.id === baseOrder.merchant)
      : prefs.merchant
        ? shops.find(s => merchantMatches(s, prefs.merchant))
        : null;
    if (found) {
      sourceShop = found;
      sourceItem = baseOrder?.item
        ? found.items.find(i => i.id === baseOrder.item)
        : found.items.find(i => itemFits(i, prefs)) ?? found.items[0];
      break;
    }
  }

  const results = [];
  search: for (const mode of modes) {
    const board = state.members[mode];
    const unavailable = new Set(board.groups.flatMap(group => group.ids));
    const merchants = availableMerchants(board);
    for (const shop of merchants) {
      const sameStore = sourceShop ? shop.id === sourceShop.id : merchantMatches(shop, prefs.merchant);
      if (!sameStore && prefs.merchant && sourceShop) {
        // Still allow same-category stores as secondary fallback when scanning all day slots
      }
      const slots = availableSlots(shop, board.now).filter(slot => slot !== requestedTime);
      if (!slots.length) continue;
      const peers = board.requests.filter(peer =>
        peer.merchant === shop.id && peer.owner !== user.id &&
        peer.date === board.now.slice(0, 10) && !unavailable.has(peer.id) && !peer.targetPeer && isDorm(peer.dorm) &&
        (!(baseOrder?.dorm ?? prefs.dorm) || peer.dorm === (baseOrder?.dorm ?? prefs.dorm)));
      if (!peers.length) continue;

      const candidateItems = sameStore && sourceItem && !prefs.product
        ? [sourceItem, ...shop.items.filter(i => i.id !== sourceItem.id && itemFits(i, prefs))]
        : shop.items.filter(item => {
            if (sameStore) return itemFits(item, prefs);
            return Boolean(classifyProductMatch(sourceItem, prefs.product, item, prefs));
          });

      for (const item of candidateItems) {
        for (const slot of slots) {
          if(searchStopped(budget,deadline))break search;
          const order = makeOrder(
            user,
            {...prefs, quantity: baseOrder?.qty ?? prefs.quantity ?? 1},
            shop,
            item,
            slot,
            board,
            sameStore ? (baseOrder?.addons ?? prefs.addons) : undefined,
          );
          if (typeof inspect(order, shop, board.now) === 'string') continue;
          for (const peer of peers) {
            if (peer.earliest > slot || peer.latest < slot) continue;
            const request = forPeer(order, peer);
            const group = evaluate({merchants: [shop], requests: [request, peer], now: board.now}).groups[0];
            if (!group?.ids.includes(peer.id)) continue;
            const diff = minutes(slot) - minutes(requestedTime);
            const shiftLabel = formatShiftLabel(diff);
            const peerItem = shop.items.find(i => i.id === peer.item);
            const option = makeOption(mode, shop, item, order, peer, group, {
              now: board.now,
              optKind: 'cross_time',
              optBadge: '跨时段立省',
              reason: `取货时间微调至 ${slot}（${shiftLabel}），可申请加入，需发起人批准`,
            });
            if (!option) continue;
            known[option.ref] = option;
            results.push({
              _sameStore: sameStore,
              _absShift: Math.abs(diff),
              _withinHour: Math.abs(diff) >= 15 && Math.abs(diff) <= 60,
              _paySen: option.pay,
              ref: option.ref,
              store: shop.name,
              product: item.name,
              peer_nickname: peer.alias,
              peer_product: peerItem?.name ?? peer.item,
              requested_time: requestedTime,
              suggested_time: slot,
              time_shift_minutes: diff,
              time_shift_label: shiftLabel,
              your_pay: rm(option.pay),
              solo_pay: rm(option.soloPay),
              saved_amount: rm(option.saving),
              pickup_point: shop.point,
              instant_group: true,
            });
          }
        }
      }
    }
  }

  results.sort((a, b) =>
    Number(b._sameStore) - Number(a._sameStore) ||
    Number(b._withinHour) - Number(a._withinHour) ||
    a._absShift - b._absShift ||
    a._paySen - b._paySen ||
    a.ref.localeCompare(b.ref));

  const seen = new Set();
  const deduped = [];
  for (const entry of results) {
    const sig = `${entry.store}|${entry.product}|${entry.suggested_time}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    const {_sameStore, _absShift, _withinHour, _paySen, ...clean} = entry;
    deduped.push(clean);
    if (deduped.length >= limit) break;
  }
  return deduped;
}

/* ------------------------------------------------------------------ 2. 跨餐馆替代拼单推荐 */

export function findCrossStoreOptions(state, user, prefs = {}, {known = {}, baseOrder, primaryOptions = [], limit = 3, budget, deadline = Infinity} = {}) {
  let originalShop = null;
  let originalItem = null;
  let originalBoard = null;

  for (const mode of modes) {
    const board = state.members[mode];
    const shops = availableMerchants(board);
    const targetShop = baseOrder?.merchant
      ? shops.find(s => s.id === baseOrder.merchant)
      : prefs.merchant
        ? shops.find(s => merchantMatches(s, prefs.merchant))
        : primaryOptions[0]
          ? shops.find(s => s.id === primaryOptions[0].merchant)
          : null;
    if (targetShop) {
      originalShop = targetShop;
      originalBoard = board;
      originalItem = baseOrder?.item
        ? targetShop.items.find(i => i.id === baseOrder.item)
        : primaryOptions[0]?.merchant === targetShop.id
          ? targetShop.items.find(i => i.id === primaryOptions[0].item)
          : targetShop.items.find(i => itemFits(i, prefs)) ?? targetShop.items[0];
      break;
    }
  }

  if (!originalShop && !prefs.product) return [];

  const qty = baseOrder?.qty ?? prefs.quantity ?? 1;
  const requestedTime = baseOrder?.earliest ?? prefs.time ?? null;

  let originalEstimatedSen = null;
  let originalUnderMin = false;
  if (originalShop && originalItem && originalBoard) {
    const origSlots = availableSlots(originalShop, originalBoard.now);
    const origSlot = requestedTime && origSlots.includes(requestedTime) ? requestedTime : origSlots[0];
    if (origSlot) {
      const origOrder = makeOrder(user, {...prefs, quantity: qty}, originalShop, originalItem, origSlot, originalBoard, baseOrder?.addons);
      const origLine = inspect(origOrder, originalShop, originalBoard.now);
      if (typeof origLine !== 'string') {
        const origSolo = quoteOptions(originalShop, [origLine], originalBoard.now);
        originalUnderMin = origSolo.minimumShortfall > 0;
        originalEstimatedSen = originalUnderMin
          ? Math.max(origSolo.options[0].total, (originalShop.minimumSubtotal ?? 0) + originalShop.fee)
          : origSolo.options[0].total;
      }
    }
    if (originalEstimatedSen == null) {
      const raw = originalItem.price * qty + originalShop.fee;
      originalUnderMin = (originalShop.minimumSubtotal ?? 0) > originalItem.price * qty;
      originalEstimatedSen = Math.max(raw, (originalShop.minimumSubtotal ?? 0) + originalShop.fee);
    }
  }

  const candidates = [];
  search: for (const mode of modes) {
    const board = state.members[mode];
    const unavailable = new Set(board.groups.flatMap(group => group.ids));
    for (const shop of availableMerchants(board)) {
      if (originalShop && shop.id === originalShop.id) continue;
      const slots = availableSlots(shop, board.now);
      if (!slots.length) continue;

      const peers = board.requests.filter(peer =>
        peer.merchant === shop.id && peer.owner !== user.id &&
        peer.date === board.now.slice(0, 10) && !unavailable.has(peer.id) && !peer.targetPeer && isDorm(peer.dorm) &&
        (!(baseOrder?.dorm ?? prefs.dorm) || peer.dorm === (baseOrder?.dorm ?? prefs.dorm)));

      for (const item of shop.items) {
        const matchKind = classifyProductMatch(originalItem, prefs.product, item, {...prefs, quantity: qty});
        if (!matchKind) continue;

        // Priority A: Instant group with waiting peer at same or nearby slot
        for (const slot of slots) {
          if(searchStopped(budget,deadline))break search;
          const shift = requestedTime ? minutes(slot) - minutes(requestedTime) : 0;
          if (requestedTime && Math.abs(shift) > 90) continue;
          const order = makeOrder(user, {...prefs, quantity: qty, addons: undefined}, shop, item, slot, board);
          if (typeof inspect(order, shop, board.now) === 'string') continue;

          for (const peer of peers) {
            if (peer.earliest > slot || peer.latest < slot) continue;
            const request = forPeer(order, peer);
            const group = evaluate({merchants: [shop], requests: [request, peer], now: board.now}).groups[0];
            if (!group?.ids.includes(peer.id)) continue;
            const baseline = originalEstimatedSen ?? (item.price * qty + shop.fee);
            const savedSen = Math.max(0, baseline - group.rows.find(r => r.id === order.id).pay);
            const option = makeOption(mode, shop, item, order, peer, group, {
              now: board.now,
              optKind: 'cross_store',
              optBadge: '跨店成团',
              reason: `换到${shop.name}可申请加入，需发起人批准，预计实付 ${rm(group.rows.find(r => r.id === order.id).pay)}`,
            });
            if (!option) continue;
            known[option.ref] = option;
            const compared = originalShop
              ? (originalUnderMin
                  ? `${originalShop.name}单点未达 ${rm(originalShop.minimumSubtotal)} 起送门槛；换到${shop.name}可申请加入，获批后预计实付 ${rm(option.pay)}`
                  : `相比${originalShop.name}预计花费 ${rm(baseline)}，换到${shop.name}获批后预计节省 ${rm(savedSen)}`)
              : `${shop.name}已有同学在等，可申请加入，获批后预计实付 ${rm(option.pay)}`;

            candidates.push({
              _instant: 1,
              _exact: matchKind === 'exact_product' ? 1 : 0,
              _absShift: Math.abs(shift),
              _paySen: option.pay,
              ref: option.ref,
              original_store: originalShop?.name ?? null,
              alternative_store: shop.name,
              product: item.name,
              match_kind: matchKind,
              pickup_time: slot,
              time_shift_minutes: shift,
              pickup_point: shop.point,
              your_pay: rm(option.pay),
              original_estimated_pay: originalEstimatedSen != null ? rm(originalEstimatedSen) : null,
              saved_amount: rm(savedSen),
              instant_group: true,
              compared_to_original: compared,
            });
          }
        }

        // Priority B: Cheaper or offer-backed alternative store (even without peer)
        if (originalShop && originalEstimatedSen != null) {
          const targetSlot = requestedTime && slots.includes(requestedTime) ? requestedTime : slots[0];
          const shift = requestedTime ? minutes(targetSlot) - minutes(requestedTime) : 0;
          if (!requestedTime || Math.abs(shift) <= 60) {
            const order = makeOrder(user, {...prefs, quantity: qty, addons: undefined}, shop, item, targetSlot, board);
            if (typeof inspect(order, shop, board.now) !== 'string') {
              const option = makeOption(mode, shop, item, order, undefined, undefined, {
                now: board.now,
                optKind: 'cross_store',
                optBadge: '跨店更省',
              });
              if (option && !option.underMinimum && (option.pay < originalEstimatedSen || Boolean(option.appliedOffer))) {
                const savedSen = Math.max(0, originalEstimatedSen - option.pay);
                option.reason = savedSen > 0
                  ? `相比${originalShop.name}立省 ${rm(savedSen)}${option.appliedOffer ? `（含${option.appliedOffer}）` : ''}`
                  : `可享「${option.appliedOffer}」优惠`;
                known[option.ref] = option;
                candidates.push({
                  _instant: 0,
                  _exact: matchKind === 'exact_product' ? 1 : 0,
                  _absShift: Math.abs(shift),
                  _paySen: option.pay,
                  ref: option.ref,
                  original_store: originalShop.name,
                  alternative_store: shop.name,
                  product: item.name,
                  match_kind: matchKind,
                  pickup_time: targetSlot,
                  time_shift_minutes: shift,
                  pickup_point: shop.point,
                  your_pay: rm(option.pay),
                  original_estimated_pay: rm(originalEstimatedSen),
                  saved_amount: rm(savedSen),
                  instant_group: false,
                  compared_to_original: savedSen > 0
                    ? `相比${originalShop.name}（${rm(originalEstimatedSen)}）立省 ${rm(savedSen)}`
                    : `${shop.name}支持「${option.appliedOffer}」，总价更友好`,
                });
              }
            }
          }
        }
      }
    }
  }

  candidates.sort((a, b) =>
    b._instant - a._instant ||
    b._exact - a._exact ||
    a._absShift - b._absShift ||
    a._paySen - b._paySen ||
    a.ref.localeCompare(b.ref));

  const seen = new Set();
  const deduped = [];
  for (const item of candidates) {
    const sig = `${item.alternative_store}|${item.product}|${item.instant_group}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    const {_instant, _exact, _absShift, _paySen, ...clean} = item;
    deduped.push(clean);
    if (deduped.length >= limit) break;
  }
  return deduped;
}

/* ------------------------------------------------------------------ 3. 优惠规则智能加购推荐 */

function candidateAddonBaskets(shop, baseItemId) {
  const pool = shop.items.filter(i => (i.stock ?? Infinity) > 0 && (shop.items.length === 1 || i.id !== baseItemId));
  const baskets = [];
  for (let i = 0; i < pool.length; i++) {
    baskets.push([{item: pool[i].id, qty: 1}]);
    if ((pool[i].stock ?? Infinity) >= 2) baskets.push([{item: pool[i].id, qty: 2}]);
    if ((pool[i].stock ?? Infinity) >= 3 && pool.length <= 4) baskets.push([{item: pool[i].id, qty: 3}]);
  }
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      baskets.push([{item: pool[i].id, qty: 1}, {item: pool[j].id, qty: 1}]);
    }
  }
  return baskets;
}

function buildAddonSummary({addonDesc, addonMenuSum, unlockedBenefit, payBeforeSen, payAfterSen, netExtraCost, netSavingVsSeparate, unlocksImmediateGroup}) {
  if (netExtraCost < 0) {
    return `加购 ${addonDesc}（菜单价 ${rm(addonMenuSum)}）触发「${unlockedBenefit}」，实付从 ${rm(payBeforeSen)} 降至 ${rm(payAfterSen)}，白拿加购还倒省 ${rm(-netExtraCost)}！`;
  }
  if (netExtraCost === 0) {
    return `加购 ${addonDesc}（菜单价 ${rm(addonMenuSum)}）触发「${unlockedBenefit}」，实付仍为 ${rm(payAfterSen)}，相当于 0 元白拿加购！`;
  }
  if (unlocksImmediateGroup) {
    return `加购 ${addonDesc}（${rm(addonMenuSum)}）补齐差额解锁「${unlockedBenefit}」，可申请加入，需发起人批准，预计实付 ${rm(payAfterSen)}。`;
  }
  return `加购 ${addonDesc}（原价 ${rm(addonMenuSum)}）解锁「${unlockedBenefit}」，实付 ${rm(payAfterSen)}（仅多花 ${rm(netExtraCost)} 即可拿下 ${rm(addonMenuSum)} 小食，比单买省 ${rm(Math.max(0, netSavingVsSeparate))}）。`;
}

export function findAddonOptimizations(state, user, prefs = {}, {known = {}, baseOrder, primaryOptions = [], joinOnly = false, limit = 3, budget, deadline = Infinity} = {}) {
  const targets = [];

  for (const mode of modes) {
    const board = state.members[mode];
    const shops = availableMerchants(board);
    if (baseOrder?.merchant) {
      const shop = shops.find(s => s.id === baseOrder.merchant);
      const item = shop?.items.find(i => i.id === baseOrder.item);
      if (shop && item) targets.push({mode, board, shop, item, time: baseOrder.earliest, qty: baseOrder.qty, existingAddons: baseOrder.addons ?? []});
      continue;
    }
    for (const shop of shops) {
      if (prefs.merchant && !merchantMatches(shop, prefs.merchant)) continue;
      if (!prefs.merchant && !prefs.product && !primaryOptions.some(o => o.merchant === shop.id)) continue;
      const slots = availableSlots(shop, board.now);
      if (!slots.length) continue;
      const matchingItems = shop.items.filter(i => itemFits(i, prefs));
      const item = matchingItems[0];
      if (!item) continue;
      const slot = prefs.time && slots.includes(prefs.time) ? prefs.time : slots[0];
      targets.push({
        mode,
        board,
        shop,
        item,
        time: slot,
        qty: prefs.quantity ?? 1,
        existingAddons: normalizeAddons(shop, prefs.addons, item.id, prefs.quantity ?? 1),
      });
    }
  }

  const recommendations = [];

  search: for (const {mode, board, shop, item: baseItem, time: defaultTime, qty, existingAddons} of targets) {
    const slots = availableSlots(shop, board.now);
    if (!slots.length) continue;
    const unavailable = new Set(board.groups.flatMap(g => g.ids));
    const peers = board.requests.filter(peer =>
      peer.merchant === shop.id && peer.owner !== user.id &&
      peer.date === board.now.slice(0, 10) && !unavailable.has(peer.id) && !peer.targetPeer && isDorm(peer.dorm) &&
        (!(baseOrder?.dorm ?? prefs.dorm) || peer.dorm === (baseOrder?.dorm ?? prefs.dorm)));
    const baskets = candidateAddonBaskets(shop, baseItem.id);

    // Scenario A: Pair with waiting peer to unlock minimumSubtotal or group offer threshold
    for (const peer of peers) {
      const candidateSlots = prefs.time && slots.includes(prefs.time) && peer.earliest <= prefs.time && prefs.time <= peer.latest
        ? [prefs.time]
        : slots.filter(s => peer.earliest <= s && s <= peer.latest).slice(0, 2);

      for (const slot of candidateSlots) {
        const baseReq = makeOrder(user, {...prefs, quantity: qty}, shop, baseItem, slot, board, existingAddons);
        const baseLine = inspect(baseReq, shop, board.now);
        const peerLine = inspect(peer, shop, board.now);
        if (typeof baseLine === 'string' || typeof peerLine === 'string') continue;
        if (!hasStock(shop, [...baseLine.goods, ...peerLine.goods])) continue;

        const beforePairPricing = quoteOptions(shop, [baseLine, peerLine], board.now);
        const beforeGroup = evaluate({merchants: [shop], requests: [forPeer(baseReq, peer), peer], now: board.now}).groups[0];
        const hasMinGap = beforePairPricing.minimumShortfall > 0;
        const hasOfferGap = Number.isFinite(beforePairPricing.shortfall);
        if (!hasMinGap && !hasOfferGap) continue;

        const beforeSoloQuote = quoteOptions(shop, [baseLine], board.now);
        const payBeforeSen = beforeGroup
          ? beforeGroup.rows.find(r => r.id === baseReq.id).pay
          : beforeSoloQuote.options[0].total;
        const beforeOfferCount = beforePairPricing.options[0]?.offers.length ?? 0;
        const beforeDiscountVal = (baseLine.amount + peerLine.amount + shop.fee) - (beforePairPricing.options[0]?.total ?? (baseLine.amount + peerLine.amount + shop.fee));

        for (const extraRaw of baskets) {
          if(searchStopped(budget,deadline))break search;
          const mergedAddons = normalizeAddons(shop, [...existingAddons, ...extraRaw], baseItem.id, qty);
          if (mergedAddons.length <= existingAddons.length &&
              JSON.stringify(mergedAddons) === JSON.stringify(existingAddons)) continue;
          const nextOrder = {...baseReq, addons: mergedAddons};
          const nextLine = inspect(nextOrder, shop, board.now);
          if (typeof nextLine === 'string') continue;
          if (!hasStock(shop, [...nextLine.goods, ...peerLine.goods])) continue;

          const afterPairPricing = quoteOptions(shop, [nextLine, peerLine], board.now);
          const afterGroup = evaluate({merchants: [shop], requests: [forPeer(nextOrder, peer), peer], now: board.now}).groups[0];
          if (!afterGroup?.ids.includes(peer.id)) continue;

          const afterDiscountVal = (nextLine.amount + peerLine.amount + shop.fee) - afterPairPricing.options[0].total;
          const unlockedMin = hasMinGap && afterPairPricing.minimumShortfall === 0;
          const unlockedOffer = hasOfferGap && (afterPairPricing.options[0].offers.length > beforeOfferCount || afterDiscountVal > beforeDiscountVal);
          if (!unlockedMin && !unlockedOffer) continue;

          const extraReadable = readableAddons(shop, extraRaw);
          const addonMenuSum = extraReadable.reduce((sum, a) => sum + a.unitPrice * a.qty, 0);
          const payAfterSen = afterGroup.rows.find(r => r.id === nextOrder.id).pay;
          const netExtraCost = payAfterSen - payBeforeSen;
          const soloWithAddon = quoteOptions(shop, [nextLine], board.now);
          const separateBaseline = Math.max(
            payBeforeSen + addonMenuSum,
            soloWithAddon.minimumShortfall > 0 ? (shop.minimumSubtotal ?? 0) + shop.fee : soloWithAddon.options[0].total,
          );
          const netSavingVsSeparate = Math.max(0, separateBaseline - payAfterSen);
          const unlocksImmediateGroup = !beforeGroup && Boolean(afterGroup);
          const shortfallType = unlockedMin ? 'minimum_order' : 'offer_threshold';
          const shortfallBeforeSen = unlockedMin ? beforePairPricing.minimumShortfall : beforePairPricing.shortfall;
          const unlockedBenefit = unlockedOffer && afterGroup.offerIds?.length
            ? afterGroup.offer
            : `满 ${rm(shop.minimumSubtotal ?? 0)} 达到起送门槛`;
          const optBadge = netExtraCost <= 0 ? '加购倒省' : '凑单划算';
          const addonDesc = extraReadable.map(a => a.name + (a.qty > 1 ? ` × ${a.qty}` : '')).join(' + ');
          const summary = buildAddonSummary({
            addonDesc,
            addonMenuSum,
            unlockedBenefit,
            payBeforeSen,
            payAfterSen,
            netExtraCost,
            netSavingVsSeparate,
            unlocksImmediateGroup,
          });

          const option = makeOption(mode, shop, baseItem, nextOrder, peer, afterGroup, {
            now: board.now,
            optKind: 'addon_unlock',
            optBadge,
            reason: summary,
          });
          if (!option) continue;
          known[option.ref] = option;

          recommendations.push({
            _netExtraCost: netExtraCost,
            _payAfter: payAfterSen,
            ref: option.ref,
            store: shop.name,
            base_product: baseItem.name,
            addons: extraReadable.map(a => ({name: a.name, quantity: a.qty, unit_price: rm(a.unitPrice)})),
            shortfall_type: shortfallType,
            shortfall_before: rm(shortfallBeforeSen),
            unlocked_benefit: unlockedBenefit,
            pay_before: rm(payBeforeSen),
            pay_after: rm(payAfterSen),
            net_extra_cost: signedRm(netExtraCost),
            net_saving_vs_separate: rm(netSavingVsSeparate),
            unlocks_immediate_group: unlocksImmediateGroup,
            summary,
          });
        }
      }
    }

    // Scenario B: Solo / publish order unlocking store offer ('any' | 'solo') or solo minimumSubtotal
    if (!joinOnly && slots.includes(defaultTime)) {
      const baseReq = makeOrder(user, {...prefs, quantity: qty}, shop, baseItem, defaultTime, board, existingAddons);
      const baseLine = inspect(baseReq, shop, board.now);
      if (typeof baseLine !== 'string') {
        const beforeSolo = quoteOptions(shop, [baseLine], board.now);
        const hasMinGap = beforeSolo.minimumShortfall > 0;
        const hasOfferGap = Number.isFinite(beforeSolo.shortfall);
        if (hasMinGap || hasOfferGap) {
          const payBeforeSen = beforeSolo.options[0].total;
          const beforeDiscount = (baseLine.amount + shop.fee) - beforeSolo.options[0].total;

          for (const extraRaw of baskets) {
          if(searchStopped(budget,deadline))break search;
            const mergedAddons = normalizeAddons(shop, [...existingAddons, ...extraRaw], baseItem.id, qty);
            if (JSON.stringify(mergedAddons) === JSON.stringify(existingAddons)) continue;
            const nextOrder = {...baseReq, addons: mergedAddons};
            const nextLine = inspect(nextOrder, shop, board.now);
            if (typeof nextLine === 'string') continue;

            const afterSolo = quoteOptions(shop, [nextLine], board.now);
            const afterDiscount = (nextLine.amount + shop.fee) - afterSolo.options[0].total;
            const unlockedOffer = hasOfferGap && afterDiscount > beforeDiscount && afterSolo.options[0].offers.length > 0;
            const unlockedMin = hasMinGap && afterSolo.minimumShortfall === 0;
            // For pure minimum_order solo without any offer discount, only recommend if shortfall was modest (<= RM8)
            if (!unlockedOffer && !(unlockedMin && beforeSolo.minimumShortfall <= 800)) continue;

            const extraReadable = readableAddons(shop, extraRaw);
            const addonMenuSum = extraReadable.reduce((sum, a) => sum + a.unitPrice * a.qty, 0);
            const payAfterSen = afterSolo.options[0].total;
            const netExtraCost = payAfterSen - payBeforeSen;
            const separateBaseline = Math.max(
              payBeforeSen + addonMenuSum,
              hasMinGap ? (shop.minimumSubtotal ?? 0) + shop.fee : payBeforeSen + addonMenuSum,
            );
            const netSavingVsSeparate = Math.max(0, separateBaseline - payAfterSen);
            const shortfallType = unlockedOffer ? 'offer_threshold' : 'minimum_order';
            const shortfallBeforeSen = unlockedOffer ? beforeSolo.shortfall : beforeSolo.minimumShortfall;
            const unlockedBenefit = unlockedOffer
              ? afterSolo.options[0].offers.map(o => o.name).join(' + ')
              : `满 ${rm(shop.minimumSubtotal ?? 0)} 起送门槛`;
            const optBadge = netExtraCost <= 0 ? '加购倒省' : '凑单划算';
            const addonDesc = extraReadable.map(a => a.name + (a.qty > 1 ? ` × ${a.qty}` : '')).join(' + ');
            const summary = buildAddonSummary({
              addonDesc,
              addonMenuSum,
              unlockedBenefit,
              payBeforeSen,
              payAfterSen,
              netExtraCost,
              netSavingVsSeparate,
              unlocksImmediateGroup: false,
            });

            const option = makeOption(mode, shop, baseItem, nextOrder, undefined, undefined, {
              now: board.now,
              optKind: 'addon_unlock',
              optBadge,
              reason: summary,
            });
            if (!option) continue;
            known[option.ref] = option;

            recommendations.push({
              _netExtraCost: netExtraCost,
              _payAfter: payAfterSen,
              ref: option.ref,
              store: shop.name,
              base_product: baseItem.name,
              addons: extraReadable.map(a => ({name: a.name, quantity: a.qty, unit_price: rm(a.unitPrice)})),
              shortfall_type: shortfallType,
              shortfall_before: rm(shortfallBeforeSen),
              unlocked_benefit: unlockedBenefit,
              pay_before: rm(payBeforeSen),
              pay_after: rm(payAfterSen),
              net_extra_cost: signedRm(netExtraCost),
              net_saving_vs_separate: rm(netSavingVsSeparate),
              unlocks_immediate_group: false,
              summary,
            });
          }
        }
      }
    }
  }

  recommendations.sort((a, b) =>
    Number(b._netExtraCost <= 0) - Number(a._netExtraCost <= 0) ||
    Number(b.unlocks_immediate_group) - Number(a.unlocks_immediate_group) ||
    a._netExtraCost - b._netExtraCost ||
    a._payAfter - b._payAfter ||
    a.ref.localeCompare(b.ref));

  const seen = new Set();
  const deduped = [];
  for (const rec of recommendations) {
    const addonKey = rec.addons.map(a => `${a.name}:${a.quantity}`).join(',');
    const sig = `${rec.store}|${rec.base_product}|${addonKey}|${rec.unlocks_immediate_group}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    const {_netExtraCost, _payAfter, ...clean} = rec;
    deduped.push(clean);
    if (deduped.length >= limit) break;
  }
  return deduped;
}

/* ------------------------------------------------------------------ 4. 综合深度优惠与拼单诊断 */

export function summarizeStoreRules(shop, now) {
  const activeOffers = (shop.offers ?? [])
    .filter(o => o.start <= now && now <= o.end)
    .map(o => ({
      name: o.name,
      scope: o.scope === 'group' ? '仅限拼团' : o.scope === 'solo' ? '仅限单点' : '单点/拼团通用',
      threshold: rm(o.threshold),
      benefit: o.type === 'fee-waiver'
        ? `免配送费（立省 ${rm(shop.fee)}）`
        : `立减 ${rm(Math.min(o.discount ?? 0, o.cap ?? Infinity))}`,
      stackable: !!o.stack,
    }));
  return {
    store: shop.name,
    pickup_point: shop.point,
    order_fee: rm(shop.fee),
    minimum_order: shop.minimumSubtotal ? rm(shop.minimumSubtotal) : null,
    pickup_times: availableSlots(shop, now),
    active_offers: activeOffers,
  };
}
