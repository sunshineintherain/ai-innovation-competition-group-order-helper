import {availableMerchants} from './board.mjs';
import {allocate, evaluate, hasStock, inspect, quoteOptions} from './engine.mjs';
import {assistantProvider} from './agent.mjs';
import {ensureDraft, naturalView} from './natural-assistant.mjs';
import {completedContacts} from './order-contacts.mjs';
import {isDorm} from './public/order-checkout.mjs';

const modes = ['demo', 'live'];
const timeValue = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const timeLabel = value => [Math.floor(value / 60), value % 60].map(n => String(n).padStart(2, '0')).join(':');

function slots(shop, now) {
  const current = now.slice(11);
  if (current < shop.open || current > shop.cutoff) return [];
  const first = timeValue(current) + shop.prep;
  if (shop.pickupSlots) return shop.pickupSlots.filter(slot => timeValue(slot) >= first).sort();
  const result = [];
  for (let at = Math.ceil(first / 15) * 15; at <= timeValue(shop.close); at += 15) result.push(timeLabel(at));
  return result;
}

function candidateOrders(board, shop, request) {
  const busy = new Set(
    board.groups
      .filter(group => group.status === 'complete' || group.ids.some(id => id !== request.id && group.confirmed.includes(id)))
      .flatMap(group => group.ids),
  );
  return board.requests.filter(peer =>
    peer.owner !== request.owner &&
    peer.merchant === shop.id && peer.dorm === request.dorm &&
    peer.date === request.date &&
    peer.earliest <= request.earliest &&
    request.earliest <= peer.latest &&
    !busy.has(peer.id));
}

function pair(board, shop, request, peer, {match = true} = {}) {
  const lines = [request, peer].map(order => inspect(order, shop, board.now));
  if (lines.some(line => typeof line === 'string') || !hasStock(shop, lines.flatMap(line => line.goods))) return null;
  const pricing = quoteOptions(shop, lines, board.now);
  const group = match ? evaluate({merchants: [shop], requests: [request, peer], now: board.now}).groups[0] : null;
  return {lines, pricing, group};
}

const amountGap = pricing =>
  pricing.minimumShortfall ||
  (Number.isFinite(pricing.shortfall) && !pricing.options.some(option => option.offers.length) ? pricing.shortfall : 0);

function resolveSelection(state, user, draft) {
  if (!draft) return null;
  if (draft.orderId) {
    for (const mode of ['live', 'demo']) {
      const board = state.members[mode];
      const order = board.requests.find(r => r.id === draft.orderId && r.owner === user.id);
      if (order) {
        const shop = board.directories[mode].find(m => m.id === order.merchant);
        return {merchant: shop?.id ?? order.merchant ?? null, mode, item: order.item, qty: order.qty};
      }
    }
  }
  if (draft.merchant) {
    for (const mode of ['live', 'demo']) {
      const shop = state.members[mode].directories[mode].find(m => m.id === draft.merchant);
      if (shop) return {merchant: shop.id, mode, item: draft.item, qty: draft.qty ?? 1};
    }
  }
  if (typeof draft.prefs?.merchant === 'string' && draft.prefs.merchant.trim()) {
    const q = draft.prefs.merchant.trim().toLowerCase();
    for (const mode of ['live', 'demo']) {
      const shop = state.members[mode].directories[mode].find(m =>
        m.id.toLowerCase() === q || m.name.toLowerCase().includes(q) || q.includes(m.name.toLowerCase()));
      if (shop) {
        const prodQuery = draft.prefs?.product?.trim().toLowerCase();
        const matchedItem = prodQuery
          ? shop.items.find(i => i.name.toLowerCase().includes(prodQuery) || i.category?.toLowerCase() === prodQuery)
          : undefined;
        return {merchant: shop.id, mode, item: matchedItem?.id, qty: draft.prefs?.quantity ?? 1};
      }
    }
  }
  return {merchant: null, mode: undefined, qty: draft.prefs?.quantity ?? 1};
}

function joinPreview(user, draft, sel, board, shop, peer) {
  const originalShop = sel?.merchant ? board.directories[board.mode].find(m => m.id === sel.merchant) : null;
  const original = originalShop?.items.find(item => item.id === sel?.item);
  const peerItem = shop.items.find(item => item.id === peer.item);
  const qty = sel?.qty ?? 1;
  const prodQuery = draft?.prefs?.product?.trim().toLowerCase();
  const product = originalShop?.id === shop.id && original
    ? original
    : shop.items.find(item => original && item.name === original.name) ??
      shop.items.find(item => original?.category && item.category === original.category && (item.stock ?? Infinity) >= qty) ??
      (prodQuery
        ? shop.items.find(item =>
            (item.name.toLowerCase().includes(prodQuery) || item.category?.toLowerCase() === prodQuery) &&
            (item.stock ?? Infinity) >= qty)
        : null) ??
      peerItem;
  if (!product || !peerItem) return {};
  const existing = board.requests.find(r => r.id === draft?.orderId && r.owner === user.id);
  const eligible = slots(shop, board.now).filter(slot => peer.earliest <= slot && slot <= peer.latest);
  const preferredTime = existing?.earliest ?? draft?.prefs?.time;
  const time = preferredTime && eligible.includes(preferredTime) ? preferredTime : eligible[0];
  if (!time || peer.date !== board.now.slice(0, 10)) return {product, peerItem};
  const order = {
    id: draft?.orderId ?? draft?.id ?? 'preview',
    owner: user.id,
    alias: user.name,
    assistant: true,
    minSaving: 0,
    merchant: shop.id,
    item: product.id,
    qty,
    point: shop.point,
    date: peer.date,
    earliest: time,
    latest: time,
    dorm: existing?.dorm ?? peer.dorm,
    ...(peer.manualMatch ? {targetPeer: peer.id} : {}),
    ...(existing?.merchant === shop.id && existing.addons?.length ? {addons: existing.addons} : {}),
  };
  const preview = pair(board, shop, order, peer);
  if (!preview) return {product, peerItem, time};
  const {group, lines, pricing} = preview;
  const gap = amountGap(pricing);
  const pay = group?.rows.find(row => row.id === order.id)?.pay ??
    (gap
      ? allocate(pricing.minimumShortfall ? lines[0].amount + lines[1].amount + shop.fee : pricing.options[0].total, lines)[0]
      : null);
  return {product, peerItem, time, gap, pay, group, order, existing};
}

export function waitingEntries(state, user, draft) {
  const results = [];
  const sel = resolveSelection(state, user, draft);
  for (const mode of modes) {
    const board = state.members[mode];
    const unavailable = new Set(board.groups.flatMap(group => group.ids));
    const merchants = availableMerchants(board);
    const current = board.requests.find(r => r.id === draft?.orderId && r.owner === user.id);
    const refTime = current?.earliest ?? draft?.prefs?.time;
    for (const peer of board.requests) {
      if (unavailable.has(peer.id) || peer.date !== board.now.slice(0, 10) ||
          (!isDorm(peer.dorm) && peer.owner !== user.id) ||
          (current?.dorm && current.dorm !== peer.dorm)) continue;
      const shop = merchants.find(shop => shop.id === peer.merchant);
      const item = shop?.items.find(item => item.id === peer.item);
      if (!item) continue;
      const first = Math.max(timeValue(shop.open), timeValue(board.now.slice(11))) + shop.prep;
      const earliest = Math.max(first, timeValue(peer.earliest));
      const latest = Math.min(timeValue(peer.latest), timeValue(shop.close));
      const goods = [peer, ...(peer.addons ?? [])];
      if (board.now.slice(11) > shop.cutoff ||
          earliest > latest ||
          (shop.pickupSlots && !shop.pickupSlots.some(slot => earliest <= timeValue(slot) && timeValue(slot) <= latest)) ||
          goods.some(line => !shop.items.some(product => product.id === line.item)) ||
          !hasStock(shop, goods)) continue;
      const mine = peer.owner === user.id;
      const preview = mine ? {} : joinPreview(user, draft, sel, board, shop, peer);
      const other = mine && candidateOrders(board, shop, peer).map(candidate => pair(board, shop, peer, candidate, {match: false})).find(Boolean);
      const gap = preview.gap || (other ? amountGap(other.pricing) : 0);
      const ready = !!(preview.group?.automatic && preview.group.choices.length === 1);
      const status = ready ? 'ready' : gap ? 'amount' : preview.group ? 'approval' : 'people';
      results.push({
        peer,
        shop,
        preview,
        public: {
          id: peer.id,
          mode,
          merchant: shop.id,
          shop: shop.name,
          item: item.id,
          product: item.name,
          price: item.price,
          products: goods.map(line => ({name: shop.items.find(product => product.id === line.item).name, qty: line.qty})),
          category: item.category ?? '其他',
          earliest: peer.earliest,
          latest: peer.latest,
          date: peer.date,
          sameTime: !!refTime && peer.earliest <= refTime && refTime <= peer.latest,
          mine,
          status,
          ...(gap ? {gap} : {}),
        },
      });
    }
  }
  const rank = {ready: 0, approval: 1, amount: 2, people: 3};
  return results.sort((a, b) =>
    Number(b.public.sameTime) - Number(a.public.sameTime) ||
    rank[a.public.status] - rank[b.public.status] ||
    a.public.earliest.localeCompare(b.public.earliest) ||
    a.shop.name.localeCompare(b.shop.name));
}

export function matches(state, user) {
  const result = [];
  for (const mode of modes) {
    const board = state.members[mode];
    for (const group of board.groups) {
      if (group.status !== 'complete') continue;
      const orders = group.ids.map(id => board.requests.find(r => r.id === id));
      const own = orders.find(r => r?.owner === user.id);
      if (!own || orders.some(order => !order)) continue;
      const shop = board.directories[mode].find(m => m.id === own.merchant);
      result.push({
        key: group.key,
        shop: group.summary?.shop ?? shop?.name,
        point: group.summary?.point ?? own.point,
        handoff: own.handoff,
        pickup: group.pickup,
        date: own.date,
        offer: group.offer,
        total: group.total,
        runner: group.runner ? orders.find(order => order?.id === group.runner)?.alias ?? null : null,
        dorm: group.dorm,
        deliveryClass: group.deliveryClass,
        runnerAssignment: group.runnerAssignment,
        feeSubsidy: group.feeSubsidy ?? 0,
        pickupRebate: group.pickupRebate ?? 0,
        rows: group.rows.map(row => {
          const order = orders.find(order => order.id === row.id);
          const fallbackProducts = [{item: order?.item, qty: order?.qty}, ...(order?.addons ?? [])]
            .filter(line => line.item)
            .map(line => ({name: shop?.items.find(item => item.id === line.item)?.name ?? line.item, qty: line.qty}));
          return {
            mine: row.id === own.id,
            pay: row.pay,
            products: row.products ?? fallbackProducts,
          };
        }),
        contacts: completedContacts(state, user, board, group),
      });
    }
  }
  return result;
}

export function assistantView(state, user) {
  const draft = state.assistant?.[user.id];
  let chat = null;
  if (draft) {
    if (draft.workflow === 'natural' && draft.version === 2) {
      chat = naturalView(state, user, draft);
    } else {
      const previewState = structuredClone(state);
      ensureDraft(previewState, user);
      chat = naturalView(previewState, user, previewState.assistant[user.id]);
    }
  }
  const sel = resolveSelection(state, user, draft);
  const active = assistantProvider(state.agent);
  return {
    chat,
    agentName: active?.name ?? null,
    matches: matches(state, user),
    waiting: waitingEntries(state, user, draft).map(entry => entry.public),
    selection: sel ? {merchant: sel.merchant ?? null, mode: sel.mode} : null,
  };
}
