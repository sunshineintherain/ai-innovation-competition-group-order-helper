import {randomUUID} from 'node:crypto';
import {applyEvent} from './demo-scenario.mjs';
import {availableMerchants, transact} from './board.mjs';
import {seedDemo} from './competition-data.mjs';

export const SCENARIO_CONTROLS = [
  {id: 'partner-leaves', label: 'Partner leaves', labelZh: '伙伴退出', target: 'participant'},
  {id: 'product-sold-out', label: 'Product sold out', labelZh: '商品售罄', target: 'item'},
  {id: 'price-increases', label: 'Price increases', labelZh: '价格上涨', target: 'item-price'},
  {id: 'new-partner-joins', label: 'New partner arrives', labelZh: '新伙伴到达', target: 'new-partner'},
  {id: 'promotion-expires', label: 'Promotion expires', labelZh: '优惠到期', target: 'offer'},
  {id: 'reset-scenario', label: 'Reset scenario', labelZh: '重置场景', target: 'none'},
];

const CONTROL_IDS = new Set(SCENARIO_CONTROLS.map(control => control.id));
const MAX_EVENTS = 25;
const MAX_SEEN_KEYS = 60;

export function ensureVisitorSpace(state) {
  if (!state.demoSpace || typeof state.demoSpace !== 'object') {
    state.demoSpace = {id: randomUUID(), seq: 0, events: [], seenEventKeys: []};
    return state.demoSpace;
  }
  if (typeof state.demoSpace.id !== 'string' || !state.demoSpace.id) state.demoSpace.id = randomUUID();
  if (!Number.isSafeInteger(state.demoSpace.seq) || state.demoSpace.seq < 0) state.demoSpace.seq = 0;
  if (!Array.isArray(state.demoSpace.events)) state.demoSpace.events = [];
  if (!Array.isArray(state.demoSpace.seenEventKeys)) state.demoSpace.seenEventKeys = [];
  return state.demoSpace;
}

function completedRequestIds(board) {
  return new Set(board.groups.filter(group => group.status === 'complete').flatMap(group => group.ids));
}

function currentPrefs(state) {
  return state.student ? state.sessions?.[state.student]?.prefs ?? null : null;
}

function primaryMerchant(state, board) {
  const list = board.directories.demo;
  const prefs = currentPrefs(state);
  if (prefs?.merchant) {
    const matched = list.find(m => m.id === prefs.merchant || m.name === prefs.merchant);
    if (matched) return matched;
  }
  const index = Number.isSafeInteger(state.scenario) ? state.scenario : 0;
  return list[index] ?? list[0] ?? null;
}

function preferredItem(merchant, prefs, {requireStock = false} = {}) {
  if (!merchant) return null;
  if (prefs?.product) {
    const matched = merchant.items.find(i => i.id === prefs.product || i.name === prefs.product);
    if (matched && (!requireStock || (matched.stock ?? 0) > 0)) return matched;
  }
  if (requireStock) {
    const inStock = merchant.items.find(i => (i.stock ?? 0) > 0);
    if (inStock) return inStock;
  }
  return merchant.items[0] ?? null;
}

function isOfferActive(offer, now) {
  return !offer.end || offer.end >= now;
}

function resolveTarget(state, board, type, rawTarget) {
  const target = rawTarget ?? {};
  const prefs = currentPrefs(state);
  const shops = board.directories.demo;

  if (type === 'partner-leaves') {
    if (target.requestId != null) return {ok: true, target: {requestId: target.requestId}};
    const completed = completedRequestIds(board);
    const active = board.requests.filter(r => !completed.has(r.id));
    const peer = active.find(r => r.owner !== state.student);
    const waiting = active.find(r => !board.groups.some(g => g.ids.includes(r.id)));
    const picked = peer ?? waiting ?? active[0] ?? null;
    if (!picked) {
      return {ok: false, error: 'invalid_target', reason: 'No active partner is waiting to leave.'};
    }
    return {ok: true, target: {requestId: picked.id}};
  }

  if (type === 'product-sold-out') {
    let merchantId = target.merchantId;
    if (merchantId == null) {
      if (target.itemId != null) {
        const ownerShop = shops.find(m => m.items.some(i => i.id === target.itemId));
        merchantId = ownerShop?.id;
      }
      if (merchantId == null) {
        const preferred = primaryMerchant(state, board);
        const pickedShop = (preferred && preferred.items.some(i => (i.stock ?? 0) > 0))
          ? preferred
          : (shops.find(m => m.items.some(i => (i.stock ?? 0) > 0)) ?? preferred);
        merchantId = pickedShop?.id;
      }
    }
    const merchant = shops.find(m => m.id === merchantId) ?? null;
    const itemId = target.itemId ?? preferredItem(merchant, prefs, {requireStock: true})?.id;
    return {ok: true, target: {merchantId, itemId}};
  }

  if (type === 'price-increases') {
    let merchantId = target.merchantId;
    if (merchantId == null) {
      if (target.itemId != null) {
        merchantId = shops.find(m => m.items.some(i => i.id === target.itemId))?.id;
      }
      if (merchantId == null) merchantId = primaryMerchant(state, board)?.id;
    }
    const merchant = shops.find(m => m.id === merchantId) ?? null;
    const itemId = target.itemId ?? preferredItem(merchant, prefs, {requireStock: true})?.id;
    const item = merchant?.items.find(i => i.id === itemId) ?? null;
    const price = target.price != null ? target.price : (item ? item.price + 200 : undefined);
    return {ok: true, target: {merchantId, itemId, price}};
  }

  if (type === 'new-partner-joins') {
    let merchantId = target.merchantId;
    if (merchantId == null) {
      if (target.itemId != null) {
        merchantId = shops.find(m => m.items.some(i => i.id === target.itemId))?.id;
      }
      if (merchantId == null) merchantId = primaryMerchant(state, board)?.id;
    }
    const merchant = shops.find(m => m.id === merchantId) ?? null;
    const itemId = target.itemId ?? preferredItem(merchant, prefs, {requireStock: true})?.id;
    const qty = target.qty != null ? target.qty : 1;
    const slots = merchant?.pickupSlots ?? [];
    const nowTime = board.now.slice(11);
    const defaultSlot = (prefs?.time && slots.includes(prefs.time))
      ? prefs.time
      : (slots.find(slot => slot >= nowTime) ?? slots[0]);
    const time = target.time != null ? target.time : defaultSlot;
    return {
      ok: true,
      target: {
        merchantId,
        itemId,
        qty,
        time,
        ...(target.alias != null ? {alias: target.alias} : {}),
      },
    };
  }

  if (type === 'promotion-expires') {
    let merchantId = target.merchantId;
    let offerId = target.offerId;
    if (merchantId == null) {
      if (offerId != null) {
        merchantId = shops.find(m => (m.offers ?? []).some(o => o.id === offerId))?.id;
      }
      if (merchantId == null) {
        const preferred = primaryMerchant(state, board);
        const preferredOffer = preferred?.offers?.find(o => isOfferActive(o, board.now));
        if (preferred && preferredOffer) {
          merchantId = preferred.id;
          offerId = preferredOffer.id;
        } else {
          const shopWithActive = shops.find(m => (m.offers ?? []).some(o => isOfferActive(o, board.now)));
          if (shopWithActive) {
            merchantId = shopWithActive.id;
            offerId = shopWithActive.offers.find(o => isOfferActive(o, board.now)).id;
          } else if (preferred) {
            merchantId = preferred.id;
            offerId = preferred.offers?.[0]?.id;
          }
        }
      }
    }
    if (offerId == null && merchantId != null) {
      const merchant = shops.find(m => m.id === merchantId);
      const activeOffer = merchant?.offers?.find(o => isOfferActive(o, board.now));
      offerId = activeOffer?.id ?? merchant?.offers?.[0]?.id;
    }
    return {ok: true, target: {merchantId, offerId}};
  }

  return {ok: true, target};
}

export function listScenarioControlsState(state) {
  const space = ensureVisitorSpace(state);
  const board = state.members.demo;
  const completed = completedRequestIds(board);
  const shopsById = new Map(board.directories.demo.map(merchant => [merchant.id, merchant]));

  const participants = board.requests
    .filter(request => !completed.has(request.id))
    .map(request => {
      const shop = shopsById.get(request.merchant);
      const item = shop?.items.find(entry => entry.id === request.item);
      const group = board.groups.find(entry => entry.ids.includes(request.id));
      const status = !group ? 'waiting' : group.status === 'complete' ? 'complete' :
        group.confirmed.includes(request.id) ? 'pending' : 'confirm';
      return {
        requestId: request.id,
        alias: request.alias,
        owner: request.owner ?? null,
        isCurrentStudent: Boolean(state.student && request.owner === state.student),
        merchantId: request.merchant,
        store: shop?.name ?? request.merchant,
        itemId: request.item,
        product: item?.name ?? request.item,
        qty: request.qty,
        time: request.earliest,
        status,
      };
    });

  const merchants = availableMerchants(board).map(merchant => ({
    id: merchant.id,
    name: merchant.name,
    fee: merchant.fee,
    slots: [...(merchant.pickupSlots ?? [])],
    items: merchant.items.map(item => ({
      id: item.id,
      name: item.name,
      price: item.price,
      stock: item.stock ?? 0,
      category: item.category ?? '',
    })),
    offers: (merchant.offers ?? []).map(offer => ({
      id: offer.id,
      name: offer.name,
      end: offer.end ?? null,
      active: isOfferActive(offer, board.now),
    })),
  }));

  const events = space.events.slice(-15).reverse().map(({id, seq, type, summary, at, effects}) => ({
    id,
    seq,
    type,
    summary,
    at,
    effects: structuredClone(effects ?? []),
  }));

  return {
    seq: space.seq,
    controls: SCENARIO_CONTROLS.map(control => ({...control})),
    participants,
    merchants,
    events,
  };
}

export function applyVisitorScenarioEvent(state, input, {actorId, now} = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !CONTROL_IDS.has(input.type)) {
    return {ok: false, error: 'unknown_event', reason: 'Unsupported scenario control.'};
  }
  if (input.target != null && (typeof input.target !== 'object' || Array.isArray(input.target))) {
    return {ok: false, duplicate: false, error: 'invalid_target', reason: 'Invalid event target.'};
  }

  const space = ensureVisitorSpace(state);
  const eventKey = typeof input.eventKey === 'string' && input.eventKey.length >= 1 && input.eventKey.length <= 80
    ? input.eventKey
    : null;
  if (eventKey && space.seenEventKeys.includes(eventKey)) {
    return {ok: false, duplicate: true, error: 'duplicate_event', reason: 'This event was already applied.'};
  }
  if (input.expectedSeq != null && input.expectedSeq !== space.seq) {
    return {ok: false, error: 'stale_event', reason: 'Scenario state changed. Refresh and try again.'};
  }

  const nowIso = now ?? new Date().toISOString();

  if (input.type === 'reset-scenario') {
    const fresh = seedDemo(state.scenario ?? 0);
    if (!state.members) state.members = fresh.members;
    else state.members.demo = fresh.members.demo;
    state.demoSpace = {id: space.id, seq: 0, events: [], seenEventKeys: []};
    return {
      ok: true,
      reset: true,
      duplicate: false,
      event: {
        id: randomUUID(),
        seq: 0,
        type: 'reset-scenario',
        target: null,
        at: nowIso,
        actorId: actorId ?? null,
        summary: 'The scenario was reset to its starting state.',
        effects: [{kind: 'reset'}],
      },
    };
  }

  const board = state.members.demo;
  const resolved = resolveTarget(state, board, input.type, input.target);
  if (!resolved.ok) {
    return {ok: false, duplicate: false, error: resolved.error, reason: resolved.reason};
  }
  const resolvedTarget = resolved.target;

  const orphaned = input.type === 'partner-leaves' && resolvedTarget.requestId
    ? board.requests
      .filter(request => request.targetPeer === resolvedTarget.requestId)
      .map(({id, owner, alias, merchant, item, earliest}) => ({id, owner, alias, merchant, item, earliest}))
    : [];

  const adapter = {
    spaces: {
      [space.id]: {
        id: space.id,
        code: 'GUEST0',
        label: 'Visitor Demo',
        board,
        pristine: seedDemo(state.scenario ?? 0).members.demo.directories.demo,
        events: [...space.events],
        seq: space.seq,
      },
    },
  };

  const res = applyEvent(
    adapter,
    space.id,
    {type: input.type, target: resolvedTarget},
    {actorId: actorId ?? state.student ?? 'visitor', now: nowIso},
  );

  if (!res.ok) {
    if (res.error === 'duplicate_event') {
      return {ok: false, duplicate: true, error: 'duplicate_event', reason: res.reason};
    }
    if (
      input.type === 'partner-leaves' &&
      res.error === 'invalid_target' &&
      space.events.some(entry => entry.type === 'partner-leaves' && entry.target?.requestId === resolvedTarget.requestId)
    ) {
      return {ok: false, duplicate: true, error: 'duplicate_event', reason: 'That partner has already left.'};
    }
    return {ok: false, duplicate: false, error: res.error, reason: res.reason};
  }

  if (input.type === 'partner-leaves' && orphaned.length) {
    const orphanedApplicants = [];
    for (const app of orphaned) {
      if (board.requests.some(request => request.id === app.id)) {
        transact(board, {type: 'withdraw', id: app.id});
      }
      orphanedApplicants.push({
        requestId: app.id,
        owner: app.owner,
        merchantId: app.merchant,
        itemId: app.item,
        time: app.earliest,
      });
    }
    if (res.event.effects[0]) {
      res.event.effects[0].orphanedApplicants = orphanedApplicants;
    }
  }

  const updatedSpace = adapter.spaces[space.id];
  space.seq = updatedSpace.seq;
  space.events = updatedSpace.events.slice(-MAX_EVENTS);
  if (eventKey) {
    space.seenEventKeys.push(eventKey);
    if (space.seenEventKeys.length > MAX_SEEN_KEYS) {
      space.seenEventKeys = space.seenEventKeys.slice(-MAX_SEEN_KEYS);
    }
  }

  return {ok: true, duplicate: false, event: res.event};
}
