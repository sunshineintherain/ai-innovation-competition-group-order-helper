const STORAGE_KEY = 'campus-group-order-language';
const DEFAULT_LANGUAGE = 'en';
const SUPPORTED_LANGUAGES = new Set(['en', 'zh']);

const messages = {
  en: {
    deliveryClass: 'Delivery class', dormDelivery: 'Class 1 · Dorm entrance', gateDelivery: 'Class 2 · School gate only',
    pageTitle: 'Campus Group Order Assistant',
    skip: 'Skip to content',
    brandLabel: 'Campus Group Order Assistant home',
    mainNavigation: 'Main navigation',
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
    confirmFor: 'Confirm for {alias}',
    requestTitle: 'New request', editRequest: 'Edit request', activateFirst: 'Activate a merchant in the catalog before publishing a request.', openCatalog: 'Open merchant catalog', backBoard: '← Board', requestIntro: 'Choose your lunch and the time you can collect it.', lunchRequest: 'Lunch request', describeLunch: 'Describe your lunch in English', intentHint: 'Use a fictional alias and public pickup details only.', intentPlaceholder: 'I want the RM12 lunch set from Demo Café. I can pick it up between 12:20 and 12:50 today.', readRequest: 'Read my request', reviewDetails: 'Review the details', studentAlias: 'Student alias', merchant: 'Merchant', chooseMerchant: 'Choose a merchant', menuItem: 'Menu item', chooseItem: 'Choose an item', quantity: 'Quantity', minimumSaving: 'Minimum saving (RM)', pickupPoint: 'Pickup point', choosePoint: 'Choose a point', pickupDate: 'Pickup date', earliestPickup: 'Earliest pickup (MYT)', latestPickup: 'Latest pickup (MYT)', saveChanges: 'Save changes', publishRequest: 'Publish request', withdrawRequest: 'Withdraw request', cancel: 'Cancel', merchantTimings: 'Merchant timings', openingHours: 'Opening hours', orderCutoff: 'Order cutoff', preparationTime: 'Preparation time', minutes: 'min', feePerOrder: 'Fee per order', pickupWindowHelp: 'Pickup windows describe when students can arrive. The assistant checks whether the merchant can prepare the order in time.', selectMerchantHelp: 'Select a merchant to see opening hours, the order cutoff and preparation time.',
    controlsIntro: 'Replay the lunch scenario or change the time used to check offers and deadlines.', lunchScenario: 'Lunch scenario', scenarioHelp: 'Reset the simulated board to 1 December 2026 at 12:10 MYT. Aster and Birch have overlapping pickup windows at Demo Café.', resetDemo: 'Reset demo', presentationSlides: 'Presentation slides', boardClock: 'Board clock', modeLabel: '{mode} mode', demoMode: 'demo', liveMode: 'live', simulatedMalaysiaTime: 'Simulated Malaysia time', updateTime: 'Update time', publicBoard: 'Public merchant board', publicBoardHelp: 'Open the separate board for approved public merchants. It uses the current Malaysia time and restores its own requests.', openPublicBoard: 'Open public board', catalogIntro: 'Review the menu, fees and offer terms used to calculate a match.',
    importLabel: 'Catalog review', importMerchant: 'Import a merchant', importHelp: 'Upload one public or fictional merchant as JSON. Prices and fees use integer sen. Times use Malaysia local time.', merchantFile: 'Merchant JSON file', loadReviewExample: 'Load review example', downloadValid: 'Download valid sample', downloadReview: 'Download review sample', editableJson: 'Editable source JSON', jsonPlaceholder: 'Paste or upload merchant JSON', checkTerms: 'Check terms', importPreview: 'Import preview', publicApproval: 'I have verified these are approved public merchant terms.', confirmActivate: 'Confirm and activate', checkSource: 'Check the source to preview each term and its location.', readyConfirmation: 'Ready for confirmation', publicMerchant: 'Public merchant', counterPickup: 'Counter pickup at {point}', merchantHours: 'Open {open}–{close} · order by {cutoff} · preparation {prep} min', simulatedOfferPrefix: 'Simulated offer · ', offerPrefix: 'Offer · ', orderScope: '{scope} orders', spendOffer: 'Spend {threshold} in eligible items for {discount} off, capped at {cap}.', eligibleItems: 'Eligible items: {items}', offerValidity: '{start} to {end} MYT · {stack}', stackable: 'Stackable with compatible offers', exclusive: 'Exclusive offer', noOffers: 'No offers', needsReview: 'Needs review', correctTerms: 'Correct these terms in the source, then check again.', verifiedBasis: 'Verified threshold basis', verifiedValidity: 'Verified validity {field} (MYT)', chooseBasis: 'Choose the verified basis', eligibleSubtotal: 'Eligible item subtotal before fees', applyCorrections: 'Apply corrections and recheck', inspectTerms: 'Inspect supplied terms', demoDirectory: 'Demo directory', publicDirectory: 'Public directory', noDemoMerchants: 'No demo merchants.', noPublicMerchants: 'No public merchants have been activated.', reviewTerms: 'Review terms', reviewTermsFor: 'Review terms for {name}', catalogActivated: 'Catalog activated. Matching has been recalculated.',
    minimumSubtotal: 'Minimum merchandise subtotal {amount}', pickupTimes: 'Pickup times {times}', serviceStock: 'Service-day stock {count}', itemCategory: 'Category {category}', excludedMinimum: 'Excluded from the minimum subtotal', spendFeeWaiver: 'Spend {threshold} in eligible items to waive the order fee.', generateMerchant: 'Generate a demo merchant', generateHelp: 'Draft a fictional menu with the current cloud model, then review it before activation.', menuTheme: 'Menu theme', menuThemePlaceholder: 'Example: Malay rice bowls with a group discount', generateDraft: 'Generate draft', viewPrompt: 'View generation prompt', generationPrompt: 'Generation prompt', selectCloudModel: 'Select a cloud model in the admin panel before generating.', promptLoadFailed: 'The generation prompt could not be loaded. Open it again to retry.', generatingDraft: 'Generating a draft…', generationFailed: 'Generation failed. Please retry.', sourceChanged: 'The source was edited while the model was responding. Generate again to keep working.', draftReady: 'Draft ready. Review the preview and select Confirm and activate to publish.',
    requestFailed: 'The request could not be completed.', describeFirst: 'Describe your lunch first, or fill in the details below.', reviewMissing: 'Review the missing details.', requestUnderstood: 'Request understood. Review the details before publishing.', confirmationRecorded: 'Member confirmation recorded.', requestWithdrawn: 'Request withdrawn. The board has been checked again.', demoRestored: 'Lunch demo restored.', invalidPickupOrder: 'Latest pickup must be at or after earliest pickup.', requestSaved: 'Request saved. Matches are up to date.', boardOpenFailed: 'The board could not open', checkServer: 'Check the local server and reload this page.',
    scopeSolo: 'solo', scopeGroup: 'group', scopeAny: 'any', validityStart: 'start', validityEnd: 'end', jsonNeedsReview: 'Needs review. Correct the JSON syntax and check the terms again.', previewFailed: 'The preview service could not check the file. Please retry.', exampleFailed: 'The example could not be loaded. Retry or upload a JSON file.', fileTooLarge: 'Select a JSON file of 128 KB or less.', fileReadFailed: 'The file could not be read.', activationFailed: 'Activation failed. Check the terms and retry.'
  },
  zh: {
    deliveryClass: '配送分类', dormDelivery: '一类 · 直送宿舍楼下', gateDelivery: '二类 · 仅送学校门口',
    pageTitle: '校园拼单助手',
    skip: '跳到主要内容',
    brandLabel: '校园拼单助手首页',
    mainNavigation: '主导航',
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
    confirmFor: '代 {alias} 确认',
    requestTitle: '新建需求', editRequest: '编辑需求', activateFirst: '发布需求前，请先在商家目录中启用一个商家。', openCatalog: '打开商家目录', backBoard: '← 拼单看板', requestIntro: '选择午餐以及可以取餐的时间。', lunchRequest: '午餐需求', describeLunch: '描述你的午餐需求', intentHint: '请仅使用虚构昵称和公开取餐信息；自动识别目前支持英文。', intentPlaceholder: '请描述想要的商品和可取餐时间。', readRequest: '识别我的需求', reviewDetails: '核对详情', studentAlias: '学生昵称', merchant: '商家', chooseMerchant: '选择商家', menuItem: '菜单商品', chooseItem: '选择商品', quantity: '数量', minimumSaving: '最低节省金额（RM）', pickupPoint: '取餐点', choosePoint: '选择取餐点', pickupDate: '取餐日期', earliestPickup: '最早取餐时间（MYT）', latestPickup: '最晚取餐时间（MYT）', saveChanges: '保存修改', publishRequest: '发布需求', withdrawRequest: '撤回需求', cancel: '取消', merchantTimings: '商家时间', openingHours: '营业时间', orderCutoff: '下单截止时间', preparationTime: '备餐时间', minutes: '分钟', feePerOrder: '每单费用', pickupWindowHelp: '取餐时段表示学生可以到达的时间。助手会检查商家能否及时完成备餐。', selectMerchantHelp: '选择商家后可查看营业时间、下单截止时间和备餐时间。',
    controlsIntro: '重新播放午餐场景，或修改用于检查优惠和截止时间的时间。', lunchScenario: '午餐场景', scenarioHelp: '将模拟看板重置到 2026 年 12 月 1 日 12:10 MYT。Aster 和 Birch 在 Demo Café 的取餐时段有重合。', resetDemo: '重置演示', presentationSlides: '演示幻灯片', boardClock: '看板时钟', modeLabel: '{mode}模式', demoMode: '演示', liveMode: '实时', simulatedMalaysiaTime: '模拟马来西亚时间', updateTime: '更新时间', publicBoard: '公共商家看板', publicBoardHelp: '打开已获批准的公共商家独立看板。该看板使用当前马来西亚时间，并恢复自己的需求。', openPublicBoard: '打开公共看板', catalogIntro: '查看用于计算匹配的菜单、费用和优惠条款。',
    importLabel: '商家目录审核', importMerchant: '导入商家', importHelp: '以 JSON 上传一个公共或虚构商家。价格和费用使用整数仙，时间使用马来西亚当地时间。', merchantFile: '商家 JSON 文件', loadReviewExample: '载入审核示例', downloadValid: '下载有效示例', downloadReview: '下载审核示例', editableJson: '可编辑的源 JSON', jsonPlaceholder: '粘贴或上传商家 JSON', checkTerms: '检查条款', importPreview: '导入预览', publicApproval: '我已确认这些是获准公开使用的商家条款。', confirmActivate: '确认并启用', checkSource: '检查源文件，以预览每项条款及其位置。', readyConfirmation: '可以确认', publicMerchant: '公共商家', counterPickup: '柜台取餐点：{point}', merchantHours: '营业 {open}–{close} · {cutoff} 前下单 · 备餐 {prep} 分钟', simulatedOfferPrefix: '模拟优惠 · ', offerPrefix: '优惠 · ', orderScope: '{scope}订单', spendOffer: '符合条件的商品满 {threshold} 减 {discount}，上限 {cap}。', eligibleItems: '适用商品：{items}', offerValidity: '{start} 至 {end} MYT · {stack}', stackable: '可与兼容优惠叠加', exclusive: '不可叠加优惠', noOffers: '无优惠', needsReview: '需要审核', correctTerms: '请在源文件中修正这些条款，然后重新检查。', verifiedBasis: '已核实的门槛计算依据', verifiedValidity: '已核实的有效期 {field}（MYT）', chooseBasis: '选择已核实的计算依据', eligibleSubtotal: '费用前的适用商品小计', applyCorrections: '应用修正并重新检查', inspectTerms: '检查已提供的条款', demoDirectory: '演示商家目录', publicDirectory: '公共商家目录', noDemoMerchants: '暂无演示商家。', noPublicMerchants: '尚未启用公共商家。', reviewTerms: '审核条款', reviewTermsFor: '审核 {name} 的条款', catalogActivated: '商家目录已启用，匹配结果已重新计算。',
    minimumSubtotal: '最低商品小计 {amount}', pickupTimes: '取餐时间 {times}', serviceStock: '当日库存 {count}', itemCategory: '分类 {category}', excludedMinimum: '不计入最低商品小计', spendFeeWaiver: '符合条件的商品满 {threshold} 免订单费。', generateMerchant: '生成演示商家', generateHelp: '使用当前云端模型生成虚构菜单草稿，审核后再启用。', menuTheme: '菜单主题', menuThemePlaceholder: '例如：带拼单优惠的马来西亚盖饭', generateDraft: '生成草稿', viewPrompt: '查看生成提示词', generationPrompt: '生成提示词', selectCloudModel: '生成前请在管理后台选择云端模型。', promptLoadFailed: '无法载入生成提示词，请重新打开后重试。', generatingDraft: '正在生成草稿…', generationFailed: '生成失败，请重试。', sourceChanged: '模型响应期间源文件已被编辑，请重新生成后继续。', draftReady: '草稿已就绪，请审核预览并选择“确认并启用”以发布。',
    requestFailed: '请求未能完成。', describeFirst: '请先描述午餐需求，或填写下方详情。', reviewMissing: '请检查缺少的详情。', requestUnderstood: '已识别需求，请在发布前核对详情。', confirmationRecorded: '已记录成员确认。', requestWithdrawn: '需求已撤回，看板已重新检查。', demoRestored: '午餐演示已恢复。', invalidPickupOrder: '最晚取餐时间必须不早于最早取餐时间。', requestSaved: '需求已保存，匹配结果已更新。', boardOpenFailed: '无法打开看板', checkServer: '请检查本地服务器并重新加载此页面。',
    scopeSolo: '单人', scopeGroup: '拼单', scopeAny: '任意', validityStart: '开始时间', validityEnd: '结束时间', jsonNeedsReview: '需要审核。请修正 JSON 语法后重新检查条款。', previewFailed: '预览服务无法检查该文件，请重试。', exampleFailed: '无法载入示例，请重试或上传 JSON 文件。', fileTooLarge: '请选择不超过 128 KB 的 JSON 文件。', fileReadFailed: '无法读取该文件。', activationFailed: '启用失败，请检查条款后重试。'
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
    ['Opened the public merchant board.', '已打开公共商家看板。'],
    ['Which merchant?', '选择哪家商家？'], ['Which menu item?', '选择哪个菜单商品？'], ['Which pickup date?', '哪一天取餐？'], ['When can you first collect?', '最早什么时候可以取餐？'], ['When must you leave?', '最晚什么时候必须离开？'], ['Which listed public pickup point works for you?', '哪个已列出的公共取餐点适合你？'],
    ['Local English parser', '本地英文解析器'], ['Local model configured', '已配置本地模型'], ['Model unavailable · local English parser', '模型不可用 · 使用本地英文解析器'],
    ['Provide a JSON object.', '请提供 JSON 对象。'], ['Unrecognized field. Resolve this term before activation.', '字段无法识别，请在启用前解决该条款。'], ['Enter a public English label of 1–100 characters without surrounding spaces.', '请输入 1–100 个字符且首尾无空格的公开英文标签。'], ['Use 1–40 lowercase letters, digits or hyphens, starting with a letter.', '请使用 1–40 个小写字母、数字或连字符，并以字母开头。'], ['Use a unique identifier in this list.', '请在此列表中使用唯一标识符。'], ['Set true for a demo merchant or false for an approved public merchant.', '演示商家请设为 true，获准的公共商家请设为 false。'], ['Enter a Malaysia local time in HH:mm format.', '请以 HH:mm 格式输入马来西亚当地时间。'], ['Closing time must follow opening time on the same day.', '同一天的结束营业时间必须晚于开始营业时间。'], ['Place the order cutoff within opening hours.', '下单截止时间必须在营业时间内。'], ['Enter preparation time in whole minutes from 0 to 1439.', '请输入 0–1439 的整数分钟备餐时间。'], ['Specify solo, group or any.', '请指定 solo、group 或 any。'], ['Confirm the minimum spend counts eligible items before fees. Enter eligible-subtotal only if verified.', '请确认最低消费按费用前的适用商品计算；仅在核实后填写 eligible-subtotal。'], ['Set true if this rule may combine with other stackable rules, or false if exclusive.', '可与其他可叠加规则组合时设为 true；独享优惠则设为 false。'], ['Reference an existing item ID once.', '请仅引用一次已有商品 ID。'], ['Validity must end after the start time.', '有效期结束时间必须晚于开始时间。'], ['Confirm the validity start in Malaysia time (YYYY-MM-DDTHH:mm).', '请以马来西亚时间（YYYY-MM-DDTHH:mm）确认有效期开始时间。'], ['Confirm the validity end in Malaysia time (YYYY-MM-DDTHH:mm).', '请以马来西亚时间（YYYY-MM-DDTHH:mm）确认有效期结束时间。'],
    ['This merchant is unavailable.', '该商家不可用。'], ['This item is unavailable.', '该商品不可用。'], ['This pickup point is incompatible with the merchant.', '该取餐点与商家不兼容。'], ['Your pickup window has expired.', '你的取餐时段已过期。'], ['Waiting for the merchant to accept orders on your pickup date.', '正在等待商家接受该取餐日期的订单。'], ['Waiting for the merchant to open.', '正在等待商家营业。'], ['The order cutoff has passed.', '已超过下单截止时间。'], ['The pickup window ends before it starts.', '取餐结束时间早于开始时间。'], ['Merchant preparation or closing time falls outside your pickup window.', '商家备餐或结束营业时间不在你的取餐时段内。'], ['Another feasible group was selected for the board’s best total saving and pickup time.', '看板已选择另一个总节省金额和取餐时间更优的可行拼单组。'], ['The offer has expired. This group would have no net saving.', '优惠已过期，该拼单组不会产生净节省。'], ['This group would have no net saving over the best solo prices.', '与单独下单最优价相比，该拼单组不会产生净节省。'],
    ['Enter 1 for dorm delivery or 2 for school gate delivery.', '填写 1（直送宿舍楼下）或 2（仅送学校门口）。'], ['Enter a lunch request.', '请输入午餐需求。'], ['Invalid request identifier.', '需求标识符无效。'], ['Choose a fictional alias from the list.', '请从列表中选择虚构昵称。'], ['This alias already has a request. Edit that request or choose another alias.', '该昵称已有需求，请编辑现有需求或选择其他昵称。'], ['Select a listed merchant and item.', '请选择已列出的商家和商品。'], ['Select the listed public pickup point.', '请选择已列出的公共取餐点。'], ['Quantity must be between 1 and 20.', '数量必须在 1 到 20 之间。'], ['Enter a non-negative minimum saving up to RM10,000.', '请输入不超过 RM10,000 的非负最低节省金额。'], ['Choose today or a future pickup date.', '请选择今天或未来的取餐日期。'], ['Enter a valid pickup window in time order.', '请按时间顺序输入有效取餐时段。'], ['The live board uses the current Malaysian time.', '实时看板使用当前马来西亚时间。'], ['Enter a valid simulation date and time.', '请输入有效的模拟日期和时间。'], ['Use a distinct ID for each directory.', '请为每个目录使用不同的 ID。'], ['The board supports 12 active requests.', '看板最多支持 12 条有效需求。'], ['This proposal has changed. Review the current match before confirming.', '该拼单建议已变化，请在确认前检查当前匹配。'], ['Unknown board action.', '未知的看板操作。'], ['All members confirmed. Created one group summary.', '所有成员均已确认，已生成拼单摘要。'], ['Withdrew one request and checked the remaining requests.', '已撤回一条需求并检查其余需求。'], ['Page not found.', '找不到页面。'], ['Use the local board to change a request.', '请使用本地看板修改需求。'], ['Use a JSON file smaller than 128 KB.', '请使用小于 128 KB 的 JSON 文件。'], ['Enter valid JSON.', '请输入有效的 JSON。'], ['The local board could not complete this operation.', '本地看板无法完成此操作。']
  ]);
  if (exact.has(text)) return exact.get(text);
  const patterns = [
    [/^All (\d+) can collect at ([\d:]+) and together save (RM[\d.]+) against their best solo prices\.$/, '共 $1 人可在 $2 取餐；与各自单独下单的最优价格相比，合计节省 $3。'],
    [/^Checked (\d+) pickup requests? against the catalog\.$/, '已根据商家目录检查 $1 条取餐需求。'],
    [/^Checked (\d+) candidate combinations? for a common pickup window\.$/, '已检查 $1 种组合是否有共同取餐时段。'],
    [/^Excluded (\d+) combinations? with incompatible pickup times\.$/, '已排除 $1 种取餐时间不兼容的组合。'],
    [/^Compared (\d+) shared quotes? with the best solo prices, including fees\.$/, '已将 $1 个拼单报价与包含费用的单独下单最优价比较。'],
    [/^Proposed (\d+) members at ([\d:]+) with (.+) and (RM[\d.]+) net savings\.$/, '建议 $1 位成员于 $2 取餐，使用“$3”优惠，净节省 $4。'],
    [/^Local model · (.+)$/, '本地模型 · $1'],
    [/^Enter an integer between (\d+) and (\d+)\. Money uses sen \(100 sen = RM1\)\.$/, '请输入 $1 到 $2 之间的整数。金额使用仙（100 仙 = RM1）。'],
    [/^Provide a list with (\d+)–(\d+) entries\.$/, '请提供包含 $1–$2 项的列表。'],
    [/^Confirm the validity (start|end) in Malaysia time \(YYYY-MM-DDTHH:mm\)\.$/, '请以马来西亚时间（YYYY-MM-DDTHH:mm）确认有效期的$1时间。'],
    [/^(RM[\d.]+) more in eligible items would unlock an offer\.$/, '再增加 $1 的适用商品即可获得优惠。'],
    [/^(.+) would pay (RM[\d.]+) more than ordering alone\.$/, '$1 将比单独下单多支付 $2。'],
    [/^The split falls below (.+)'s minimum saving\.$/, '分摊结果低于 $1 的最低节省要求。'],
    [/^Released (\d+) previous group proposals?\.$/, '已释放 $1 个之前的拼单建议。'], [/^Rechecked the board at ([\d:]+) MYT\.$/, '已于 $1 MYT 重新检查看板。'], [/^Moved the simulation clock to (.+)\.$/, '已将模拟时钟调整到 $1。'], [/^Verified existing terms for (.+)\.$/, '已核实 $1 的现有条款。'], [/^Activated reviewed catalog for (.+)\.$/, '已启用 $1 的已审核商家目录。'], [/^Checked (.+)’s (new|updated) request\.$/, '已检查 $1 的需求。'], [/^(.+) confirmed the displayed price and pickup time\.$/, '$1 已确认显示的价格和取餐时间。'], [/^Needs review\. (.+)$/, '需要审核：$1']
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
