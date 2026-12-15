import {randomUUID} from 'node:crypto';
import {seedDemo} from './competition-data.mjs';
import {availableMerchants} from './board.mjs';
import {memberAction} from './member-board.mjs';
import {requestGoods} from './engine.mjs';
import {availableSlots, findAddonOptimizations, findCrossStoreOptions, listOptions, readableAddons, revalidate} from './optimizer.mjs';
import {assessOption, editTask, ensureTask, normalizePickupClocks, pickupDelay, planningVersion, refusalPolicy, taskPrefs, taskUndoView, updateTask} from './task-planner.mjs';
import {compareOptions, decisionFacts, shortlistOptions} from './decision-comparison.mjs';
import {normalizeProgressSnapshot} from './decision-progress.mjs';
import {parseWhatIf, runWhatIf} from './what-if.mjs';
import {applyVisitorScenarioEvent, listScenarioControlsState} from './competition-space.mjs';
import {replanCompetitionWorkspace} from './competition-replan.mjs';

const money = value => 'RM' + (value / 100).toFixed(2);
const fail = (message, status = 400) => { throw Object.assign(Error(message), {status}); };
const groupFor = (board, id) => board.groups.find(g => g.ids.includes(id));
const current = state => state.accounts.find(a => a.id === state.student);

function freshSession() {
  return {
    history: [],
    quotes: [],
    prefs: {},
    task: ensureTask({prefs: {}}),
    preview: null,
    replan: null,
    comparison: null,
    execution: null,
    invalidatedQuotes: [],
    seenEventIds: [],
    lastReplanFingerprint: null,
    lastPlanOption: null,
  };
}

function sessionTask(session) {
  if (!session.prefs || typeof session.prefs !== 'object') session.prefs = {};
  if (!('preview' in session)) session.preview = null;
  if (!('replan' in session)) session.replan = null;
  if (!('comparison' in session)) session.comparison = null;
  if (!('execution' in session)) session.execution = null;
  if (!Array.isArray(session.invalidatedQuotes)) session.invalidatedQuotes = [];
  if (!Array.isArray(session.seenEventIds)) session.seenEventIds = [];
  if (!('lastReplanFingerprint' in session)) session.lastReplanFingerprint = null;
  if (!('lastPlanOption' in session)) session.lastPlanOption = null;
  const task = ensureTask(session);
  for (const r of task.rejections ?? []) delete r.reason;
  return task;
}

export function createDemo(scenario = 0) {
  if (![0,1,2].includes(scenario)) fail('Unknown scenario.');
  const seed = seedDemo(scenario);
  const sessions = Object.fromEntries(seed.accounts.map(a => [a.id, freshSession()]));
  return {...seed, scenario, student: 'alex', sessions};
}

function prefsFromTask(task) {
  const c = task.constraints ?? {};
  const prefs = {};
  if (c.merchant?.value != null) prefs.merchant = c.merchant.value;
  if (c.product?.value != null) prefs.product = c.product.value;
  if (c.sugar?.value != null) prefs.sugar = c.sugar.value;
  if (c.quantity?.value != null) prefs.quantity = c.quantity.value;
  if (c.time?.value != null) prefs.time = c.time.value;
  else if (c.deadline?.value != null) prefs.time = c.deadline.value;
  else if (c.earliest?.value != null) prefs.time = c.earliest.value;
  if (c.budget?.value != null) prefs.budget = c.budget.value;
  if (c.earliest?.value != null) {
    prefs.earliest = c.earliest.value;
    if (c.earliest.exclusive) prefs.exclusiveEarliest = true;
  }
  if (c.deadline?.value != null) {
    prefs.deadline = c.deadline.value;
    if (c.deadline.exclusive) prefs.exclusiveDeadline = true;
  }
  if (c.acceptAddons?.value != null) prefs.acceptAddons = c.acceptAddons.value;
  if (task.rejections?.some(r => r.strategy === 'cross_store')) prefs.noStoreChanges = true;
  return prefs;
}

function sanitizeRejections(rejections) {
  return (rejections ?? []).map(({id, strategy, item}) => ({
    id,
    strategy,
    ...(item != null ? {item} : {}),
  }));
}

function summarizeRequirements(task) {
  const c = task.constraints ?? {};
  const levels = {};
  for (const [key, entry] of Object.entries(c)) levels[key] = entry.level;
  const rejections = sanitizeRejections(task.rejections);
  const undo = taskUndoView(task);
  const noStoreChanges = rejections.some(r => r.strategy === 'cross_store');
  const summary = {};
  if (c.product?.value != null) summary.product = c.product.value;
  if (c.sugar?.value != null) summary.sugar = c.sugar.value;
  if (c.quantity?.value != null) summary.quantity = c.quantity.value;
  if (c.merchant?.value != null) summary.merchant = c.merchant.value;
  if (c.budget?.value != null) summary.budget = c.budget.value;
  if (c.time?.value != null) summary.time = c.time.value;
  if (c.earliest?.value != null) {
    summary.earliest = c.earliest.value;
    if (c.earliest.exclusive) summary.exclusiveEarliest = true;
  }
  if (c.deadline?.value != null) {
    summary.deadline = c.deadline.value;
    if (c.deadline.exclusive) summary.exclusiveDeadline = true;
  }
  if (c.acceptAddons?.value != null) summary.acceptAddons = c.acceptAddons.value;
  if (noStoreChanges) summary.noStoreChanges = true;
  const hasUndo = undo.undoable.length > 0 || undo.redoable.length > 0;
  if (!Object.keys(c).length && !rejections.length && !hasUndo) return null;
  summary.levels = levels;
  summary.ranking = task.ranking || 'preserve';
  summary.revision = task.revision ?? 0;
  summary.constraints = structuredClone(c);
  summary.rejections = rejections;
  summary.undo = undo;
  return summary;
}

function planSummary(decision) {
  if (!decision) return null;
  const type = decision.matchingStatus === 'joinable' ? 'join' : 'publish';
  const pay = type === 'join' ? decision.groupPrice : decision.soloPrice;
  return {
    ...decision,
    type,
    pay,
    ...(decision.savings != null ? {saving: decision.savings} : {}),
  };
}

function isFreshPreview(state, task, preview) {
  return Boolean(preview) &&
    preview.baseRevision === task.revision &&
    preview.version === planningVersion(state, task);
}

function publicPreview(preview) {
  if (!preview) return null;
  const {
    id, scenario, proposedChanges, originalPrefs, prefs,
    originalRequirements, requirements, before, after, conflicts, requiresApproval,
  } = preview;
  return {
    id, scenario, proposedChanges, originalPrefs, prefs,
    originalRequirements, requirements, before, after, conflicts, requiresApproval,
  };
}

function createProgressRecorder() {
  const events = [];
  return {
    record(stage, status, facts) {
      events.push({stage, status, ...(facts ? {facts} : {})});
    },
    snapshot() {
      const normalized = normalizeProgressSnapshot({active: false, events});
      return {...normalized, mode: 'rule_based'};
    },
  };
}

function assessDemoOption(task, option, state) {
  const verdict = assessOption(task, option, state);
  const t = task.constraints?.time;
  if (t && t.level === 'soft' && !t.earliest && !t.latest) {
    const changes = verdict.changes.map(ch => ch.field === 'time' ? {...ch, allowed: true} : ch);
    const conflicts = verdict.conflicts.filter(cf => cf.field !== 'time');
    return {
      allowed: conflicts.length === 0,
      changes,
      retained: verdict.retained,
      conflicts,
    };
  }
  return verdict;
}

function optionAllowed(task, option, state) {
  return assessDemoOption(task, option, state).allowed;
}

function quoteAllowedForSession(state, session, task, option) {
  if (!option) return false;
  if (session.invalidatedQuotes?.some(entry => entry.ref === option.ref)) return false;
  if (option.overBudget) return false;
  if (option.replannedForEventId && session.replan?.eventId === option.replannedForEventId) {
    const verdict = assessOption(task, option, state);
    if (verdict.conflicts.some(c => c.code === 'rejected' || c.code === 'permission')) return false;
    const breaksHard = verdict.changes.some(c => !c.allowed && task.constraints?.[c.field]?.level === 'hard');
    const outsideWindow = verdict.changes.some(c => c.field === 'time' && !c.allowed &&
      (task.constraints.time?.earliest || task.constraints.time?.latest));
    return !breaksHard && !outsideWindow;
  }
  return optionAllowed(task, option, state);
}

function sanitizeProposal(opt) {
  if (!opt) return null;
  return {
    type: opt.type,
    store: opt.store,
    product: opt.product,
    quantity: opt.quantity,
    time: opt.time,
    point: opt.point,
    pay: opt.pay,
    soloPay: opt.soloPay,
    saving: opt.saving,
    partner: opt.partner,
    underMinimum: opt.underMinimum,
    minimum: opt.minimum,
    appliedOffer: opt.appliedOffer,
    addons: opt.addons ?? [],
    requiresApproval: true,
    matchStatus: 'approval_required',
    retained: [...(opt.retained ?? [])],
    changes: (opt.changes ?? []).map(ch => ({...ch})),
    decision: opt.decision ? {...opt.decision, requiresApproval: true} : null,
  };
}

function computePlan(state, task, {record = () => {}} = {}) {
  const c = task.constraints ?? {};
  const ranking = task.ranking || 'preserve';
  if (!c.product && !c.merchant) {
    return {
      selected: [],
      comparison: {ranking, totalCandidates: 0, shortlistedCount: 0, conflicts: [], proposal: null},
    };
  }
  const board = state.members.demo;
  const user = current(state);
  const basePrefs = taskPrefs(task);
  const noCrossStore = Boolean(task.rejections?.some(r => r.strategy === 'cross_store'));
  const noAddons = c.acceptAddons?.value === false || Boolean(task.rejections?.some(r => r.strategy === 'addon'));
  const allowAnyStore = c.merchant?.level === 'soft' && c.merchant?.allowAny === true && !noCrossStore;

  record('checking_stores', 'started');
  const shops = availableMerchants(board);
  record('checking_stores', 'done', {checkedStores: shops.length});

  const shop = !allowAnyStore && basePrefs.merchant
    ? shops.find(s => s.name === basePrefs.merchant || s.id === basePrefs.merchant)
    : null;
  const peer = board.requests.find(r => r.owner !== state.student && !groupFor(board, r.id) &&
    !r.targetPeer && (!shop || r.merchant === shop.id));
  const queryTime = basePrefs.time ?? peer?.earliest ?? (shop && availableSlots(shop, board.now)[0]);
  const query = {
    ...basePrefs,
    ...(allowAnyStore ? {merchant: undefined} : {}),
    ...(queryTime ? {time: queryTime} : {}),
    dorm: 'LY1',
    budget: undefined,
  };

  record('finding_partners', 'started');
  record('calculating_prices', 'started');
  const base = listOptions(state, user, query, {limit: 24});
  const raw = [...base];
  const pushUnique = opt => {
    if (opt && !raw.some(existing => existing.ref === opt.ref)) raw.push(opt);
  };

  if (!noCrossStore && (allowAnyStore || c.merchant?.level !== 'hard')) {
    const crossKnown = {};
    findCrossStoreOptions(
      state,
      user,
      {...basePrefs, ...(queryTime ? {time: queryTime} : {}), dorm: 'LY1', budget: undefined},
      {known: crossKnown, primaryOptions: base, limit: 3},
    );
    for (const opt of Object.values(crossKnown)) pushUnique(opt);
  }

  if (!noAddons && queryTime) {
    const addonKnown = {};
    findAddonOptimizations(
      state,
      user,
      {...query, time: queryTime},
      {known: addonKnown, primaryOptions: base, limit: 3},
    );
    for (const opt of Object.values(addonKnown)) pushUnique(opt);
  }

  record('finding_partners', 'done');
  record('calculating_prices', 'done');

  record('comparing_alternatives', 'started');
  const preferredTime = c.time?.value ?? null;
  const candidates = [];
  const proposals = [];
  const conflicts = [];

  for (const o of raw) {
    const v = assessDemoOption(task, o, state);
    const optShop = state.members[o.mode]?.directories[o.mode]?.find(s => s.id === o.merchant) ??
      shops.find(s => s.id === o.merchant);
    const addons = readableAddons(optShop, o.order?.addons ?? o.addons);
    const allowed = v.allowed && !o.overBudget;
    const option = {
      ...o,
      addons,
      taskRevision: task.revision,
      retained: v.retained,
      changes: v.changes,
      matchStatus: allowed ? (o.type === 'join' ? 'joinable' : 'waiting') : 'approval_required',
    };
    option.decision = decisionFacts(option, preferredTime);
    if (allowed) candidates.push(option);
    else if (!v.conflicts.some(cf => cf.code === 'rejected')) proposals.push(option);
    conflicts.push(...v.conflicts);
  }

  const ranked = compareOptions(candidates, ranking);
  const shortlisted = shortlistOptions(ranked, 3);
  const selected = shortlisted.map((opt, idx) => ({
    ...opt,
    role: idx === 0 ? 'recommended' : 'alternative',
    rankIndex: idx,
  }));

  let proposal = null;
  if (selected.length === 0 && proposals.length > 0) {
    const rankedProposals = compareOptions(proposals, ranking);
    const budgetOnly = proposals.filter(o => !o.underMinimum && o.pay > c.budget?.value &&
      o.changes.every(change => change.allowed || change.field === 'budget')).sort((a,b) => a.pay - b.pay);
    proposal = sanitizeProposal(budgetOnly[0] ?? rankedProposals[0]);
  }

  const uniqueConflicts = [
    ...new Map(conflicts.map(cf => [cf.code + ':' + (cf.field ?? '') + ':' + (cf.rejection ?? ''), cf])).values(),
  ];

  record('comparing_alternatives', 'done', {comparedOptions: ranked.length});
  if (proposal) record('waiting_for_approval', 'waiting');

  return {
    selected,
    comparison: {
      ranking,
      totalCandidates: ranked.length,
      shortlistedCount: selected.length,
      conflicts: uniqueConflicts,
      proposal,
    },
  };
}

function describe(board, request) {
  const shop = board.directories.demo.find(m => m.id === request.merchant);
  const item = shop.items.find(i => i.id === request.item);
  const group = groupFor(board, request.id);
  const partner = board.requests.find(r => r.id !== request.id && group?.ids.includes(r.id));
  const row = group?.rows.find(r => r.id === request.id);
  const impact = group?.status === 'complete' && group.receipt ? {
    ...group.receipt, participants:group.rows.length, groupPay:group.total, groupSavings:group.saving,
    pay:row.pay, soloPay:row.solo, saving:row.saving,
    savingsPercent:row.solo > 0 ? Math.round(row.saving * 10000 / row.solo) / 100 : null,
  } : null;
  return {
    ...(impact ? {impact} : {}),
    student: request.alias, store: shop.name, product: item.name, quantity: request.qty,
    time: request.earliest, point: shop.point, partner: partner?.alias,
    pay: group?.rows.find(row => row.id === request.id)?.pay ?? null,
    status: !group ? 'waiting' : group.status === 'complete' ? 'complete' :
      group.confirmed.includes(request.id) ? 'pending' : 'confirm',
  };
}

export function viewDemo(state) {
  const {student, scenario, members: {demo: board}} = state;
  const session = state.sessions[student];
  const task = sessionTask(session);
  const {history, quotes} = session;
  const user = current(state);
  const orders = board.requests.filter(r => r.owner === student).map(r => describe(board, r)).reverse();
  const waiting = board.requests.filter(r => !r.targetPeer && !groupFor(board, r.id) && r.owner !== student)
    .map(r => describe(board, r));
  const shops = availableMerchants(board).map(shop => ({...shop, pickupSlots: availableSlots(shop, board.now)}));
  const preview = isFreshPreview(state, task, session.preview) ? publicPreview(session.preview) : null;
  const preferredTime = task.constraints?.time?.value ?? null;
  const visibleQuotes = quotes
    .filter(q => revalidate(state, user, q).status === 'available' && quoteAllowedForSession(state, session, task, q))
    .map((q, idx) => {
      const shop = board.directories.demo.find(s => s.id === q.merchant);
      const addons = q.addons?.length ? q.addons : readableAddons(shop, q.order?.addons);
      const decision = q.decision
        ? {...q.decision}
        : decisionFacts({...q, addons}, preferredTime);
      const {ref,type,store,product,quantity,time,point,pay,partner,saving,soloPay,underMinimum,minimum,appliedOffer} = q;
      return {
        ref,type,store,product,quantity,time,point,pay,partner,saving,soloPay,underMinimum,minimum,appliedOffer,
        addons: addons ?? [],
        role: idx === 0 ? 'recommended' : 'alternative',
        rankIndex: idx,
        decision,
      };
    });
  const comparison = {
    ranking: task.ranking || 'preserve',
    totalCandidates: session.comparison?.totalCandidates ?? visibleQuotes.length,
    shortlistedCount: visibleQuotes.length,
    conflicts: session.comparison?.conflicts ?? [],
    proposal: session.comparison?.proposal ?? null,
  };
  const execution = session.execution
    ? {...normalizeProgressSnapshot(session.execution), mode: 'rule_based'}
    : null;
  return structuredClone({
    student, scenario, history, orders, waiting, shops,
    students: state.accounts.map(({id,name}) => ({id,name})),
    prefs: session.prefs ?? {},
    requirements: summarizeRequirements(task),
    preview,
    replan: session.replan ?? null,
    comparison,
    execution,
    invalidatedQuotes: (session.invalidatedQuotes ?? []).slice(-10),
    scenarioControls: listScenarioControlsState(state),
    eventNotice: state.lastEventNotice ?? null,
    quotes: visibleQuotes,
  });
}

const aliases = {
  豆腐饭: 'Tofu Bowl', 豆腐碗: 'Tofu Bowl', 玉米杯: 'Corn Cup',
  柠檬茶: 'Lemon Tea', 冰可可: 'Iced Cocoa',
  奶茶: 'Milk Tea', 鸡饭: 'Chicken Rice', 豆腐: 'Tofu Bowl',
  鸡蛋: 'Egg', 薯条: 'Fries', 鸡块: 'Nuggets', 玉米: 'Corn Cup',
};
const aliasEntries = Object.entries(aliases).sort((a, b) => b[0].length - a[0].length);
const wordNumbers = {
  one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10,
  eleven:11, twelve:12, thirteen:13, fourteen:14, fifteen:15, sixteen:16,
  seventeen:17, eighteen:18, nineteen:19, twenty:20,
};
const cnDigits = '零一二三四五六七八九';

function parseNum(value) {
  const s = String(value ?? '').trim().toLowerCase();
  if (/^\d+(?:\.\d{1,2})?$/.test(s)) return Number(s);
  if (Object.hasOwn(wordNumbers, s)) return wordNumbers[s];
  const chars = s.replaceAll('两', '二');
  if (chars === '十') return 10;
  if (chars.length === 1) {
    const d = cnDigits.indexOf(chars);
    return d >= 0 ? d : NaN;
  }
  const m = chars.match(/^([一二三四五六七八九])?十([一二三四五六七八九])?$/);
  return m ? (m[1] ? cnDigits.indexOf(m[1]) : 1) * 10 + (m[2] ? cnDigits.indexOf(m[2]) : 0) : NaN;
}

function parseTimeClauses(text) {
  const clockRx = /(\d{1,2}):(\d\d)\s*(a\.?m\.?|p\.?m\.?)?/gi;
  const matchedClockStrings = [];
  for (const m of text.matchAll(clockRx)) {
    const hh = Number(m[1]), mm = Number(m[2]), ampm = m[3]?.[0]?.toLowerCase();
    if (mm > 59 || (ampm ? hh > 12 || hh === 0 : hh > 23)) fail('Invalid time.');
    matchedClockStrings.push(m[0]);
  }
  const result = {ideal: null, deadline: null, earliest: null, window: null, matchedClockStrings};
  const clauses = text.split(/[，,。;；]|\bbut\b|但是|不过/i);
  for (const clause of clauses) {
    const tokens = [];
    for (const m of clause.matchAll(clockRx)) {
      const hh = Number(m[1]), mm = Number(m[2]), ampm = m[3]?.[0]?.toLowerCase();
      const hour = ampm ? (hh % 12) + (ampm === 'p' ? 12 : 0) : hh;
      const value = String(hour).padStart(2, '0') + ':' + m[2];
      tokens.push({index: m.index, end: m.index + m[0].length, raw: m[0], value});
    }
    if (!tokens.length) continue;
    if (tokens.length === 2) {
      const between = clause.slice(tokens[0].end, tokens[1].index);
      if (/^\s*(?:to|and|-|–|—|到|至)\s*$/i.test(between)) {
        result.earliest = {value: tokens[0].value, exclusive: false};
        result.deadline = {value: tokens[1].value, exclusive: false};
        if (tokens[0].value <= tokens[1].value) {
          result.window = {earliest: tokens[0].value, latest: tokens[1].value};
        }
        continue;
      }
    }
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      const prevEnd = i > 0 ? tokens[i - 1].end : 0;
      const nextStart = i + 1 < tokens.length ? tokens[i + 1].index : clause.length;
      const prefix = clause.slice(prevEnd, tok.index);
      const suffix = clause.slice(tok.end, nextStart);
      const deadlinePrefix = /(?:最晚|截止|不(?:能|接受)?晚于|不迟于|不能等到|不能超过|no\s+later\s+than|deadline|\bby|not\s+after|\bbefore|(?:cannot|can['’]?t) wait (?:beyond|past))\s*$/i.test(prefix) && !/\bnot\s+before\s*$/i.test(prefix);
      const deadlineSuffix = /^\s*(?:以前|之前|前)/.test(suffix);
      const earliestPrefix = /(?:最早|不(?:能|接受)?早于|no\s+earlier\s+than|earliest|not\s+before|\bafter|\bfrom)\s*$/i.test(prefix);
      const earliestSuffix = /^\s*(?:以后|之后|后)/.test(suffix);
      if (deadlinePrefix || deadlineSuffix) {
        const exclusive = deadlineSuffix
          ? !/不晚于|不迟于|最晚/.test(prefix)
          : /\bbefore\s*$/i.test(prefix) && !/\bnot\s+before\s*$/i.test(prefix);
        result.deadline = {value: tok.value, exclusive};
      } else if (earliestPrefix || earliestSuffix) {
        const exclusive = earliestSuffix
          ? !/不早于|最早/.test(prefix)
          : /\bafter\s*$/i.test(prefix) && !/\bnot\s+after\s*$/i.test(prefix);
        result.earliest = {value: tok.value, exclusive};
      } else {
        const isHard = /(?:必须|一定|只能|固定|\bmust(?:\s+be)?\b|\bexact(?:ly)?\b|\bonly\b)/i.test(prefix) ||
          /^\s*(?:only|exact(?:ly)?|必须|只能)\b/i.test(suffix);
        result.ideal = {value: tok.value, level: isHard ? 'hard' : 'soft'};
      }
    }
  }
  return result;
}

function parseBudget(text) {
  // Strip duration quantities so "up to 30 minutes" cannot change a spending cap.
  text = text.replace(/\d+(?:\.\d+)?\s*(?:minutes?\b|mins?\b|hours?\b|分钟|小时)/gi,' ');
  const patterns = [
    /(?:(?:change|set|lower|raise|increase|update)\s+(?:my\s+|the\s+)?budget\s+to|budget(?:\s*(?:is|of|up\s+to|at\s+most|to|<=|≤))?|under|within|at\s+most|maximum|max|up\s+to)\s*[:：]?\s*(?:rm\s*)?(\d+(?:\.\d{1,2})?)(?:\s*(?:rm|ringgit))?(?![\d:])/i,
    /(?:预算(?:上限)?(?:\s*(?:改成|改为|改到|调到|调为|设为|定为|是|为|不超过|最多|<=|≤))?|不超过|最多)\s*[:：]?\s*(?:rm\s*)?(\d+(?:\.\d{1,2})?|[零一二两三四五六七八九十]{1,3})\s*(?:马币|令吉|块|元)?(?![\d:])/i,
    /\brm\s*(\d+(?:\.\d{1,2})?)(?![\d:])/i,
  ];
  for (const rx of patterns) {
    const match = text.match(rx);
    if (!match) continue;
    const num = parseNum(match[1]);
    const sen = Math.round(num * 100);
    if (!Number.isInteger(sen) || sen <= 0 || sen > 1000000) fail('Invalid budget.');
    return {value: sen, matched: match[0]};
  }
  return null;
}

function parseQuantity(text, itemName) {
  const cnMatch = text.match(/(?:(?<![a-z0-9_-])(\d{1,3})|([一二两三四五六七八九十]{1,3}))\s*[杯份碗个]/i);
  if (cnMatch) {
    const qty = parseNum(cnMatch[1] ?? cnMatch[2]);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) fail('Choose 1–20 items.');
    return qty;
  }
  const unitMatch = text.match(/(?<![a-z0-9_-])(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|\d{1,3})\s*(?:cups?|portions?|items?|bowls?|orders?|sets?)\b/i);
  if (unitMatch) {
    const qty = parseNum(unitMatch[1]);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) fail('Choose 1–20 items.');
    return qty;
  }
  const qtyLabel = text.match(/(?:quantity|qty|数量)\s*(?:to|is|:|：|=|改为|改成)?\s*(\d{1,3}|[一二两三四五六七八九十]{1,3})(?![a-z0-9_-])/i);
  if (qtyLabel) {
    const qty = parseNum(qtyLabel[1]);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) fail('Choose 1–20 items.');
    return qty;
  }
  if (itemName) {
    const escaped = itemName.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const beforeItem = text.match(new RegExp('(?<![a-z0-9_-])(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|\\d{1,3})\\s*(?:×|x\\s*)?' + escaped, 'i'));
    if (beforeItem) {
      const qty = parseNum(beforeItem[1]);
      if (!Number.isInteger(qty) || qty < 1 || qty > 20) fail('Choose 1–20 items.');
      return qty;
    }
    const afterItem = text.match(new RegExp(escaped + '\\s*(?:×|x)\\s*(\\d{1,3})(?![a-z0-9_-])', 'i'));
    if (afterItem) {
      const qty = parseNum(afterItem[1]);
      if (!Number.isInteger(qty) || qty < 1 || qty > 20) fail('Choose 1–20 items.');
      return qty;
    }
  }
  const standalone = text.trim().match(/^(?:(?:change\s+(?:it\s+)?to|改为|改成)\s*)?(one|two|three|four|five|six|seven|eight|nine|ten|\d{1,3})$/i);
  if (standalone) {
    const qty = parseNum(standalone[1]);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) fail('Choose 1–20 items.');
    return qty;
  }
  return null;
}

function userSummary(task, zh) {
  const c = task.constraints ?? {};
  const parts = [];
  if (c.product) parts.push((c.quantity?.value ?? 1) + ' × ' + c.product.value);
  else if (c.quantity) parts.push((zh ? '数量 ' : 'Qty ') + c.quantity.value);
  else parts.push(zh ? '查找拼单' : 'Find a group');
  if (c.merchant) parts.push(c.merchant.value);
  if (c.sugar?.value === 'none') parts.push(zh ? '无糖' : 'Sugar-free');
  if (c.time) parts.push(c.time.value);
  if (c.earliest) parts.push((c.earliest.exclusive ? (zh ? '晚于 ' : 'After ') : (zh ? '最早 ' : 'From ')) + c.earliest.value);
  if (c.deadline) parts.push((c.deadline.exclusive ? (zh ? '早于 ' : 'Before ') : (zh ? '最晚 ' : 'By ')) + c.deadline.value);
  if (c.budget) parts.push('≤ ' + money(c.budget.value));
  if (c.acceptAddons?.value === false) parts.push(zh ? '不加购' : 'No add-ons');
  if (task.rejections?.some(r => r.strategy === 'cross_store')) parts.push(zh ? '不换店' : 'No store changes');
  return parts.join(' · ');
}

function whatIfUserSummary(scenario, zh) {
  if (!scenario) return zh ? '假设试算 · 暂不支持' : 'What if · Unsupported';
  switch (scenario.kind) {
    case 'no_addons':
      return zh ? '假设试算 · 不加购' : 'What if · No add-ons';
    case 'partner_leaves':
      return zh ? '假设试算 · 伙伴退出' : 'What if · Partner leaves';
    case 'earlier_pickup':
      return zh ? '假设试算 · 提前取餐' : 'What if · Earlier pickup';
    case 'set_budget':
      return (zh ? '假设试算 · 预算 ≤ ' : 'What if · Budget ≤ ') + money(scenario.value);
    case 'raise_budget':
      return (zh ? '假设试算 · 预算 +' : 'What if · Budget +') + money(scenario.value);
    case 'wait_longer':
      return zh ? `假设试算 · 再等 ${scenario.value} 分钟` : `What if · Wait +${scenario.value} min`;
    case 'allow_store':
      return zh ? '假设试算 · 尝试其他店铺' : 'What if · Try another store';
    case 'allow_snack':
      return zh ? '假设试算 · 尝试加购小食' : 'What if · Try adding a snack';
    default:
      return zh ? '假设试算' : 'What if';
  }
}

function formatPlanBrief(plan, zh) {
  if (!plan) return zh ? '无匹配方案' : 'No match';
  const kind = plan.type === 'join' ? (zh ? '拼单' : 'Join') : (zh ? '发起' : 'Start');
  const price = plan.pay != null ? money(plan.pay) : (zh ? '未达起送' : 'under minimum');
  return [kind, plan.store, plan.time, price].filter(Boolean).join(' · ');
}

function formatBestQuote(best, zh) {
  const reason = best.partner ? (zh ? '与 ' + best.partner + ' 拼单' : 'Join ' + best.partner) :
    (zh ? '发起拼单' : 'Start a group');
  return [reason, best.quantity + ' × ' + best.product, best.store, best.time, best.point, money(best.pay),
    best.saving ? (zh ? '节省 ' : 'save ') + money(best.saving) : null, best.appliedOffer,
    best.underMinimum ? (zh ? '起送金额 ' : 'minimum subtotal ') + money(best.minimum) : null].filter(Boolean).join(' · ');
}

function diagnoseNoQuotes(state, task, zh) {
  const c = task.constraints ?? {};
  if (!c.product && !c.merchant) {
    const budgetNote = c.budget ? (zh ? `（已记住预算上限 ${money(c.budget.value)}）` : ` (budget ${money(c.budget.value)} saved)`) : '';
    return zh
      ? `请告诉我你想点的菜单菜品或店铺${budgetNote}，例如：一杯奶茶，18:30。`
      : `Which menu item or store would you like${budgetNote}? For example: One Milk Tea at 18:30.`;
  }
  const earliest = c.earliest;
  const deadline = c.deadline;
  if (earliest && deadline && (earliest.value > deadline.value ||
      (earliest.value === deadline.value && (earliest.exclusive || deadline.exclusive)))) {
    return zh
      ? `取餐时间窗口冲突：最早时间 ${earliest.value} 与最晚截止 ${deadline.value} 无法同时满足，请调整时间。`
      : `Conflicting pickup time window: earliest ${earliest.value} conflicts with cutoff ${deadline.value}. Please adjust your pickup time.`;
  }
  const board = state.members.demo;
  const shops = availableMerchants(board);
  const targetShops = c.merchant && !(c.merchant.level === 'soft' && c.merchant.allowAny)
    ? shops.filter(s => s.name === c.merchant.value || s.id === c.merchant.value)
    : shops;
  const qty = c.quantity?.value ?? 1;
  if (c.product) {
    const matchingItems = targetShops.flatMap(s => s.items).filter(i => i.name.toLowerCase() === c.product.value.toLowerCase());
    if (matchingItems.length && matchingItems.every(i => (i.stock ?? Infinity) < qty)) {
      const maxStock = Math.max(...matchingItems.map(i => i.stock ?? 0));
      return zh
        ? `${c.product.value} 当前库存仅剩 ${maxStock} 份，不足请求的 ${qty} 份，请减少数量。`
        : `Insufficient stock for ${c.product.value}: requested quantity ${qty} exceeds available stock (${maxStock}).`;
    }
  }
  const allSlots = targetShops.flatMap(s => availableSlots(s, board.now)).sort();
  const validSlots = allSlots.filter(slot => {
    if (c.time?.level === 'hard' && slot !== c.time.value) return false;
    if (c.time?.level === 'soft' && (c.time.earliest || c.time.latest)) {
      if (slot < (c.time.earliest ?? c.time.value) || slot > (c.time.latest ?? c.time.value)) return false;
    }
    if (earliest && (earliest.exclusive ? slot <= earliest.value : slot < earliest.value)) return false;
    if (deadline && (deadline.exclusive ? slot >= deadline.value : slot > deadline.value)) return false;
    return true;
  });
  if (!validSlots.length) {
    const firstSlot = allSlots[0];
    if (deadline) {
      return zh
        ? `在截止时间 ${deadline.value} 内没有可用取餐时段${firstSlot ? `（最早时段 ${firstSlot}）` : ''}，请尝试放宽取餐时间。`
        : `No pickup slot fits your ${deadline.value} cutoff${firstSlot ? ` (earliest available slot is ${firstSlot})` : ''}. Try a later pickup time.`;
    }
    if (earliest) {
      return zh
        ? `在最早取餐时间 ${earliest.value} 之后没有可用时段，请尝试调整取餐时间。`
        : `No pickup slot fits after ${earliest.value}. Try an earlier pickup time.`;
    }
    return zh
      ? '当前所选取餐时段暂无可用报价，请尝试其他时间。'
      : 'No pickup slot matches that exact time. Try another pickup time.';
  }
  const proposal = state.sessions[state.student].comparison?.proposal;
  if (c.budget && proposal && !proposal.underMinimum && proposal.pay > c.budget.value &&
      proposal.changes.every(change => change.allowed || change.field === 'budget')) {
    const gap = money(proposal.pay - c.budget.value);
    const meets = proposal.retained.includes('deadline');
    return zh
      ? '没有符合预算 ' + money(c.budget.value) + ' 的方案。' + proposal.time + ' 的报价 ' + money(proposal.pay) +
        (meets ? ' 符合截止时间，' : '，') + '超出预算 ' + gap + '。保留原要求，未下单。'
      : 'No match within your ' + money(c.budget.value) + ' budget. The ' + proposal.time + ' quote of ' +
        money(proposal.pay) + (meets ? ' meets your deadline but' : '') + ' exceeds your budget by ' + gap +
        '. Requirements kept. No order placed.';
  }
  if (c.budget) {
    return zh
      ? '当前条件下未找到预算 ' + money(c.budget.value) + ' 内的方案。已保留原要求。'
      : 'No matching quote within your ' + money(c.budget.value) + ' budget and other requirements. Requirements kept.';
  }
  return zh
    ? '没有符合条件的报价。试试其他菜品、预算或时间。'
    : 'No matching quote. Try another item, budget or pickup time.';
}

function runHypothetical(state, session, task, scenario, zh, progress) {
  session.history.push({role: 'user', text: whatIfUserSummary(scenario, zh)});
  if (!scenario) {
    session.preview = null;
    session.execution = progress.snapshot();
    return zh
      ? '暂不支持这类假设试算，你的正式要求和订单未被修改。支持试算：调整预算、多等几分钟、换一家店或加购小食。'
      : 'That hypothetical is not supported yet. Your formal requirements and orders are unchanged. Try asking about changing your budget, waiting longer, switching stores, or adding a snack.';
  }
  let result;
  try {
    result = runWhatIf(state, current(state), task, scenario);
  } catch (error) {
    if (error instanceof RangeError) {
      session.preview = null;
      session.execution = progress.snapshot();
      if (scenario.kind === 'partner_leaves') return zh ? '当前没有可申请加入的搭档，未修改订单。' :
        'No joinable partner to remove from this comparison. Orders unchanged.';
      return zh
        ? '请先输入菜品、取餐时间或预算，再进行假设试算。你的正式要求和订单未被修改。'
        : 'Set an item, pickup time, or budget first before running a what-if preview. Your formal requirements and orders are unchanged.';
    }
    throw error;
  }
  const revisedTask = structuredClone(task);
  for (const edit of result.proposedChanges) editTask(revisedTask, edit);
  for (const r of revisedTask.rejections ?? []) delete r.reason;
  const before = planSummary(result.before);
  const after = planSummary(result.after);
  session.preview = {
    id: randomUUID(),
    scenario: result.scenario,
    baseRevision: task.revision,
    version: planningVersion(state, task),
    proposedChanges: result.proposedChanges,
    originalPrefs: prefsFromTask(task),
    prefs: prefsFromTask(revisedTask),
    originalRequirements: summarizeRequirements(task),
    requirements: summarizeRequirements(revisedTask),
    before,
    after,
    conflicts: result.conflicts,
    requiresApproval: true,
  };
  progress.record('waiting_for_approval', 'waiting');
  session.execution = progress.snapshot();
  if (scenario.kind === 'partner_leaves') return (zh ? '仅试算，订单未变。' : 'Simulation only. Orders unchanged. ') +
    formatPlanBrief(before,zh) + ' → ' + formatPlanBrief(after,zh);
  return zh
    ? `假设试算（未修改正式要求与订单）：原方案 ${formatPlanBrief(before, true)} → 试算方案 ${formatPlanBrief(after, true)}。可点击「应用调整」或「保留原方案」。`
    : `Preview only (requirements and orders unchanged): Original ${formatPlanBrief(before, false)} → Preview ${formatPlanBrief(after, false)}. Choose Apply Changes or Keep Original.`;
}

function search(state, session, raw, zh) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 240) fail('Enter a short menu request.');
  const normalizedRaw = raw.normalize('NFKC').trim();
  const lowerRaw = normalizedRaw.toLowerCase();
  if (/@|https?:|www\.|whats\s*app|phone|e-?mail|address|passport|student\s*id|my name|电话|微信|邮箱|地址|学号|我叫|(?:\d[\s.()+-]*){7}/iu.test(lowerRaw))
    fail(zh ? '请只输入菜品、数量、时间和预算。' : 'Use only menu items, quantity, time and budget. No personal details.');

  const progress = createProgressRecorder();
  progress.record('understanding', 'started');

  let task = sessionTask(session);
  const scenario = parseWhatIf(normalizedRaw, {allowTargetBudget: true});
  const isHypothetical = Boolean(scenario) ||
    /^(?:what\s+(?:would\s+happen\s+)?if\b|would\b|could\b|suppose\b|假如|假设|如果|要是)/i.test(normalizedRaw) ||
    /(?:会不会更便宜|会更便宜吗|能省钱吗)/.test(normalizedRaw);
  if (isHypothetical) {
    progress.record('understanding', 'done');
    return runHypothetical(state, session, task, scenario, zh, progress);
  }

  session.preview = null;
  session.replan = null;
  let workText = normalizedRaw;
  const pendingHost = state.members.demo.requests.find(req => req.owner === state.student &&
    describe(state.members.demo,req).status === 'confirm');
  if (pendingHost && /\b(?:approve|approval|confirm|confirmation)\b|同意|批准|确认/i.test(workText)) {
    const order = describe(state.members.demo,pendingHost);
    progress.record('understanding','done');
    progress.record('waiting_for_approval','waiting');
    session.execution = progress.snapshot();
    session.history.push({role:'user',text:zh?'核对加入申请':'Review join request'});
    return [order.partner,order.store,order.product,order.time,order.point,money(order.pay),
      zh?'等待你点击确认。':'Waiting for your confirmation. Review the request and select Confirm.'].join(' · ');
  }
  const newTaskRx = /^(?:(?:new\s+task|start\s+over)\b|新任务|重新开始)[\s,，。:：;；\-–—]*/i;
  if (newTaskRx.test(workText)) {
    session.task = ensureTask({prefs: {}});
    session.prefs = {};
    session.quotes = [];
    session.preview = null;
    session.replan = null;
    session.comparison = null;
    session.execution = null;
    session.invalidatedQuotes = [];
    session.lastReplanFingerprint = null;
    session.lastPlanOption = null;
    task = session.task;
    workText = workText.replace(newTaskRx, '').trim();
    if (!workText) {
      progress.record('understanding', 'done');
      session.execution = progress.snapshot();
      session.history.push({role: 'user', text: zh ? '新任务' : 'New task'});
      return zh
        ? '已开始新任务并清空之前的条件。请告诉我你想点的菜品、时间和预算。'
        : 'Started a new task and cleared previous constraints. Tell me the item, pickup time, or budget.';
    }
  }

  let catalogText = workText.toLowerCase();
  for (const [alias, name] of aliasEntries) {
    catalogText = catalogText.replaceAll(alias, ' ' + name.toLowerCase() + ' ');
  }

  const board = state.members.demo;
  const shops = availableMerchants(board);
  const explicitShop = shops.find(s => catalogText.includes(s.name.toLowerCase()));
  const matchedProducts = [];
  for (const s of shops) {
    for (const item of s.items) {
      if (catalogText.includes(item.name.toLowerCase())) {
        matchedProducts.push({shop: s, item});
      }
    }
  }
  const distinctProductStores = [...new Set(matchedProducts.map(m => m.shop.id))];
  const existingMerchantMatch = !explicitShop && task.constraints.merchant?.value
    ? matchedProducts.find(m => m.shop.name === task.constraints.merchant.value)
    : null;
  const ambiguousStores = !explicitShop && !existingMerchantMatch && distinctProductStores.length > 1
    ? distinctProductStores.map(id => shops.find(s => s.id === id).name)
    : null;
  const chosenProduct = ambiguousStores
    ? null
    : (matchedProducts.find(m => !explicitShop || m.shop.id === explicitShop.id) ?? existingMerchantMatch ?? matchedProducts[0] ?? null);

  const times = parseTimeClauses(normalizePickupClocks(workText,session.prefs.time));
  let stripped = catalogText;
  for (const clk of times.matchedClockStrings) stripped = stripped.replace(clk.toLowerCase(), ' ');
  const budget = parseBudget(stripped);
  if (budget) stripped = stripped.replace(budget.matched.toLowerCase(), ' ');
  const quantity = parseQuantity(stripped, chosenProduct?.item?.name ?? null);

  const rejectAddons = /不(?:要|接受|允许|想要)?加购|这次不加购|no\s+add.?ons?\b|without\s+add.?ons?\b|(?:don['’]t|do\s+not)\s+want\s+(?:any\s+)?add.?ons?\b/i.test(workText);
  const allowAddons = !rejectAddons && /(?:可以|允许|接受)加购|allow\s+add.?ons?\b|add.?ons?\s+(?:are\s+)?(?:ok|fine)\b/i.test(workText);
  const rejectStore = /不换店铺?|不要换店|不接受换店|不换其他店|不换别家|same\s+store\s+only|keep\s+(?:the\s+)?same\s+store|(?:don['’]?t|do\s+not)\s+(?:change|switch)\s+stores?|no\s+(?:other\s+stores?|store\s+(?:switch|changes?))/i.test(workText);
  const allowStore = !rejectStore && /(?:可以|允许)换店|allow\s+other\s+stores?\b|other\s+stores?\s+(?:are\s+)?(?:ok|fine)\b|\bcan\s+(?:switch|change)\s+stores?\b/i.test(workText);
  const rejectSnacks = !rejectAddons && /不加小食|不要(?:任何)?(?:零食|小食)|no\s+(?:any\s+)?snacks?\b|without\s+(?:any\s+)?snacks?\b/i.test(workText);

  if (chosenProduct) {
    editTask(task, {field: 'product', value: chosenProduct.item.name, level: 'unconfirmed'});
    const targetShop = explicitShop ?? chosenProduct.shop;
    const sameShop = task.constraints.merchant?.value === targetShop.name;
    const prevLevel = sameShop ? task.constraints.merchant.level : 'unconfirmed';
    const prevAllowAny = sameShop && task.constraints.merchant.allowAny === true;
    editTask(task, {
      field: 'merchant',
      value: targetShop.name,
      level: prevLevel,
      ...(prevLevel === 'soft' && prevAllowAny ? {allowAny: true} : {}),
    });
    if (quantity == null && !task.constraints.quantity) {
      editTask(task, {field: 'quantity', value: 1, level: 'hard'});
    }
  } else if (explicitShop) {
    const prevProduct = task.constraints.product?.value;
    if (prevProduct && !explicitShop.items.some(i => i.name.toLowerCase() === prevProduct.toLowerCase())) {
      editTask(task, {field: 'product', remove: true});
    }
    editTask(task, {field: 'merchant', value: explicitShop.name, level: 'unconfirmed'});
  }

  if (/sugar[- ]?free|no sugar|无糖|零糖/i.test(workText)) editTask(task,{field:'sugar',value:'none'});
  if (quantity != null) editTask(task, {field: 'quantity', value: quantity, level: 'hard'});
  const policy = refusalPolicy(workText);
  const previousBudget = task.constraints.budget;
  if (budget && (!previousBudget || policy.explicitCap===budget.value || policy.replaceBudget || (!previousBudget.locked && !policy.lockBudget))) {
    editTask(task, {field:'budget',value:budget.value,level:'hard',locked:policy.lockBudget});
  } else if (previousBudget && policy.lockBudget) {
    editTask(task, {field:'budget',value:previousBudget.value,level:'hard',locked:true});
  }

  if (times.earliest) {
    const prevEarliest = task.constraints.earliest;
    const prevExcl = Boolean(prevEarliest?.exclusive);
    editTask(task, {
      field: 'earliest',
      value: times.earliest.value,
      level: 'hard',
      ...(times.earliest.exclusive ? {exclusive: true} : {}),
    });
    if (times.earliest.exclusive) {
      task.constraints.earliest.exclusive = true;
      if (prevEarliest?.value === times.earliest.value && !prevExcl) task.revision++;
    } else if (prevEarliest?.value === times.earliest.value && prevExcl) {
      delete task.constraints.earliest.exclusive;
      task.revision++;
    }
  }
  if (times.deadline) {
    editTask(task, {
      field: 'deadline',
      value: times.deadline.value,
      level: 'hard',
      ...(times.deadline.exclusive ? {exclusive: true} : {}),
    });
  }
  if (times.window) {
    editTask(task, {
      field: 'time',
      value: times.window.earliest,
      level: 'soft',
      earliest: times.window.earliest,
      latest: times.window.latest,
    });
  } else if (times.ideal) {
    editTask(task, {field: 'time', value: times.ideal.value, level: times.ideal.level});
  }

  // Apply structured refusals & permissions via canonical keywords only (never pass raw text!).
  const delay = pickupDelay(workText);
  if (delay) updateTask(task, 'I can wait another ' + delay + ' minutes.', {}, state);
  const policyTokens = [];
  if (rejectAddons) policyTokens.push('no add-ons');
  else if (allowAddons) policyTokens.push('allow add-ons');
  if (policy.noDelay) policyTokens.push('no later pickup');
  if (rejectStore || policy.sameStore) policyTokens.push('no store switch');
  else if (allowStore) policyTokens.push('allow other stores');
  if (rejectSnacks) policyTokens.push('no snacks');
  if (policyTokens.length) {
    updateTask(task, policyTokens.join(', '), {}, state);
    for (const r of task.rejections ?? []) delete r.reason;
  }

  if (/最早取餐|earliest pickup/i.test(workText)) editTask(task, {ranking:'earliest'});
  else if (/尽快成团|fastest|join quickly/i.test(workText)) editTask(task, {ranking: 'fast'});
  else if (/优先低价|cheapest|lowest price/i.test(workText)) editTask(task, {ranking: 'price'});
  else if (/尽量不改|preserve|fewest changes/i.test(workText)) editTask(task, {ranking: 'preserve'});

  session.prefs = prefsFromTask(task);
  // Keep only catalog-derived terms and bounded numbers, never the submitted text.
  session.history.push({role: 'user', text: userSummary(task, zh)});
  progress.record('understanding', 'done');
  if (ambiguousStores) {
    session.quotes = [];
    session.comparison = null;
    session.execution = progress.snapshot();
    const list = ambiguousStores.join(zh ? '、' : ' or ');
    return zh
      ? `有多家店都有这款商品，你想选哪家店：${list}？`
      : `Multiple stores carry that item. Which store would you like: ${list}?`;
  }
  const plan = computePlan(state, task, {record: progress.record});
  session.quotes = plan.selected;
  session.comparison = plan.comparison;
  session.execution = progress.snapshot();

  const action = /\b(?:start|create|host) (?:a |this |the )?group\b|发起拼单/i.test(workText) ? 'publish'
    : /\bjoin\b|申请加入/i.test(workText) ? 'join' : null;
  const best = session.quotes.find(q => q.type === action) ?? session.quotes[0];
  if (!best) return diagnoseNoQuotes(state, task, zh);
  const join = session.quotes.find(q => q.type === 'join');
  const comparison = join && join !== best && join.saving > 0
    ? (zh ? ' 可申请加入 ' + join.time + ' 的拼单，节省 ' :
      ' Request to join at ' + join.time + ' to save ') + money(join.saving) + '.'
    : '';
  const approval = join ? (zh ? ' 需要发起人批准后才能确认。' : ' Host approval is required before confirmation.') : '';
  const pause = /do not place|don['’]?t place|let me ask|not yet|先不下单|再想想/i.test(workText);
  const note = pause ? (zh?' 未下单。':' No order placed.') :
    action === 'publish' && best.type === 'publish'
      ? (zh?' 独买报价，等待搭档后重新核价。':' Solo quote. Review and select Start to wait for a partner.') : '';
  return formatBestQuote(best, zh) + comparison + approval + note;
}

function applyPreview(state, session, body, zh) {
  const task = sessionTask(session);
  const preview = session.preview;
  if (!preview) fail('No active preview to apply.', 409);
  if (preview.scenario.kind === 'partner_leaves') fail('This simulation cannot remove a partner.',409);
  if (body.id !== undefined && body.id !== preview.id) fail('Preview expired. Run what-if again.', 409);
  if (!isFreshPreview(state, task, preview)) {
    session.preview = null;
    fail('Requirements or board changed. Run what-if again.', 409);
  }
  let fresh;
  try {
    fresh = runWhatIf(state, current(state), task, preview.scenario);
  } catch {
    session.preview = null;
    fail('Preview no longer valid. Run what-if again.', 409);
  }
  const freshSig = JSON.stringify({
    proposedChanges: fresh.proposedChanges,
    before: planSummary(fresh.before),
    after: planSummary(fresh.after),
    conflicts: fresh.conflicts,
  });
  const storedSig = JSON.stringify({
    proposedChanges: preview.proposedChanges,
    before: preview.before,
    after: preview.after,
    conflicts: preview.conflicts,
  });
  if (freshSig !== storedSig) {
    session.preview = null;
    fail('Preview changed. Run what-if again.', 409);
  }
  const progress = createProgressRecorder();
  progress.record('understanding', 'started');
  for (const edit of preview.proposedChanges) editTask(task, edit);
  for (const r of task.rejections ?? []) delete r.reason;
  session.prefs = prefsFromTask(task);
  session.preview = null;
  session.replan = null;
  progress.record('understanding', 'done');
  const plan = computePlan(state, task, {record: progress.record});
  session.quotes = plan.selected;
  session.comparison = plan.comparison;
  session.execution = progress.snapshot();
  const best = session.quotes[0];
  if (!best) {
    return (zh ? '已应用试算修改（未提交订单）。' : 'Applied preview changes (no order placed). ') +
      diagnoseNoQuotes(state, task, zh);
  }
  return (zh ? '已应用试算修改（未提交订单）· ' : 'Applied preview changes (no order placed) · ') +
    formatBestQuote(best, zh);
}

function keepOriginal(session, body, zh) {
  const preview = session.preview;
  if (!preview) fail('No active preview to dismiss.', 409);
  if (body.id !== undefined && body.id !== preview.id) fail('Preview expired.', 409);
  const progress = createProgressRecorder();
  progress.record('understanding', 'started');
  session.preview = null;
  progress.record('understanding', 'done');
  session.execution = progress.snapshot();
  return zh
    ? '已保留原有要求，未修改订单。'
    : 'Kept your original requirements. No order was changed.';
}

function applyRanking(state, session, body) {
  if (!['preserve', 'price', 'fast', 'earliest'].includes(body.ranking)) {
    fail('Invalid ranking mode.', 400);
  }
  const task = sessionTask(session);
  const progress = createProgressRecorder();
  progress.record('understanding', 'started');
  try {
    editTask(task, {ranking: body.ranking});
  } catch (error) {
    fail(error?.message || 'Invalid ranking mode.', 400);
  }
  session.preview = null;
  session.replan = null;
  progress.record('understanding', 'done');
  const plan = computePlan(state, task, {record: progress.record});
  session.quotes = plan.selected;
  session.comparison = plan.comparison;
  session.execution = progress.snapshot();
}

function applySingleEdit(state, nextTask, edit, shops) {
  if (!edit || typeof edit !== 'object' || Array.isArray(edit)) {
    fail('Invalid requirement edit.', 400);
  }
  const callEditTask = payload => {
    try {
      editTask(nextTask, payload);
    } catch (error) {
      const msg = error?.message || 'Invalid requirement edit.';
      const status = /revision changed/i.test(msg) ? 409 : 400;
      fail(msg, status);
    }
  };

  if (edit.operation != null) {
    if (!['undo', 'redo'].includes(edit.operation)) fail('Invalid requirement operation.', 400);
    const payload = {operation: edit.operation};
    if (edit.field !== undefined) payload.field = edit.field;
    if (edit.rejectionId !== undefined) payload.rejectionId = edit.rejectionId;
    if (edit.expectedRevision !== undefined) payload.expectedRevision = edit.expectedRevision;
    callEditTask(payload);
    return;
  }

  if (edit.ranking !== undefined) {
    if (!['preserve', 'price', 'fast', 'earliest'].includes(edit.ranking)) fail('Invalid ranking mode.', 400);
    callEditTask({
      ranking: edit.ranking,
      ...(edit.expectedRevision !== undefined ? {expectedRevision: edit.expectedRevision} : {}),
    });
    return;
  }

  if (edit.removeRejection !== undefined) {
    if (typeof edit.removeRejection !== 'string' || !edit.removeRejection.trim()) {
      fail('Invalid rejection ID.', 400);
    }
    callEditTask({
      removeRejection: edit.removeRejection,
      ...(edit.expectedRevision !== undefined ? {expectedRevision: edit.expectedRevision} : {}),
    });
    return;
  }

  if (edit.addRejection !== undefined) {
    if (!['cross_store', 'addon'].includes(edit.addRejection)) {
      fail('Invalid rejection strategy.', 400);
    }
    if (edit.expectedRevision != null && edit.expectedRevision !== nextTask.revision) {
      fail('Requirement revision changed; reload before editing.', 409);
    }
    const token = edit.addRejection === 'cross_store' ? 'no store switch' : 'no add-ons';
    updateTask(nextTask, token, {}, state, {sanitizeReasons: true});
    for (const r of nextTask.rejections ?? []) delete r.reason;
    return;
  }

  if (typeof edit.field !== 'string') {
    fail('Invalid requirement edit.', 400);
  }
  const field = edit.field;
  const rev = edit.expectedRevision !== undefined ? {expectedRevision: edit.expectedRevision} : {};

  if (edit.remove === true) {
    callEditTask({field, remove: true, ...rev});
    return;
  }

  if (field === 'merchant') {
    if (typeof edit.value !== 'string' || !edit.value.trim()) fail('Invalid store.', 400);
    const q = edit.value.trim().toLowerCase();
    const matchedShop = shops.find(s => s.name.toLowerCase() === q || s.id.toLowerCase() === q);
    if (!matchedShop) fail('Unknown store.', 400);
    const prevProduct = nextTask.constraints.product?.value;
    callEditTask({
      field: 'merchant',
      value: matchedShop.name,
      ...(edit.level !== undefined ? {level: edit.level} : {}),
      ...(edit.allowAny === true ? {allowAny: true} : {}),
      ...rev,
    });
    if (prevProduct && !matchedShop.items.some(i => i.name.toLowerCase() === prevProduct.toLowerCase())) {
      callEditTask({field: 'product', remove: true});
    }
    return;
  }

  if (field === 'product') {
    if (typeof edit.value !== 'string' || !edit.value.trim()) fail('Invalid product.', 400);
    const q = edit.value.trim().toLowerCase();
    const matches = [];
    for (const s of shops) {
      for (const item of s.items) {
        if (item.name.toLowerCase() === q || item.id.toLowerCase() === q) {
          matches.push({shop: s, item});
        }
      }
    }
    if (!matches.length) fail('Unknown product.', 400);
    const currentMerchant = nextTask.constraints.merchant?.value;
    const sameMerchantMatch = currentMerchant
      ? matches.find(m => m.shop.name.toLowerCase() === currentMerchant.toLowerCase() || m.shop.id.toLowerCase() === currentMerchant.toLowerCase())
      : null;
    const chosen = sameMerchantMatch ?? matches[0];
    callEditTask({
      field: 'product',
      value: chosen.item.name,
      ...(edit.level !== undefined ? {level: edit.level} : {}),
      ...rev,
    });
    if (!sameMerchantMatch) {
      const prevMerchant = nextTask.constraints.merchant;
      const syncLevel = !prevMerchant || prevMerchant.level !== 'hard' ? (prevMerchant?.level ?? 'unconfirmed') : 'unconfirmed';
      callEditTask({
        field: 'merchant',
        value: chosen.shop.name,
        level: syncLevel,
      });
    }
    return;
  }

  if (field === 'acceptAddons' && edit.value === true) {
    if (edit.expectedRevision != null && edit.expectedRevision !== nextTask.revision) {
      fail('Requirement revision changed; reload before editing.', 409);
    }
    for (const r of [...(nextTask.rejections ?? [])]) {
      if (r.strategy === 'addon') callEditTask({removeRejection: r.id});
    }
    callEditTask({
      field: 'acceptAddons',
      value: true,
      ...(edit.level !== undefined ? {level: edit.level} : {}),
    });
    return;
  }

  if (field === 'earliest') {
    const prevEarliest = nextTask.constraints.earliest;
    const prevExcl = Boolean(prevEarliest?.exclusive);
    callEditTask({
      field: 'earliest',
      value: edit.value,
      ...(edit.level !== undefined ? {level: edit.level} : {}),
      ...rev,
    });
    if (edit.exclusive === true) {
      nextTask.constraints.earliest.exclusive = true;
      if (prevEarliest?.value === edit.value && !prevExcl) nextTask.revision++;
    } else if (prevEarliest?.value === edit.value && prevExcl) {
      delete nextTask.constraints.earliest.exclusive;
      nextTask.revision++;
    }
    return;
  }

  const payload = {
    field,
    value: edit.value,
    ...(edit.level !== undefined ? {level: edit.level} : {}),
    ...(edit.earliest !== undefined ? {earliest: edit.earliest} : {}),
    ...(edit.latest !== undefined ? {latest: edit.latest} : {}),
    ...(edit.exclusive === true ? {exclusive: true} : {}),
    ...(edit.allowAny === true ? {allowAny: true} : {}),
    ...rev,
  };
  callEditTask(payload);
}

function applyRequirementEdits(state, session, body) {
  const hasSingle = body.edit !== undefined;
  const hasList = body.edits !== undefined;
  if (hasSingle === hasList) fail('Provide edit or edits.', 400);
  const edits = hasList ? body.edits : [body.edit];
  if (!Array.isArray(edits) || edits.length < 1 || edits.length > 12) {
    fail('Provide between 1 and 12 requirement edits.', 400);
  }
  const task = sessionTask(session);
  if (body.expectedRevision != null && body.expectedRevision !== task.revision) {
    fail('Requirement revision changed; reload before editing.', 409);
  }
  const progress = createProgressRecorder();
  progress.record('understanding', 'started');
  const nextTask = structuredClone(task);
  const shops = availableMerchants(state.members.demo);
  for (const edit of edits) {
    applySingleEdit(state, nextTask, edit, shops);
  }
  for (const r of nextTask.rejections ?? []) delete r.reason;
  session.task = nextTask;
  session.prefs = prefsFromTask(nextTask);
  session.preview = null;
  session.replan = null;
  progress.record('understanding', 'done');
  const plan = computePlan(state, nextTask, {record: progress.record});
  session.quotes = plan.selected;
  session.comparison = plan.comparison;
  session.execution = progress.snapshot();
}

function changeOrder(state, session, body, zh) {
  const board = state.members.demo;
  const user = current(state);
  const task = sessionTask(session);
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
        inbox.lastPlanOption = null;
        inbox.history = [...inbox.history,{role:'assistant',text:zh ?
          user.name+' 已取消 '+active.earliest+' 的拼单。' :
          user.name+' cancelled the '+active.earliest+' group.'}].slice(-30);
      }
      session.lastPlanOption = null;
      return (zh?'已取消 ':'Cancelled ')+active.earliest;
    }
    if (!group || group.confirmed.includes(active.id)) fail('No pending approval.',409);
    perform({type:'confirm',id:active.id,key:group.key});
    // Freeze actual delivery and discount amounts. Future catalogue events cannot reprice a receipt.
    const settled = groupFor(board,active.id);
    if (settled?.status !== 'complete') fail('Confirmation is still pending.',409);
    const shop = board.directories.demo.find(s=>s.id===active.merchant);
    const goods = board.requests.filter(r=>settled.ids.includes(r.id)).flatMap(r=>requestGoods(r,shop));
    const subtotal = goods.reduce((sum,line)=>sum+line.amount,0);
    const waived = shop.offers?.some(offer=>offer.type==='fee-waiver' && settled.offerIds.includes(offer.id));
    settled.receipt = {fee:waived ? 0 : shop.fee, discount:subtotal + shop.fee - settled.total};
    for (const reqId of group.ids ?? []) {
      const req = board.requests.find(r => r.id === reqId);
      if (req && state.sessions[req.owner]) {
        state.sessions[req.owner].lastPlanOption = null;
        state.sessions[req.owner].execution = null;
      }
    }
    session.lastPlanOption = null;
    const info = describe(board,active);
    return [zh?'已确认':'Confirmed',info.product,info.partner,info.point,info.time,money(info.pay)].join(' · ');
  }
  if (active) fail(zh?'请先完成或取消当前请求。':'Complete or cancel your active request first.',409);
  if (board.requests.length >= 30) fail('Scenario limit reached. Reset Demo.',409);
  const joining = body.op === 'join';
  if (session.invalidatedQuotes?.some(entry => entry.ref === body.ref)) fail('Quote changed. Search again.',409);
  const snap = session.quotes.find(q => q.ref === body.ref && q.type === (joining?'join':'publish'));
  if (!snap) fail('Select a current quote.',409);
  const {option,status} = revalidate(state,user,snap);
  const candidate = option && snap.replannedForEventId
    ? {...option, replannedForEventId: snap.replannedForEventId}
    : option;
  if (status !== 'available' || !quoteAllowedForSession(state, session, task, candidate)) fail('Quote changed. Search again.',409);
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
  session.lastPlanOption = option;
  return [joining ? (zh?'等待确认':'Awaiting approval') : (zh?'等待其他同学':'Waiting for a partner'),
    option.partner,option.store,option.product,option.time,money(option.pay)].filter(Boolean).join(' · ');
}

export function actDemo(state,body) {
  if (!body || typeof body !== 'object') fail('Invalid action.');
  if (body.expectedStudent !== undefined && body.expectedStudent !== state.student) fail('Student changed. Refresh.',409);
  if (body.op === 'scenario-event') {
    const zh = body.lang === 'zh';
    const res = applyVisitorScenarioEvent(
      state,
      {
        type: body.type,
        target: body.target,
        expectedSeq: body.expectedSeq,
        eventKey: body.eventKey,
      },
      {actorId: state.student},
    );
    if (res.reset) {
      Object.assign(state, createDemo(state.scenario));
      delete state.demoSpace;
      delete state.lastEventNotice;
      return viewDemo(state);
    }
    if (res.duplicate) {
      state.lastEventNotice = {
        kind: 'duplicate',
        message: zh ? '该事件已处理，不会重复触发。' : 'This event was already applied.',
      };
      return viewDemo(state);
    }
    if (!res.ok) {
      fail(res.reason || 'Event failed.', res.error === 'stale_event' ? 409 : 400);
    }
    // The generated host also needs a local identity to approve an application.
    for (const effect of res.event.effects ?? []) {
      if (effect.kind !== 'new-partner') continue;
      const req = state.members.demo.requests.find(r=>r.id===effect.requestId);
      if (!req || !/^demo-partner-\d+$/.test(req.owner)) continue;
      const previous = state.accounts.find(a=>a.id===req.owner);
      if (previous) previous.name = req.alias;
      else state.accounts.push({id:req.owner,name:req.alias,role:'user'});
      state.sessions[req.owner] = freshSession();
    }
    replanCompetitionWorkspace(state, res.event, {lang: zh ? 'zh' : 'en'});
    state.lastEventNotice = {
      kind: 'applied',
      type: res.event.type,
      seq: res.event.seq,
      summary: res.event.summary,
    };
    return viewDemo(state);
  }
  if (body.op === 'switch') {
    if (!state.accounts.some(a=>a.id===body.student)) fail('Unknown student.');
    state.student = body.student;
  } else if (body.op === 'reset' || body.op === 'scenario') {
    Object.assign(state,createDemo(body.op === 'reset' ? state.scenario : (state.scenario+1)%3));
    delete state.demoSpace;
  } else if (body.op === 'dismiss-preview') {
    state.sessions[state.student].preview = null;
  } else if (body.op === 'rank') {
    applyRanking(state, state.sessions[state.student], body);
  } else if (body.op === 'edit_requirements') {
    applyRequirementEdits(state, state.sessions[state.student], body);
  } else {
    const session = state.sessions[state.student];
    const zh = body.lang === 'zh';
    let reply;
    if (body.op === 'chat') reply = search(state,session,body.text,zh);
    else if (body.op === 'apply_preview' || body.op === 'apply-preview') reply = applyPreview(state,session,body,zh);
    else if (body.op === 'keep_original' || body.op === 'discard-preview') reply = keepOriginal(session,body,zh);
    else if (['join','start','cancel','confirm'].includes(body.op)) {
      const next = structuredClone(state);
      reply = changeOrder(next,session,body,zh);
      state.members = next.members;
      session.execution = null;
      for (const {id} of state.accounts) {
        if (id !== state.student) state.sessions[id] = next.sessions[id];
      }
      session.quotes = [];
      session.preview = null;
      session.replan = null;
      session.comparison = null;
    } else fail('Unknown action.');
    session.history.push({role:'assistant',text:reply});
    session.history = session.history.slice(-30);
  }
  delete state.lastEventNotice;
  return viewDemo(state);
}
