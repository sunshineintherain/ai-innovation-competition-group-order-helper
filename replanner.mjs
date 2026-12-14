import {createHash} from 'node:crypto';
import {availableMerchants} from './board.mjs';
import {
  listOptions,
  findCrossTimeOptions,
  findCrossStoreOptions,
  findAddonOptimizations,
  revalidate,
  merchantMatches,
} from './optimizer.mjs';
import {assessOption} from './task-planner.mjs';

// A pickup request names one slot; a plan may shift a little without breaking the window.
export const PICKUP_TOLERANCE_MINUTES = 30;
export const DEFAULT_LIMITS = {maxTools: 8, timeoutMs: 4000};

export const CHANGE_LABELS = {
  zh: {
    store: '店铺', product: '商品', quantity: '数量', pickup: '取餐', total: '合计金额',
    savings: '省下', matchStatus: '配对状态', budget: '预算', noAddons: '拒绝加购',
  },
  en: {
    store: 'Store', product: 'Product', quantity: 'Quantity', pickup: 'Pickup', total: 'Total cost',
    savings: 'Savings', matchStatus: 'Match status', budget: 'Budget', noAddons: 'Add-on refusal',
  },
};

const EFFECT_ALIASES = {
  'partner-left': 'partner-left', 'partnerleft': 'partner-left', 'peer-left': 'partner-left',
  'member-left': 'partner-left', 'partner-quit': 'partner-left', 'partner-withdrew': 'partner-left',
  price: 'price', 'price-up': 'price', 'price-increase': 'price', 'price-change': 'price',
  'price-changed': 'price', 'price-hike': 'price',
  fee: 'fee', 'fee-up': 'fee', 'delivery-fee': 'fee', 'fee-change': 'fee',
  'sold-out': 'sold-out', soldout: 'sold-out', 'sold_out': 'sold-out',
  stock: 'stock', 'stock-out': 'stock', 'stock-change': 'stock',
  window: 'window', 'window-changed': 'window', 'pickup-window': 'window',
  'time-changed': 'window', 'slot-changed': 'window',
  'offer-expired': 'offer-expired', 'promotion-expired': 'offer-expired', 'offer-expire': 'offer-expired',
  'store-unavailable': 'store-unavailable', 'store-gone': 'store-unavailable',
  'store-closed': 'store-unavailable', 'merchant-unavailable': 'store-unavailable',
  'new-partner': 'new-partner', 'partner-joined': 'new-partner', 'partner-appears': 'new-partner',
  'new-waiting': 'new-partner',
  reset: 'reset', 'board-reset': 'reset',
};

const TEXT = {
  en: {
    invalid: {
      'partner-left': 'Your partner left the order.',
      price: 'The price changed.',
      fee: 'The delivery fee changed.',
      'sold-out': 'This item sold out.',
      stock: 'The stock level changed.',
      window: 'The pickup window changed.',
      'offer-expired': 'The promotion expired.',
      'store-unavailable': 'This store is no longer available.',
      'new-partner': 'A partner appeared who matches your order.',
      reset: 'The board was reset.',
    },
    summary: {
      'partner-left': 'A partner left your group, so I re-checked your options.',
      price: 'The price at {store} changed, so I re-checked your options.',
      fee: 'The delivery fee at {store} changed, so I re-checked your options.',
      'sold-out': '{item} sold out, so I re-checked your options.',
      stock: 'The stock at {store} changed, so I re-checked your options.',
      window: 'The pickup window at {store} changed, so I re-checked your options.',
      'offer-expired': 'The promotion at {store} expired, so I re-checked your options.',
      'store-unavailable': '{store} is no longer available, so I re-checked your options.',
      'new-partner': 'A partner appeared who matches your order, so I re-checked your options.',
      reset: 'The board was reset, so I re-checked your options.',
    },
    notAffected: 'This change does not affect your current order.',
    nothingFits: 'I could not find a replacement that keeps all your conditions.',
    confirmPublish: 'Publish this new order',
    confirmJoin: 'Join this group',
    wait: 'Wait for partners to join',
    relax: 'Would you like to allow another store or time?',
    joinStatus: 'Joining an existing group',
    waitStatus: 'Waiting for partners',
    noMatchStatus: 'No match yet',
  },
  zh: {
    invalid: {
      'partner-left': '你的伙伴离开了这单。',
      price: '价格变了。',
      fee: '配送费变了。',
      'sold-out': '这件商品卖完了。',
      stock: '库存变了。',
      window: '取餐时段变了。',
      'offer-expired': '优惠过期了。',
      'store-unavailable': '这家店已经不能用了。',
      'new-partner': '出现了和你订单匹配的伙伴。',
      reset: '拼单看板被重置了。',
    },
    summary: {
      'partner-left': '有伙伴离开了你的拼单，我重新帮你算了一遍。',
      price: '{store} 的价格变了，我重新帮你算了一遍。',
      fee: '{store} 的配送费变了，我重新帮你算了一遍。',
      'sold-out': '{item} 卖完了，我重新帮你算了一遍。',
      stock: '{store} 的库存变了，我重新帮你算了一遍。',
      window: '{store} 的取餐时段变了，我重新帮你算了一遍。',
      'offer-expired': '{store} 的优惠过期了，我重新帮你算了一遍。',
      'store-unavailable': '{store} 已经不能用了，我重新帮你算了一遍。',
      'new-partner': '出现了和你订单匹配的伙伴，我重新帮你算了一遍。',
      reset: '拼单看板被重置了，我重新帮你算了一遍。',
    },
    notAffected: '这次变动不影响你当前的订单。',
    nothingFits: '我没有找到能同时满足你所有条件的替代方案。',
    confirmPublish: '按这个方案发起拼单',
    confirmJoin: '加入这个拼单',
    wait: '等同学加入',
    relax: '要不要放宽一下店铺或时间？',
    joinStatus: '正在加入已有拼单',
    waitStatus: '等待同学加入',
    noMatchStatus: '暂无配对',
  },
};

const rm = sen => 'RM' + (sen / 100).toFixed(2);
const norm = value => String(value ?? '').trim().toLowerCase();
const token = value => norm(value).replace(/[^a-z0-9\u4e00-\u9fff]/g, '');
const minuteOf = value => {
  if (typeof value !== 'string' || !/^\d{2}:\d{2}$/.test(value)) return null;
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
};

/* ------------------------------------------------------------------ language */

export function detectLanguage(draft) {
  const history = Array.isArray(draft?.history) ? draft.history : [];
  const last = [...history].reverse().find(entry => entry?.role === 'user' && typeof entry.text === 'string');
  if (!last) return 'en';
  const ascii = (last.text.match(/[A-Za-z]/g) ?? []).length;
  const cjk = (last.text.match(/[\u3040-\u30ff\u3400-\u9fff]/g) ?? []).length;
  if (ascii === 0 && cjk === 0) return 'en';
  return ascii >= cjk ? 'en' : 'zh';
}

/* ------------------------------------------------------------------ effects */

function normalizeEffect(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = EFFECT_ALIASES[norm(raw.kind ?? raw.type ?? raw.effect)] ?? null;
  if (!kind) return null;
  const merchantRaw = raw.merchant ?? raw.merchantId ?? raw.store ?? raw.shop ?? raw.storeId ?? null;
  const merchantObject = merchantRaw && typeof merchantRaw === 'object' ? merchantRaw : null;
  const merchant = merchantObject ? (merchantObject.id ?? merchantObject.name ?? null) : merchantRaw;
  const merchantName = merchantObject ? (merchantObject.name ?? null) : (raw.merchantName ?? raw.storeName ?? null);
  const itemRaw = raw.item ?? raw.itemId ?? raw.product ?? null;
  const itemObject = itemRaw && typeof itemRaw === 'object' ? itemRaw : null;
  const item = itemObject ? (itemObject.id ?? itemObject.name ?? null) : itemRaw;
  const requestId = raw.requestId ?? raw.partnerId ?? raw.peerId ?? raw.targetPeer ??
    (kind === 'partner-left' || kind === 'new-partner' ? raw.id ?? null : null);
  return {
    kind,
    merchant: merchant == null ? null : String(merchant),
    merchantName: merchantName == null ? null : String(merchantName),
    item: item == null ? null : String(item),
    requestId: requestId == null ? null : String(requestId),
    raw,
  };
}

function tokenMatches(tokens, value) {
  const key = token(value);
  if (!key) return false;
  for (const candidate of tokens) {
    if (candidate === key) return true;
    if (candidate.length >= 5 && candidate.includes(key)) return true;
    if (key.length >= 5 && key.includes(candidate)) return true;
  }
  return false;
}

function itemMatches(item, query) {
  const q = norm(query);
  if (!q) return true;
  return norm(item.id) === q || norm(item.name).includes(q) || q.includes(norm(item.name)) ||
    norm(item.category) === q;
}

/* ------------------------------------------------------------------ context */

function boardsOf(state) {
  const members = state?.members ?? {};
  return Object.values(members).filter(board => board && typeof board === 'object');
}

function merchantsOf(state) {
  const seen = new Map();
  for (const board of boardsOf(state)) {
    for (const shop of availableMerchants(board)) seen.set(shop.id, shop);
  }
  return [...seen.values()];
}

function taskContext(state, user, draft) {
  const prefs = {...(draft?.prefs ?? {})};
  const task = draft?.task ?? null;
  // 任务约束是唯一真相：拒绝加购与取餐时间宽度都从 task 读，
  // 重规划只能收紧、不能偷偷放宽用户说过的话。
  if (task?.constraints?.acceptAddons?.value === false) prefs.noAddons = true;
  const tolerance = taskTimeTolerance(task);
  if (tolerance != null) prefs.timeTolerance = tolerance;
  const known = draft?.known ?? {};
  const options = Object.values(known).filter(option => option && typeof option === 'object');
  const presentedRefs = (draft?.presented ?? []).filter(ref => known[ref]);
  const pendingRef = draft?.pending?.kind === 'option' ? draft.pending.ref : null;
  const merchantTokens = new Set();
  const itemTokens = new Set();
  const peerIds = new Set();
  const ownIds = new Set();
  for (const option of options) {
    if (option.merchant) merchantTokens.add(token(option.merchant));
    if (option.store) merchantTokens.add(token(option.store));
    if (option.item) itemTokens.add(token(option.item));
    if (option.product) itemTokens.add(token(option.product));
    if (option.target) peerIds.add(option.target);
    if (option.order?.targetPeer) peerIds.add(option.order.targetPeer);
    if (option.order?.id) ownIds.add(option.order.id);
  }
  if (prefs.merchant) merchantTokens.add(token(prefs.merchant));
  if (prefs.product) itemTokens.add(token(prefs.product));
  if (draft?.orderId) ownIds.add(draft.orderId);
  const previousOption = pendingRef && known[pendingRef]
    ? known[pendingRef]
    : presentedRefs.map(ref => known[ref]).sort((a, b) => (a.pay ?? 0) - (b.pay ?? 0))[0] ?? null;
  return {
    prefs,
    task,
    known,
    options,
    presentedRefs,
    pendingRef,
    previousOption,
    merchantTokens,
    itemTokens,
    peerIds,
    ownIds,
    boards: boardsOf(state),
  };
}

/**
 * 用户允许的取餐时间宽度：说死就是 0（硬约束），说了区间就用区间宽度。
 * 读的是任务约束，不是助手随口说的偏好。
 */
export function taskTimeTolerance(task) {
  const constraint = task?.constraints?.time;
  if (!constraint) return null;
  if (constraint.level === 'hard') return 0;
  const earliest = minuteOf(constraint.earliest);
  const latest = minuteOf(constraint.latest);
  if (earliest != null && latest != null) return Math.max(0, Math.min(60, latest - earliest));
  return null;
}

/* ------------------------------------------------------------------ impact */

function impactOfEffect({effect, ctx}) {
  const kind = effect.kind;
  const refs = new Set();
  if (kind === 'reset') {
    for (const option of ctx.options) refs.add(option.ref);
    return {affected: true, refs};
  }
  if (kind === 'partner-left') {
    const id = effect.requestId;
    if (!id) return {affected: false, refs};
    for (const option of ctx.options) {
      if (option.target === id || option.order?.targetPeer === id) refs.add(option.ref);
    }
    for (const ownId of ctx.ownIds) {
      for (const board of ctx.boards) {
        for (const group of board.groups ?? []) {
          if (!group.ids?.includes(id) || !group.ids.includes(ownId)) continue;
          for (const option of ctx.options) if (option.order?.id === ownId) refs.add(option.ref);
        }
      }
    }
    return {affected: refs.size > 0, refs};
  }
  if (kind === 'new-partner') {
    const request = ctx.boards.flatMap(board => board.requests ?? []).find(row => row.id === effect.requestId);
    if (!request) return {affected: false, refs};
    const shop = ctx.boards.flatMap(board => board.directories?.[board.mode] ?? []).find(row => row.id === request.merchant);
    const item = shop?.items?.find(row => row.id === request.item);
    const merchantOk = !ctx.prefs.merchant || tokenMatches(ctx.merchantTokens, request.merchant) ||
      (shop ? merchantMatches(shop, ctx.prefs.merchant) : false);
    const productOk = !ctx.prefs.product || (item ? itemMatches(item, ctx.prefs.product) : false);
    const wanted = ctx.prefs.time ?? ctx.previousOption?.time ?? null;
    const timeOk = !wanted || (request.earliest <= wanted && wanted <= request.latest);
    return {affected: Boolean(merchantOk && productOk && timeOk), refs};
  }
  const merchantHit = effect.merchant
    ? tokenMatches(ctx.merchantTokens, effect.merchant) ||
      (effect.merchantName ? tokenMatches(ctx.merchantTokens, effect.merchantName) : false)
    : false;
  const itemHit = effect.item ? tokenMatches(ctx.itemTokens, effect.item) : false;
  if (!(merchantHit || (!effect.merchant && itemHit))) return {affected: false, refs};
  const storeLevel = kind === 'fee' || kind === 'window' || kind === 'offer-expired' || kind === 'store-unavailable';
  for (const option of ctx.options) {
    const sameMerchant = merchantHit && tokenMatches(new Set([token(option.merchant), token(option.store)]), effect.merchant);
    if (!sameMerchant && !(effect.merchantName && tokenMatches(new Set([token(option.merchant), token(option.store)]), effect.merchantName))) continue;
    if (!storeLevel && effect.item && !tokenMatches(new Set([token(option.item), token(option.product)]), effect.item)) continue;
    refs.add(option.ref);
  }
  return {affected: true, refs};
}

function analyzeDetailed({state, user, draft, effects}) {
  const language = detectLanguage(draft);
  const ctx = taskContext(state, user, draft);
  const list = Array.isArray(effects) ? effects : effects ? [effects] : [];
  const kinds = new Map();
  const merchants = new Set();
  const items = new Set();
  let affected = false;
  let reason = '';
  let primary = null;
  for (const raw of list) {
    const effect = normalizeEffect(raw);
    if (!effect) continue;
    const hit = impactOfEffect({effect, ctx});
    if (!hit.affected) continue;
    affected = true;
    if (!primary) {
      primary = effect;
      reason = TEXT[language].invalid[effect.kind] ?? TEXT[language].summary[effect.kind] ?? TEXT[language].notAffected;
    }
    for (const ref of hit.refs) kinds.set(ref, effect.kind);
    if (effect.merchant) merchants.add(effect.merchant);
    if (effect.merchantName) merchants.add(effect.merchantName);
    if (effect.item) items.add(effect.item);
  }
  if (primary) {
    const shop = merchantsOf(state).find(entry =>
      entry.id === primary.merchant || token(entry.id) === token(primary.merchant) ||
      token(entry.name) === token(primary.merchant) || token(entry.name) === token(primary.merchantName));
    primary.storeName = primary.merchantName ?? shop?.name ?? primary.merchant;
    const product = shop?.items?.find(entry => entry.id === primary.item || token(entry.name) === token(primary.item));
    primary.itemName = product?.name ?? primary.item;
  }
  return {
    affected, reason, affectedRefs: [...kinds.keys()], affectedMerchants: [...merchants], affectedItems: [...items], kinds, ctx, language, primary};
}

export function analyzeImpact({state, user, draft, effects} = {}) {
  const detail = analyzeDetailed({state, user, draft, effects});
  return {
    affected: detail.affected,
    reason: detail.affected ? detail.reason : TEXT[detail.language].notAffected,
    affectedRefs: detail.affectedRefs,
    affectedMerchants: detail.affectedMerchants,
    affectedItems: detail.affectedItems,
  };
}

/* ------------------------------------------------------------------ ranking */

function compareRank(a, b, prefs = {}) {
  const joinA = a.type === 'join' ? 0 : 1;
  const joinB = b.type === 'join' ? 0 : 1;
  if (joinA !== joinB) return joinA - joinB;
  const payA = a.pay ?? Number.MAX_SAFE_INTEGER;
  const payB = b.pay ?? Number.MAX_SAFE_INTEGER;
  if (payA !== payB) return payA - payB;
  const saveA = a.saving ?? 0;
  const saveB = b.saving ?? 0;
  if (saveA !== saveB) return saveB - saveA;
  const wanted = minuteOf(prefs.time);
  const shiftA = wanted != null && minuteOf(a.time) != null ? Math.abs(minuteOf(a.time) - wanted) : 0;
  const shiftB = wanted != null && minuteOf(b.time) != null ? Math.abs(minuteOf(b.time) - wanted) : 0;
  if (shiftA !== shiftB) return shiftA - shiftB;
  return String(a.ref ?? '').localeCompare(String(b.ref ?? ''));
}

export function rankOptions(options, prefs = {}) {
  return [...(options ?? [])].sort((a, b) => compareRank(a, b, prefs));
}

export function matchTier(option, prefs = {}) {
  const merchantOk = !prefs.merchant || tokenMatches(new Set([token(option.merchant), token(option.store)]), prefs.merchant);
  const productOk = !prefs.product || tokenMatches(new Set([token(option.item), token(option.product)]), prefs.product);
  if (merchantOk && productOk) return 0;
  if (merchantOk) return 1;
  return 2;
}

/* ------------------------------------------------------------------ plans */

function matchStatus(option, language) {
  if (!option) return language === 'zh' ? TEXT.zh.noMatchStatus : TEXT.en.noMatchStatus;
  if (option.type === 'join') return language === 'zh' ? TEXT.zh.joinStatus : TEXT.en.joinStatus;
  if (option.estimate != null) return language === 'zh' ? TEXT.zh.waitStatus : TEXT.en.waitStatus;
  return language === 'zh' ? TEXT.zh.noMatchStatus : TEXT.en.noMatchStatus;
}

function planShape(option, language) {
  if (!option) return null;
  return {
    ref: option.ref,
    store: option.store,
    product: option.product,
    quantity: option.quantity,
    pickup: option.point ? `${option.time} @ ${option.point}` : option.time,
    total: option.pay,
    savings: option.saving ?? 0,
    matchStatus: matchStatus(option, language),
    type: option.type,
  };
}

function optionShape(option, language) {
  return {
    ref: option.ref,
    store: option.store,
    product: option.product,
    quantity: option.quantity,
    pickup: option.point ? `${option.time} @ ${option.point}` : option.time,
    pay: option.pay,
    soloPay: option.soloPay ?? option.pay,
    savings: option.saving ?? 0,
    matchStatus: matchStatus(option, language),
    type: option.type,
    reason: option.reason,
    option,
  };
}

export function comparePlans(previous, next, language = 'en') {
  const labels = CHANGE_LABELS[language] ?? CHANGE_LABELS.en;
  const fields = ['store', 'product', 'quantity', 'pickup', 'total', 'savings', 'matchStatus'];
  const changed = [];
  const same = [];
  for (const field of fields) {
    const before = previous?.[field] ?? null;
    const after = next?.[field] ?? null;
    if (before === null && after === null) continue;
    if (String(before) === String(after)) same.push({field, label: labels[field], value: after});
    else changed.push({field, label: labels[field], before, after});
  }
  return {changed, same};
}

function constraintEntries(prefs, language) {
  const labels = CHANGE_LABELS[language] ?? CHANGE_LABELS.en;
  const entries = [];
  if (prefs.budget != null) entries.push({field: 'budget', label: labels.budget, value: rm(prefs.budget)});
  if (prefs.time) entries.push({field: 'pickup', label: labels.pickup, value: prefs.time});
  if (prefs.product) entries.push({field: 'product', label: labels.product, value: prefs.product});
  if (prefs.quantity != null) entries.push({field: 'quantity', label: labels.quantity, value: prefs.quantity});
  if (prefs.noAddons) {
    entries.push({
      field: 'noAddons',
      label: labels.noAddons,
      value: language === 'zh' ? '是，不要加购' : 'Yes, no add-ons',
    });
  }
  return entries;
}

function noPlanLabel(prefs, language) {
  const parts = [];
  if (prefs.budget != null) parts.push(language === 'zh' ? `${rm(prefs.budget)} 预算` : `your ${rm(prefs.budget)} budget`);
  if (prefs.time) parts.push(language === 'zh' ? `${prefs.time} 取餐时段` : `your ${prefs.time} pickup window`);
  if (language === 'zh') {
    return parts.length ? `没有符合你${parts.join('和')}的选项了。` : '暂时没有符合你条件的选项。';
  }
  return parts.length ? `No option still fits ${parts.join(' and ')}.` : 'No option still fits your constraints.';
}

/* ------------------------------------------------------------------ replan */

export function planReplan({state, user, draft, effects, event, limits, deps} = {}) {
  if (!draft || !state) return null;
  const detail = analyzeDetailed({state, user, draft, effects});
  if (!detail.affected) return null;
  const ctx = detail.ctx;
  const language = detail.language;
  const taskPrefs = ctx.prefs ?? {};
  const hasTask = ctx.options.length > 0 || ctx.presentedRefs.length > 0 ||
    Boolean(taskPrefs.merchant || taskPrefs.product || taskPrefs.time || taskPrefs.quantity != null);
  if (!hasTask) return null;

  const api = {
    listOptions, findCrossTimeOptions, findCrossStoreOptions, findAddonOptimizations, revalidate,
    ...(deps ?? {}),
  };
  const maxTools = Number.isFinite(limits?.maxTools) ? limits.maxTools : DEFAULT_LIMITS.maxTools;
  const timeoutMs = Number.isFinite(limits?.timeoutMs) ? limits.timeoutMs : DEFAULT_LIMITS.timeoutMs;
  const started = Date.now();
  let tools = 0;
  const run = fn => {
    if (tools >= maxTools || Date.now() - started > timeoutMs) return null;
    tools++;
    return fn();
  };

  const prefs = {...ctx.prefs};
  const merchants = merchantsOf(state);
  const scope = prefs.merchant ? merchants.filter(shop => merchantMatches(shop, prefs.merchant)) : merchants;
  const merchantAlive = !prefs.merchant || scope.length > 0;
  const productAlive = !prefs.product || scope.some(shop =>
    shop.items.some(item => itemMatches(item, prefs.product) && (item.stock ?? Infinity) >= (prefs.quantity ?? 1)));
  const searchPrefs = {...prefs};
  delete searchPrefs.noAddons;
  if (!merchantAlive) delete searchPrefs.merchant;
  if (!productAlive) delete searchPrefs.product;
  if (prefs.noAddons) delete searchPrefs.addons;
  if (searchPrefs.quantity == null) searchPrefs.quantity = 1;

  const baseOrder = ctx.previousOption?.order
    ? {
      merchant: merchantAlive ? ctx.previousOption.order.merchant : undefined,
      item: ctx.previousOption.order.item,
      earliest: ctx.previousOption.order.earliest,
      qty: ctx.previousOption.order.qty,
      addons: prefs.noAddons ? undefined : ctx.previousOption.order.addons,
    }
    : undefined;

  const admissible = option => {
    if (!option) return false;
    if (option.overBudget) return false;
    if (ctx.task) {
      // 用主仓自己的判定器：硬约束（预算、最晚取货、必须 18:30）不许被重规划放宽，
      // 用户明确拒绝过的策略（拒绝加购、拒绝某店某商品）也不许再冒出来。
      const verdict = assessOption(ctx.task, option, state);
      if (verdict.conflicts.some(conflict => conflict.code === 'rejected' || conflict.code === 'permission')) return false;
      const breaksHardRule = verdict.changes.some(change =>
        !change.allowed && ctx.task.constraints[change.field]?.level === 'hard');
      if (breaksHardRule) return false;
    }
    if (prefs.budget != null && (option.pay ?? 0) > prefs.budget) return false;
    if (prefs.time && option.time) {
      const wanted = minuteOf(prefs.time);
      const got = minuteOf(option.time);
      // 取餐时间宽度由用户原话决定：说死就是 0，说了区间就用区间宽度。
      const tolerance = Number.isFinite(prefs.timeTolerance) ? prefs.timeTolerance : PICKUP_TOLERANCE_MINUTES;
      if (wanted != null && got != null && Math.abs(got - wanted) > tolerance) return false;
    }
    if (prefs.noAddons && (option.addons?.length ?? 0) > 0) return false;
    return true;
  };

  const known = {};
  const pool = [];
  const collect = refs => {
    for (const ref of refs ?? []) {
      const option = known[ref];
      if (option && !pool.some(entry => entry.ref === option.ref)) pool.push(option);
    }
  };

  const primary = run(() => api.listOptions(state, user, searchPrefs, {joinOnly: false}));
  if (primary) {
    for (const option of primary) known[option.ref] = option;
    collect(primary.map(option => option.ref));
  }

  let candidates = pool.filter(admissible);
  if (!candidates.length) {
    const crossTime = run(() => api.findCrossTimeOptions(state, user, searchPrefs, {known, baseOrder, limit: 3}));
    if (crossTime) collect(crossTime.map(entry => entry.ref));
    candidates = pool.filter(admissible);
  }
  if (!candidates.length) {
    const crossStore = run(() => api.findCrossStoreOptions(state, user, searchPrefs, {known, baseOrder, primaryOptions: pool, limit: 3}));
    if (crossStore) collect(crossStore.map(entry => entry.ref));
    candidates = pool.filter(admissible);
  }
  if (!candidates.length && !prefs.noAddons) {
    const addons = run(() => api.findAddonOptimizations(state, user, searchPrefs, {known, baseOrder, primaryOptions: pool, limit: 3}));
    if (addons) collect(addons.map(entry => entry.ref));
    candidates = pool.filter(admissible);
  }

  const maxTier = !merchantAlive ? 2 : (!productAlive ? 1 : 0);
  const ranked = [...candidates]
    .filter(option => matchTier(option, prefs) <= maxTier)
    .sort((a, b) => matchTier(a, prefs) - matchTier(b, prefs) || compareRank(a, b, prefs));

  const validated = [];
  for (const option of ranked) {
    if (validated.length >= 3) break;
    const check = run(() => api.revalidate(state, user, option));
    if (!check) break;
    if (check.status !== 'available') continue;
    const fresh = check.option ?? option;
    if (!admissible(fresh)) continue;
    validated.push(fresh);
  }

  // 原方案要展示「被打破的那张卡」：先看用户当前待确认的，没有就取被事件影响的那张。
  const brokenOption = detail.affectedRefs.map(ref => ctx.known?.[ref]).find(Boolean) ?? null;
  const previousOption = (ctx.pendingRef && ctx.known?.[ctx.pendingRef])
    ? ctx.known[ctx.pendingRef]
    : (brokenOption ?? ctx.previousOption);
  const previousPlan = planShape(previousOption, language);
  const newOption = validated[0] ?? null;
  const newPlan = planShape(newOption, language);
  const options = newPlan ? validated.map(option => optionShape(option, language)) : [];

  const compared = comparePlans(previousPlan, newPlan, language);
  const sameFields = new Set(compared.same.map(entry => entry.field));
  const whatStayedTheSame = [...compared.same];
  for (const entry of constraintEntries(prefs, language)) {
    if (sameFields.has(entry.field)) continue;
    sameFields.add(entry.field);
    whatStayedTheSame.push(entry);
  }
  const whatChanged = compared.changed;

  const nextActions = [];
  if (newPlan) {
    nextActions.push({
      id: 'confirm_new_plan',
      kind: 'confirm_new_plan',
      label: newPlan.type === 'join'
        ? (language === 'zh' ? TEXT.zh.confirmJoin : TEXT.en.confirmJoin)
        : (language === 'zh' ? TEXT.zh.confirmPublish : TEXT.en.confirmPublish),
    });
    if (newPlan.type === 'publish') {
      nextActions.push({id: 'wait', kind: 'wait', label: language === 'zh' ? TEXT.zh.wait : TEXT.en.wait});
    }
    if (previousPlan && newPlan.total > previousPlan.total) {
      nextActions.push({id: 'relax_constraint', kind: 'relax_constraint', label: language === 'zh' ? TEXT.zh.relax : TEXT.en.relax});
    }
  } else {
    nextActions.push({id: 'no_plan', kind: 'no_plan', label: noPlanLabel(prefs, language)});
  }

  const kind = detail.primary?.kind ?? 'reset';
  const template = (language === 'zh' ? TEXT.zh : TEXT.en).summary[kind] ?? TEXT.en.summary.reset;
  const store = detail.primary?.storeName ?? detail.primary?.merchant ?? '';
  const item = detail.primary?.itemName ?? detail.primary?.item ?? '';
  let whatHappened = template.replace('{store}', store).replace('{item}', item);
  if (!newPlan) whatHappened += language === 'zh' ? ` ${TEXT.zh.nothingFits}` : ` ${TEXT.en.nothingFits}`;

  return {
    affected: true,
    reason: detail.reason,
    affectedRefs: detail.affectedRefs,
    invalidated: detail.affectedRefs.map(ref => ({
      ref,
      reason: (language === 'zh' ? TEXT.zh : TEXT.en).invalid[detail.kinds.get(ref) ?? kind] ?? TEXT.en.invalid.reset,
    })),
    previousPlan,
    newPlan,
    options,
    whatChanged,
    whatStayedTheSame,
    nextActions,
    summary: {whatHappened, language},
  };
}

/* ------------------------------------------------------------------ guard */

export function createReplanGuard() {
  const inflight = new Map();
  const seqs = new Map();
  const seen = new Set();
  let counter = 0;
  const spaceOf = key => String(key ?? '').split('|')[0] || String(key ?? '');
  return {
    begin(key, eventSeq) {
      const space = spaceOf(key);
      if (Number.isFinite(eventSeq)) {
        const latest = seqs.get(space);
        if (latest != null && eventSeq < latest) return {ok: false, error: 'stale_event'};
        seqs.set(space, latest == null ? eventSeq : Math.max(latest, eventSeq));
      }
      if (inflight.has(key)) return {ok: false, error: 'replan_in_progress'};
      counter += 1;
      const token = `replan-${counter}`;
      inflight.set(key, token);
      return {ok: true, token};
    },
    finish(key, token) {
      if (inflight.get(key) === token) inflight.delete(key);
    },
    isStale(key, eventSeq) {
      if (!Number.isFinite(eventSeq)) return false;
      const latest = seqs.get(spaceOf(key));
      return latest != null && eventSeq < latest;
    },
    seen(eventId, userKey) {
      return seen.has(`${eventId}::${userKey}`);
    },
    markSeen(eventId, userKey) {
      seen.add(`${eventId}::${userKey}`);
    },
    seq(space) {
      return seqs.get(String(space ?? '')) ?? null;
    },
  };
}

/* ------------------------------------------------------------------ fingerprint */

export function summaryFingerprint(result) {
  if (!result) return '';
  const payload = {
    affectedRefs: result.affectedRefs ?? [],
    invalidated: (result.invalidated ?? []).map(entry => entry.ref),
    whatChanged: (result.whatChanged ?? []).map(entry => [entry.field, entry.before, entry.after]),
    whatStayedTheSame: (result.whatStayedTheSame ?? []).map(entry => [entry.field, entry.value]),
    newPlan: result.newPlan
      ? [result.newPlan.ref, result.newPlan.store, result.newPlan.product, result.newPlan.pickup, result.newPlan.total]
      : null,
    nextActions: (result.nextActions ?? []).map(entry => entry.id),
    summary: result.summary?.whatHappened ?? '',
  };
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}
