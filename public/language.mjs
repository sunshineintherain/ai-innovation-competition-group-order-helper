const STORAGE_KEY = 'campus-group-order-language';
const DEFAULT_LANGUAGE = 'en';
const SUPPORTED_LANGUAGES = new Set(['en', 'zh']);

const messages = {
  en: {
    pageTitle: 'Campus Group Order Assistant',
    skip: 'Skip to content',
    brandLabel: 'Campus Group Order Assistant home',
    brand: 'Campus Group Order Assistant',
    board: 'Board',
    catalog: 'Merchant catalog',
    controls: 'Demo controls',
    connecting: 'Connecting',
    opening: 'Opening the board…',
    timezone: 'Malaysia time · MYT (UTC+8)',
    switchLanguage: '中文',
    switchLanguageLabel: '切换到中文',
    demoWorkspace: 'Demo workspace',
    liveWorkspace: 'Live workspace',
    demoSession: 'Demo session',
    liveSession: 'Live session',
    lunchBoardPrefix: 'The',
    lunchBoardEmphasis: 'lunch',
    lunchBoardSuffix: 'board',
    boardIntro: 'Find a shared pickup time and see what each student saves.',
    newRequest: 'New request',
    groupSavings: 'GROUP SAVINGS',
    simulatedResults: 'Simulated results',
    currentResults: 'Current results',
    matchedGroups: '{count} matched group{suffix}',
    groupMatches: 'Group matches',
    requests: 'Requests',
    waitingForMatch: 'Waiting for a match',
    waitingWithRequests: 'The assistant will check again as requests or merchant rules change. See each request for its current status.',
    waitingWithoutRequests: 'Add a lunch request to start checking pickup times and savings.',
    noRequests: 'No requests on this board yet.',
    addRequest: '+ Add a request',
    agentActivity: 'Agent activity',
    waitingForRequest: 'Waiting for a request.',
    earlierActions: 'Earlier actions ({count})',
    waiting: 'Waiting',
    inGroup: 'In a group',
    edit: 'Edit',
    editAlias: 'Edit {alias}',
    simulated: 'Simulated',
    current: 'Current',
    boardTotals: '{mode} board totals',
    confirmedSummary: 'Confirmed group summary',
    proposedGroup: 'Proposed group',
    groupRecommendation: 'Group recommendation',
    confirmed: '✓ Confirmed',
    awaitingConfirmation: 'Awaiting confirmation',
    demoMerchant: 'Demo merchant · ',
    sharedPickupWindow: 'Shared pickup window',
    confirmBy: 'Confirm by (MYT)',
    simulatedOffer: 'Simulated offer',
    appliedOffer: 'Applied offer',
    sharedOrderFees: 'Shared order fees',
    offerRule: '{discount} off when eligible items reach {threshold} · cap {cap}',
    feeWaivedRule: 'Order fee waived when eligible items reach {threshold}',
    belowMinimum: 'Below minimum',
    priceComparison: 'Price comparison in Malaysian ringgit',
    member: 'Member',
    bestSolo: 'Best solo',
    groupPay: 'Group pay',
    saved: 'Saved',
    total: 'Total',
    splitSummary: 'How the split works',
    splitExplanation: 'Each member’s solo price includes their best eligible discount and order fee. The group total is shared in proportion to item subtotals. Remaining sen go to the largest fractional shares, with request ID breaking ties.',
    pickupSummary: 'Pickup summary',
    memberConfirmations: 'Member confirmations',
    pickupAgreement: 'Meet at <b>{point}</b> at <b>{pickup} MYT</b>. Order fee <b>{fee}</b>. Group total <b>{total}</b>. This summary records the agreement only.',
    memberConfirmed: '✓ {alias} confirmed',
    confirmFor: 'Confirm for {alias}'
  },
  zh: {
    pageTitle: '校园拼单助手',
    skip: '跳到主要内容',
    brandLabel: '校园拼单助手首页',
    brand: '校园拼单助手',
    board: '拼单看板',
    catalog: '商家目录',
    controls: '演示控制',
    connecting: '正在连接',
    opening: '正在打开拼单看板…',
    timezone: '马来西亚时间 · MYT（UTC+8）',
    switchLanguage: 'English',
    switchLanguageLabel: 'Switch to English',
    demoWorkspace: '演示工作区',
    liveWorkspace: '实时工作区',
    demoSession: '演示会话',
    liveSession: '实时会话',
    lunchBoardPrefix: '',
    lunchBoardEmphasis: '午餐',
    lunchBoardSuffix: '拼单看板',
    boardIntro: '寻找共同取餐时间，并查看每位同学能节省多少。',
    newRequest: '新建需求',
    groupSavings: '拼单总节省',
    simulatedResults: '模拟结果',
    currentResults: '当前结果',
    matchedGroups: '已匹配 {count} 个拼单组',
    groupMatches: '拼单匹配',
    requests: '拼单需求',
    waitingForMatch: '正在等待匹配',
    waitingWithRequests: '需求或商家规则变化后，助手会再次检查。可在各需求中查看当前状态。',
    waitingWithoutRequests: '添加午餐需求后即可开始匹配取餐时间和优惠。',
    noRequests: '看板上还没有拼单需求。',
    addRequest: '+ 添加需求',
    agentActivity: '助手动态',
    waitingForRequest: '正在等待拼单需求。',
    earlierActions: '更早的动态（{count}）',
    waiting: '等待中',
    inGroup: '已成组',
    edit: '编辑',
    editAlias: '编辑 {alias}',
    simulated: '模拟',
    current: '当前',
    boardTotals: '{mode}看板汇总',
    confirmedSummary: '已确认拼单摘要',
    proposedGroup: '建议拼单组',
    groupRecommendation: '拼单推荐',
    confirmed: '✓ 已确认',
    awaitingConfirmation: '等待确认',
    demoMerchant: '演示商家 · ',
    sharedPickupWindow: '共同取餐时段',
    confirmBy: '确认截止时间（MYT）',
    simulatedOffer: '模拟优惠',
    appliedOffer: '已应用优惠',
    sharedOrderFees: '共同分摊订单费用',
    offerRule: '符合条件的商品满 {threshold} 减 {discount} · 上限 {cap}',
    feeWaivedRule: '符合条件的商品满 {threshold} 免订单费',
    belowMinimum: '未达到最低金额',
    priceComparison: '马来西亚令吉价格对比',
    member: '成员',
    bestSolo: '单独下单最优价',
    groupPay: '拼单支付',
    saved: '节省',
    total: '合计',
    splitSummary: '费用如何分摊',
    splitExplanation: '每位成员的单独价格包含其可用的最佳优惠和订单费。拼单总额按商品小计比例分摊；剩余仙分配给小数部分最大的成员，若相同则按需求编号排序。',
    pickupSummary: '取餐摘要',
    memberConfirmations: '成员确认',
    pickupAgreement: '请于 <b>{pickup} MYT</b> 在 <b>{point}</b> 集合。订单费 <b>{fee}</b>，拼单总额 <b>{total}</b>。本摘要仅记录成员约定。',
    memberConfirmed: '✓ {alias} 已确认',
    confirmFor: '代 {alias} 确认'
  }
};

export function normalizeLanguage(language) {
  return SUPPORTED_LANGUAGES.has(language) ? language : DEFAULT_LANGUAGE;
}

export function getLanguage(storage = globalThis.localStorage) {
  try {
    return normalizeLanguage(storage?.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

export function saveLanguage(language, storage = globalThis.localStorage) {
  const next = normalizeLanguage(language);
  try {
    storage?.setItem(STORAGE_KEY, next);
  } catch {
    // The UI still switches when storage is unavailable (for example, private mode).
  }
  return next;
}

export function translate(language, key, values = {}) {
  const dictionary = messages[normalizeLanguage(language)];
  const template = dictionary[key] ?? messages.en[key] ?? key;
  return Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), template);
}

export function translateBoardText(language, value) {
  const text = String(value ?? '');
  if (normalizeLanguage(language) !== 'zh') return text;
  const exact = new Map([
    ['Loaded two fictional lunch requests.', '已载入两条虚构午餐需求。'],
    ['Lunch demo restored.', '午餐演示已恢复。'],
    ['Your pickup windows do not overlap.', '你们的取餐时段没有重合。'],
    ['Waiting for another request at this merchant and pickup point.', '正在等待该商家和取餐点的其他需求。'],
    ['Opened the public merchant board.', '已打开公共商家看板。']
  ]);
  if (exact.has(text)) return exact.get(text);
  const patterns = [
    [/^All (\d+) can collect at ([\d:]+) and together save (RM[\d.]+) against their best solo prices\.$/, '共 $1 人可在 $2 取餐；与各自单独下单的最优价格相比，合计节省 $3。'],
    [/^Checked (\d+) pickup requests? against the catalog\.$/, '已根据商家目录检查 $1 条取餐需求。'],
    [/^Checked (\d+) candidate combinations? for a common pickup window\.$/, '已检查 $1 种组合是否有共同取餐时段。'],
    [/^Excluded (\d+) combinations? with incompatible pickup times\.$/, '已排除 $1 种取餐时间不兼容的组合。'],
    [/^Compared (\d+) shared quotes? with the best solo prices, including fees\.$/, '已将 $1 个拼单报价与包含费用的单独下单最优价比较。'],
    [/^Proposed (\d+) members at ([\d:]+) with (.+) and (RM[\d.]+) net savings\.$/, '建议 $1 位成员于 $2 取餐，使用“$3”优惠，净节省 $4。']
  ];
  for (const [pattern, replacement] of patterns) if (pattern.test(text)) return text.replace(pattern, replacement);
  return text;
}

export function applyLanguage(root, language) {
  const next = normalizeLanguage(language);
  const document = root?.nodeType === 9 ? root : root?.ownerDocument;
  if (document?.documentElement) document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en';
  if (document) document.title = translate(next, 'pageTitle');
  root?.querySelectorAll?.('[data-i18n]').forEach(node => {
    node.textContent = translate(next, node.dataset.i18n);
  });
  root?.querySelectorAll?.('[data-i18n-aria-label]').forEach(node => {
    node.setAttribute('aria-label', translate(next, node.dataset.i18nAriaLabel));
  });
  return next;
}

export { STORAGE_KEY };
