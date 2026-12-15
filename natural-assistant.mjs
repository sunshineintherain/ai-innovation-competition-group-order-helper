import {catalogEnglish} from './public/catalog-language.mjs';
// Conversational group-order agent with layered guardrails, order optimization tools, and lifecycle hooks.
// The server owns identity, prices, stock, seats, order state, and deterministic + zero-temp authorization checks.
import {randomUUID} from 'node:crypto';
import {ensureTask, updateTask, editTask, taskPrefs, assessOption, planTask, refreshTaskPlan, taskUndoView} from './task-planner.mjs';
import {parseWhatIf, runWhatIf} from './what-if.mjs';
import {checkoutDelivery, deliveryClassOf, pickupTimePattern, timeChoices} from './public/order-checkout.mjs';
import {availableMerchants} from './board.mjs';
import {inspect, quoteOptions} from './engine.mjs';
import {memberAction} from './member-board.mjs';
import {composeChatSystemPrompt, defaultChatStrategyPrompt} from './agent-default.mjs';
import {resolveChatPrompt} from './agent.mjs';
import {
  modes,
  rm,
  minutes,
  clock,
  availableSlots,
  canPickAt,
  normalizeAddons,
  readableAddons,
  itemFits,
  merchantMatches,
  makeOrder,
  makeOption,
  publicCard,
  revalidate,
  listOptions,
  findCrossTimeOptions,
  findCrossStoreOptions,
  findAddonOptimizations,
  summarizeStoreRules,
} from './optimizer.mjs';

export {
  availableSlots,
  normalizeAddons,
  readableAddons,
  makeOrder,
  makeOption,
  publicCard,
  revalidate,
  listOptions,
  findCrossTimeOptions,
  findCrossStoreOptions,
  findAddonOptimizations,
  summarizeStoreRules,
};

const validTime = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
const short = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 40;
const positive = value => Number.isInteger(value) && value > 0;
const chinese = '一二三四五六七八九';

const PHONE_INTL_RX = /\+\d[\d ().-]{6,}\d/g;
const PHONE_BARE_RX = /(?<!\d)(?<![\da-fA-F]-[\da-fA-F]{0,2})(?:01\d[- ]?\d{3,4}[- ]?\d{4}|1[3-9]\d[- ]?\d{4}[- ]?\d{4})(?!\d)/g;
const EXTERNAL_URL_RX = /https?:\/\/\S+/gi;
// 用户把取餐时间说成一个区间（6:30 到 6:45）还是说死（只能 6:30）？
// 任务约束里已经记下了这个窗口，重新规划必须照它来，不能偷偷放宽。
function minuteOf(value) {
  const match = String(value ?? '').match(/^(\d{1,2}):([0-5]\d)$/);
  if (!match) return null;
  const hours = Number(match[1]);
  if (hours > 23) return null;
  return hours * 60 + Number(match[2]);
}
export function pickupTolerance(task) {
  const constraint = task?.constraints?.time;
  const earliest = minuteOf(constraint?.earliest);
  const latest = minuteOf(constraint?.latest);
  if (earliest == null || latest == null) return null;
  return Math.max(0, Math.min(60, latest - earliest));
}

// 一句话是不是英文：英文场景（比赛演示）必须用英文回复。
export function isEnglishText(text) {
  const value = String(text ?? '');
  const cjk = (value.match(/[\u4e00-\u9fa5]/g) ?? []).length;
  const latin = (value.match(/[A-Za-z]/g) ?? []).length;
  return latin >= 3 && latin > cjk;
}
const RM_AMOUNT_RX = /RM\s*(\d+(?:\.\d{1,2})?)/gi;
// 内部标注只给模型看，绝不能漏到给用户看的话里。
const INTERNAL_ANNOTATION_RX = /\[\s*(?:报价卡|系统通知|取餐提醒|内部标注|提示)\s*[:：][^\]]*\]|【\s*(?:系统通知|报价卡|取餐提醒)\s*】/g;

export const redactText = value => String(value ?? '')
  .replace(PHONE_INTL_RX, '[联系方式已省略]')
  .replace(PHONE_BARE_RX, '[联系方式已省略]');

export const MAX_MODEL_STEPS = 6;

const CN_DIGITS = '零一二三四五六七八九';
function chineseNumber(value) {
  if (!Number.isInteger(value) || value < 0 || value > 99) return null;
  if (value < 10) return CN_DIGITS[value];
  const tens = Math.floor(value / 10);
  const ones = value % 10;
  return (tens === 1 ? '' : CN_DIGITS[tens]) + '十' + (ones ? CN_DIGITS[ones] : '');
}
// 一个金额在人话里的几种写法。助手说「七块五」也算把价报出来了。
export function priceWordForms(sen) {
  if (!Number.isFinite(sen)) return [];
  const forms = new Set([rm(sen)]);
  const yuan = sen / 100;
  const whole = Math.floor(yuan);
  const cents = sen % 100;
  forms.add(yuan.toFixed(2));
  forms.add(String(yuan));
  const cnWhole = whole >= 1 && whole <= 99 ? chineseNumber(whole) : null;
  if (cnWhole) {
    if (cents === 0) {
      forms.add(cnWhole + '块');
      forms.add(whole + '块');
    } else {
      forms.add(cnWhole + '块' + chineseNumber(cents));
      forms.add(cnWhole + '块' + chineseNumber(cents) + '毛');
      forms.add(whole + '块' + cents);
    }
  }
  return [...forms];
}
function mentionsPrice(text, sen) {
  if (sen == null || !Number.isFinite(sen)) return false;
  for (const form of priceWordForms(sen)) {
    if (/^[0-9.]+$/.test(form)) {
      const re = new RegExp('(?<![\\d.])' + form.replace('.', '\\.') + '(?![\\d])');
      if (re.test(text)) return true;
    } else if (text.includes(form)) {
      return true;
    }
  }
  return false;
}
export const MAX_TOOL_CALLS = 8;

/* ------------------------------------------------------------------ quotes & catalog hints */

function waitingPeersHint(state, user, prefs) {
  const rows = [];
  for (const mode of modes) {
    const board = state.members[mode];
    const unavailable = new Set(board.groups.flatMap(group => group.ids));
    for (const peer of board.requests) {
      if (peer.owner === user.id || unavailable.has(peer.id) || peer.targetPeer || peer.date !== board.now.slice(0, 10)) continue;
      const shop = availableMerchants(board).find(s => s.id === peer.merchant);
      const item = shop?.items.find(i => i.id === peer.item);
      if (!shop || !item) continue;
      if (prefs.merchant && !merchantMatches(shop, prefs.merchant)) continue;
      rows.push({
        store: shop.name,
        peer_product: item.name,
        peer_quantity: peer.qty,
        pickup_window: peer.earliest === peer.latest ? peer.earliest : `${peer.earliest}-${peer.latest}`,
        minimum_order: shop.minimumSubtotal ? rm(shop.minimumSubtotal) : null,
        order_fee: rm(shop.fee),
      });
    }
  }
  return rows.slice(0, 8);
}

function catalogHint(state, prefs) {
  // 条件卡得太死就会返回空清单，模型拿不到任何线索只能反复瞎搜。
  // 这里逐级放宽：先按原条件，放宽糖度，再放宽品名，最后放宽店铺。
  if (!prefs.product && !prefs.sugar && !prefs.merchant) return [];
  const relaxations = [
    prefs,
    {...prefs, sugar: undefined},
    {...prefs, product: undefined},
    {...prefs, product: undefined, sugar: undefined},
    {...prefs, merchant: undefined, product: undefined, sugar: undefined},
  ];
  for (const relaxed of relaxations) {
    const rows = [];
    for (const mode of modes) {
      const board = state.members[mode];
      for (const shop of availableMerchants(board)) {
        if (relaxed.merchant && !merchantMatches(shop, relaxed.merchant)) continue;
        for (const item of shop.items.filter(item => itemFits(item, {...relaxed, quantity: 1}))) {
          rows.push({
            store: shop.name,
            product: item.name,
            price: rm(item.price),
            fee: rm(shop.fee),
            minimum_order: shop.minimumSubtotal ? rm(shop.minimumSubtotal) : null,
            pickup_times: availableSlots(shop, board.now),
          });
        }
      }
    }
    if (rows.length) return rows.slice(0, 8);
  }
  return [];
}

function modelQuote(option) {
  const join = option.type === 'join';
  return {
    ref: option.ref,
    approval_required:join, confirmed:false,
    kind: join ? '申请加入已有拼单，等待发起人批准' : '发起新拼单',
    store: option.store,
    product: option.product,
    quantity: option.quantity,
    ...(option.addons?.length
      ? {addons: option.addons.map(a => ({name: a.name, quantity: a.qty, unit_price: rm(a.unitPrice)}))}
      : {}),
    pickup_time: option.time,
    delivery: option.deliveryClass === 1 ? '宿舍楼下' : '学校门口',
    unit_price: rm(option.unitPrice),
    order_fee: rm(option.fee),
    your_pay: rm(option.pay),
    solo_pay: option.soloFeasible===false || option.underMinimum ? null : rm(option.soloPay ?? option.pay),
    group_pay: join ? rm(option.pay) : null,
    saved_amount: join && option.soloFeasible!==false ? rm((option.soloPay??option.pay)-option.pay) : null,
    applied_offer: option.appliedOffer ?? null,
    opt_kind: option.optKind ?? null,
    opt_badge: option.optBadge ?? null,
    your_pay_meaning: join
      ? '当前加入报价，提交前仍须重新核验伙伴与价格'
      : '按当前报价核算；尚无匹配伙伴，不能承诺成团或节省金额',
    ...(join
      ? {seats: '已有 1 人在等，加入后 2 人满员成团'}
      : {
          estimate_with_partner: option.estimate == null ? null : rm(option.estimate),
          estimate_only: true,
          minimum_order: option.minimum ? rm(option.minimum) : null,
        }),
    over_budget: !!option.overBudget,
    reason: option.reason,
    match_status: option.matchStatus,
    retained_conditions: option.retained,
    changes_requiring_review: option.changes,
    demo: option.mode === 'demo',
  };
}

/* ------------------------------------------------------------------ order status */

function waitingOrderPay(board, shop, item, order) {
  if (!shop || !item) return undefined;
  const line = inspect(order, shop, board.now);
  if (typeof line !== 'string') {
    return quoteOptions(shop, [line], board.now).options[0].total;
  }
  const addonSum = (order.addons ?? []).reduce((sum, a) => {
    const prod = shop.items.find(i => i.id === a.item);
    return sum + (prod ? prod.price * a.qty : 0);
  }, 0);
  return item.price * order.qty + addonSum + shop.fee;
}

export function orderStatus(state, userId, orderId) {
  if (!orderId) return {state: 'none'};
  for (const mode of modes) {
    const board = state.members[mode];
    const order = board.requests.find(request => request.id === orderId && request.owner === userId);
    if (!order) continue;
    const shop = board.directories[board.mode].find(shop => shop.id === order.merchant);
    const item = shop?.items.find(item => item.id === order.item);
    const addons = shop ? readableAddons(shop, order.addons ?? []) : [];
    const base = {
      mode,
      orderId,
      store: shop?.name,
      product: item?.name,
      quantity: order.qty,
      addons,
      time: order.earliest,
      point: order.point,
      merchant: order.merchant,
      dorm: order.dorm,
      deliveryClass: deliveryClassOf(shop),
      role: order.targetPeer ? 'joiner' : 'host',
      willPickup: order.willPickup === true,
    };
    const group = board.groups.find(group => group.ids.includes(order.id));
    if (group) {
      const partnerId = group.ids.find(id => id !== order.id);
      const partner = board.requests.find(request => request.id === partnerId);
      const runnerRequest = group.runner ? board.requests.find(request => request.id === group.runner) : null;
      Object.assign(base, {
        partner: partner?.alias,
        partnerId,
        pay: group.rows.find(row => row.id === order.id)?.pay,
        groupKey: group.key,
        pickup: group.pickup,
        total: group.total,
        pickupRunner: runnerRequest?.alias ?? null,
        deliveryClass: group.deliveryClass ?? base.deliveryClass,
        runnerAssignment: group.runnerAssignment,
        pickupMembers: group.ids
          .map(id => board.requests.find(request => request.id === id)?.alias)
          .filter(Boolean),
      });
      if (group.status === 'complete') return {...base, state: 'complete'};
      return {
        ...base,
        state: group.confirmed.includes(order.id) ? 'waiting_partner_confirmation' : 'needs_my_confirmation',
        multipleOffers: (group.choices?.length ?? 1) > 1,
      };
    }
    if (order.targetPeer && !board.requests.some(request => request.id === order.targetPeer)) {
      return {...base, state: 'host_left'};
    }
    return {...base, state: 'waiting', pay: waitingOrderPay(board, shop, item, order)};
  }
  return {state: 'gone', orderId};
}

const statusMeaning = {
  none: '当前没有通过对话发起或加入的拼单',
  waiting: '已发起，正在等伙伴加入（尚未成单）',
  needs_my_confirmation: '有同学申请加入你的拼单，等你同意后成单',
  waiting_partner_confirmation: '你已提交加入，等对方（发起人）同意后成单',
  complete: '已成单，可在订单详情查看对方 WhatsApp',
  host_left: '发起人已撤回',
  gone: '之前的拼单请求已撤回或失效',
};
const statusEnglish = {
  waiting: 'waiting for someone to join',
  needs_my_confirmation: 'waiting for you to approve a join request',
  waiting_partner_confirmation: 'waiting for the host to approve your request',
  complete: 'confirmed',
  host_left: 'cancelled by the host',
  gone: 'withdrawn or expired',
};

function modelStatus(status) {
  const {state, store, product, quantity, addons, time, pay, partner, role, pickup} = status;
  return {
    state,
    meaning: statusMeaning[state],
    ...(store
      ? {
          store,
          product,
          quantity,
          ...(addons?.length ? {addons: addons.map(a => ({name: a.name, quantity: a.qty, unit_price: rm(a.unitPrice)}))} : {}),
          pickup_time: pickup ?? time,
          delivery: status.deliveryClass === 1 ? '宿舍楼下' : '学校门口',
          role: role === 'host' ? '发起人' : '加入者',
          ...(pay != null ? {your_pay: rm(pay)} : {}),
          ...(partner ? {partner_nickname: partner} : {}),
        }
      : {}),
    ...(status.willPickup !== undefined
      ? {
          pickup: {
            i_volunteered: Boolean(status.willPickup),
            runner: status.pickupRunner ?? null,
            delivery: status.deliveryClass === 1 ? '宿舍楼下' : '学校门口',
            assignment: status.runnerAssignment ?? null,
            members: status.pickupMembers ?? [],
          },
        }
      : {}),
  };
}

function publicStatus(status) {
  const {state, store, product, quantity, addons, time, point, pay, partner, role, pickup, mode, dorm, deliveryClass} = status;
  return {
    state, store, product, quantity, addons: addons ?? [], time: pickup ?? time, point, pay, partner, role, mode, dorm, deliveryClass,
    orderId: status.orderId,
    pickup: {
      runner: status.pickupRunner ?? null,
      assignment: status.runnerAssignment ?? null,
      mine: Boolean(status.willPickup),
    },
  };
}

/* ------------------------------------------------------------------ drafts and notices */

function legacyPreferences(state, previous) {
  const shop = previous?.merchant &&
    modes.flatMap(mode => state.members[mode].directories[mode]).find(shop => shop.id === previous.merchant);
  const item = shop?.items.find(item => item.id === previous?.item);
  return item
    ? {
        merchant: shop.name,
        product: item.category ?? item.name,
        quantity: previous.qty,
      }
    : {};
}

function signature(status) {
  return [
    status.state,
    status.groupKey ?? '',
    status.partnerId ?? '',
    status.orderId ?? '',
    status.pickupRunner ?? '',
  ].join('|');
}

export function ensureDraft(state, user) {
  state.assistant ??= {};
  const previous = state.assistant[user.id];
  if (previous?.workflow === 'natural' && previous.version === 2) return {draft: previous, changed: false};
  const history = (previous?.history ?? []).map(entry => ({
    role: entry.role === 'assistant' ? 'assistant' : 'user',
    text: redactText(entry.text ?? entry),
  }));
  if (previous?.workflow === 'natural' && previous.message) {
    history.push({role: 'assistant', text: redactText(previous.message)});
  }
  const draft = {
    id: previous?.id ?? randomUUID(),
    workflow: 'natural',
    version: 2,
    revision: (previous?.revision ?? 0) + 1,
    history: history.slice(-24),
    prefs: previous?.workflow === 'natural' ? previous.prefs ?? {} : legacyPreferences(state, previous),
    known: {},
    presented: [],
    pending: null,
    invalidated: Array.isArray(previous?.invalidated) ? previous.invalidated.slice(-24) : [],
    orderId: previous?.orderId,
    messageIds: previous?.messageIds ?? [],
    writes: {},
    trace: [],
  };
  if (previous && previous.workflow !== 'natural') {
    draft.history.push({
      role: 'notice',
      kind: 'migrated',
      text: '之前的快捷选项对话已转为聊天模式，原有拼单进度会保留。直接说你的想法就行。',
      textEn: 'Your conversation has moved to chat mode. Your existing group orders are still here.',
    });
  }
  draft.watch = {sig: signature(orderStatus(state, user.id, draft.orderId))};
  state.assistant[user.id] = draft;
  return {draft, changed: true};
}

function notice(draft, kind, text, textEn) {
  // 同一条通知不重复刷屏（重新报价会让签名变化，可能再次触发同一条通知）。
  const last = draft.history[draft.history.length - 1];
  if (last?.role === 'notice' && last.kind === kind && last.text === text) return;
  draft.history = [...draft.history, {role: 'notice', kind, text, textEn, at: Date.now()}].slice(-40);
  draft.revision++;
}

/**
 * 同步所有对话草稿：进度通知、方案重算。
 * scopeFor 让调用方按人给出「这个人能看到的状态视图」——
 * 演示空间里的同学必须按空间看板重算，否则会被正式看板的方案覆盖。
 */
export function syncNatural(state, actorId, scopeFor = null) {
  for (const [userId, draft] of Object.entries(state.assistant ?? {})) {
    if (draft?.workflow !== 'natural' || draft.version !== 2) continue;
    const scope = scopeFor ? scopeFor(state, userId) : state;
    let status = orderStatus(scope, userId, draft.orderId);
    const before = draft.watch?.state ?? draft.watch?.sig?.split('|')[0] ?? 'none';
    const sig = signature(status);
    if (draft.task && status.state !== 'complete') {
      const user=state.accounts?.find(a=>a.id===userId)??{id:userId,name:'同学'};
      refreshTaskPlan(scope,user,draft,{cause:before!==status.state?'partner_changed':'catalog_or_quote_changed'});
    }
    if (draft.watch?.sig === sig) continue;
    const mine = userId === actorId;
    const addonPart = status.addons?.length
      ? ' + ' + status.addons.map(a => `${a.name} × ${a.qty}`).join('、')
      : '';
    const place = status.store
      ? `${status.store}（${status.product} × ${status.quantity}${addonPart}，${status.pickup ?? status.time} 取货）`
      : '这次拼单';
    const placeEn = status.store
      ? `the group order from ${status.store} (${status.product} × ${status.quantity}, pickup at ${status.pickup ?? status.time})`
      : 'this group order';
    if (status.state === 'host_left') {
      notice(draft, 'host-left', `发起人撤回了${place}，原方案已不能加入。保留你的要求并重新查找；撤回旧申请需要你确认。要查看新方案吗？`,
        `The host withdrew ${placeEn}. The original option is unavailable. Your requirements are preserved; withdrawing your request requires confirmation. Review alternatives?`);
      draft.pending = null;
    } else if (!mine) {
      if (status.state === 'needs_my_confirmation') {
        notice(draft, 'needs-confirmation', `${status.partner} 想加入你的${place}。两人成团后你预计付 ${rm(status.pay)}。同意的话请先核对取餐时间和配送信息；想再等等也没关系。`,
          `${status.partner} wants to join ${placeEn}. Your estimated share is ${rm(status.pay)}. Review the pickup time and delivery details before approving.`);
      } else if (status.state === 'waiting_partner_confirmation') {
        notice(draft, 'candidate', `你已成为${place}的候选成员，等发起人同意后成单。`,
          `Your request to join ${placeEn} is awaiting the host’s approval.`);
      } else if (status.state === 'complete') {
        const pickupLine = status.pickupRunner
          ? `${status.runnerAssignment === 'random' ? '系统随机指定' : '取餐人：'}${status.pickupRunner}，从学校门口把整单带到宿舍楼下。`
          : status.dorm ? '餐厅将整单直送宿舍楼下。' : '';
        const pickupEn = status.pickupRunner
          ? ` ${status.pickupRunner} will collect the order at the school gate and bring it to the dorm entrance.`
          : status.dorm ? ' The restaurant will deliver to the dorm entrance.' : '';
        notice(draft, 'complete', `成单了！${place}已满 2 人，你应付 ${rm(status.pay)}。${pickupLine}点「查看订单详情」可以看到 ${status.partner} 的 WhatsApp。`,
          `${placeEn} is confirmed. Your share is ${rm(status.pay)}.${pickupEn} Open order details to view your partner’s WhatsApp.`);
      } else if (status.state === 'waiting' && ['needs_my_confirmation', 'waiting_partner_confirmation'].includes(before)) {
        notice(draft, 'partner-left', `刚才申请加入的同学退出了，${place}重新回到等待中，有人加入我会马上告诉你。`,
          `The other member withdrew their request. Your group order is open for someone else to join.`);
      } else if (status.state === 'gone' && before !== 'gone') {
        notice(draft, 'gone', `${place}已经失效或被撤回。需要的话我可以帮你重新找。`,
          'The group order expired or was withdrawn. I can help you find another option.');
      }
    }
    if (status.state === 'needs_my_confirmation') draft.pending = {kind: 'confirm', groupKey: status.groupKey};
    else if (draft.pending?.kind === 'confirm') draft.pending = null;
    draft.watch = {sig: signature(status), state: status.state};
  }
}

/* ------------------------------------------------------------------ re-planning */

/**
 * 把一次「重新规划」的结果落到某个同学的对话草稿上：
 * 失效的报价标记为不可提交，新方案登记为已知报价并可展示，最后写入一张变化说明卡片。
 * 这里只改对话状态，不做任何下单、加入或取消。
 */
export function applyReplanResult(state, user, result) {
  if (!result || result.affected !== true) return {changed: false};
  const draft = ensureDraft(state, user).draft;
  const now = new Date().toISOString();
  const invalidated = Array.isArray(draft.invalidated) ? [...draft.invalidated] : [];
  for (const entry of result.invalidated ?? []) {
    if (!entry?.ref) continue;
    if (!invalidated.some(item => item.ref === entry.ref)) {
      invalidated.push({ref: entry.ref, reason: entry.reason ?? '', at: now});
    }
  }
  draft.invalidated = invalidated.slice(-24);

  const known = {...draft.known};
  const options = result.options ?? [];
  for (const entry of options) {
    if (entry?.option?.ref) known[entry.option.ref] = entry.option;
  }
  const newOption = options.find(entry => entry?.ref === result.newPlan?.ref)?.option;
  if (newOption?.ref) known[newOption.ref] = newOption;
  draft.known = known;

  const presented = new Set(draft.presented ?? []);
  for (const entry of options) if (entry?.option?.ref) presented.add(entry.option.ref);
  if (newOption?.ref) presented.add(newOption.ref);
  draft.presented = [...presented].slice(-24);

  draft.pending = newOption?.ref ? {kind: 'option', ref: newOption.ref} : null;
  draft.history = [
    ...(draft.history ?? []),
    {
      role: 'change',
      text: result.summary?.whatHappened ?? '',
      change: result.change ?? result,
      cards: [],
    },
  ].slice(-40);
  draft.revision = (draft.revision ?? 0) + 1;
  return {changed: true, draft};
}

/* ------------------------------------------------------------------ view */

function checkoutSlots(state, option) {
  if (option.type !== 'publish') return [option.time];
  const board = state.members[option.mode];
  const shop = board && availableMerchants(board).find(shop => shop.id === option.merchant);
  return timeChoices(shop ? availableSlots(shop, board.now) : [], option.time);
}

export function naturalView(state, user, draft) {
  const status = orderStatus(state, user.id, draft.orderId);
  const pendingOption = draft.pending?.kind === 'option' ? draft.known?.[draft.pending.ref] : null;
  const history = (draft.history ?? []).map(entry => ({
    role: entry.role,
    text: entry.text,
    ...(entry.textEn ? {textEn:entry.textEn} : {}),
    kind: entry.kind,
    ...(entry.change ? {change: entry.change} : {}),
    cards: (entry.cards ?? []).map(card=>{
      const snap=draft.known?.[card.ref];
      const expired=(draft.invalidated??[]).find(item=>item.ref===card.ref);
      const invalid=card.invalid || !!expired || (!!draft.task && (!snap || snap.taskRevision!==draft.task.revision ||
        (!assessOption(draft.task,snap,state).allowed && snap.matchStatus!=='approval_required') || revalidate(state,user,snap).status!=='available'));
      return {...publicCard(card),invalid,invalidReason:expired?.reason??''};
    }).filter(Boolean),
  }));
  if (draft.version !== 2 && draft.message) history.push({role: 'assistant', text: draft.message, cards: []});
  const last = [...history].reverse().find(entry => entry.role === 'assistant' || entry.role === 'notice');
  return {
    id: draft.id,
    workflow: 'natural',
    version: draft.version ?? 1,
    revision: draft.revision ?? 0,
    history,
    message: last?.text,
    matched: status.state === 'complete',
    status: publicStatus(status),
    pending: pendingOption ? {...publicCard(pendingOption), times:checkoutSlots(state,pendingOption)}
      : status.state === 'needs_my_confirmation' ? {
          kind:'confirm', groupKey:status.groupKey, time:status.pickup, point:status.point,
          store:status.store, product:status.product, quantity:status.quantity, pay:status.pay,
          dorm:status.dorm, deliveryClass:status.deliveryClass,
        } : null,
    preferences: draft.prefs ?? {},
    requirements: draft.task ? {revision:draft.task.revision,constraints:draft.task.constraints,rejections:draft.task.rejections,ranking:draft.task.ranking,undo:taskUndoView(draft.task),clarifications:draft.task.clarifications??{}} : null,
    comparison: draft.plan ? {cards:draft.plan.selected.map(publicCard),conflicts:draft.plan.conflicts,question:draft.plan.question,search:draft.plan.search} : null,
    replan: draft.replan,
    execution: {active:false,events:draft.execution??[]},
    whatIf: draft.whatIf?.expiresAt>Date.now() && draft.whatIf.baseRevision===draft.task?.revision ? {
      ...draft.whatIf.preview,id:draft.whatIf.id,status:'pending',expiresAt:draft.whatIf.expiresAt,
    } : null,
    invalidatedRefs: (draft.invalidated ?? []).map(entry => entry.ref),
    modelStatus: draft.modelStatus,
    modelNote: draft.modelNote,
    retryText: draft.modelStatus === 'fallback' ? draft.lastUserText : undefined,
    actions: [],
  };
}

/* ------------------------------------------------------------------ offline parsing (fallback only) */

function timeIn(text, previous) {
  const exact = text.match(/(?:^|[^\d])(\d{1,2}):([0-5]\d)(?!\d)/);
  if (exact && Number(exact[1]) <= 23) return clock(Number(exact[1]) * 60 + Number(exact[2]));
  const marked = text.match(/(上午|中午|下午|晚上|傍晚)?\s*([零一二两三四五六七八九十]{1,3}|\d{1,2})点(?:([0-5]?\d)分|([半]))?/);
  if (!marked) return;
  const chineseNumber = part => (part === '两' ? 2 : chinese.indexOf(part) + 1);
  let hours = Number(marked[2]);
  if (Number.isNaN(hours)) {
    const [a, b] = marked[2].split('十');
    hours = b === undefined ? chineseNumber(a) : (a ? chineseNumber(a) : 1) * 10 + chineseNumber(b);
  }
  if ((['下午', '晚上', '傍晚'].includes(marked[1]) || (!marked[1] && previous && minutes(previous) >= 12 * 60)) && hours < 12) {
    hours += 12;
  }
  if (hours <= 23) return clock(hours * 60 + Number(marked[3] ?? (marked[4] ? 30 : 0)));
}

function localChanges(text, prefs, state) {
  const changes = {};
  const budget = text.match(/(?:预算(?:上限)?(?:是|为)?|不超过|最多|budget\s*(?:is)?|under)\s*[:：]?\s*(?:RM\s*)?(\d+(?:\.\d{1,2})?)/i) ??
    text.match(/(\d+(?:\.\d{1,2})?)\s*(?:块|元|令吉)(?:钱)?以内/);
  const qty = text.match(/(?:^|[^第\d一二三四五六七八九])([1-9]\d?|[一二两三四五六七八九])\s*(?:杯|份|碗|个)(?!\s*[钱块])/);
  if (budget) changes.budget = Math.round(Number(budget[1]) * 100);
  if (qty) changes.quantity = Number(qty[1]) || (qty[1] === '两' ? 2 : chinese.indexOf(qty[1]) + 1);
  const shops = modes.flatMap(mode => state.members[mode].directories[mode]);
  if (/奶茶|milk tea|boba/i.test(text)) {
    // 品类归一要跟着目录语言走：中文目录记「奶茶」，英文目录（比赛演示用的就是英文店名）
    // 记 milk tea，否则会把英文目录永远匹配不上。
    const chineseCatalog = shops.some(shop => shop.items.some(item => /[\u4e00-\u9fa5]/.test(item.name)));
    changes.product = chineseCatalog ? '奶茶' : 'milk tea';
  }
  const named = name => [name,catalogEnglish(name)].some(n=>n&&text.toLowerCase().includes(n.toLowerCase()));
  const store = shops.find(shop => named(shop.name));
  if (store) {
    changes.merchant = store.name;
    const matchedItem = store.items.find(i => named(i.name));
    if (matchedItem) changes.product = matchedItem.name;
  } else {
    for (const shop of shops) {
      const matchedItem = shop.items.find(i => i.name.length >= 2 && named(i.name));
      if (matchedItem) {
        changes.product = matchedItem.name;
        break;
      }
    }
  }
  if (/无糖|不加糖|不放糖|零糖|sugar.?free|no sugar/i.test(text)) changes.sugar = 'none';
  else if (/少糖|半糖|微糖|less sugar/i.test(text)) changes.sugar = 'less';
  const time = timeIn(text, prefs.time);
  if (time) changes.time = time;
  return changes;
}

/* ------------------------------------------------------------------ tools & system prompt */

export const agentTools = [
  {
    type: 'function',
    function: {
      name: 'search_options',
      description: '按当前条件查询真实目录中的商品和可加入的拼单，返回带 ref 的报价，并在合适时自动附带跨时段、跨店与优惠加购推荐。只传本轮新增或修改的条件，未传的条件服务器会保留。',
      parameters: {
        type: 'object',
        properties: {
          product: {type: 'string', description: '商品类别或名称，如“奶茶”“经典奶茶”“Ginger Chicken Rice”'},
          merchant: {type: 'string', description: '店名或店名的一部分，如“暮色茶铺”“Fern Table”'},
          quantity: {type: 'integer', minimum: 1, maximum: 20},
          addons: {
            type: 'array',
            description: '可选加购商品列表，如 [{"product":"茶冻","quantity":1}]',
            items: {
              type: 'object',
              properties: {
                product: {type: 'string', description: '加购商品名称或 ID'},
                quantity: {type: 'integer', minimum: 1, maximum: 20},
              },
              required: ['product'],
            },
          },
          budget_rm: {type: 'number', description: '整单预算上限，单位 RM（马币），例如 12'},
          time: {type: 'string', description: '取货时间，24 小时制 HH:mm'},
          sugar: {type: 'string', enum: ['none', 'less', 'any'], description: 'none=无糖，less=少糖，any=不限'},
          clear: {
            type: 'array',
            items: {type: 'string', enum: ['product', 'merchant', 'quantity', 'budget', 'time', 'sugar', 'addons']},
            description: '用户明确取消的条件',
          },
          scope: {type: 'string', enum: ['all', 'join_only'], description: 'join_only 表示只找别人已发起、可加入的拼单'},
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'analyze_optimizations',
      description: '针对指定报价 ref、当前等待拼单或目标店铺商品，深度分析店铺有效满减/免运费规则、起送差额、智能加购凑单方案、跨时段拼单与跨店替代方案。所有推荐均带可核对的 ref。',
      parameters: {
        type: 'object',
        properties: {
          ref: {type: 'string', description: '可选：要深度分析的已查询选项 ref'},
          merchant: {type: 'string', description: '可选：目标店名或 ID'},
          product: {type: 'string', description: '可选：目标商品名或品类'},
          time: {type: 'string', description: '可选：期望取货时间 HH:mm'},
          quantity: {type: 'integer', minimum: 1, maximum: 20},
          addons: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                product: {type: 'string'},
                quantity: {type: 'integer', minimum: 1, maximum: 20},
              },
              required: ['product'],
            },
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'check_option',
      description: '向服务器核对某个已查到选项（含加购/跨店/跨时段 ref）的最新报价、名额和可用性。用户偏好、比较、询价或准备办理时使用。不会下单。',
      parameters: {type: 'object', properties: {ref: {type: 'string'}}, required: ['ref']},
    },
  },
  {
    type: 'function',
    function: {
      name: 'start_group',
      description: '为用户发起一个新拼单（或按新方案更新等待中的拼单）。仅当用户在本轮消息中明确同意办理、且目标是之前已向用户报过价的选项时调用。',
      parameters: {
        type: 'object',
        properties: {
          ref: {type: 'string'},
          user_words: {type: 'string', description: '原样摘录用户本轮表示同意的原话'},
        },
        required: ['ref', 'user_words'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'join_group',
      description: '让用户加入别人已发起的拼单。仅当用户在本轮消息中明确同意加入、且目标是之前已向用户报过价的选项时调用。',
      parameters: {
        type: 'object',
        properties: {
          ref: {type: 'string'},
          user_words: {type: 'string', description: '原样摘录用户本轮表示同意的原话'},
        },
        required: ['ref', 'user_words'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'confirm_order',
      description: '用户作为发起人，同意已申请加入的同学，完成成单。仅当用户在本轮明确同意时调用。',
      parameters: {type: 'object', properties: {user_words: {type: 'string'}}, required: ['user_words']},
    },
  },
  {
    type: 'function',
    function: {
      name: 'cancel_my_order',
      description: '撤回用户尚未成单的拼单或加入申请。仅当用户在本轮明确要求撤回或退出时调用。',
      parameters: {type: 'object', properties: {user_words: {type: 'string'}}, required: ['user_words']},
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_status',
      description: '查询用户当前拼单的最新进度（是否有人加入、是否需要确认、是否已成单）。',
      parameters: {type: 'object', properties: {}},
    },
  },
  {
    type: 'function',
    function: {
      name: 'reply_to_user',
      description: '看到所需工具结果后，用这个工具给出本轮最终回复。非告别场景末尾须有具体推进问句并填入 follow_up_question。',
      parameters: {
        type: 'object',
        properties: {
          message: {type: 'string', description: '按本轮指定的界面语言回复用户，并解释报价'},
          follow_up_question: {type: 'string', description: '非告别场景的具体低门槛推进问句（若 message 未包含将自动拼接）'},
          farewell: {type: 'boolean', description: '仅当用户明确表达道别/结束对话时设为 true'},
          show_refs: {type: 'array', items: {type: 'string'}, description: '以报价卡展示的选项 ref，最多 3 个'},
          pending_ref: {type: 'string', description: '正在请用户确认办理的唯一选项 ref；没有就省略'},
        },
        required: ['message'],
      },
    },
  },
];

export const agentSystemPrompt = composeChatSystemPrompt(defaultChatStrategyPrompt);

/* ------------------------------------------------------------------ runtime hooks & guardrails */

const hesitation = /先别|先不要|先不下|先不办|别急着|等等|等一下|等会|再想想|想一想|考虑一下|问问|商量|还没想好|再看看|暂时不|不着急/;
const questionOnly = text => /[?？]\s*$|吗\s*[。！!]?\s*$/.test(text) && !/帮我|给我|请你?|麻烦/.test(text);

const FAREWELL_EXPLICIT_RX = /(?:再见|拜拜|拜啦|回见|下次再?[聊拼约]|不用[了啦][，,。.！!~～\s]*谢|不需要了[，,。.！!~～\s]*谢|不拼了|先这样[啦吧]?|没事了[，,。.！!~～\s]*谢|结束对话|\b(?:good\s*bye|bye(?:\s*bye)?|see\s+you)\b)/i;
const CONTINUATION_INTENT_RX = /[?？]|多少[钱块]|哪[家个款]|几点|想[喝吃点买拼]|帮我|算我一个|怎么[拼算凑]|有没有/;

export function isFarewellMessage(userText) {
  const raw = String(userText ?? '').trim();
  if (!raw || raw.length > 60) return false;
  if (CONTINUATION_INTENT_RX.test(raw)) return false;
  if (hesitation.test(raw) && !/(?:再见|拜拜|不用[了啦]|不拼了|\bbye\b)/i.test(raw)) return false;
  return FAREWELL_EXPLICIT_RX.test(raw);
}

function amountStringToSen(raw) {
  const m = String(raw ?? '').match(/(\d+(?:\.\d{1,2})?)/);
  return m ? Math.round(Number(m[1]) * 100) : null;
}

export function collectGroundedAmounts(value, targetSet = new Set()) {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  for (const match of text.matchAll(RM_AMOUNT_RX)) {
    targetSet.add('RM' + Number(match[1]).toFixed(2));
  }
  return targetSet;
}

export function sanitizeAssistantReply(rawText, {groundedAmounts} = {}) {
  const source = String(rawText ?? '');
  const afterPhone = redactText(source);
  const redactedPhone = afterPhone !== source;
  const strippedUrls = [...afterPhone.matchAll(EXTERNAL_URL_RX)].map(m => m[0]);
  const text = afterPhone
    .replace(EXTERNAL_URL_RX, '')
    .replace(INTERNAL_ANNOTATION_RX, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  const groundedSen = new Set();
  if (groundedAmounts) {
    for (const entry of groundedAmounts) {
      if (typeof entry === 'number' && Number.isFinite(entry)) groundedSen.add(Math.round(entry));
      else {
        const sen = amountStringToSen(entry);
        if (sen != null) groundedSen.add(sen);
      }
    }
  }

  const mentionedAmounts = [];
  const ungroundedAmounts = [];
  for (const match of text.matchAll(RM_AMOUNT_RX)) {
    const token = match[0].replace(/\s+/g, '');
    mentionedAmounts.push(token);
    const sen = Math.round(Number(match[1]) * 100);
    if (groundedAmounts && !groundedSen.has(sen)) {
      ungroundedAmounts.push(token);
    }
  }

  return {
    text,
    redactedPhone,
    strippedLinks: strippedUrls.length > 0,
    strippedUrls,
    mentionedAmounts: [...new Set(mentionedAmounts)],
    ungroundedAmounts: [...new Set(ungroundedAmounts)],
  };
}

function endsWithSubstantiveQuestion(text) {
  const trimmed = String(text ?? '').trim();
  if (!/[？?]$/.test(trimmed)) return false;
  const clauses = trimmed.split(/[。！!\n]+/).map(part => part.trim()).filter(Boolean);
  const tail = (clauses.at(-1) ?? '').replace(/[？?\s]+$/g, '');
  return /[\u4e00-\u9fa5a-zA-Z0-9]{2,}/.test(tail);
}

function normalizeQuestionText(q, language) {
  const cleaned = String(q ?? '').trim().replace(/[。！!.,，、]+$/g, '');
  if (!cleaned) return '';
  return /[？?]$/.test(cleaned) ? cleaned : cleaned + (language === 'en' ? '?' : '？');
}

function generateContextualFollowUp({
  language,
  message = '',
  userText = '',
  prefs = {},
  pending = null,
  orderState = 'none',
  crossTimeRecommendations = [],
  crossStoreRecommendations = [],
  addonRecommendations = [],
  action = null,
} = {}) {
  if (language === 'en') {
    if (isFarewellMessage(userText)) return '';
    if (action?.op === 'hold' || hesitation.test(userText)) return 'Would you like me to check nearby pickup times or other stores while you decide?';
    if (orderState === 'complete') return 'Would you like help finding anything else?';
    if (orderState === 'needs_my_confirmation') return 'Would you like to review the pickup arrangements before approving the request?';
    if (orderState === 'waiting_partner_confirmation') return 'Would you like me to look for alternatives while you wait for the host?';
    if (addonRecommendations.length) return 'Would you like to review the add-on that could qualify you for a deal?';
    if (crossTimeRecommendations.length) return 'Would a nearby pickup time work for you?';
    if (crossStoreRecommendations.length) return 'Would you like to compare the option from another store?';
    if (pending?.kind === 'option' || pending?.ref) return 'Would you like to review this quote and the pickup details?';
    if (!prefs?.product) return 'What would you like to eat or drink?';
    if (!prefs?.time) return 'What time would you like to pick it up?';
    return 'Would you like to adjust the item, budget, or pickup time?';
  }
  if (action?.op === 'hold' || hesitation.test(userText)) {
    return '等你商量好随时喊我，或者要不要先顺手看看相邻时段和隔壁店的备选？';
  }
  if (orderState === 'complete') {
    // 模型自己已经提过「查看订单详情」就别再重复一遍。
    return String(message ?? '').includes('查看订单详情')
      ? '还想再拼点下午茶小食吗？'
      : '需要去「查看订单详情」核对同伴联系方式，或者还想再拼点下午茶小食吗？';
  }
  if (orderState === 'needs_my_confirmation') {
    return '要我现在帮你同意这位同学加入、直接锁定成单吗？';
  }
  if (orderState === 'waiting_partner_confirmation') {
    return '在等发起人同意期间，要不要我顺便帮你留意其他时段或隔壁店的现成拼单？';
  }
  if (addonRecommendations?.length > 0) {
    const top = addonRecommendations[0];
    const addonName = top.addons?.[0]?.name ?? '小食';
    if (String(top.net_extra_cost ?? '').startsWith('-') || top.net_extra_cost === 'RM0.00') {
      return `要不要顺手加一份${addonName}触发优惠，白拿加购还更省钱？`;
    }
    return `要不要试试加一份${addonName}凑够优惠门槛，算下来更划算？`;
  }
  if (crossTimeRecommendations?.length > 0) {
    const top = crossTimeRecommendations[0];
    return `要不要把取货时间微调到 ${top.suggested_time}，直接和在等的同学成团省运费？`;
  }
  if (crossStoreRecommendations?.length > 0) {
    const top = crossStoreRecommendations[0];
    return `要不要看看隔壁${top.alternative_store}的${top.product}（预计实付 ${top.your_pay}）？`;
  }
  if (pending?.kind === 'option' || pending?.ref) {
    return '这个方案觉得合适吗，要不要现在帮你办好？';
  }
  if (!prefs?.product) {
    return '今天想喝杯奶茶果茶，还是吃点米饭面食呀？';
  }
  if (!prefs?.time) {
    return '你大概几点方便去取货呀？';
  }
  if (orderState === 'waiting') {
    return '要继续等同学加入，还是让我帮你看看相邻时段和隔壁店有没有现成拼单？';
  }
  return '对口味、预算或取货时间还有什么想微调的吗？';
}

export function ensureEndingQuestion(input, extraContext = {}) {
  const payload = typeof input === 'string' ? {message: input, ...extraContext} : {...extraContext, ...input};
  let text = String(payload.message ?? '').trim();
  const rawFollowUp = payload.followUpQuestion ?? payload.follow_up_question;
  const followUp = normalizeQuestionText(rawFollowUp, payload.language);
  const userText = String(payload.userText ?? '');
  const farewellExempt = (payload.farewell === true && isFarewellMessage(userText)) || isFarewellMessage(userText);

  if (farewellExempt) {
    return {
      message: text,
      satisfiedByModel: true,
      farewellExempt: true,
      appendedQuestion: null,
    };
  }

  if (followUp && !endsWithSubstantiveQuestion(text)) {
    const stem = followUp.replace(/[？?]+$/, '');
    if (!stem || !text.includes(stem)) {
      const sep = payload.language === 'en' ? (text ? (/[.!?]$/.test(text) ? ' ' : '. ') : '') :
        !text ? '' : /[。！!？?~～…]$/.test(text) ? '' : '。';
      text = `${text}${sep}${followUp}`.trim();
    } else if (text.replace(/[。！!.，,\s]+$/, '').endsWith(stem)) {
      text = text.replace(/[。！!.，,\s]+$/, '') + (payload.language === 'en' ? '?' : '？');
    }
  }

  if (endsWithSubstantiveQuestion(text)) {
    return {
      message: text,
      satisfiedByModel: true,
      farewellExempt: false,
      appendedQuestion: null,
    };
  }

  const appendedQuestion = generateContextualFollowUp(payload);
  const sep = payload.language === 'en' ? (text ? (/[.!?]$/.test(text) ? ' ' : '. ') : '') :
    !text ? '' : /[。！!？?~～…]$/.test(text) ? '' : '。';
  return {
    message: `${text}${sep}${appendedQuestion}`.trim(),
    satisfiedByModel: false,
    farewellExempt: false,
    appendedQuestion,
  };
}

export function createDefaultAgentHooks() {
  return {
    beforeModelStep({state, promptConfig, draftMode = false, overrideSystem, trace} = {}) {
      const resolved = promptConfig?.system
        ? {
            versionLabel: promptConfig.versionLabel ?? (draftMode ? 'draft' : 'v1'),
            versionId: promptConfig.versionId ?? (draftMode ? 'draft' : 1),
            system: composeChatSystemPrompt(promptConfig.system),
          }
        : resolveChatPrompt(state?.agent, {draft: draftMode, overrideSystem});
      if (trace) trace.promptVersion = resolved.versionLabel;
      return {
        systemPrompt: resolved.system,
        promptVersion: resolved.versionLabel,
        versionId: resolved.versionId,
      };
    },

    afterToolCall({tool, output, turn, trace} = {}) {
      const rawJson = JSON.stringify(output ?? {});
      const serializedContent = redactText(rawJson);
      if (turn) {
        turn.groundedAmounts ??= new Set();
        collectGroundedAmounts(rawJson, turn.groundedAmounts);
        turn.recommendations ??= {crossTime: [], crossStore: [], addon: []};
        if (Array.isArray(output?.cross_time_recommendations) && output.cross_time_recommendations.length) {
          turn.recommendations.crossTime = output.cross_time_recommendations;
        }
        if (Array.isArray(output?.cross_store_recommendations) && output.cross_store_recommendations.length) {
          turn.recommendations.crossStore = output.cross_store_recommendations;
        }
        if (Array.isArray(output?.addon_recommendations) && output.addon_recommendations.length) {
          turn.recommendations.addon = output.addon_recommendations;
        }
      }
      if (trace) {
        const hit = new Set(trace.optimizations ?? []);
        if (output?.cross_time_recommendations?.length ||
            output?.quote?.opt_kind === 'cross_time' ||
            output?.options?.some?.(o => o.opt_kind === 'cross_time')) {
          hit.add('cross_time');
        }
        if (output?.cross_store_recommendations?.length ||
            output?.quote?.opt_kind === 'cross_store' ||
            output?.options?.some?.(o => o.opt_kind === 'cross_store')) {
          hit.add('cross_store');
        }
        if (output?.addon_recommendations?.length ||
            output?.quote?.opt_kind === 'addon_unlock' ||
            output?.options?.some?.(o => o.opt_kind === 'addon_unlock' || o.addons?.length)) {
          hit.add('addon');
        }
        trace.optimizations = [...hit];
      }
      return {
        tool,
        serializedContent,
        optimizations: trace?.optimizations ?? [],
      };
    },

    beforeReplyCommit({
      language,
      reply,
      userText,
      turn,
      state,
      user,
      pending,
      finalStatus,
      trace,
      action,
      promptConfig,
    } = {}) {
      const grounded = new Set(turn?.groundedAmounts ?? []);
      collectGroundedAmounts(userText, grounded);
      if (state && user && state.assistant?.[user.id]) {
        collectGroundedAmounts(businessContext(state, user, state.assistant[user.id]), grounded);
      }
      for (const opt of Object.values(turn?.known ?? {})) {
        collectGroundedAmounts(modelQuote(opt), grounded);
      }

      const rawCombined = [reply?.message ?? '', reply?.followUpQuestion ?? reply?.follow_up_question ?? '']
        .filter(Boolean)
        .join(' ');
      const audit = sanitizeAssistantReply(rawCombined, {groundedAmounts: grounded});
      const sanitizedBody = sanitizeAssistantReply(reply?.message ?? '', {groundedAmounts: grounded}).text.slice(0, 610);
      const sanitizedFollowUp = reply?.followUpQuestion ?? reply?.follow_up_question
        ? sanitizeAssistantReply(reply.followUpQuestion ?? reply.follow_up_question, {groundedAmounts: grounded}).text.slice(0, 85)
        : '';

      const ending = ensureEndingQuestion({
        language,
        message: sanitizedBody,
        followUpQuestion: sanitizedFollowUp,
        farewell: reply?.farewell === true,
        userText,
        prefs: turn?.prefs,
        pending,
        orderState: finalStatus?.state ?? 'none',
        crossTimeRecommendations: turn?.recommendations?.crossTime ?? [],
        crossStoreRecommendations: turn?.recommendations?.crossStore ?? [],
        addonRecommendations: turn?.recommendations?.addon ?? [],
        action,
      });

      const finalMessage = ending.message.slice(0, 700);
      if (trace) {
        trace.optimizations = [...new Set(trace.optimizations ?? [])];
        trace.promptVersion ??= promptConfig?.versionLabel ?? 'offline';
        trace.hooks = {
          safety: {
            redactedPhone: audit.redactedPhone,
            strippedLinks: audit.strippedLinks,
            strippedUrls: audit.strippedUrls,
            mentionedAmounts: audit.mentionedAmounts,
            ungroundedAmounts: audit.ungroundedAmounts,
          },
          endingQuestion: {
            satisfiedByModel: ending.satisfiedByModel,
            farewellExempt: ending.farewellExempt,
            appendedQuestion: ending.appendedQuestion,
          },
        };
      }
      return {message: finalMessage, trace};
    },
  };
}

/* ------------------------------------------------------------------ authorization & writes */

function normalized(value) {
  return String(value ?? '').normalize('NFKC').replace(/[\s，,。.！!、~～…]/g, '').toLowerCase();
}

function activeStatusError(status) {
  if (['needs_my_confirmation', 'waiting_partner_confirmation'].includes(status.state)) {
    return {
      ok: false,
      error: 'active_group',
      detail: '你已有一单正在等待确认，先完成或撤回它',
      my_order: modelStatus(status),
    };
  }
}

function validCheckoutDelivery(shop, checkout) {
  try { checkoutDelivery(shop, checkout); return true; } catch { return false; }
}

function executeWrite(next, user, draft, op, snap, expected, delivery) {
  const status = orderStatus(next, user.id, draft.orderId);
  if (op === 'confirm') {
    if(draft.task && status.store) {
      const own=next.members[status.mode]?.requests.find(r=>r.id===draft.orderId);
      if(own && !assessOption(draft.task,{...own,mode:status.mode,merchant:own.merchant,item:own.item,store:status.store,product:status.product,time:status.pickup??status.time,quantity:own.qty,pay:status.pay,addons:own.addons??[]},next).allowed)
        return {ok:false,error:'requirements_changed',detail:'当前订单不符合本次要求，请核对条件后再确认'};
    }
    if (status.state !== 'needs_my_confirmation') return {ok: false, error: 'nothing_to_confirm', my_order: modelStatus(status)};
    if (expected && status.groupKey !== expected) {
      return {ok: false, error: 'changed', detail: '申请加入的成员或报价已变化，请重新核对', my_order: modelStatus(status)};
    }
    if (status.multipleOffers) return {ok: false, error: 'multiple_offers', detail: '这单有多项优惠，请在订单页选择'};
    memberAction(next.members, user, {type: 'confirm', id: draft.orderId, key: status.groupKey});
    return {ok: true, done: 'confirmed', my_order: modelStatus(orderStatus(next, user.id, draft.orderId))};
  }
  if (op === 'cancel') {
    if (!['waiting', 'needs_my_confirmation', 'waiting_partner_confirmation','host_left'].includes(status.state)) {
      return {ok: false, error: status.state === 'complete' ? 'locked' : 'nothing_to_cancel', my_order: modelStatus(status)};
    }
    memberAction(next.members, user, {type: 'withdraw', id: draft.orderId});
    delete draft.orderId;
    draft.pending = null;
    return {ok: true, done: 'cancelled', my_order: modelStatus({state: 'none'})};
  }
  const busy = activeStatusError(status);
  if (busy) return busy;
  if (draft.task && (snap?.taskRevision!==draft.task.revision || !assessOption(draft.task,snap,next).allowed))
    return {ok:false,error:'requirements_changed',detail:'此方案不符合当前要求或尚未获准调整，请查看最新方案'};
  if(status.state==='complete') return {ok:false,error:'locked',detail:'已确认订单不会自动替换；请开始新的任务'};
  const fresh = revalidate(next, user, snap);
  if (fresh.status !== 'available') {
    if (fresh.option) {
      draft.known[fresh.option.ref] = fresh.option;
      draft.pending = {kind: 'option', ref: fresh.option.ref};
    }
    return {
      ok: false,
      error: fresh.status,
      detail: fresh.why ?? '报价已变化，需要用户按新价格重新同意',
      ...(fresh.option ? {new_quote: modelQuote(fresh.option)} : {}),
    };
  }
  const option = fresh.option;
  if (delivery && op === 'join' && delivery.dorm !== option.peerDorm) {
    return {ok:false,error:'different_dorm',detail:'只能加入同一栋宿舍楼的拼单，请选择其他方案。'};
  }
  if (status.state === 'waiting') {
    const own = next.members[status.mode].requests.find(request => request.id === draft.orderId);
    if (own &&
        own.merchant === option.merchant &&
        own.item === option.item &&
        own.earliest === option.time &&
        own.qty === option.quantity &&
        (!delivery || (own.dorm === delivery.dorm && own.willPickup === delivery.willPickup)) &&
        !own.targetPeer === (op === 'start') &&
        JSON.stringify(own.addons ?? []) === JSON.stringify(option.order.addons ?? [])) {
      return {ok: true, done: 'already', my_order: modelStatus(status)};
    }
  }
  const keep = status.state === 'waiting' ? draft.orderId : undefined;
  const id = keep ?? randomUUID();
  const request = {...option.order, ...delivery, id: keep, ...(op === 'join' ? {awaitHost: true} : {})};
  if(draft.task?.constraints.budget)request.budgetTotal=draft.task.constraints.budget.value;
  delete request.owner;
  delete request.alias;
  if (op === 'start') delete request.targetPeer;
  if (option.bill) request.offerSelection = option.bill;
  memberAction(next.members, user, {type: 'save', request}, {assistant: true, newId: id});
  const board = next.members[option.mode];
  if (op === 'join') {
    const group = board.groups.find(group => group.ids.includes(id));
    const row = group?.rows.find(row => row.id === id);
    if (!group?.ids.includes(option.target) || row?.pay !== option.pay) {
      return {abort: true, ok: false, error: 'changed', detail: '提交时名额或价格发生变化，未加入'};
    }
    memberAction(next.members, user, {type: 'confirm', id, key: group.key});
  }
  draft.orderId = id;
  draft.pending = null;
  return {
    ok: true,
    done: op === 'start' ? 'started' : 'joined',
    my_order: modelStatus(orderStatus(next, user.id, id)),
    replaced_previous_waiting_request: !!keep,
  };
}

/* ------------------------------------------------------------------ turn helpers */

function sanitizeAddonArgs(rawAddons) {
  if (!Array.isArray(rawAddons)) return null;
  const list = rawAddons
    .filter(a => a && typeof a === 'object' && short(a.product))
    .slice(0, 10)
    .map(a => ({
      product: a.product.trim(),
      quantity: positive(a.quantity) && a.quantity <= 20 ? a.quantity : 1,
    }));
  return list;
}

function prefsFromArgs(prefs, args) {
  const next = {...prefs};
  const changed = [];
  const set = (key, value) => {
    if (JSON.stringify(next[key]) !== JSON.stringify(value)) {
      next[key] = value;
      changed.push(key);
    }
  };
  for (const key of Array.isArray(args.clear) ? args.clear : []) {
    if (key in next) {
      delete next[key];
      changed.push(key);
    }
  }
  if (short(args.product)) set('product', args.product.trim());
  if (typeof args.merchant === 'string') {
    if (args.merchant.trim() === '' || /^(?:不限|任意|any)$/i.test(args.merchant.trim())) {
      if (next.merchant) {
        delete next.merchant;
        changed.push('merchant');
      }
    } else if (short(args.merchant)) {
      set('merchant', args.merchant.trim());
    }
  }
  if (positive(args.quantity) && args.quantity <= 20) set('quantity', args.quantity);
  if (typeof args.budget_rm === 'number' && args.budget_rm > 0 && args.budget_rm <= 10000) {
    set('budget', Math.round(args.budget_rm * 100));
  }
  if (validTime(args.time)) set('time', args.time);
  if (['none', 'less'].includes(args.sugar)) set('sugar', args.sugar);
  if (args.sugar === 'any' && next.sugar) {
    delete next.sugar;
    changed.push('sugar');
  }
  if (Array.isArray(args.addons)) {
    const cleaned = sanitizeAddonArgs(args.addons);
    if (!cleaned?.length) {
      if (next.addons) {
        delete next.addons;
        changed.push('addons');
      }
    } else {
      set('addons', cleaned);
    }
  }
  return {prefs: next, changed};
}

function modelPrefs(prefs) {
  return {
    product: prefs.product,
    merchant: prefs.merchant,
    quantity: prefs.quantity ?? 1,
    ...(prefs.addons?.length ? {addons: prefs.addons} : {}),
    budget: prefs.budget != null ? rm(prefs.budget) : null,
    pickup_time: prefs.time,
    sugar: prefs.sugar === 'none' ? '无糖' : prefs.sugar === 'less' ? '少糖' : '不限',
  };
}

function summarize(result) {
  const text = JSON.stringify(result);
  return text.length > 900 ? text.slice(0, 900) + '…' : text;
}

function parseArgs(raw) {
  try {
    const value = JSON.parse(raw || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

function historyMessages(draft) {
  return draft.history.slice(-14).map(entry =>
    entry.role === 'user'
      ? {role: 'user', content: redactText(entry.text)}
      : {
          role: 'assistant',
          content:
            (entry.role === 'notice' ? '【系统通知】' : entry.role === 'change' ? '【方案变化】' : '') +
            redactText(entry.text) +
            (entry.change?.whatChanged?.length
              ? '（变化：' + entry.change.whatChanged
                  .map(change => change.label + ' ' + change.before + ' → ' + change.after)
                  .join('；') + '）'
              : '') +
            (entry.cards?.length
              ? ` [报价卡：${entry.cards.map(card => card.ref + ' ' + card.store + ' ' + card.product + (card.addons?.length ? '+' + card.addons.map(a => a.name).join('+') : '')).join('；')}]`
              : ''),
        });
}

function businessContext(state, user, draft) {
  const shown = draft.presented.map(ref => draft.known[ref]).filter(option=>option &&
    (!draft.task || (option.taskRevision===draft.task.revision && assessOption(draft.task,option,state).allowed)) &&
    revalidate(state,user,option).status==='available');
  const pending = draft.pending?.kind === 'option' ? draft.known[draft.pending.ref] : null;
  const status = orderStatus(state, user.id, draft.orderId);
  return {
    conditions: modelPrefs(draft.prefs),
    task_requirements: draft.task?.constraints,
    rejected_strategies: draft.task?.rejections,
    comparison: draft.plan?.selected.map(modelQuote),
    shown_options: shown.slice(-8).map(modelQuote),
    pending: pending ? modelQuote(pending) : draft.pending?.kind === 'confirm' ? '等待用户同意申请加入的同学' : null,
    my_order: modelStatus(status),
    note: '金额单位 RM。目录中 demo=true 为演示店铺，使用固定的演示日期。',
  };
}

function findUserWaitingOrder(state, userId, orderId) {
  if (!orderId) return null;
  for (const mode of modes) {
    const board = state.members[mode];
    if (board.groups.some(g => g.ids.includes(orderId))) continue;
    const req = board.requests.find(r => r.id === orderId && r.owner === userId);
    if (req) return {mode, board, order: req};
  }
  return null;
}

/* ------------------------------------------------------------------ main turn loop */

export async function runNaturalTurn({
  user,
  text,
  messageId,
  action,
  promptConfig,
  language,
  requireCheckout = false,
  progress,
  hooks: customHooks,
  read,
  write,
  model,
  alive = () => true,
  log = () => {},
}) {
  const english = language === 'en';
  const say = (zh, en) => english ? en : zh;
  const languageMismatch = value => english &&
    (value.match(/\p{Script=Han}/gu)?.length ?? 0) >= 3 &&
    (value.match(/\b[a-z]{2,}\b/gi)?.length ?? 0) < 3;
  const hooks = {...createDefaultAgentHooks(), ...customHooks};

  const onProgress=(...args)=>progress?.record(...args);
  const saveExecution=draft=>{draft.execution=progress?.events()??[];};
  const safeText=redactText(text);
  const whatIfAction=action?.op==='what_if_accept'||action?.op==='what_if_decline';
  const scenarioInput = !action ? parseWhatIf(safeText) : null;
  const isHypothetical = !action && (scenarioInput || /(?:\bwhat\s+if\b|\b(?:would|could)\s+(?:adding|waiting|switching|increasing)\b|如果|假如|假设|要是|会不会更便宜)/i.test(safeText));
  // A hypothetical has no access to order tools, their pending quote, or the normal mutation path.
  if(whatIfAction || isHypothetical) {
    if(!alive())throw Object.assign(Error('请先登录。'),{status:401});
    const stale=()=>Object.assign(Error('试算已过期或条件有变，请重新试算 / Preview changed or expired; try again'),{status:409});
    onProgress('understanding','started');
    return write(next=>{
      const {draft}=ensureDraft(next,user), task=ensureTask(draft);
      const old=draft.whatIf;
      const now=Date.now();
      const messages={
        review:say('已用当前目录、价格和匹配记录试算。你的要求和订单都没有变化。要应用这项调整吗？','I recalculated using current catalog prices and matches. Your requirements and orders have not changed. Apply this change?'),
        clarify:say('还不能完成这项试算。你想试算增加多少预算、再等多久、换店还是加一项小食？','I need a supported change before I can compare. How much more budget or time, another store, or a snack?'),
        declined:say('已弃用此次试算，继续保留原要求。要看当前方案吗？','I discarded the preview and kept your original requirements. See the current options?'),
        accepted:say('已应用你批准的要求调整；没有下单。要查看更新后的方案吗？','I applied the requirement change you approved, without placing an order. Review the updated options?'),
        noResult:say('已试算，但没有查到符合修改后条件的方案。你的要求和订单都没有变化。要试试其他调整吗？','I ran the preview, but found no option that fits the proposed change. Your requirements and orders have not changed. Try a different change?'),
      };
      let kind;
      if(whatIfAction) {
        if(!old || old.expiresAt<=now || old.baseRevision!==task.revision || action.proposalId!==old.id)throw stale();
        onProgress('understanding','done');
        if(action.op==='what_if_accept') {
          let current;
          try {current=runWhatIf(next,user,task,old.preview.scenario,{onProgress});}
          catch(error) {if(error instanceof RangeError)throw stale();throw error;}
          if(!current.after || JSON.stringify(current)!==JSON.stringify(old.preview))throw stale();
          for(const edit of current.proposedChanges)editTask(task,edit);
          draft.prefs=taskPrefs(task);
          refreshTaskPlan(next,user,draft,{onProgress});
          kind='accepted';
        } else kind='declined';
        delete draft.whatIf;
      } else {
        const scenario=scenarioInput;
        onProgress('understanding','done');
        delete draft.whatIf;
        kind='clarify';
        if(scenario) {
          let preview;
          try {preview=runWhatIf(next,user,task,scenario,{onProgress});}
          catch(error) {if(!(error instanceof RangeError))throw error;}
          if(preview) {
            draft.whatIf={id:randomUUID(),expiresAt:now+120_000,baseRevision:task.revision,preview};
            kind=preview.after?'review':'noResult';
            if(preview.after)onProgress('waiting_for_approval','waiting');
          }
        }
      }
      draft.history=[...draft.history,{role:'user',text:safeText,at:now},
        {role:'assistant',text:messages[kind],cards:[],at:now}].slice(-40);
      draft.messageIds=[...draft.messageIds,messageId].slice(-128);
      draft.lastUserText=safeText;
      draft.modelStatus='button';
      delete draft.modelNote;
      saveExecution(draft);
      draft.revision++;
      return {commit:true,result:{messageId,status:'scenario',reply:messages[kind]}};
    });
  }

  // 1. Ensure conversation is in natural v2 format.
  onProgress('understanding','started');
  if (!alive()) throw Object.assign(Error('Your session expired. Please sign in again.'), {status: 401});

  write(next => {
    const {draft} = ensureDraft(next, user);
    const previousPending=draft.pending;
    const task=ensureTask(draft);
    if(draft.plan)draft.plan.question=null;
    if(!action){
      const selected=previousPending?.kind==='option' ? draft.known?.[previousPending.ref] : null;
      const focusedAddon=selected?.taskRevision===task.revision && selected?.addons?.length===1 &&
        revalidate(next,user,selected).status==='available' ?
        {mode:selected.mode,merchant:selected.merchant,item:selected.addons[0].item} : null;
      updateTask(task,safeText,localChanges(text,taskPrefs(task),next),next,{focusedAddon});
    }
    if(action?.op==='requirements') {
      try {editTask(task,action.edit);}
      catch {throw Object.assign(Error('请填写有效的要求 / Enter a valid requirement'),{status:400});}
    }
    if(action?.op==='new-task') {
      if(!['none','gone','complete','host_left'].includes(orderStatus(next,user.id,draft.orderId).state))
        throw Object.assign(Error('请先处理当前等待中的订单 / Resolve the waiting order first'),{status:409});
      delete draft.task; delete draft.plan; delete draft.replan; delete draft.orderId; delete draft.whatIf;
      draft.prefs={};draft.known={};draft.presented=[];draft.pending=null;
      ensureTask(draft);
    }
    if(action?.checkout?.time && action.op==='start' && validTime(action.checkout.time) && previousPending?.ref===action.ref) {
      const snap=draft.known?.[action.ref];
      const board=snap && next.members[snap.mode];
      const shop=board && availableMerchants(board).find(candidate=>candidate.id===snap.merchant);
      if(snap && shop && canPickAt(shop,board.now,action.checkout.time) && action.checkout.point===snap.point &&
        action.checkout.deliveryClass===deliveryClassOf(shop) && validCheckoutDelivery(shop,action.checkout) &&
        action.checkout.time!==snap.time && task.constraints.time?.level!=='hard' &&
        assessOption({...task,constraints:{...task.constraints,time:{value:action.checkout.time,level:'hard'}}},{...snap,time:action.checkout.time},next).allowed) {
        // Editing pickup in checkout is explicit permission to change the ideal time only.
        // A separate deadline / earliest bound remains in force.
        editTask(task,{field:'time',value:action.checkout.time,level:'hard'});
      }
    }
    if(action?.op==='approve-adjustment') {
      const snap=draft.known?.[action.ref];
      if(!snap || snap.matchStatus!=='approval_required' || !draft.presented.includes(snap.ref) || snap.taskRevision!==task.revision ||
        assessOption(task,snap,next).conflicts.some(c=>c.code==='rejected') || revalidate(next,user,snap).status!=='available')
        throw Object.assign(Error('方案已更新，请重新查看 / Option changed; review again'),{status:409});
      for(const change of snap.changes.filter(c=>!c.allowed)) {
        if(change.field==='time')editTask(task,{field:'time',value:snap.time,level:'hard'});
        else editTask(task,change.to===null?{field:change.field,remove:true}:{field:change.field,value:change.to,level:task.constraints[change.field]?.level??'hard'});
      }
    }
    draft.prefs=taskPrefs(draft.task);
    onProgress('understanding','done');
    refreshTaskPlan(next,user,draft,{onProgress});
    if(action?.op==='start' && action.checkout?.time && previousPending?.ref===action.ref)
      draft.pending=previousPending;
    return {commit:true};
  });

  const start = structuredClone(read().assistant[user.id]);
  const current = orderStatus(read(), user.id, start.orderId);
  const turn = {
    prefs: {...start.prefs, ...(!['complete','gone'].includes(current.state) && current.dorm ? {dorm:current.dorm} : {})},
    known: {},
    checked: new Set(),
    pending: start.pending,
    steps: [],
    wrote: null,
    refsSeen: new Set(),
    groundedAmounts: new Set(),
    recommendations: {crossTime: [], crossStore: [], addon: []},
  };
  const trace = {
    messageId,
    at: new Date().toISOString(),
    user: redactText(text),
    mode: model ? 'model' : 'offline',
    promptVersion: promptConfig?.versionLabel ?? (model ? 'v1' : 'offline'),
    optimizations: [],
    hooks: {},
    steps: [],
  };

  const lookup = ref => turn.known[ref] ?? start.known[ref];
  const recordStep = (tool, args, result) => {
    for(const option of Object.values(turn.known)) {
      const assessed=assessOption(start.task,option,read());
      Object.assign(option,{taskRevision:start.task.revision,retained:assessed.retained,changes:assessed.changes,
        matchStatus:assessed.allowed?(option.type==='join'?'joinable':'waiting'):'approval_required'});
    }
    const annotate=value=>{
      if(Array.isArray(value))return value.filter(v=>!v?.ref || !turn.known[v.ref] || !assessOption(start.task,turn.known[v.ref],read()).conflicts.some(c=>c.code==='rejected')).map(annotate);
      if(value && typeof value==='object') {
        const snap=value.ref && turn.known[value.ref];
        return {...Object.fromEntries(Object.entries(value).map(([k,v])=>[k,annotate(v)])),...(snap?{match_status:snap.matchStatus,changes_requiring_review:snap.changes}:{})};
      }
      return value;
    };
    result=annotate(result);
    if(turn.searchKey && ['search_options','analyze_optimizations'].includes(tool))turn.searchCache.set(turn.searchKey,result);
    const hooked = hooks.afterToolCall({tool, args, output: result, turn, trace});
    trace.steps.push({tool, args, result: summarize(result)});
    log({tool, args, result});
    return hooked.serializedContent;
  };

  async function guardedWrite(op, args) {
    if (!alive()) throw Object.assign(Error('请先登录。'), {status: 401});
    if (turn.wrote) return {ok: false, error: 'one_write_per_turn', detail: '本轮已经办理过一次'};
    const done = read().assistant[user.id].writes?.[messageId];
    if (done) return {...done.result, idempotent_replay: true};
    if (!action) {
      const words = args.user_words;
      if (!words || !normalized(text).includes(normalized(words)) || !normalized(words)) {
        return {ok: false, error: 'not_authorized', detail: 'user_words 必须原样摘自用户本轮消息'};
      }
      if (hesitation.test(text) || questionOnly(text)) {
        return {ok: false, error: 'not_authorized', detail: '用户这句话是在犹豫或提问，不能办理。请回答问题或等待用户明确同意'};
      }
    }
    const invalidated = (start.invalidated ?? []).find(entry => entry.ref === args.ref);
    if (invalidated) {
      return {
        ok: false,
        error: 'quote_invalidated',
        detail: invalidated.reason ?? '这个方案已经失效了，请用新的方案。',
      };
    }
    let snap;
    if (op === 'start' || op === 'join') {
      if (!start.presented.includes(args.ref) && start.pending?.ref !== args.ref) {
        return {
          ok: false,
          error: 'not_presented',
          detail: '这个选项还没有向用户报过价。先展示报价或用 check_option 核对并告诉用户，等下一轮用户同意',
        };
      }
      snap = start.known[args.ref];
      if (!snap || snap.type !== (op === 'start' ? 'publish' : 'join')) {
        return {
          ok: false,
          error: 'wrong_kind',
          detail: op === 'start' ? '该选项是加入已有拼单，请用 join_group' : '该选项是发起新拼单，请用 start_group',
        };
      }
      const latest=revalidate(read(),user,snap);
      if(!latest.option)return {ok:false,error:latest.status,detail:latest.why};
      if(!assessOption(start.task,snap,read()).allowed && action?.checkout?.time===snap.time)
        return {ok:false,error:'requirements_changed',detail:'请核对当前要求和最新报价'};
    }
    if (op === 'confirm' && start.pending?.kind !== 'confirm' && !action) {
      return {ok: false, error: 'not_presented', detail: '用户还没有被告知有人申请加入'};
    }
    if (!action && model?.authorize) {
      const proposal = snap
        ? modelQuote(snap)
        : op === 'confirm'
          ? {action: '同意申请加入的同学，完成成单', my_order: modelStatus(orderStatus(read(), user.id, start.orderId))}
          : {action: '撤回当前拼单', my_order: modelStatus(orderStatus(read(), user.id, start.orderId))};
      const lastAssistant = [...start.history].reverse().find(entry => entry.role !== 'user');
      let verdict;
      try {
        verdict = await model.authorize({
          operation: op,
          proposal,
          previous_assistant_message: redactText(lastAssistant?.text ?? ''),
          user_message: redactText(text),
        });
      } catch (error) {
        verdict = {authorized: false, reason: '授权核验调用失败：' + error.message};
      }
      trace.steps.push({tool: 'authorization_check', args: {operation: op, ref: args.ref}, result: JSON.stringify(verdict)});
      if (!verdict.authorized) {
        return {ok: false, error: 'not_authorized', detail: verdict.reason || '用户没有明确同意办理'};
      }
      if (!alive()) throw Object.assign(Error('请先登录。'), {status: 401});
    }
    let delivery, expected;
    if (requireCheckout && op !== 'cancel') {
      const status = op === 'confirm' ? orderStatus(read(), user.id, start.orderId) : null;
      if (status && status.state !== 'needs_my_confirmation') {
        return {ok:false,error:'nothing_to_confirm',detail:'当前没有可以确认的拼单'};
      }
      const checkout = action?.checkout;
      const wantTime = snap?.time ?? status?.pickup;
      const point = snap?.point ?? status?.point;
      if (!checkout) {
        turn.checkoutNeeded = {snap};
        if (snap) turn.pending = {kind:'option',ref:snap.ref};
        return {ok:false,error:'checkout_required',detail:'请先确认取餐时间和配送信息'};
      }
      if (status && checkout.groupKey !== status.groupKey) {
        return {ok:false,error:'changed',detail:'成员或报价已变化，请重新核对'};
      }
      expected = status?.groupKey;
      const board = read().members[snap?.mode ?? status.mode];
      const shop = board.directories[board.mode].find(shop=>shop.id===(snap?.merchant ?? status.merchant));
      if (!shop || checkout.point !== point ||
          typeof checkout.time !== 'string' || !pickupTimePattern.test(checkout.time)) {
        return {ok:false,error:'invalid_checkout',detail:'请选择有效的取餐时间和配送方式'};
      }
      if (checkout.deliveryClass !== deliveryClassOf(shop)) {
        return {ok:false,error:'changed',detail:'商家配送方式已更新，请重新核对报价'};
      }
      if (op !== 'confirm') {
        try { delivery = checkoutDelivery(shop, checkout); }
        catch (error) { return {ok:false,error:'invalid_checkout',detail:error.message}; }
        if (op === 'join') {
          const peer = board.requests.find(order=>order.id===snap.target);
          if (peer && delivery.dorm !== peer.dorm) {
            return {ok:false,error:'different_dorm',detail:'只能加入同一栋宿舍楼的拼单，请选择其他方案。'};
          }
        }
      }
      if (checkout.time !== wantTime) {
        if (op !== 'start') return {ok:false,error:'fixed_time',detail:'已有拼单的共同取餐时间不能单独改变，请重新查询其他时段'};
        const state = read();
        const board = state.members[snap.mode];
        const shop = availableMerchants(board).find(x=>x.id===snap.merchant);
        const item = shop?.items.find(x=>x.id===snap.item);
        if (!item || snap.order.date!==board.now.slice(0,10) || !canPickAt(shop,board.now,checkout.time)) {
          return {ok:false,error:'invalid_time',detail:'该时间不在商家的可取餐时段，请换一个时间'};
        }
        const option = makeOption(snap.mode,shop,item,{...snap.order,earliest:checkout.time,latest:checkout.time},
          undefined,undefined,{now:board.now});
        if (!option) return {ok:false,error:'unavailable',detail:'这个时段暂不可用，请重新查询'};
        if(!assessOption(start.task,option,state).allowed)return {ok:false,error:'requirements_changed',detail:'请先在我的要求中修改取餐限制'};
        turn.known[option.ref] = option;
        turn.pending = {kind:'option',ref:option.ref};
        return {ok:false,error:'time_changed',detail:'取餐时间已改，请确认新报价',new_quote:modelQuote(option)};
      }
    }
    const result = write(next => {
      const draft = next.assistant[user.id];
      const outcome = executeWrite(
        next,
        user,
        draft,
        op,
        snap,
        op === 'confirm' ? expected ?? start.pending?.groupKey ?? orderStatus(next, user.id, start.orderId).groupKey : undefined,
        delivery,
      );
      if (outcome.abort) {
        delete outcome.abort;
        return {commit: false, result: outcome};
      }
      draft.writes = {
        ...Object.fromEntries(Object.entries(draft.writes ?? {}).slice(-40)),
        [messageId]: {op, ref: args.ref, result: outcome},
      };
      return {commit: true, result: outcome};
    });
    turn.wrote = {op, result};
    if (result.ok) turn.pending = null;
    else if (result.new_quote) turn.pending = {kind: 'option', ref: result.new_quote.ref};
    return result;
  }

  async function runTool(name, args) {
    const state = read();
    if(['search_options','analyze_optimizations'].includes(name)) {
      const key=JSON.stringify([name,args,state.assistant[user.id].plan?.version]);
      turn.searchCache??=new Map();
      if(turn.searchCache.has(key))return turn.searchCache.get(key);
      turn.searchCount=(turn.searchCount??0)+1;
      if(turn.searchCount>3)return {error:'search_limit',detail:'已查询本轮范围，请使用已找到的方案或只问一个必要问题',comparison:state.assistant[user.id].plan?.selected.map(modelQuote)};
      // Cache is filled after each completed tool call below through recordStep.
      turn.searchKey=key;
    }
    switch (name) {
      case 'search_options': {
        const {prefs: proposed, changed} = prefsFromArgs(turn.prefs, args);
        const authoritative=taskPrefs(start.task);
        const prefs={...proposed,...authoritative};
        if(validTime(args.time) && start.task.constraints.time?.level==='soft' &&
          args.time>=(start.task.constraints.time.earliest??authoritative.time) &&
          args.time<=(start.task.constraints.time.latest??authoritative.time))prefs.time=args.time;
        turn.prefs = prefs;
        const joinOnly = args.scope === 'join_only';
        const options = listOptions(state, user, prefs, {joinOnly});
        for (const option of options) turn.known[option.ref] = option;
        turn.lastSearch = options.map(option => option.ref);
        if (changed.length && turn.pending?.kind === 'option') turn.pending = null;

        const hasSameTimeJoin = options.some(o => o.type === 'join' && (!prefs.time || o.time === prefs.time));
        const crossTime = prefs.time && !hasSameTimeJoin
          ? findCrossTimeOptions(state, user, prefs, {known: turn.known, limit: 3})
          : [];
        const crossStore = (prefs.merchant || !hasSameTimeJoin)
          ? findCrossStoreOptions(state, user, prefs, {known: turn.known, primaryOptions: options, limit: 3})
          : [];
        const addonRecs = findAddonOptimizations(state, user, prefs, {
          known: turn.known,
          primaryOptions: options,
          joinOnly,
          limit: 3,
        });

        const waitingPeers = waitingPeersHint(state, user, prefs);
        return {
          task_requirements:start.task.constraints,
          task_rejections:start.task.rejections,
          conflicts:state.assistant[user.id].plan?.conflicts,
          search_scope:state.assistant[user.id].plan?.search,
          comparison:state.assistant[user.id].plan?.selected.map(modelQuote),
          conditions: modelPrefs(prefs),
          changed_fields: changed,
          options: options.map(modelQuote),
          ...(crossTime.length ? {cross_time_recommendations: crossTime} : {}),
          ...(crossStore.length ? {cross_store_recommendations: crossStore} : {}),
          ...(addonRecs.length ? {addon_recommendations: addonRecs} : {}),
          ...(waitingPeers.length ? {open_waiting_requests: waitingPeers} : {}),
          ...(!options.length
            ? {
                note: '没有符合全部条件的直接选项。只在服务端允许范围内搜索；其他变化仅作为待批准建议。不要清除用户条件或反复搜索。',
                catalog_hint: catalogHint(state, {...prefs, time: undefined}),
                requested_time: prefs.time ?? null,
              }
            : {}),
          ...(!prefs.time && !joinOnly ? {note_time: '用户还没给取货时间，发起新拼单需要具体时间才能锁定报价'} : {}),
        };
      }

      case 'analyze_optimizations': {
        if(start.task.constraints.acceptAddons?.value===false && start.task.rejections.some(r=>r.strategy==='cross_store'))
          return {addon_recommendations:[],cross_store_recommendations:[],cross_time_recommendations:[],conflicts:state.assistant[user.id].plan?.conflicts};
        const snap = args.ref ? lookup(args.ref) : (turn.pending?.kind === 'option' ? lookup(turn.pending.ref) : null);
        const waitingOwn = !snap && !args.merchant && !args.product
          ? findUserWaitingOrder(state, user.id, state.assistant[user.id]?.orderId)
          : null;
        const {prefs: mergedPrefs} = prefsFromArgs(turn.prefs, args);
        const targetPrefs = {
          ...mergedPrefs,
          ...(snap ? {merchant: snap.store, product: snap.product, time: args.time ?? snap.time, quantity: args.quantity ?? snap.quantity} : {}),
        };
        const baseOrder = waitingOwn?.order ?? (snap?.order ? {...snap.order} : undefined);

        const storeRules = [];
        for (const mode of modes) {
          const board = state.members[mode];
          for (const shop of availableMerchants(board)) {
            if (baseOrder?.merchant ? shop.id === baseOrder.merchant : targetPrefs.merchant ? merchantMatches(shop, targetPrefs.merchant) : false) {
              storeRules.push(summarizeStoreRules(shop, board.now));
            }
          }
        }

        const addonRecs = findAddonOptimizations(state, user, targetPrefs, {known: turn.known, baseOrder, limit: 4});
        const crossTime = findCrossTimeOptions(state, user, targetPrefs, {known: turn.known, baseOrder, limit: 3});
        const crossStore = findCrossStoreOptions(state, user, targetPrefs, {known: turn.known, baseOrder, limit: 3});

        return {
          analyzed_target: snap
            ? modelQuote(snap)
            : waitingOwn
              ? modelStatus(orderStatus(state, user.id, waitingOwn.order.id))
              : modelPrefs(targetPrefs),
          ...(storeRules.length ? {store_rules: storeRules} : {}),
          addon_recommendations: addonRecs,
          cross_time_recommendations: crossTime,
          cross_store_recommendations: crossStore,
        };
      }

      case 'check_option': {
        const snap = lookup(args.ref);
        if (!snap) return {ok: false, error: 'unknown_ref', detail: '没有这个选项，请先 search_options 或 analyze_optimizations'};
        if(!assessOption(start.task,snap,state).allowed) return {ok:false,error:'approval_required',detail:'先向用户展示所需调整；只有用户批准调整后才能重新报价'};
        const fresh = revalidate(state, user, snap);
        if (fresh.option) {
          turn.known[fresh.option.ref] = {...fresh.option,taskRevision:start.task.revision};
          turn.checked.add(fresh.option.ref);
          if (fresh.status !== 'unavailable') turn.pending = {kind: 'option', ref: fresh.option.ref};
        }
        return {
          status: fresh.status,
          ...(fresh.why ? {detail: fresh.why} : {}),
          ...(fresh.option ? {quote: modelQuote(fresh.option)} : {}),
          price_changed_from: fresh.status === 'price_changed' ? rm(snap.pay) : undefined,
        };
      }

      case 'get_status': {
        const status = orderStatus(state, user.id, state.assistant[user.id].orderId);
        return {
          my_order: modelStatus(status),
          recent_notices: state.assistant[user.id].history
            .filter(entry => entry.role === 'notice')
            .slice(-3)
            .map(entry => entry.text),
        };
      }

      case 'start_group':
        return guardedWrite('start', args);
      case 'join_group':
        return guardedWrite('join', args);
      case 'confirm_order':
        return guardedWrite('confirm', args);
      case 'cancel_my_order':
        return guardedWrite('cancel', args);
      default:
        return {ok: false, error: 'unknown_tool'};
    }
  }

  let reply, status = 'ready', note;
  if (action) {
    trace.mode = 'button';
    trace.promptVersion = 'button';
    reply = await buttonTurn();
    status = 'button';
  } else if (model) {
    try {
      reply = await modelLoop();
    } catch (error) {
      if (error.status) throw error;
      status = 'fallback';
      note = error.message;
      trace.error = error.message;
    }
  } else {
    status = 'offline';
    trace.promptVersion = promptConfig?.versionLabel ?? 'offline';
  }
  if (!reply) reply = turn.wrote ? {
    message:writeMessage(turn.wrote.op,turn.wrote.result),
    show:turn.wrote.result.new_quote ? [turn.wrote.result.new_quote.ref] : [],
  } : fallbackReply(status);
  if (turn.checkoutNeeded) {
    const ref = turn.checkoutNeeded.snap?.ref;
    reply = {
      message:say('下单前请先核对取餐时间和配送信息，选好后再提交。','Before submitting the order, please review the pickup time and delivery details.'),
      show:ref ? [ref] : [],
      pendingRef:ref,
    };
  }

  async function modelLoop() {
    const currentState = read();
    const draft = currentState.assistant[user.id];
    const stepPrompt = hooks.beforeModelStep({state: currentState, promptConfig, trace});
    const ctxObj = businessContext(currentState, user, draft);
    collectGroundedAmounts(ctxObj, turn.groundedAmounts);
    const messages = [
      {role: 'system', content: stepPrompt.systemPrompt},
      {role: 'system', content: '业务上下文（服务器事实）：' + redactText(JSON.stringify(ctxObj))},
      ...(requireCheckout ? [{role:'system',content:
        '明确同意后先请求办理工具核对。若返回 checkout_required，必须引导用户选择取餐时间和配送信息，不得说已经发起、加入或成单，也不得代填。'}] : []),
      ...(language === 'en' || language === 'zh' ? [{role:'system',content:english
        ? 'The user selected English. Write every user-facing reply, question, and instruction in English, even when the input, history, tools, or examples use Chinese. Preserve original names and quoted user words. All safety and order authorization rules still apply.'
        : '用户已选择中文界面。本轮所有面向用户的说明、回复和追问使用中文。保留商品原名和用户原话，并遵守所有安全及订单授权规则。'}] : []),
      ...historyMessages(draft),
      {role:'system',content:'Mandatory: joinable is only a quote. Joining submits a request for host approval. Only complete is confirmed. Never promise inventory, discounts or delivery. A deadline includes earlier pickups. Report only verified constraint failures.'},
      {role: 'user', content: redactText(text)},
    ];
    let toolCount = 0;
    for (let step = 0; step < MAX_MODEL_STEPS; step++) {
      const last = step === MAX_MODEL_STEPS - 1;
      const result = await model.step(
        messages,
        last ? agentTools.filter(tool => tool.function.name === 'reply_to_user') : agentTools,
      );
      if (!alive()) throw Object.assign(Error('Your session expired. Please sign in again.'), {status: 401});
      trace.model = result.model;
      if (!result.toolCalls.length) {
        if (result.content.trim()) {
          if (languageMismatch(result.content)) throw Error('The model did not reply in English.');
          return {message: result.content.trim(), show: [], pendingRef: undefined};
        }
        throw Error('模型没有给出回复');
      }
      messages.push({
        role: 'assistant',
        content: result.content || '',
        tool_calls: result.toolCalls.map(call => ({
          id: call.id,
          type: 'function',
          function: {name: call.name, arguments: call.arguments},
        })),
      });
      const final = result.toolCalls.find(call => call.name === 'reply_to_user');
      const others = result.toolCalls.filter(call => call.name !== 'reply_to_user');
      if (final && !others.length) {
        const args = parseArgs(final.arguments);
        trace.steps.push({
          tool: 'reply_to_user',
          args: {
            show_refs: args.show_refs,
            pending_ref: args.pending_ref,
            follow_up_question: args.follow_up_question,
            farewell: args.farewell,
          },
        });
        if (typeof args.message !== 'string' || !args.message.trim()) throw Error('模型回复为空');
        if (languageMismatch(args.message)) throw Error('The model did not reply in English.');
        return {
          message: args.message.trim(),
          followUpQuestion: typeof args.follow_up_question === 'string' && !languageMismatch(args.follow_up_question)
            ? args.follow_up_question.trim() : undefined,
          farewell: args.farewell === true,
          show: Array.isArray(args.show_refs) ? args.show_refs : [],
          pendingRef: args.pending_ref,
        };
      }
      for (const call of result.toolCalls) {
        let serialized;
        if (call.name === 'reply_to_user') {
          serialized = redactText(JSON.stringify({
            ok: false,
            error: 'reply_too_early',
            detail: '请先看完本步工具结果再调用 reply_to_user',
          }));
        } else if (++toolCount > MAX_TOOL_CALLS) {
          serialized = redactText(JSON.stringify({
            ok: false,
            error: 'tool_budget_exhausted',
            detail: '本轮工具调用次数已用完，请直接回复用户',
          }));
        } else {
          const args = parseArgs(call.arguments);
          const output = await runTool(call.name, args);
          serialized = recordStep(call.name, args, output);
        }
        messages.push({role: 'tool', tool_call_id: call.id, content: serialized});
      }
    }
    // 步数用完也别把用户晾着：拿这一轮已经查到的报价直接回话。
    const exhausted = exhaustedReply();
    if (exhausted) {
      trace.error = '模型用完本轮查询次数，已改用本轮查到的报价回复';
      return exhausted;
    }
    throw Error('模型超过本轮步骤上限');
  }

  function exhaustedReply() {
    const known = Object.values(turn.known).filter(option => option && option.ref);
    if (!known.length) return null;
    const best = [...known].sort((a, b) => (a.pay ?? Infinity) - (b.pay ?? Infinity))[0];
    return {
      message: say(
        `我把这轮能查的都翻了一遍：${best.store}的${best.product}（${best.time}，${rm(best.pay)}）` +
        (best.type === 'join'
          ? '，现在有人在上头等，加进去就成团。'
          : '，可以先发起，等同学一起分摊配送费。') +
        '要我按这个帮你办吗？',
        `The best option I found is ${best.product} from ${best.store} at ${best.time} for ${rm(best.pay)}. Would you like to review the quote?`),
      show: [best.ref],
      pendingRef: best.ref,
    };
  }

  async function buttonTurn() {
    const state = read();
    const op = action.op;
    if(op==='new-task')return {message:say('已开始新任务。你想拼什么？','A new task is ready. What would you like to order?'),show:[]};
    if(op==='requirements')return fallbackReply('offline');
    if(op==='approve-adjustment') {
      const snap=start.known[action.ref];
      const fresh=snap && revalidate(state,user,snap);
      if(fresh?.status!=='available'||!assessOption(start.task,fresh.option,state).allowed)return fallbackReply('offline');
      turn.known[fresh.option.ref]={...fresh.option,taskRevision:start.task.revision};
      return {message:say('已应用你批准的调整。请核对新报价，是否按这个方案继续？','I applied the changes you approved. Would you like to review this fresh quote and continue?'),show:[fresh.option.ref],pendingRef:fresh.option.ref};
    }
    if(op==='cancel') {
      const result=await guardedWrite('cancel',{});
      return {message:writeMessage('cancel',result),show:[]};
    }
    if (op === 'select') {
      const dead = (start.invalidated ?? []).find(entry => entry.ref === action.ref);
      if (dead) {
        return {message: (dead.reason ?? '这张报价卡已经失效了。') + ' 下面是重新算好的新方案。', show: []};
      }
      const snap = start.known[action.ref];
      if (!snap || !start.presented.includes(action.ref)) {
        return {message: say('这张报价卡已过期，我按你的条件重新查一下吧。你想喝点或吃点什么？',
          'This quote has expired. What would you like to eat or drink so I can search again?'), show: []};
      }
      if(!assessOption(start.task,snap,state).allowed) return {message:say('这个方案需要先批准条件调整，请查看方案对比中的变化。愿意调整这一项吗？','This option requires a change to your requirements. Would you like to review that change?'),show:[]};
      const fresh = revalidate(state, user, snap);
      recordStep('check_option', {ref: action.ref}, {
        status: fresh.status,
        ...(fresh.option ? {quote: modelQuote(fresh.option)} : {}),
      });
      if (!fresh.option || fresh.status === 'unavailable' || fresh.status === 'full' || fresh.status === 'withdrawn') {
        return {message: say(`这个选项现在办不了：${fresh.why}。要我帮你看看其他时段或隔壁店的拼单吗？`,
          'This option is no longer available. Would you like me to check another pickup time or store?'), show: []};
      }
      turn.known[fresh.option.ref] = {...fresh.option,taskRevision:start.task.revision};
      turn.pending = {kind: 'option', ref: fresh.option.ref};
      const o = fresh.option;
      const addonPart = o.addons?.length ? `（加购 ${o.addons.map(a => `${a.name} × ${a.qty}`).join('、')}）` : '';
      const englishAddons = o.addons?.length ? ` (add-ons: ${o.addons.map(a => `${a.name} × ${a.qty}`).join(', ')})` : '';
      return {
        message: say(
          `${fresh.status === 'price_changed' ? '价格刚更新过，' : ''}核对好了：${o.store}的${o.product} × ${o.quantity}${addonPart}，${o.time}，${o.deliveryClass === 1 ? '直送宿舍楼下' : '送到学校门口'}，` +
          (o.type === 'join'
            ? `加入后你付 ${rm(o.pay)}。`
            : `无人加入前最多付 ${rm(o.pay)}，有人加入后约 ${o.estimate != null ? rm(o.estimate) : '更低'}。`) +
          '确认按这个方案办理吗？',
          `${fresh.status === 'price_changed' ? 'The price has changed. ' : ''}${o.product} × ${o.quantity} from ${o.store}${englishAddons}, pickup at ${o.point} at ${o.time}. ` +
          (o.type === 'join' ? `Your share would be ${rm(o.pay)}. ` :
            `You would pay up to ${rm(o.pay)} before anyone joins${o.estimate != null ? `, or about ${rm(o.estimate)} if someone joins` : ''}. `) +
          'Would you like to proceed with this option?'),
        show: [fresh.option.ref],
        pendingRef: fresh.option.ref,
      };
    }
    if (op === 'hold') {
      turn.pending = start.pending?.kind === 'confirm' ? start.pending : null;
      return {message: say('好的，先不办，帮你留着随时看。等你商量好告诉我，或者要不要顺手看看别的时段和店铺备选？',
        'Okay, I’ll hold off. Would you like to check other pickup times or stores while you decide?'), show: []};
    }
    if (op === 'start' || op === 'join') {
      if (start.pending?.ref !== action.ref) {
        return {message: say('这张卡不是当前待确认的选项了，要不要先点「核对这个」重新核对最新价格？',
          'This option is no longer pending. Would you like to review it again for the latest price?'), show: []};
      }
      const result = await guardedWrite(op, {ref: action.ref});
      recordStep(op === 'start' ? 'start_group' : 'join_group', {ref: action.ref}, result);
      return {
        message: writeMessage(op, result),
        show: result.new_quote ? [result.new_quote.ref] : [],
        pendingRef: result.new_quote?.ref,
      };
    }
    if (op === 'confirm') {
      const result = await guardedWrite('confirm', {});
      recordStep('confirm_order', {}, result);
      return {message: writeMessage('confirm', result), show: []};
    }
    return {message: say('这个按钮已失效，现在想找什么拼单直接跟我说好吗？',
      'This button is no longer active. What would you like to order?'), show: []};
  }

  function writeMessage(op, result) {
    if (english) {
      if (!result.ok) return result.new_quote
        ? 'The quote has changed. Would you like to review the new price?'
        : 'The request could not be completed. Would you like me to look for another option?';
      const updates = {
        started: 'Your group order is open. Would you like me to check other times or stores while you wait?',
        joined: 'Your join request was sent to the host. Would you like me to check alternatives while you wait?',
        confirmed: 'Your group order is confirmed. Open order details for your partner’s WhatsApp. Would you like help finding anything else?',
        already: 'This request was already completed. Would you like to check the latest status?',
      };
      return updates[result.done] ?? 'The order was withdrawn. Would you like me to find another option?';
    }
    if (result.ok) {
      return result.done === 'started'
        ? '已帮你发起拼单，有同学加入我会第一时间通知你。需要我顺便留意下隔壁店或相邻时段的现成拼单吗？'
        : result.done === 'joined'
          ? '已提交加入，你现在是候选成员，等发起人同意就成单。在等对方确认期间，需要我再帮你看看备选方案吗？'
          : result.done === 'confirmed'
            ? '已同意，拼单完成！点「查看订单详情」可以查看同伴的 WhatsApp。还需要顺手拼点别的小食饮料吗？'
            : result.done === 'already'
              ? '这单之前已经办好了，不用重复提交。需要看看最新进度或调整取货时间吗？'
              : '已撤回这单。要不要帮你重新找别的店铺或时段？';
    }
    return `没办成：${result.detail ?? result.error}。` +
      (result.new_quote ? '新报价在下面，确认按新价格办理吗？' : '要我帮你看看其他可拼的选项吗？');
  }

  function fallbackReply(kind) {
    const state=read(), draft=state.assistant[user.id];
    const plan=draft.plan??planTask(state,user,start.task,{onProgress});
    for(const option of plan.selected)turn.known[option.ref]=option;
    recordStep('search_options(local)',{}, {options:plan.selected.map(modelQuote),conflicts:plan.conflicts,search:plan.search});
    const lead=say('已按当前要求完成离线查询。','I checked using the offline search. ');
    const labels={budget:'超出预算',deadline:'超过允许取餐时间',stock:'所需商品库存不足',minimum:'尚未达到起送金额',no_partner:'当前没有查到兼容伙伴',product_unknown:'无法确认所需商品信息',pickup_unavailable:'当前没有查到可用时段',requirement:'商品或店铺要求不匹配',permission:'加购尚未获准'};
    const en={budget:'over budget',deadline:'outside the allowed pickup window',stock:'insufficient stock',minimum:'minimum order not met',no_partner:'no compatible partner found currently',product_unknown:'product information is unconfirmed',pickup_unavailable:'no available pickup slot found',requirement:'item or store requirement differs',permission:'add-ons need permission'};
    const evidence=plan.conflicts.map(c=>(english?en:labels)[c.code]).filter(Boolean).join(english?'; ':'；');
    const best=plan.selected[0];
    const limit=plan.search.limited?say('本轮已达到搜索上限，保留已找到结果。','The search limit was reached; results found so far are retained. '):'';
    let message=lead+limit;
    if(!best)message+=say('当前未找到符合要求的方案：'+evidence+'。', 'No matching option found: '+evidence+'. ');
    else if(best.matchStatus==='approval_required')message+=say('当前方案需要先批准条件调整，尚未修改你的要求。','The available alternative requires your approval to change a requirement. ');
    else message+=say('主推'+best.store+'的'+best.product+' × '+best.quantity+'，'+best.time+'，应付 '+rm(best.pay)+'。'+(best.type==='join'?'已有可加入订单。':'需要等待伙伴；不保证成团。'), 'Top option: '+best.product+' × '+best.quantity+' from '+best.store+', '+best.time+', '+rm(best.pay)+'. '+(best.type==='join'?'An existing group is available. ':'This needs a partner; a match is not guaranteed. '));
    const reason=start.task.clarifications && Object.values(start.task.clarifications)[0];
    const clarify={
      ambiguous_daypart:['是上午还是下午？','Do you mean a.m. or p.m.?'],
      missing_anchor:['你希望几点取餐？','What time should I start from?'],
      unknown_product:['你要保留哪款商品？','Which product should I keep?'],
      unknown_rejected_item:['你想排除哪一款商品？','Which specific item would you like to exclude?'],
      invalid_window:['最早和最晚的取餐时间分别是什么？','What are your earliest and latest pickup times?'],
      crosses_midnight:['会跨到下一天。你想最晚几点取餐？','That crosses midnight. What is your latest pickup time?'],
      would_relax_pickup:['这会放宽取餐要求。要先试算吗？','That would relax your pickup requirement. Would you like a what-if preview?'],
      would_relax_deadline:['这会延长原期限。要先试算吗？','That would extend your deadline. Would you like a what-if preview?'],
      would_relax_addons:['这会改变你的加购限制。要先试算吗？','That would change your add-on restriction. Would you like a what-if preview?'],
    };
    if(Object.hasOwn(clarify,reason))message+=say(...clarify[reason]);
    else if(plan.question)message+=say('「'+plan.question.value+'」是必须满足，还是可以调整？','Is “'+plan.question.value+'” required, or may it change?');
    else if(!turn.prefs.product)message+=say('你想要什么商品？','What item would you like?');
    else if(!turn.prefs.time)message+=say('最晚几点取餐？','What is your latest pickup time?');
    else message+=best?.matchStatus==='approval_required'?say('愿意批准卡片列出的调整吗？','Would you approve the changes listed on the card?'):say('要核对方案，还是修改一项要求？','Would you like to review an option or edit one requirement?');
    return {message,show:plan.selected.map(o=>o.ref)};
  }

  // 2. Run beforeReplyCommit hook across ALL reply paths, then save atomically.
  const latestState = read();
  const finalStatus = orderStatus(latestState, user.id, latestState.assistant[user.id].orderId);
  let resolvedPending = turn.pending;
  if (reply.pendingRef && (turn.known[reply.pendingRef] ?? start.known[reply.pendingRef])) {
    resolvedPending = {kind: 'option', ref: reply.pendingRef};
  }
  if (finalStatus.state === 'needs_my_confirmation') resolvedPending = {kind: 'confirm', groupKey: finalStatus.groupKey};
  else if (resolvedPending?.kind === 'confirm') resolvedPending = null;
  if (turn.wrote?.result.ok) resolvedPending = finalStatus.state === 'needs_my_confirmation' ? resolvedPending : null;

  // Model wording and editable business prompts have no authority over order state.
  if(status==='ready' && !turn.checkoutNeeded){
    const task=latestState.assistant[user.id].task;
    const constraints=task?.constraints??{};
    const plan=latestState.assistant[user.id].plan;
    const join=Object.values(turn.known).find(o=>o.type==='join'&&assessOption(task,o,latestState).allowed);
    const claim=/forms? (?:right away|immediately|instant|as soon)|(?:order|group|request|you).{0,30}(?:confirmed|complete|formed|locked|approved|guaranteed|reserved|placed|secured)|(?:已|马上|直接|立即|立刻|即刻).{0,6}(?:成团|成交|锁定|下单|成单|批准)/i.test([reply.message,reply.followUpQuestion].join(' '));
    if(turn.wrote?.result.ok)reply={message:writeMessage(turn.wrote.op,turn.wrote.result),show:[]};
    else if(finalStatus.state!=='complete'&&(claim||join&&english&&/join|pay|price|quote/i.test(text))){
      const pendingHost=finalStatus.state==='waiting_partner_confirmation';
      const pendingMe=finalStatus.state==='needs_my_confirmation';
      const amount=join&&!pendingHost&&!pendingMe?' '+rm(join.pay):'';
      const message=pendingHost?say('已提交申请，等待发起人批准。要查看详情吗？','Your request is waiting for host approval. Review the details?'):
        pendingMe?say('等待你核对并确认。要查看申请吗？','Your confirmation is required. Review the request?'):
        say('尚未成团。加入申请需要发起人批准。要核对报价吗？','The group is not confirmed. The host must approve your request. Would you like to review the'+amount+' quote?');
      reply={message,show:join?[join.ref]:[],pendingRef:reply.pendingRef};
    }
    if(!turn.wrote&&constraints.deadline&&constraints.budget&&plan?.conflicts?.some(c=>c.code==='budget')&&!plan.selected.some(o=>o.matchStatus!=='approval_required')){
      const d=constraints.deadline, cap=rm(constraints.budget.value);
      reply={message:say('未找到符合全部要求的选项。预算上限 '+cap+'，取餐时间'+d.value+(d.exclusive?'之前':'或更早')+'。保留原要求继续查找吗？',
        'No match found within '+cap+' and the other requirements. Pickup '+(d.exclusive?'before ':'at or before ')+d.value+' meets the time limit. Keep these requirements?'),show:[]};
    }
  }
  const committed = hooks.beforeReplyCommit({
    language,
    reply,
    userText: text,
    turn,
    state: latestState,
    user,
    pending: resolvedPending,
    finalStatus,
    trace,
    action,
    promptConfig,
  });

  if (!alive()) throw Object.assign(Error('Your session expired. Please sign in again.'), {status: 401});

  write(next => {
    const draft = next.assistant[user.id];
    if (draft.messageIds.includes(messageId)) return {commit: false};
    for(const option of Object.values(turn.known)) {
      const v=assessOption(draft.task,option,next);
      Object.assign(option,{taskRevision:draft.task.revision,retained:v.retained,changes:v.changes,matchStatus:v.allowed?(option.type==='join'?'joinable':'waiting'):'approval_required'});
    }
    const known = {...draft.known, ...turn.known};
    // 模型偶尔只把价格写进话里、忘了挂报价卡。只要店名和金额都出现在回复里，
    // 就说明用户确实看到了报价：这张卡算「已展示」，别再拦着不让他下单。
    // 但「同一家店同一个价位」不等于「用户看到过这个方案」：回复里说的是 19:30
    // 的无糖茶，不能替 19:00 的那张卡作证。取餐时间对不上、文案里也没提这个时段的，
    // 就不能算已展示，否则用户没见过的卡会混进可下单的报价里。
    const quoted = Object.values(known)
      .filter(option => {
        if (turn.prefs.time && option.time !== turn.prefs.time && !committed.message.includes(option.time)) return false;
        const named = committed.message.includes(option.store) ||
          (option.store.length >= 2 && committed.message.includes(option.store.slice(0, 2)));
        if (!named) return false;
        return mentionsPrice(committed.message, option.pay) ||
          (option.estimate != null && mentionsPrice(committed.message, option.estimate));
      })
      .map(option => option.ref);
    const show = [...new Set([...(reply.show ?? []).filter(ref => known[ref]), ...quoted])]
      .filter(ref=>known[ref] && !assessOption(draft.task,known[ref],next).conflicts.some(c=>c.code==='rejected')).slice(0, 3);
    let pending = resolvedPending;
    if (reply.pendingRef && known[reply.pendingRef] && !turn.wrote?.result.ok && finalStatus.state !== 'needs_my_confirmation') {
      pending = {kind: 'option', ref: reply.pendingRef};
    }
    if(pending?.kind==='option' && known[pending.ref] && !assessOption(draft.task,known[pending.ref],next).allowed)pending=null;

    const message = english ? catalogEnglish(committed.message) : committed.message;
    const mentioned = Object.values(turn.known)
      .filter(option => {
        if (turn.prefs.time && option.time !== turn.prefs.time && !message.includes(option.time)) return false;
        if (option.addons?.length && !option.addons.every(addon => message.includes(addon.name))) return false;
        const sameStore = Object.values(turn.known).filter(other =>
          other.store === option.store &&
          Boolean(other.addons?.length) === Boolean(option.addons?.length) &&
          (!turn.prefs.time || other.time === turn.prefs.time || message.includes(other.time)));
        const namedStore = message.includes(option.store) ||
          (option.store.length >= 2 && message.includes(option.store.slice(0, 2)));
        return namedStore && (message.includes(option.product) || sameStore.length === 1);
      })
      .map(option => option.ref);

    const presented = [
      ...new Set([...(draft.plan?.selected.map(o=>o.ref)??[]), ...draft.presented, ...show, ...turn.checked, ...mentioned, ...quoted, ...(pending?.ref ? [pending.ref] : [])]),
    ].slice(-24);
    const keep = new Set([...presented, ...Object.keys(turn.known)]);
    draft.known = Object.fromEntries(Object.entries(known).filter(([ref]) => keep.has(ref)).slice(-48));
    draft.presented = presented;
    draft.prefs = taskPrefs(draft.task);
    // 任务约束是唯一真相：拒绝加购由 task 记着，重规划直接读 task，不往 prefs 里塞私货。
    if (draft.task?.constraints?.acceptAddons?.value === false) draft.prefs.noAddons = true;
    draft.pending = pending;
    if(pending || (draft.plan?.selected.length && draft.plan.selected.every(option=>option.matchStatus==='approval_required')))
      onProgress('waiting_for_approval','waiting');
    saveExecution(draft);
    draft.history = [
      ...draft.history,
      {role: 'user', text: redactText(text), at: Date.now()},
      {role: 'assistant', text: message, cards: show.map(ref => publicCard(known[ref])).filter(Boolean), at: Date.now()},
    ].slice(-40);
    draft.messageIds = [...draft.messageIds, messageId].slice(-128);
    draft.modelStatus = status;
    draft.modelNote = note;
    draft.lastUserText = text;
    draft.revision++;
    trace.reply = message;
    trace.show_refs = show;
    trace.pending = pending;
    trace.status = status;
    draft.trace = [...(draft.trace ?? []), trace].slice(-30);
    return {commit: true};
  });
  return trace;
}
