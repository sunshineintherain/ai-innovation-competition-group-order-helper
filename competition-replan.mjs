import {availableMerchants} from './board.mjs';
import {listOptions, revalidate, rm} from './optimizer.mjs';
import {assessOption, ensureTask, taskPrefs} from './task-planner.mjs';
import {analyzeImpact, CHANGE_LABELS, comparePlans, planReplan, summaryFingerprint} from './replanner.mjs';

const MAX_SEEN_EVENTS = 40;
const MAX_INVALIDATED = 30;
const MAX_HISTORY = 30;

const fmtMoney = sen => 'RM ' + (sen / 100).toFixed(2);
const norm = value => String(value ?? '').trim().toLowerCase();

function matchStatusLabel(option, lang) {
  if (!option) return lang === 'zh' ? '暂无配对' : 'No match yet';
  if (option.type === 'join') return lang === 'zh' ? '可申请加入，需发起人批准' : 'Join this group · host approval required';
  if (option.estimate != null) return lang === 'zh' ? '等待同学加入' : 'Waiting for partners';
  return lang === 'zh' ? '暂无配对' : 'No match yet';
}

function planShape(option, lang) {
  if (!option) return null;
  return {
    ref: option.ref,
    store: option.store,
    product: option.product,
    quantity: option.quantity,
    pickup: option.point ? `${option.time} @ ${option.point}` : option.time,
    total: option.pay,
    savings: option.saving ?? 0,
    matchStatus: matchStatusLabel(option, lang),
    type: option.type,
  };
}

function hasActiveSession(session) {
  if (!session || typeof session !== 'object') return false;
  const task = session.task?.version === 1 ? session.task : null;
  const hasTask = Boolean(task && (Object.keys(task.constraints ?? {}).length || (task.rejections?.length ?? 0)));
  const hasPrefs = Boolean(session.prefs && Object.keys(session.prefs).length);
  const hasQuotes = Array.isArray(session.quotes) && session.quotes.length > 0;
  const hasLastPlan = Boolean(session.lastPlanOption);
  return hasTask || hasPrefs || hasQuotes || hasLastPlan;
}

function completedRequestIds(board) {
  return new Set((board.groups ?? []).filter(g => g.status === 'complete').flatMap(g => g.ids));
}

function noAddonsFor(task, prefs) {
  return task?.constraints?.acceptAddons?.value === false ||
    Boolean(task?.rejections?.some(r => r.strategy === 'addon')) ||
    prefs?.acceptAddons === false ||
    Boolean(prefs?.noAddons);
}

function noStoreChangesFor(task, prefs) {
  return Boolean(task?.rejections?.some(r => r.strategy === 'cross_store')) || Boolean(prefs?.noStoreChanges);
}

function optionSatisfiesConstraints(state, account, task, prefs, option) {
  if (!option) return false;
  if (option.overBudget) return false;
  const check = revalidate(state, account, option);
  if (check.status !== 'available') return false;
  const fresh = check.option ?? option;
  const budget = task?.constraints?.budget?.value ?? prefs?.budget;
  if (budget != null && fresh.pay > budget) return false;
  const deadline = task?.constraints?.deadline;
  if (deadline?.value && fresh.time) {
    if (deadline.exclusive ? fresh.time >= deadline.value : fresh.time > deadline.value) return false;
  }
  const earliest = task?.constraints?.earliest;
  if (earliest?.value && fresh.time) {
    if (earliest.exclusive ? fresh.time <= earliest.value : fresh.time < earliest.value) return false;
  }
  if (noAddonsFor(task, prefs) && (fresh.addons?.length ?? 0) > 0) return false;
  if (noStoreChangesFor(task, prefs)) {
    const wantedStore = task?.constraints?.merchant?.value ?? prefs?.merchant;
    if (wantedStore && norm(fresh.store) !== norm(wantedStore) && norm(fresh.merchant) !== norm(wantedStore)) {
      return false;
    }
  }
  if (task) {
    const verdict = assessOption(task, fresh, state);
    if (verdict.conflicts.some(c => c.code === 'rejected' || c.code === 'permission')) return false;
    const breaksHardRule = verdict.changes.some(c => !c.allowed && task.constraints?.[c.field]?.level === 'hard');
    const outsideWindow = verdict.changes.some(c => c.field === 'time' && !c.allowed &&
      (task.constraints.time?.earliest || task.constraints.time?.latest));
    if (breaksHardRule || outsideWindow) return false;
  }
  return true;
}

function buildDraft(state, account, session, lang) {
  const board = state.members.demo;
  const task = session.task?.version === 1 ? session.task : null;
  const basePrefs = {...(task ? taskPrefs(task) : {}), ...(session.prefs ?? {})};
  if (!basePrefs.dorm) basePrefs.dorm = 'LY1';
  if (noAddonsFor(task, basePrefs)) basePrefs.noAddons = true;

  const known = {};
  for (const quote of session.quotes ?? []) {
    if (quote?.ref) known[quote.ref] = quote;
  }
  if (session.lastPlanOption?.ref && !known[session.lastPlanOption.ref]) {
    known[session.lastPlanOption.ref] = session.lastPlanOption;
  }

  const presented = (session.quotes ?? []).length
    ? session.quotes.map(q => q.ref).filter(Boolean)
    : (session.lastPlanOption?.ref ? [session.lastPlanOption.ref] : []);
  const primaryRef = session.lastPlanOption?.ref ?? session.quotes?.[0]?.ref ?? null;
  const pending = primaryRef ? {kind: 'option', ref: primaryRef} : null;

  const completed = completedRequestIds(board);
  const activeReq = board.requests.find(r => r.owner === account.id && !completed.has(r.id));
  const orderId = activeReq?.id ?? null;

  return {
    prefs: basePrefs,
    task,
    known,
    presented,
    pending,
    orderId,
    history: [{role: 'user', text: lang === 'zh' ? '中文' : 'English'}],
  };
}

function lookupCatalogNames(state, effect) {
  const shops = state.members.demo.directories.demo ?? [];
  const shop = shops.find(s => s.id === effect?.merchantId || norm(s.name) === norm(effect?.merchantName));
  const item = shop?.items.find(i => i.id === effect?.itemId);
  return {
    shop,
    item,
    storeName: effect?.merchantName ?? shop?.name ?? effect?.merchantId ?? '',
    itemName: item?.name ?? effect?.itemId ?? '',
  };
}

function describeEventFact(state, event, lang) {
  const effect = event?.effects?.[0] ?? null;
  const zh = lang === 'zh';
  const {storeName, itemName} = lookupCatalogNames(state, effect);
  if (event.type === 'partner-leaves' || effect?.kind === 'partner-left') {
    const alias = effect?.alias ?? (zh ? '伙伴' : 'Your partner');
    const slot = effect?.time ?? '';
    return zh
      ? `${alias} 退出了${storeName ? ` ${storeName}` : ''}${slot ? ` ${slot}` : ''} 的拼单`
      : `${alias} left the${slot ? ` ${slot}` : ''} group${storeName ? ` at ${storeName}` : ''}`;
  }
  if (event.type === 'product-sold-out' || effect?.kind === 'sold-out') {
    return zh
      ? `${storeName ? `${storeName} 的 ` : ''}${itemName || '该商品'} 已售罄`
      : `${itemName || 'This item'}${storeName ? ` at ${storeName}` : ''} sold out`;
  }
  if (event.type === 'price-increases' || effect?.kind === 'price') {
    const after = effect?.after != null ? fmtMoney(effect.after) : '';
    return zh
      ? `${storeName ? `${storeName} 的 ` : ''}${itemName || '商品'} 价格上涨${after ? `至 ${after}` : ''}`
      : `${itemName || 'The item'}${storeName ? ` at ${storeName}` : ''} price increased${after ? ` to ${after}` : ''}`;
  }
  if (event.type === 'promotion-expires' || effect?.kind === 'offer-expired') {
    const offerName = effect?.offerName ?? '';
    return zh
      ? `${storeName ? `${storeName} 的` : ''}优惠${offerName ? `「${offerName}」` : ''}已到期`
      : `The promotion${offerName ? ` (${offerName})` : ''}${storeName ? ` at ${storeName}` : ''} expired`;
  }
  if (event.type === 'new-partner-joins' || effect?.kind === 'new-partner') {
    const alias = effect?.alias ?? (zh ? '新伙伴' : 'A new partner');
    const slot = effect?.time ?? '';
    return zh
      ? `${storeName ? `${storeName} ` : ''}${slot ? `${slot} ` : ''}有新伙伴 ${alias} 加入等待`
      : `${alias} joined the waiting list${storeName ? ` at ${storeName}` : ''}${slot ? ` for ${slot}` : ''}`;
  }
  return event?.summary ?? (zh ? '场景发生了变化' : 'The scenario changed');
}

function buildNoSolutionReason(state, event, task, prefs, lang) {
  const zh = lang === 'zh';
  const eventFact = describeEventFact(state, event, lang);
  const c = task?.constraints ?? {};
  const blockers = [];

  const budget = c.budget?.value ?? prefs?.budget;
  if (budget != null) {
    blockers.push(zh ? `预算上限 ${fmtMoney(budget)}` : `budget limit ${fmtMoney(budget)}`);
  }
  if (c.deadline?.value) {
    blockers.push(c.deadline.exclusive
      ? (zh ? `早于 ${c.deadline.value} 取餐` : `pickup before ${c.deadline.value}`)
      : (zh ? `最晚取餐 ${c.deadline.value}` : `cutoff ${c.deadline.value}`));
  }
  if (c.earliest?.value) {
    blockers.push(c.earliest.exclusive
      ? (zh ? `晚于 ${c.earliest.value} 取餐` : `pickup after ${c.earliest.value}`)
      : (zh ? `最早取餐 ${c.earliest.value}` : `earliest pickup ${c.earliest.value}`));
  }
  if (c.time?.value && c.time.level === 'hard') {
    blockers.push(zh ? `固定取餐 ${c.time.value}` : `exact pickup ${c.time.value}`);
  }
  if (noAddonsFor(task, prefs)) {
    blockers.push(zh ? '不加购' : 'no add-ons');
  }
  if (noStoreChangesFor(task, prefs)) {
    blockers.push(zh ? '不换店' : 'no store changes');
  }

  const wantedStore = c.merchant?.value ?? prefs?.merchant;
  const shop = wantedStore
    ? availableMerchants(state.members.demo).find(s => norm(s.name) === norm(wantedStore) || norm(s.id) === norm(wantedStore))
    : null;
  if (shop?.minimumSubtotal > 0) {
    const qty = c.quantity?.value ?? prefs?.quantity ?? 1;
    const item = c.product?.value
      ? shop.items.find(i => norm(i.name) === norm(c.product.value) || norm(i.id) === norm(c.product.value))
      : null;
    if (!item || item.price * qty < shop.minimumSubtotal) {
      blockers.push(zh ? `起送门槛 ${fmtMoney(shop.minimumSubtotal)}` : `minimum order ${fmtMoney(shop.minimumSubtotal)}`);
    }
  }

  const blockerText = blockers.join(zh ? '、' : ', ');
  if (zh) {
    return blockerText
      ? `${eventFact}，在保留当前条件（${blockerText}）下已无可用替代方案。`
      : `${eventFact}，当前已无符合条件的替代方案。`;
  }
  return blockerText
    ? `${eventFact}, and no remaining option fits your active constraints (${blockerText}).`
    : `${eventFact}, and no remaining option fits your active constraints.`;
}

function buildWhatStayedTheSame(planSame, whatChanged, task, prefs, lang) {
  const zh = lang === 'zh';
  const labels = CHANGE_LABELS[lang] ?? CHANGE_LABELS.en;
  const changedFields = new Set((whatChanged ?? []).map(entry => entry.field));
  const merged = [];
  const seenFields = new Set();

  const pushEntry = (field, label, value) => {
    if (changedFields.has(field) || seenFields.has(field)) return;
    seenFields.add(field);
    merged.push({field, label, value});
  };

  for (const entry of planSame ?? []) {
    if (entry.field === 'budget') {
      const budgetVal = task?.constraints?.budget?.value ?? prefs?.budget;
      pushEntry('budget', labels.budget, budgetVal != null ? fmtMoney(budgetVal) : entry.value);
      continue;
    }
    pushEntry(entry.field, entry.label, entry.value);
  }

  const c = task?.constraints ?? {};
  const budget = c.budget?.value ?? prefs?.budget;
  if (budget != null) {
    pushEntry('budget', labels.budget, fmtMoney(budget));
  }
  if (c.deadline?.value) {
    const val = (c.deadline.exclusive ? (zh ? '早于 ' : 'Before ') : (zh ? '最晚 ' : 'By ')) + c.deadline.value;
    pushEntry('deadline', zh ? '最晚取餐' : 'Cutoff', val);
  }
  if (c.earliest?.value) {
    const val = (c.earliest.exclusive ? (zh ? '晚于 ' : 'After ') : (zh ? '最早 ' : 'From ')) + c.earliest.value;
    pushEntry('earliest', zh ? '最早取餐' : 'Earliest', val);
  }
  if (noAddonsFor(task, prefs)) {
    pushEntry('noAddons', labels.noAddons, zh ? '是，不要加购' : 'Yes, no add-ons');
  }
  if (noStoreChangesFor(task, prefs)) {
    pushEntry('noStoreChanges', zh ? '不换店' : 'No store changes', zh ? '是，不换店' : 'Yes, same store only');
  }
  return merged;
}

function buildNextActions(planActions, newPlan, noSolutionReason, lang) {
  const zh = lang === 'zh';
  if (!newPlan) {
    return [{id: 'no_plan', kind: 'no_plan', label: noSolutionReason}];
  }
  const op = newPlan.type === 'join' ? 'join' : 'start';
  const normalized = [];
  let hasConfirm = false;
  for (const action of planActions ?? []) {
    if (action.id === 'confirm_new_plan' || action.kind === 'confirm_new_plan') {
      hasConfirm = true;
      normalized.push({...action, ref: newPlan.ref, op});
    } else if (action.id !== 'no_plan' && action.kind !== 'no_plan') {
      normalized.push({...action});
    }
  }
  if (!hasConfirm) {
    normalized.unshift({
      id: 'confirm_new_plan',
      kind: 'confirm_new_plan',
      label: op === 'join'
        ? (zh ? '加入这个拼单' : 'Join this group')
        : (zh ? '按这个方案发起拼单' : 'Publish this new order'),
      ref: newPlan.ref,
      op,
    });
  }
  return normalized;
}

function storeMatchesMerchant(state, wantedMerchant, merchantId) {
  if (!wantedMerchant) return true;
  if (norm(wantedMerchant) === norm(merchantId)) return true;
  const shop = (state.members.demo.directories.demo ?? []).find(s => s.id === merchantId);
  return Boolean(shop && norm(shop.name) === norm(wantedMerchant));
}

function buildCrossItemNewPartnerPlan(state, account, draft, effect, matchedJoins, lang) {
  const zh = lang === 'zh';
  const task = draft.task;
  const prefs = draft.prefs;
  const validated = [];
  for (const opt of matchedJoins) {
    if (validated.length >= 3) break;
    const check = revalidate(state, account, opt);
    if (check.status !== 'available') continue;
    const fresh = check.option ?? opt;
    if (!optionSatisfiesConstraints(state, account, task, prefs, fresh)) continue;
    validated.push(fresh);
  }
  if (!validated.length) return null;

  const previousOption = (draft.pending?.ref && draft.known?.[draft.pending.ref])
    ? draft.known[draft.pending.ref]
    : (draft.presented?.[0] ? draft.known?.[draft.presented[0]] : null);
  const previousPlan = planShape(previousOption, lang);
  const newPlan = planShape(validated[0], lang);
  const compared = comparePlans(previousPlan, newPlan, lang);
  const whatHappened = zh
    ? '出现了和你同店同取餐时段匹配的伙伴，我重新帮你算了一遍。'
    : 'A partner appeared who matches your store and pickup time, so I re-checked your options.';

  return {
    affected: true,
    reason: zh ? '出现了和你订单匹配的伙伴。' : 'A partner appeared who matches your order.',
    affectedRefs: [],
    invalidated: [],
    previousPlan,
    newPlan,
    options: validated.map(option => ({
      ref: option.ref,
      store: option.store,
      product: option.product,
      quantity: option.quantity,
      pickup: option.point ? `${option.time} @ ${option.point}` : option.time,
      pay: option.pay,
      soloPay: option.soloPay ?? option.pay,
      savings: option.saving ?? 0,
      matchStatus: matchStatusLabel(option, lang),
      type: option.type,
      reason: option.reason,
      option,
    })),
    whatChanged: compared.changed,
    whatStayedTheSame: compared.same,
    nextActions: [
      {
        id: 'confirm_new_plan',
        kind: 'confirm_new_plan',
        label: zh ? '加入这个拼单' : 'Join this group',
      },
    ],
    summary: {whatHappened, language: lang},
  };
}

function buildOrphanedFallbackPlan(state, account, draft, effect, lang) {
  const zh = lang === 'zh';
  const task = draft.task;
  const prefs = draft.prefs;
  const searchPrefs = {...prefs};
  delete searchPrefs.noAddons;
  if (searchPrefs.quantity == null) searchPrefs.quantity = 1;
  const raw = listOptions(state, account, searchPrefs, {joinOnly: false, limit: 16});
  const validated = [];
  for (const opt of raw) {
    if (validated.length >= 3) break;
    if (!optionSatisfiesConstraints(state, account, task, prefs, opt)) continue;
    const fresh = revalidate(state, account, opt).option ?? opt;
    validated.push(fresh);
  }
  const previousOption = (draft.pending?.ref && draft.known?.[draft.pending.ref])
    ? draft.known[draft.pending.ref]
    : null;
  const previousPlan = planShape(previousOption, lang);
  const newPlan = planShape(validated[0] ?? null, lang);
  const compared = comparePlans(previousPlan, newPlan, lang);
  const whatHappened = zh
    ? '有伙伴离开了你的拼单，我重新帮你算了一遍。'
    : 'A partner left your group, so I re-checked your options.';

  return {
    affected: true,
    reason: zh ? '你的伙伴离开了这单。' : 'Your partner left the order.',
    affectedRefs: previousOption?.ref ? [previousOption.ref] : [],
    invalidated: previousOption?.ref
      ? [{ref: previousOption.ref, reason: zh ? '你的伙伴离开了这单。' : 'Your partner left the order.'}]
      : [],
    previousPlan,
    newPlan,
    options: validated.map(option => ({
      ref: option.ref,
      store: option.store,
      product: option.product,
      quantity: option.quantity,
      pickup: option.point ? `${option.time} @ ${option.point}` : option.time,
      pay: option.pay,
      soloPay: option.soloPay ?? option.pay,
      savings: option.saving ?? 0,
      matchStatus: matchStatusLabel(option, lang),
      type: option.type,
      reason: option.reason,
      option,
    })),
    whatChanged: compared.changed,
    whatStayedTheSame: compared.same,
    nextActions: newPlan
      ? [
          {
            id: 'confirm_new_plan',
            kind: 'confirm_new_plan',
            label: newPlan.type === 'join'
              ? (zh ? '加入这个拼单' : 'Join this group')
              : (zh ? '按这个方案发起拼单' : 'Publish this new order'),
          },
          ...(newPlan.type === 'publish'
            ? [{id: 'wait', kind: 'wait', label: zh ? '等同学加入' : 'Wait for partners to join'}]
            : []),
        ]
      : [],
    summary: {whatHappened, language: lang},
  };
}

export function replanCompetitionWorkspace(state, event, {lang = 'en'} = {}) {
  if (!state || !event || !Array.isArray(state.accounts)) return [];
  const language = lang === 'zh' ? 'zh' : 'en';
  const effects = Array.isArray(event.effects) ? event.effects : [];
  const primaryEffect = effects[0] ?? null;
  const board = state.members.demo;
  const updatedAccounts = [];

  for (const account of state.accounts) {
    const session = state.sessions?.[account.id];
    if (!session || !hasActiveSession(session)) continue;

    if (!Array.isArray(session.seenEventIds)) session.seenEventIds = [];
    if (!Array.isArray(session.invalidatedQuotes)) session.invalidatedQuotes = [];
    if (!Array.isArray(session.quotes)) session.quotes = [];
    if (!Array.isArray(session.history)) session.history = [];

    if (event.id && session.seenEventIds.includes(event.id)) continue;

    const task = session.task?.version === 1 ? session.task : ensureTask(session);
    const draft = buildDraft(state, account, session, language);

    // Do not trigger new-partner replan for the partner who owns the request.
    if (event.type === 'new-partner-joins' && primaryEffect?.requestId) {
      const created = board.requests.find(r => r.id === primaryEffect.requestId);
      if (created?.owner === account.id) continue;
    }

    const impact = analyzeImpact({state, user: account, draft, effects});

    const isOrphanedApplicant = event.type === 'partner-leaves' &&
      Boolean(primaryEffect?.orphanedApplicants?.some(a => a.owner === account.id));

    let crossItemJoins = [];
    if (!impact.affected && event.type === 'new-partner-joins' && primaryEffect?.requestId) {
      if (storeMatchesMerchant(state, draft.prefs.merchant, primaryEffect.merchantId)) {
        const searchPrefs = {...draft.prefs};
        delete searchPrefs.noAddons;
        if (searchPrefs.quantity == null) searchPrefs.quantity = 1;
        const joins = listOptions(state, account, searchPrefs, {joinOnly: true, limit: 16});
        crossItemJoins = joins.filter(opt =>
          opt.target === primaryEffect.requestId &&
          optionSatisfiesConstraints(state, account, task, draft.prefs, opt));
      }
    }

    if (!impact.affected && !isOrphanedApplicant && !crossItemJoins.length) continue;

    let plan = null;
    if (impact.affected) {
      plan = planReplan({
        state,
        user: account,
        draft,
        effects,
        event,
        limits: {maxTools: 8, timeoutMs: 4000},
      });
    } else if (crossItemJoins.length) {
      plan = buildCrossItemNewPartnerPlan(state, account, draft, primaryEffect, crossItemJoins, language);
    } else if (isOrphanedApplicant) {
      plan = buildOrphanedFallbackPlan(state, account, draft, primaryEffect, language);
    }

    if (!plan) continue;

    // Strictly re-verify every returned option against real board & task constraints.
    const verifiedOptions = [];
    for (const entry of plan.options ?? []) {
      const opt = entry?.option;
      if (!opt) continue;
      if (!optionSatisfiesConstraints(state, account, task, draft.prefs, opt)) continue;
      const fresh = revalidate(state, account, opt).option ?? opt;
      if (verifiedOptions.some(existing => existing.ref === fresh.ref)) continue;
      verifiedOptions.push(fresh);
    }

    const previousPlan = plan.previousPlan ?? null;
    const newOption = verifiedOptions[0] ?? null;
    const newPlan = planShape(newOption, language);
    const compared = comparePlans(previousPlan, newPlan, language);
    const whatChanged = compared.changed;
    const whatStayedTheSame = buildWhatStayedTheSame(
      compared.same,
      whatChanged,
      task,
      draft.prefs,
      language,
    );

    const noSolutionReason = newPlan
      ? null
      : buildNoSolutionReason(state, event, task, draft.prefs, language);

    const whatHappened = newPlan
      ? (plan.summary?.whatHappened ?? describeEventFact(state, event, language))
      : noSolutionReason;

    const normalizedNextActions = buildNextActions(plan.nextActions, newPlan, noSolutionReason, language);

    const fingerprintPlan = {
      ...plan,
      newPlan,
      whatChanged,
      whatStayedTheSame,
      nextActions: normalizedNextActions,
      summary: {whatHappened, language},
    };
    const fingerprint = summaryFingerprint(fingerprintPlan);

    // Collect invalidated quote refs (never mark a still-valid new option as invalidated).
    const newValidRefs = new Set(verifiedOptions.map(opt => opt.ref));
    const invalidatedReason = plan.reason || describeEventFact(state, event, language);
    const newlyInvalidatedRefs = [];

    for (const ref of plan.affectedRefs ?? []) {
      if (ref && !newValidRefs.has(ref)) newlyInvalidatedRefs.push(ref);
    }
    for (const prior of session.quotes ?? []) {
      if (!prior?.ref || newValidRefs.has(prior.ref)) continue;
      if (!optionSatisfiesConstraints(state, account, task, draft.prefs, prior)) {
        newlyInvalidatedRefs.push(prior.ref);
      }
    }
    if (session.lastPlanOption?.ref && !newValidRefs.has(session.lastPlanOption.ref)) {
      if (isOrphanedApplicant || !optionSatisfiesConstraints(state, account, task, draft.prefs, session.lastPlanOption)) {
        newlyInvalidatedRefs.push(session.lastPlanOption.ref);
      }
    }

    const uniqueInvalidated = [...new Set(newlyInvalidatedRefs)];
    for (const ref of uniqueInvalidated) {
      if (!session.invalidatedQuotes.some(item => item.ref === ref)) {
        session.invalidatedQuotes.push({ref, reason: invalidatedReason});
      }
    }
    if (session.invalidatedQuotes.length > MAX_INVALIDATED) {
      session.invalidatedQuotes = session.invalidatedQuotes.slice(-MAX_INVALIDATED);
    }

    // If orphaned applicant's order was withdrawn, clear stale lastPlanOption so UI/replan knows it's no longer active.
    if (isOrphanedApplicant) {
      session.lastPlanOption = null;
    }

    // Update quotes with revalidated engine options (tagged for replan allowance) and clear stale preview.
    session.quotes = verifiedOptions.map(opt => ({...opt, replannedForEventId: event.id}));
    session.preview = null;

    if (event.id) {
      session.seenEventIds.push(event.id);
      if (session.seenEventIds.length > MAX_SEEN_EVENTS) {
        session.seenEventIds = session.seenEventIds.slice(-MAX_SEEN_EVENTS);
      }
    }

    const isDuplicateNotification = Boolean(
      session.lastReplanFingerprint === fingerprint &&
      session.replan?.eventType === event.type &&
      (session.replan?.newPlan?.ref ?? null) === (newPlan?.ref ?? null),
    );

    const change = {
      id: 'chg_' + event.seq + '_' + account.id,
      eventId: event.id,
      eventSeq: event.seq,
      eventType: event.type,
      language,
      whatHappened,
      previousPlan,
      newPlan,
      whatStayedTheSame,
      whatChanged,
      nextActions: normalizedNextActions,
      noSolutionReason,
      invalidatedRefs: uniqueInvalidated,
    };

    session.replan = change;
    session.lastReplanFingerprint = fingerprint;

    if (!isDuplicateNotification) {
      session.history.push({role: 'change', text: whatHappened, change});
      if (session.history.length > MAX_HISTORY) {
        session.history = session.history.slice(-MAX_HISTORY);
      }
    }

    updatedAccounts.push(account.id);
  }

  return updatedAccounts;
}
