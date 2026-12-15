import {catalogEnglish} from './catalog-language.mjs';
import {deliveryFields, deliveryLabel, formDelivery} from './order-checkout.mjs';

export function renderContacts(contacts, esc) {
  return `<section class="question order-contacts" aria-label="拼单成员的 WhatsApp"><h4>拼单成员的 WhatsApp</h4>
    ${contacts.map(({nickname,whatsapp})=>whatsapp ? `<p><b>${esc(nickname)}</b> · <strong>${esc(whatsapp)}</strong>
      <a class="btn small" href="https://wa.me/${encodeURIComponent(whatsapp.slice(1))}" target="_blank" rel="noopener noreferrer">在 WhatsApp 联系</a></p>` :
      `<p><b>${esc(nickname)}</b> 尚未填写 WhatsApp 号码。</p>`).join('')}
    ${!contacts.length ? '<p>该拼单没有可显示的联系方式。</p>' : ''}
    <a href="#profile">查看或补填我的 WhatsApp</a></section>`;
}

const WELCOME_TEXT = '嗨！我是你的校园拼单搭子 ✦ 不管是想喝杯奶茶回血、找人平摊配送费，还是凑满减白拿小食，直接跟我聊就行！今天想吃点或喝点什么呀？';
const WELCOME_EN = 'Hi! I can help you find a group order, split delivery fees, or make the most of a deal. What would you like to eat or drink today?';

const CHANGE_TEXT = {
  zh: {
    title: '方案有变化',
    happened: '发生了什么',
    previous: '原方案',
    next: '新方案',
    stayed: '没变的',
    changed: '变的是',
    nextActions: '接下来可以',
    fields: {
      store: '店铺', product: '商品', quantity: '数量', pickup: '取货',
      total: '合计花费', savings: '省下', matchStatus: '匹配状态',
    },
  },
  en: {
    title: 'Plan updated',
    happened: 'What happened',
    previous: 'Previous plan',
    next: 'New plan',
    stayed: 'What stayed the same',
    changed: 'What changed',
    nextActions: 'What you can do next',
    fields: {
      store: 'Store', product: 'Product', quantity: 'Quantity', pickup: 'Pickup',
      total: 'Total cost', savings: 'Savings', matchStatus: 'Match status',
    },
  },
};

const CHANGE_FIELDS = ['store', 'product', 'quantity', 'pickup', 'total', 'savings', 'matchStatus'];
const CHANGE_MONEY = new Set(['total', 'savings']);

const STARTER_PROMPTS = [
  {text: '想喝杯奶茶，帮我看看怎么拼最省钱', hint: '分步沟通口味、预算与取餐时间'},
  {text: '今晚有没有人正在等奶茶拼单？', hint: '实时寻拼与跨时段、跨店对比'},
  {text: '我想点暮色茶铺 18:00 的经典奶茶', hint: '智能比对跨时段现成单与凑单加购'},
  {text: 'Fern Table 中午点一份鸡饭怎么凑满减最划算？', hint: '满减规则试算与最优小食加购'},
];
const STARTER_PROMPTS_EN = [
  {text: 'How can I get the best price for milk tea?', hint: 'Compare flavours, budgets, and pickup times'},
  {text: 'Is anyone waiting for a milk tea group order tonight?', hint: 'Find open orders across stores and pickup times'},
  {text: 'I’d like classic milk tea at 18:00.', hint: 'Compare open orders and add-on deals'},
  {text: 'What is the best lunch deal if I order chicken rice from Fern Table?', hint: 'Check minimum spend and add-ons'},
];

const STAGES = {
  understanding: ['正在理解你的要求', 'Understanding your request'],
  checking_stores: ['正在查询可用店铺', 'Checking available stores'],
  finding_partners: ['正在查找兼容伙伴', 'Finding compatible partners'],
  calculating_prices: ['正在核算价格', 'Calculating prices'],
  comparing_alternatives: ['正在比较备选方案', 'Comparing alternatives'],
  waiting_for_approval: ['等待你的批准', 'Waiting for your approval'],
};
const COMPLETED_STAGES={
  understanding:['已处理你的要求','Request checked'],
  checking_stores:['已查询店铺','Store check completed'],
  finding_partners:['已查找兼容伙伴','Partner check completed'],
  calculating_prices:['已核算价格','Price calculations completed'],
  comparing_alternatives:['已比较备选方案','Comparison completed'],
};
export function decisionStageView(event, english) {
  const {stage, status, facts} = event ?? {};
  if (!Object.hasOwn(STAGES, stage) || !['started','done','waiting'].includes(status) ||
      (status === 'waiting') !== (stage === 'waiting_for_approval')) return null;
  const locale = Number(english);
  const count = stage === 'checking_stores' ? facts?.checkedStores :
    stage === 'comparing_alternatives' ? facts?.comparedOptions : undefined;
  const detail = status === 'done' && Number.isSafeInteger(count) && count >= 0 ?
    (stage === 'checking_stores' ? [`已检查 ${count} 家店铺`, `${count} ${count === 1 ? 'store' : 'stores'} checked`] :
      [`已比较 ${count} 个有效方案`, `${count} valid ${count === 1 ? 'option' : 'options'} compared`])[locale] : '';
  return {stage, status, label: (status==='done'?COMPLETED_STAGES[stage]:STAGES[stage])[locale], detail};
}

export function mountAssistant(main, {api, esc, rm, data, isCurrent, handoffMulti}) {
  const english = document.documentElement.lang === 'en';
  const say = (zh,en) => english ? en : zh;
  main.innerHTML = `<div class="page-head assistant-head"><h1>AI 拼单助手</h1>
    <p>${say('直接跟校园拼单搭子聊聊想吃什么、预算或取餐时间；左侧可随时翻看菜单与店铺优惠，点选菜品一键让搭子帮你算最省方案。','Tell the assistant what you want, your budget, or your pickup time. Choose an item from the menu to compare group-order options.')}</p></div>
    <div class="assistant-mascot" aria-hidden="true"><img src="/pigeon-dance.webp" alt=""></div>
    <div class="assistant-layout">
      <section class="panel product-panel" aria-labelledby="product-title">
        <section id="matched-orders" hidden><h2>已配对订单</h2><div></div></section>
        <div class="catalog-head">
          <h2 id="product-title">菜单与优惠速览</h2>
          <small class="muted">点击「问搭子」即可带入对话试算</small>
        </div>
        <div class="menu-filter">
          <div class="menu-scope-tabs" role="group" aria-label="菜单范围切换">
            <button type="button" class="scope-pill active" data-menu-scope="all" aria-pressed="true">全部店铺</button>
            <button type="button" class="scope-pill" data-menu-scope="offers" aria-pressed="false">仅看有优惠</button>
          </div>
          <label class="sr-only" for="menu-search">搜索店铺、菜品或优惠</label>
          <input id="menu-search" type="search" maxlength="60" placeholder="搜店名、菜名或满减优惠…" autocomplete="off">
        </div>
        <div id="menu-catalog" class="shop-list"></div>
      </section>
      <section class="panel assistant-chat" aria-labelledby="chat-title">
        <header><span class="assistant-symbol" aria-hidden="true">✦</span><h2 id="chat-title" tabindex="-1">拼单对话</h2>
          <button class="btn small waiting-toggle" type="button" aria-expanded="false" aria-controls="waiting-panel">等待拼单</button></header>
        <details id="requirements-panel" class="requirements-panel"><summary>${say('我的要求','My Requirements')}</summary><div id="requirements-content"></div></details>
        <section id="plan-comparison" aria-live="polite"></section>
        <section id="what-if-panel" class="what-if-panel" aria-live="polite" hidden></section>
        <div id="decision-execution" class="decision-execution" role="status" hidden></div>
        <div id="chat-thread" class="chat-thread" aria-live="polite" aria-relevant="additions text"></div>
        <div id="chat-actions" class="chat-actions"></div>
        <form id="chat-form" class="chat-form"><label class="sr-only" for="chat-input">回复助手</label>
          <input id="chat-input" name="text" maxlength="250" placeholder="例如：想喝杯奶茶，预算 12 块，晚上七点取，怎么拼最划算？" autocomplete="off" required>
          <button class="btn solid" type="submit">发送</button></form>
        <p id="chat-error" class="warning" role="alert" hidden></p>
        <div id="model-status" class="model-status" role="status"></div>
      </section>
      <aside class="panel waiting-panel" id="waiting-panel" aria-labelledby="waiting-title" hidden>
        <header><h2 id="waiting-title" tabindex="-1">等待拼单</h2><button type="button" class="btn small" id="waiting-close">关闭</button></header>
        <div id="waiting-scope" class="waiting-scope statusline"></div>
        <div class="waiting-filters">
          <label for="waiting-shop">店铺</label><select id="waiting-shop"><option value="">全部店铺</option><option value="same">同店</option><option value="other">其他店</option></select>
          <label for="waiting-time">取货时段</label><select id="waiting-time"></select>
          <label for="waiting-category">商品类别</label><select id="waiting-category"></select>
          <label for="waiting-status">等待状态</label><select id="waiting-status"><option value="">全部状态</option>
            <option value="ready">${say("可申请加入，需发起人确认","Available to join · Host approval required")}</option><option value="amount">还差金额</option><option value="people">还差人数</option>
            <option value="approval">待确认方案</option></select>
        </div>
        <ul id="waiting-list" class="waiting-list"></ul>
      </aside>
    </div>
    <button type="button" class="waiting-backdrop" aria-label="关闭等待拼单" tabindex="-1" hidden></button>
    <dialog id="match-dialog" aria-labelledby="match-title"><div id="match-content"></div>
      <form method="dialog"><button class="btn small" type="submit">关闭</button></form></dialog>
    <dialog id="checkout-dialog" aria-labelledby="checkout-title"></dialog>`;

  const get = selector => main.querySelector(selector);
  const menuSearch = get('#menu-search'), menuCatalog = get('#menu-catalog'), scopeTabs = get('.menu-scope-tabs');
  const chatForm = get('#chat-form'), thread = get('#chat-thread'), actions = get('#chat-actions');
  const decisionExecution = get('#decision-execution');
  const error = get('#chat-error'), dialog = get('#match-dialog'), content = get('#match-content');
  const waiting = get('#waiting-panel'), toggle = get('.waiting-toggle'), backdrop = get('.waiting-backdrop');
  const waitingScope = get('#waiting-scope');
  const checkoutDialog = get('#checkout-dialog');
  const filters = ['shop', 'time', 'category', 'status'].map(name => get('#waiting-' + name));

  let busy = false, polling = false, revision = 0, activeMatch;
  let unsentMessage, unsentAction, activeRun;
  let menuScope = 'all', menuKeyword = '';
  let waitingModeOverride = null;
  const closedShops = new Set();
  const shown = new Set();

  function offerSummary(offer) {
    if (!offer?.threshold) return offer?.name ?? '';
    const benefit = offer.type === 'fee-waiver' ? '免配送费' : '减 ' + rm(Math.min(offer.discount ?? 0, offer.cap ?? Infinity));
    return `${offer.name}（满 ${rm(offer.threshold)} ${benefit}）`;
  }

  function renderCatalog() {
    const merchants = data.merchants ?? [];
    const kw = menuKeyword.trim().toLowerCase();
    const visible = merchants.filter(shop => {
      if (menuScope === 'offers' && !(shop.offers?.length)) return false;
      if (!kw) return true;
      const inShop = (english && catalogEnglish(shop.name).toLowerCase().includes(kw)) || shop.name.toLowerCase().includes(kw) || shop.point?.toLowerCase().includes(kw) ||
        (shop.offers ?? []).some(o => o.name.toLowerCase().includes(kw));
      const inItems = (shop.items ?? []).some(i => (english && catalogEnglish(i.name).toLowerCase().includes(kw)) || i.name.toLowerCase().includes(kw) || (i.category ?? '').toLowerCase().includes(kw));
      return inShop || inItems;
    });

    const html = visible.map(shop => {
      const isOpen = kw ? true : !closedShops.has(shop.id);
      const feeText = shop.fee ? '配送费 ' + rm(shop.fee) : '免配送费';
      const minText = shop.minimumSubtotal ? '满 ' + rm(shop.minimumSubtotal) + ' 起送' : '';
      const metaParts = [deliveryLabel(shop), feeText, minText].filter(Boolean);
      const offers = (shop.offers ?? []).map(offer =>
        `<span class="offer-pill" title="${esc(offerSummary(offer))}">✦ ${esc(offer.name)}</span>`).join('');
      const items = (shop.items ?? []).filter(item => {
        if (!kw) return true;
        if (english && [shop.name,item.name,item.category].some(name=>catalogEnglish(name).toLowerCase().includes(kw))) return true;
        if (shop.name.toLowerCase().includes(kw) || (shop.offers ?? []).some(o => o.name.toLowerCase().includes(kw))) return true;
        return item.name.toLowerCase().includes(kw) || (item.category ?? '').toLowerCase().includes(kw);
      }).map(item => {
        const soldOut = item.stock === 0;
        return `<li class="menu-item-row${soldOut ? ' is-sold-out' : ''}">
          <div class="menu-item-info">
            <span class="menu-item-name">${esc(item.name)}</span>
            <span class="menu-item-price">${rm(item.price)}</span>
          </div>
          ${soldOut
            ? '<span class="sold-out-tag">售罄</span>'
            : `<button type="button" class="btn small ask-item-btn" data-ask-item data-shop="${esc(english?catalogEnglish(shop.name):shop.name)}" data-item="${esc(english?catalogEnglish(item.name):item.name)}">问搭子</button>`}
        </li>`;
      }).join('');

      return `<details class="shop-card" data-shop-id="${esc(shop.id)}" ${isOpen ? 'open' : ''}>
        <summary>
          <div class="shop-card-top">
            <span class="shop-name">${esc(shop.name)}${shop.demo ? '<span class="pill demo-pill">演示</span>' : ''}</span>
            <span class="shop-chevron" aria-hidden="true"></span>
          </div>
          <div class="shop-meta">${metaParts.map(part => `<span>${esc(part)}</span>`).join('<span>·</span>')}</div>
          ${offers ? `<div class="shop-offers">${offers}</div>` : ''}
        </summary>
        <ul class="menu-items">${items}</ul>
      </details>`;
    }).join('') || '<p class="muted menu-empty">没有找到符合条件的店铺或菜品，可清空筛选或直接在右侧问搭子。</p>';

    if (menuCatalog.dataset.content !== html) {
      menuCatalog.innerHTML = html;
      menuCatalog.dataset.content = html;
    }
    menuCatalog.querySelectorAll('button[data-ask-item]').forEach(btn => { btn.disabled = busy; });
  }

  const timeLabel = row => row.earliest === row.latest ? row.earliest : row.earliest + '–' + row.latest;
  const statusLabels = {ready: say('可申请加入（非加入即可成团，需发起人确认）','Available to join · Host approval required'), amount: '还差金额', people: '还差人数', approval: '待确认方案'};

  function resolveWaitingMode() {
    const merchants = data.merchants ?? [];
    const waitingRows = data.waiting ?? [];
    const hasDemo = merchants.some(s => s.demo) || waitingRows.some(r => r.mode === 'demo');
    const hasLive = merchants.some(s => !s.demo) || waitingRows.some(r => r.mode === 'live');
    const fallbackMode = data.selection?.mode ??
      (waitingRows.some(r => r.mode === 'demo') || !merchants.some(s => !s.demo) ? 'demo' : 'live');
    const mode = waitingModeOverride && ((waitingModeOverride === 'demo' && hasDemo) || (waitingModeOverride === 'live' && hasLive))
      ? waitingModeOverride
      : fallbackMode;
    return {mode, hasBoth: hasDemo && hasLive};
  }

  function renderWaiting() {
    const {mode, hasBoth} = resolveWaitingMode();
    const merchant = data.selection?.merchant ?? null;
    const scopeHtml = hasBoth
      ? `<div class="waiting-mode-tabs" role="group" aria-label="目录类型切换">
          <button type="button" class="scope-pill${mode === 'live' ? ' active' : ''}" data-waiting-mode="live" aria-pressed="${mode === 'live'}">真实商家</button>
          <button type="button" class="scope-pill${mode === 'demo' ? ' active' : ''}" data-waiting-mode="demo" aria-pressed="${mode === 'demo'}">演示目录</button>
        </div>`
      : `<span>${mode === 'demo' ? '演示目录' : '真实商家目录'}</span>`;
    if (waitingScope.dataset.content !== scopeHtml) {
      waitingScope.innerHTML = scopeHtml;
      waitingScope.dataset.content = scopeHtml;
    }

    const rows = (data.waiting ?? []).filter(row => row.mode === mode);
    const [shopFilter, timeFilter, categoryFilter, statusFilter] = filters;
    shopFilter.disabled = !merchant;
    if (!merchant) shopFilter.value = '';

    function populate(control, label, values) {
      const previous = control.value;
      const html = '<option value="">' + label + '</option>' + values.map(value =>
        `<option value="${esc(value)}">${esc(value)}</option>`).join('');
      if (control.dataset.content !== html) {
        control.innerHTML = html;
        control.dataset.content = html;
        if (values.includes(previous)) control.value = previous;
      }
    }

    populate(timeFilter, '全部时段', [...new Set(rows.map(timeLabel))].sort());
    populate(categoryFilter, '全部类别', [...new Set(rows.map(row => row.category))].sort());

    const filtered = rows.filter(row =>
      (!shopFilter.value || (shopFilter.value === 'same') === (row.merchant === merchant)) &&
      (!timeFilter.value || timeLabel(row) === timeFilter.value) &&
      (!categoryFilter.value || row.category === categoryFilter.value) &&
      (!statusFilter.value || row.status === statusFilter.value));

    const list = get('#waiting-list');
    const html = filtered.map(row => `<li><strong>${esc(row.shop)}${row.mine ? ' · 我的请求' : ''}</strong>
      <span>${row.products.map(product => esc(product.name) + ' × ' + product.qty).join('、')}</span>
      <span>${esc(timeLabel(row))} 取货 · ${esc(row.category)}</span>
      <span class="waiting-state" data-status="${esc(row.status)}">${statusLabels[row.status] ?? esc(row.status)}${row.gap ? ' ' + rm(row.gap) : row.status === 'people' ? ' · 1 人' : ''}</span>
      ${row.mine ? '' : `<button class="btn small" type="button" data-waiting-id="${esc(row.id)}">问问这单</button>`}</li>`).join('') ||
      '<li class="muted">当前筛选下没有等待拼单的请求。</li>';
    if (list.dataset.content !== html) {
      list.innerHTML = html;
      list.dataset.content = html;
    }
    list.querySelectorAll('button').forEach(button => { button.disabled = busy; });
  }

  function setWaiting(open) {
    waiting.hidden = !open;
    backdrop.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    get('.assistant-layout').classList.toggle('waiting-open', open);
    if (open) {
      renderWaiting();
      get('#waiting-title').focus();
    } else {
      toggle.focus();
    }
  }

  function renderMatch() {
    const match = (data.matches ?? []).find(item => item.key === activeMatch);
    if (!match) {
      if (dialog.open) dialog.close();
      return;
    }
    const html = `<h2 id="match-title">拼单配对成功</h2><p><strong>${esc(match.shop)}</strong><br>
      ${esc(match.date)} · ${esc(match.pickup)} 取货 · ${match.dorm ? esc(match.dorm)+' 楼下' : esc(match.point)}</p>
      ${match.handoff && match.handoff !== match.point ? `<p>我的交接偏好：${esc(match.handoff)}</p>` : ''}
      <ul class="match-summary">${match.rows.map(row => `<li>${row.mine ? '我的订单' : '对方的订单'} ·
      ${row.products.map(item => esc(item.name) + ' × ' + item.qty).join('、')} · ${rm(row.pay)}</li>`).join('')}</ul>
      <p>${esc(match.offer)} · 合计 ${rm(match.total)}</p>${match.runner
      ? `<p class="meta">${match.runnerAssignment === 'random' ? '随机指定取餐人：' : '取餐人：'}${esc(match.runner)}${match.dorm ? `，从学校门口取整单，带到 ${esc(match.dorm)} 楼下` : ''}。</p>`
      : match.dorm ? '<p class="meta">餐厅直送宿舍楼下。</p>' : ''}
      ${match.feeSubsidy ? `<p class="meta">当时取餐人免配送费分摊 ${rm(match.feeSubsidy)}。</p>` : ''}
      ${match.pickupRebate ? `<p class="meta">当时平台取餐补贴 ${rm(match.pickupRebate)}。</p>` : ''}
      ${renderContacts(match.contacts, esc)}`;
    if (content.dataset.content !== html) {
      content.innerHTML = html;
      content.dataset.content = html;
    }
  }

  const knownMoney=value=>Number.isSafeInteger(value)?rm(value):say('未确认','Not available');
  const matchLabels={
    joinable:['已有可加入订单','Available to join · Host approval required'],
    waiting:['需要等待伙伴','Waiting for a partner'],
    approval_required:['需要允许调整条件','Requirement changes need approval'],
    no_match:['未找到兼容伙伴','No compatible partner found'],
  };
  const matchLabel=status=>Object.hasOwn(matchLabels,status)?say(...matchLabels[status]):say('匹配状态未确认','Match status not available');
  function decisionReason(decision) {
    if(!decision || english)return decision?.reason;
    const reasons=[];
    if(decision.requiresApproval)reasons.push('调整要求前须经你批准。');
    if(decision.mode==='demo')reasons.push('演示数据。');
    if (decision.matchingStatus==='joinable') {
      if (decision.savings>0) reasons.push(`同一购物篮比单点省 ${rm(decision.savings)}。`);
      else if (decision.savings<0) reasons.push(`比单点同一购物篮多付 ${rm(-decision.savings)}。`);
      else if (decision.savings===0) reasons.push('与单点同一购物篮价格相同。');
      else reasons.push('有兼容伙伴，但没有可比较的单点价格。');
      if (decision.waitingMinutes>0) reasons.push(`额外等待 ${decision.waitingMinutes} 分钟。`);
    } else if(decision.matchingStatus==='waiting')reasons.push('本方案暂未匹配到兼容伙伴。');
    return reasons.join(' ')||null;
  }
  function renderDecisionMetrics(decision){
    const moneyRow=(zh,en,value)=>`<div><dt>${say(zh,en)}</dt><dd>${esc(knownMoney(value))}</dd></div>`;
    const waiting=Number.isSafeInteger(decision.waitingMinutes)?say(`${decision.waitingMinutes} 分钟`,`${decision.waitingMinutes} min`):say('未确认','Not available');
    return `<dl class="decision-metrics">${moneyRow('单点价格','Solo price',decision.soloPrice)}${moneyRow('拼单价格','Group price',decision.groupPrice)}${moneyRow('你可节省','Your savings',decision.savings)}<div><dt>${say('额外等待','Additional waiting')}</dt><dd>${esc(waiting)}</dd></div><div><dt>${say('匹配状态','Matching status')}</dt><dd>${esc(matchLabel(decision.matchingStatus))}</dd></div></dl>`;
  }

  function renderCard(card, interactive, pendingRef, comparison=false, invalidated=null) {
    const isJoin = card.type === 'join';
    const expired = !!invalidated?.has(card.ref);
    const priceLine = isJoin
      ? `预计实付 <strong>${rm(card.pay)}</strong>${card.soloPay != null && card.soloPay > card.pay ? ` <span class="quote-solo">（单点 ${rm(card.soloPay)}）</span>` : ''}`
      : `单人上限 <strong>${rm(card.pay)}</strong>${card.estimate != null ? ` · 两人估算约 <strong>${rm(card.estimate)}</strong>` : ''}`;
    const addonsHtml = card.addons?.length
      ? `<div class="quote-addons">${card.addons.map(addon => `+ ${esc(addon.name)} × ${esc(addon.qty)}${addon.unitPrice != null ? `（${rm(addon.unitPrice)}）` : ''}`).join('　')}</div>`
      : '';
    const tags = [
      card.appliedOffer ? `<span class="offer-pill small-pill">已享 ${esc(card.appliedOffer)}</span>` : '',
      card.saving > 0 && !(comparison && card.decision) ? `<span class="quote-saving">立省 ${rm(card.saving)}</span>` : '',
      card.overBudget ? '<span class="quote-overbudget">超出预算</span>' : '',
      expired ? '<span class="quote-expired">已失效 / No longer available</span>' : '',
    ].filter(Boolean).join('');
    const isPending = pendingRef === card.ref;
    const controls = !card.ref ? '' : card.invalid ? `<small>${say('已失效，请查看最新方案','Expired — review the latest options')}${card.invalidReason ? ' · '+esc(card.invalidReason) : ''}</small>` : interactive && card.matchStatus==='approval_required'
      ? `<button type="button" class="btn small" data-card-op="approve-adjustment" data-ref="${esc(card.ref)}">${say('允许这些调整并重新报价','Allow these changes and requote')}</button>` : interactive
      ? (isPending
        ? `<div class="quote-actions"><button type="button" class="btn small solid" data-card-op="${isJoin ? 'join' : 'start'}" data-ref="${esc(card.ref)}">${isJoin?say('确认加入','Send join request'):say('确认发起','Confirm start')}</button><button type="button" class="btn small" data-card-op="hold">${say('先不办','Not now')}</button></div>`
        : `<div class="quote-actions"><button type="button" class="btn small" data-card-op="select" data-ref="${esc(card.ref)}">${say('核对这个','Review this option')}</button></div>`)
      : '';
    const metaParts = [card.time, card.point].filter(Boolean).map(part => esc(part));
    const metaHtml = metaParts.concat(priceLine).join(' · ');
    return `<div class="quote-card${expired ? ' is-expired' : ''}" data-ref="${esc(card.ref)}">` +
      `<div class="quote-head"><b>${esc(card.store)}</b><span>${esc(card.product)} × ${esc(card.quantity)}</span>` +
      `${card.optBadge ? `<span class="quote-badge" data-opt="${esc(card.optKind || '')}">${esc(card.optBadge)}</span>` : ''}` +
      `${card.mode === 'demo' ? `<small>${say('演示','Demo')}</small>` : ''}</div>` +
      addonsHtml +
      `<div class="quote-meta">${comparison ? say('取餐：','Pickup: ') : ''}${esc(card.time)} · ${english ? (card.deliveryClass===1?'Dorm delivery':'Campus gate delivery'):deliveryLabel(card)}${comparison && card.decision ? '' : ' · '+priceLine}</div>` +
      `${comparison && card.decision ? renderDecisionMetrics(card.decision) : ''}` +
      `${tags ? `<div class="quote-tags">${tags}</div>` : ''}` +
      `${(decisionReason(card.decision) ?? card.reason) ? `<p class="quote-reason"><b>${say('推荐理由','Recommendation reason')}:</b> ${esc(decisionReason(card.decision) ?? card.reason)}</p>` : ''}` +
      `${card.matchStatus && !(comparison && card.decision) ? `<p>${esc(say({joinable:'已有可加入订单',waiting:'需要等待伙伴',approval_required:'需要允许调整条件'}[card.matchStatus],{joinable:'Available to join · Host approval required',waiting:'Waiting for a partner',approval_required:'Requirement changes need approval'}[card.matchStatus]))}</p>` : ''}` +
      `${comparison || card.retained?.length ? `<p class="decision-preserved"><b>${say('保留的要求','Requirements preserved')}:</b> ${(card.decision?.requirementsPreserved ?? card.retained ?? []).map(k=>esc(fieldName(k))).join(' · ')||say('无','None')}</p>` : ''}` +
      `${comparison || card.changes?.length ? `<p class="decision-changes"><b>${say('所需调整','Changes required')}:</b> ${(card.decision?.changesRequired ?? card.changes ?? []).map(c=>esc(fieldName(c.field))+': '+esc(formatValue(c.field,c.from))+' → '+esc(formatValue(c.field,c.to))+(c.allowed?say('（已允许）',' (allowed)'):say('（待批准）',' (approval needed)'))).join(' · ')||say('无需调整','None')}</p>` : ''}` +
      controls +
      `</div>`;
  }

  const fieldNames={budget:['预算上限','Budget limit'],time:['偏好取餐','Preferred pickup'],deadline:['最晚取餐','Latest pickup'],earliest:['最早取餐','Earliest pickup'],merchant:['偏好店铺','Preferred store'],product:['商品','Product'],quantity:['数量','Quantity'],sugar:['糖度','Sugar'],acceptAddons:['加购','Add-ons']};
  const diffFields={store:['店铺','Store'],pay:['应付金额','Payment'],type:['匹配状态','Match status']};
  const fieldName=key=>say(...(fieldNames[key]??diffFields[key]??[key,key]));
  const formatValue=(key,value)=>value==null?say('未确认','Unconfirmed'):['budget','pay'].includes(key)?rm(value):key==='type'?(value==='join'?say('可加入','Joinable'):say('待伙伴','Waiting')):typeof value==='boolean'?(value?say('是','Yes'):say('否','No')):String(value);
  const conflictLabels={budget:['超预算','Over budget'],deadline:['超过允许时间','Outside allowed time'],stock:['库存不足','Insufficient stock'],minimum:['起送金额不足','Below minimum order'],no_partner:['当前没有兼容伙伴','No current compatible partner'],product_unknown:['商品信息无法确认','Unconfirmed product information'],pickup_unavailable:['未查到可用时间','No pickup slot found'],requirement:['部分要求不匹配','Requirements differ'],permission:['调整尚未获准','Permission needed'],rejected:['已拒绝的策略','Rejected strategy']};
  const renderConflicts=conflicts=>(conflicts??[]).map(c=>{
    const label=Object.hasOwn(conflictLabels,c.code)?say(...conflictLabels[c.code]):({
      no_verified_snack:say('未查到符合条件的小食方案','No verified snack option'),
      no_verified_other_store:say('未查到符合条件的其他店铺','No verified other-store option'),
      no_verified_later_pickup:say('未查到符合条件的较晚取餐','No verified later pickup option'),
    }[c.code]??say('方案受到限制','Option restricted'));
    const certainty={confirmed:say('已确认','Confirmed'),unknown:say('信息未知','Unknown'),not_found:say('本轮未查到','Not found in this search')}[c.certainty];
    return `<li>${esc(label)}${certainty?' · '+esc(certainty):''}</li>`;
  }).join('');
  function renderRequirements(chat) {
    const requirements=chat?.requirements, box=get('#requirements-content');
    const constraints=requirements?.constraints ?? {};
    const history=requirements?.undo ?? {};
    const historyControls=(key,rejection=false)=>['undo','redo'].filter(op=>(history[op+'able']??[]).includes(key)).map(op=>
      `<button type="button" class="btn small" data-requirement-history="${op}" data-history-${rejection?'rejection':'field'}="${esc(key)}" aria-label="${esc(say(op==='undo'?'撤销':'恢复',op==='undo'?'Undo':'Redo')+' '+(rejection?say('拒绝','rejection'):fieldName(key)))}">${say(op==='undo'?'撤销':'恢复',op==='undo'?'Undo':'Redo')}</button>`).join('');
    const priority=(level)=>({hard:say('必须满足','Required'),soft:say('可灵活调整','Flexible'),unconfirmed:say('待确认','Needs clarification')}[level]??say('待确认','Needs clarification'));
    const displayKeys=[...new Set(['budget','time','earliest','deadline','merchant','product','quantity','acceptAddons',...Object.keys(constraints)])];
    const rows=displayKeys.map(key=>{
      const c=constraints[key] ?? (key==='earliest' && constraints.time?.earliest?{value:constraints.time.earliest,level:constraints.time.level}:key==='deadline' && constraints.time?.latest?{value:constraints.time.latest,level:constraints.time.level}:null);
      return `<li data-requirement-key="${esc(key)}"><b>${esc(fieldName(key))}</b><span>${esc(formatValue(key,c?.value))}${c?.exclusive?say('（不含该时刻）',' (exclusive)'):''}</span><span class="requirement-badge" data-priority="${esc(c?.level??'unconfirmed')}">${priority(c?.level)}</span>
        <span class="requirement-controls">${c?`<button type="button" class="btn small" data-edit-requirement="${esc(key)}">${say('修改','Edit')}</button>`:''}${constraints[key]?`<button type="button" class="btn small" data-remove-requirement="${esc(key)}">${say('移除','Remove')}</button>`:''}${historyControls(key)}</span></li>`;
    }).join('');
    const rejected=(requirements?.rejections??[]).map(r=>`<li>${esc(r.reason)} <button class="btn small" type="button" data-remove-rejection="${esc(r.id)}">${say('撤销拒绝','Undo rejection')}</button>${historyControls(r.id,true)}</li>`).join('');
    const missingRejections=[...new Set([...(history.undoable??[]),...(history.redoable??[])])].filter(id=>!displayKeys.includes(id)&&!(requirements?.rejections??[]).some(r=>r.id===id));
    const clarificationLabels={
      ambiguous_daypart:['请确认是上午还是晚上。','Confirm whether this is a.m. or p.m.'],
      missing_anchor:['请先确认当前的取餐时间。','Confirm the current pickup time first.'],
      unknown_product:['请确认你指的是哪件商品。','Confirm which product you mean.'],
      unknown_rejected_item:['请确认你不想要哪件商品。','Confirm the specific item you want to exclude.'],
      would_relax_deadline:['延长取餐时间会放宽原期限，需明确批准。','Extending pickup would relax an existing deadline and needs approval.'],
      would_relax_pickup:['这会放宽已确认的取餐条件，需明确批准。','This would relax a confirmed pickup requirement and needs approval.'],
      crosses_midnight:['取餐将跨天，请确认具体日期和时间。','Pickup crosses midnight. Confirm the date and time.'],
      invalid_window:['最早和最晚时间有冲突，请重新确认。','Earliest and latest pickup conflict. Confirm the pickup window.'],
      would_relax_addons:['加购会改变原限制，需明确批准。','Adding an item would change an existing restriction and needs approval.'],
    };
    const clarifications=Object.entries(requirements?.clarifications??{}).map(([field,code])=>`<li><b>${esc(fieldName(field))}:</b> ${esc(say(...(Object.hasOwn(clarificationLabels,code)?clarificationLabels[code]:['请补充这个要求。','Please clarify this requirement.'])))}</li>`).join('');
    const canStartNew=chat && ['none','gone','complete','host_left'].includes(chat.status?.state);
    const html=`<p>${say('仅用于本次任务；刷新后保留。更新仅在页面在线时展示。','For this task only; saved across refreshes. Updates are shown while this page is online.')}</p><ul class="requirements-grid">${rows}</ul><h3>${say('已拒绝的策略','Rejected strategies')}</h3><ul>${rejected || `<li>${say('无','None')}</li>`}${missingRejections.map(id=>`<li>${historyControls(id,true)}</li>`).join('')}</ul><h3>${say('尚未确认的信息','Unconfirmed information')}</h3><ul>${clarifications || `<li>${say('暂无待澄清事项','No clarification pending')}</li>`}</ul><form id="requirement-edit"><label>${say('修改一项','Edit one requirement')}<select name="field">${Object.keys(fieldNames).map(k=>`<option value="${k}">${esc(fieldName(k))}</option>`).join('')}</select></label><label>${say('值（预算使用 RM）','Value (budget in RM)')}<input name="value" maxlength="80" required></label><label>${say('约束等级','Priority')}<select name="level"><option value="hard">${say('必须满足','Required')}</option><option value="soft">${say('可灵活调整','Flexible')}</option></select></label><div data-time-range hidden><label>${say('允许最早取餐','Earliest allowed pickup')}<input type="time" name="earliest"></label><label>${say('允许最晚取餐','Latest allowed pickup')}<input type="time" name="latest"></label></div><label data-exclusive hidden><input type="checkbox" name="exclusive">${say('不含该时刻','Exclude this exact time')}</label><button class="btn small" type="submit">${say('保存要求','Save requirement')}</button></form>${canStartNew?`<button class="btn small" type="button" data-card-op="new-task">${say('开始新任务','Start a new task')}</button>`:''}`;
    if(box.dataset.content!==html && !box.querySelector('form')?.contains(document.activeElement)){box.innerHTML=html;box.dataset.content=html;}
    const comparison=get('#plan-comparison'), plan=chat?.comparison;
    const event=chat?.replan;
    const eventText=event?`<div class="replan-notice"><b>${say('方案已重新核算','Options recalculated')}</b><p>${say(event.cause==='requirements_changed'?'你的要求发生变化。':'伙伴、库存、目录或报价状态发生变化。',event.cause==='requirements_changed'?'Your requirements changed.':'Partner, inventory, catalog or quote state changed.')}</p><p>${say('保留：','Kept: ')}${event.retained.map(fieldName).map(esc).join(' · ')}</p><p>${event.changes.map(c=>esc(fieldName(c.field))+': '+esc(formatValue(c.field,c.from))+' → '+esc(formatValue(c.field,c.to))).join(' · ')||say('暂无可替代方案，原要求仍保留。','No replacement available; requirements are retained.')}</p></div>`:'';

    const result=plan?`${eventText}<label>${say('方案排序','Rank options')}<select id="plan-ranking"><option value="preserve" ${requirements?.ranking==='preserve'?'selected':''}>${say('尽量不改需求','Keep my requirements')}</option><option value="fast" ${requirements?.ranking==='fast'?'selected':''}>${say('尽快成团','Match fastest')}</option><option value="price" ${requirements?.ranking==='price'?'selected':''}>${say('优先低价','Lowest price')}</option></select></label><div class="quote-list">${plan.cards.map((card,i)=>`<section><h3>${i===0?say('主推方案','Recommended'):say('备选方案','Alternative')}</h3>${renderCard(card,true,chat?.pending?.ref,true)}</section>`).join('')}</div>${!plan.cards.length?`<p>${say('当前未找到可行方案','No feasible option found currently')}</p>`:''}<ul>${renderConflicts(plan.conflicts)}</ul><small>${say('搜索当前目录和等待订单；跨店方案分别结算。','Searched current catalogs and waiting orders. Other-store alternatives use separate checkout.')}${plan.search?.limited?say('已达本轮搜索上限，保留已有结果。','Search limit reached; existing results retained.'):''}</small>`:'';
    if(comparison.dataset.content!==result){comparison.innerHTML=result;comparison.dataset.content=result;}
    for(const control of [...box.querySelectorAll('button,input,select'),...comparison.querySelectorAll('button,select')])control.disabled=busy;
  }

  function renderExecution() {
    const snapshot=busy?activeRun?.snapshot:data.chat?.execution;
    const stageRows=new Map();
    for(const evt of Array.isArray(snapshot?.events)?snapshot.events:[]){
      const item=decisionStageView(evt,english);
      if(item) stageRows.set(item.stage,item);
    }
    const rows=[...stageRows.values()];
    const current=busy && snapshot?.active ? rows.filter(row=>row.status==='started'||row.status==='waiting').at(-1) :
      !busy ? rows.find(row=>row.status==='waiting') : undefined;
    const done=rows.filter(row=>row.status==='done');
    const heading=current?.label ?? (busy?say('请求处理中','Request in progress'):say('本轮执行记录','Execution summary'));
    const out=`<strong>${esc(heading)}</strong>`+(done.length?`<ul>${done.map(row=>`<li>${esc(row.detail||row.label)}</li>`).join('')}</ul>`:'');
    if(decisionExecution.dataset.content!==out){decisionExecution.innerHTML=out;decisionExecution.dataset.content=out;}
    decisionExecution.hidden=!busy&&!rows.length;
  }
  function renderWhatIf(chat){
    const box=get('#what-if-panel'), proposal=chat?.whatIf;
    if(!proposal || proposal.status!=='pending' || !proposal.id){box.hidden=true;return;}
    const option=value=>value?`<div class="scenario-value"><b>${esc(value.store??'')}</b> ${esc(value.product??'')}${value.quantity!=null?` × ${esc(value.quantity)}`:''}<p>${say('取餐','Pickup')}: ${esc(value.time??say('未确认','Not available'))}</p>${renderDecisionMetrics(value)}</div>`:`<p>${say('没有可用方案','No feasible option')}</p>`;
    const changes=(proposal.proposedChanges??[]).map(({field,value,removeRejection,allowAny})=>{
      if(removeRejection){
        const rejection=chat?.requirements?.rejections?.find(item=>item.id===removeRejection);
        return `<li>${say('撤销拒绝','Remove restriction')}: ${esc(rejection?.reason??removeRejection)}</li>`;
      }
      return `<li>${esc(fieldName(field))}: ${esc(allowAny?say('可换店，首选仍为 ','Alternative stores allowed; preferred: ')+value:formatValue(field,value))}</li>`;
    }).join('');
    const html=`<h3>${say('假设试算','What-if analysis')}</h3><p>${say('仅为试算，原要求未变，没有下单。','Simulation only. Your requirements have not changed and no order was placed.')}</p>${proposal.requiresApproval?`<p><strong>${say('调整需要你批准','Requirement changes need your approval')}</strong></p>`:''}<ul>${changes}</ul><div class="what-if-comparison"><section><h4>${say('原方案','Before')}</h4>${option(proposal.before)}</section><section><h4>${say('试算方案','After')}</h4>${option(proposal.after)}</section></div><ul>${renderConflicts(proposal.conflicts)}</ul><div class="quote-actions">${proposal.after?`<button type="button" class="btn small" data-what-if="what_if_accept">${say('采用这些要求','Apply these requirement changes')}</button>`:''}<button type="button" class="btn small" data-what-if="what_if_decline">${say('保留原要求','Keep my original requirements')}</button></div>`;
    if(box.dataset.content!==html){box.innerHTML=html;box.dataset.content=html;}
    box.hidden=false;
    for(const button of box.querySelectorAll('button'))button.disabled=busy;
  }
  function renderChangeCard(entry, pendingRef, invalidated) {
    const change = entry.change ?? {};
    const language = (change.language ?? change.summary?.language) === 'zh' ? 'zh' : 'en';
    const copy = CHANGE_TEXT[language];
    const previous = change.previousPlan ?? null;
    const next = change.newPlan ?? null;
    const whatHappened = change.whatHappened ?? change.summary?.whatHappened ?? entry.text ?? '';
    const money = (field, value) => {
      if (value == null || value === '') return '—';
      if (CHANGE_MONEY.has(field)) {
        if (typeof value === 'number') return rm(value);
        if (/^\d+$/.test(String(value).trim())) return rm(Number(value));
      }
      return esc(String(value));
    };
    const planValue = (plan, field) => money(field, plan ? plan[field] : null);
    const planList = plan => `<dl class="change-plan-list">${CHANGE_FIELDS.map(field =>
      `<div class="change-plan-row"><dt>${esc(copy.fields[field])}</dt><dd>${planValue(plan, field)}</dd></div>`).join('')}</dl>`;
    const stayed = (change.whatStayedTheSame ?? []).map(entry =>
      `<li><span>${esc(entry.label ?? entry.field ?? '')}</span><b>${esc(entry.value == null ? '—' : String(entry.value))}</b></li>`).join('');
    const changed = (change.whatChanged ?? []).map(entry =>
      `<li><span>${esc(entry.label ?? entry.field ?? '')}</span><b>${money(entry.field, entry.before)} → ${money(entry.field, entry.after)}</b></li>`).join('');
    const actions = (change.nextActions ?? []).map(action => {
      const kind = action.kind ?? action.id ?? '';
      if (kind === 'confirm_new_plan')
        return `<button type="button" class="btn small solid" data-change-action="confirm_new_plan" data-ref="${esc(next?.ref ?? '')}">${esc(action.label ?? '')}</button>`;
      if (kind === 'wait')
        return `<button type="button" class="btn small" data-card-op="hold">${esc(action.label ?? '')}</button>`;
      return `<button type="button" class="btn small" data-change-action="${esc(kind)}">${esc(action.label ?? '')}</button>`;
    }).join('');
    const optionCards = (change.options ?? []).map(option => {
      const pickup = String(option.pickup ?? '');
      const [time, point] = pickup.includes(' @ ') ? pickup.split(' @ ') : [pickup, ''];
      return renderCard({
        ref: option.ref,
        store: option.store,
        product: option.product,
        quantity: option.quantity,
        time,
        point,
        pay: option.pay,
        soloPay: option.soloPay,
        saving: option.savings ?? 0,
        type: option.type === 'join' ? 'join' : 'publish',
        reason: option.matchStatus ?? '',
      }, true, option.ref === next?.ref ? option.ref : pendingRef, false, invalidated);
    }).join('');
    return `<div class="bubble change-bubble" data-change="${esc(change.id ?? '')}">
      <h4 class="change-title">${esc(copy.title)}</h4>
      <section class="change-block"><h5>${esc(copy.happened)}</h5><p>${esc(whatHappened)}</p></section>
      <div class="change-plans">
        <section class="change-plan"><h5>${esc(copy.previous)}</h5>${planList(previous)}</section>
        <section class="change-plan"><h5>${esc(copy.next)}</h5>${planList(next)}</section>
      </div>
      ${stayed ? `<section class="change-block"><h5>${esc(copy.stayed)}</h5><ul class="change-list">${stayed}</ul></section>` : ''}
      ${changed ? `<section class="change-block"><h5>${esc(copy.changed)}</h5><ul class="change-list">${changed}</ul></section>` : ''}
      ${actions ? `<section class="change-block"><h5>${esc(copy.nextActions)}</h5><div class="change-actions">${actions}</div></section>` : ''}
      ${optionCards ? `<div class="quote-list">${optionCards}</div>` : ''}
    </div>`;
  }

  function render() {
    renderCatalog();
    const chat = data.chat;
    renderRequirements(chat);
    renderExecution();
    renderWhatIf(chat);
    const entries = chat?.history ?? [];
    const lastAssistantIndex = entries.reduce((last, entry, index) => entry.role === 'assistant' ? index : last, -1);
    const pendingRef = chat?.pending?.ref;
    const invalidated = new Set(chat?.invalidatedRefs ?? []);

    const html = entries.length
      ? entries.map((entry, index) => {
          if (entry.role === 'user') return `<p class="bubble user-bubble">${esc(entry.text)}</p>`;
          if (entry.role === 'notice') {
            const openBtn = entry.kind === 'complete' && data.matches?.length
              ? `<div><button type="button" class="btn small" data-open-latest-match>查看订单详情与联系方式</button></div>`
              : '';
            return `<div class="bubble notice-bubble" data-kind="${esc(entry.kind ?? '')}">${esc(english ? entry.textEn ?? entry.text : entry.text)}${openBtn}</div>`;
          }
          if (entry.role === 'change') return renderChangeCard(entry, pendingRef, invalidated);
          const cards = (entry.cards ?? []).map(card => renderCard(card, index === lastAssistantIndex && !chat?.matched, pendingRef, false, invalidated)).join('');
          return `<div class="bubble assistant-bubble"><p>${esc(entry.text)}</p>${cards ? `<div class="quote-list">${cards}</div>` : ''}</div>`;
        }).join('')
      : `<div class="bubble assistant-bubble"><p>${esc(say(WELCOME_TEXT,WELCOME_EN))}</p></div>`;

    if (thread.dataset.content !== html) {
      thread.innerHTML = html;
      thread.dataset.content = html;
      thread.scrollTop = thread.scrollHeight;
    }
    // 失效报价的按钮要一直禁用，不能被这句「忙碌时禁用全部按钮」重新打开。
    thread.querySelectorAll('button').forEach(button => {
      button.disabled = busy || Boolean(button.closest('.quote-card.is-expired'));
    });

    let buttons = '';
    if (!chat) {
      buttons = (english ? STARTER_PROMPTS_EN : STARTER_PROMPTS).map(sample =>
        `<button type="button" class="chat-choice" data-starter="${esc(sample.text)}"><span>${esc(say(`「${sample.text}」`,sample.text))}</span><small>${esc(sample.hint)}</small></button>`
      ).join('');
    } else {
      if (chat.pending?.kind === 'confirm') {
        buttons += `<button type="button" class="chat-choice" data-card-op="confirm"><span>确认成单</span><small>同意对方加入你的拼单</small></button>`;
      }
      if(chat.status?.state==='host_left')buttons+=`<button type="button" class="chat-choice" data-card-op="cancel"><span>${say('撤回失效申请','Withdraw expired request')}</span></button>`;
      if (chat.matched && data.matches?.length) {
        buttons += `<button type="button" class="chat-choice" data-open-latest-match><span>查看订单详情与联系方式</span><small>打开配对订单和对方 WhatsApp</small></button>`;
      }
    }
    if (actions.dataset.content !== buttons) {
      actions.innerHTML = buttons;
      actions.dataset.content = buttons;
    }
    actions.querySelectorAll('button').forEach(button => { button.disabled = busy; });
    for (const control of chatForm.elements) control.disabled = busy;


    const model = get('#model-status');
    const status = chat?.modelStatus;
    const modelHtml = busy
      ? ''
      : status === 'fallback'
      ? `<span>${say('本轮模型降级，已切换到离线查询。','The model is temporarily unavailable. Offline results are shown.')}</span><button type="button" class="btn small" data-natural-retry>重试 AI 回复</button>`
      : (status === 'offline' || !data.agentName)
      ? `<span>${say('离线模式 · 实时目录查询，可通过报价卡按钮核对办理','Offline mode · Search the live catalog and review options on the quote cards')}</span>`
      : `<span>${say(`AI 拼单搭子在线（${esc(data.agentName)}）· 实时比价与凑单优化`,`AI assistant (${status === 'ready' ? 'last request online' : 'configured'}) (${esc(data.agentName)}) · Compare prices and group deals`)}</span>`;
    if (model.dataset.content !== modelHtml) {
      model.innerHTML = modelHtml;
      model.dataset.content = modelHtml;
    }

    if (!waiting.hidden) renderWaiting();

    const orders = get('#matched-orders');
    const matchesList = data.matches ?? [];
    orders.hidden = !matchesList.length;
    const orderButtons = matchesList.map(match => `<button type="button" class="chat-choice" data-match="${esc(match.key)}">
      <span>${esc(match.shop)} · ${esc(match.pickup)}</span><small>查看拼单与联系方式</small></button>`).join('');
    const orderList = orders.querySelector('div');
    if (orderList.dataset.content !== orderButtons) {
      orderList.innerHTML = orderButtons;
      orderList.dataset.content = orderButtons;
    }

    if (dialog.open) {
      renderMatch();
    } else if (!checkoutDialog.open) {
      const unshown = matchesList.find(match => !shown.has(match.key));
      if (unshown) openMatch(unshown.key);
    }
  }

  function openMatch(key) {
    activeMatch = key;
    shown.add(key);
    renderMatch();
    if (!dialog.open) dialog.showModal();
  }

  async function send(body, onSuccess) {
    if (busy) return;
    busy = true;
    const run=body.messageId?{id:body.messageId}:null;
    activeRun=run;
    let timer;
    const poll=async()=>{
      if(!busy||activeRun!==run||!isCurrent())return;
      try{
        const result=await api('assistant/progress?id='+encodeURIComponent(run.id));
        if(busy&&activeRun===run&&isCurrent()){run.snapshot=result;renderExecution();}
      }catch{
        // A status request is optional; keep generic request status and do not guess.
      }finally{
        if(busy&&activeRun===run&&isCurrent())timer=setTimeout(poll,350);
      }
    };
    ++revision;
    error.hidden = true;
    render();
    try {
      const pending = api('assistant', body);
      if(run)timer=setTimeout(poll,250);
      const result = await pending;
      if (!isCurrent()) return;
      data = result;
      onSuccess?.();
    } catch (err) {
      if (!isCurrent()) return;
      error.textContent = err.message;
      error.hidden = false;
      try { data = await api('assistant'); } catch {}
    } finally {
      clearTimeout(timer);
      activeRun=undefined;
      busy = false;
      if (isCurrent()) render();
    }
  }

  const requirementAction=edit=>send({type:'message',id:data.chat?.id,revision:data.chat?.revision,messageId:crypto.randomUUID(),action:{op:'requirements',edit}});
  get('#requirements-content').addEventListener('click',event=>{
    if(event.target.closest('[data-card-op]'))return onCardClick(event);
    const remove=event.target.closest('[data-remove-requirement]');
    const reject=event.target.closest('[data-remove-rejection]');
    const edit=event.target.closest('[data-edit-requirement]');
    const history=event.target.closest('[data-requirement-history]');
    if(history){
      const {requirementHistory:operation,historyField,historyRejection}=history.dataset;
      return requirementAction({operation,...(historyField?{field:historyField}:{rejectionId:historyRejection}),expectedRevision:data.chat?.requirements?.revision});
    }
    if(remove)requirementAction({field:remove.dataset.removeRequirement,remove:true});
    if(reject)requirementAction({removeRejection:reject.dataset.removeRejection});
    if(edit){const f=get('#requirement-edit'),key=edit.dataset.editRequirement,c=data.chat.requirements.constraints[key]??{value:data.chat.requirements.constraints.time?.[key==='deadline'?'latest':'earliest'],level:'hard'};f.elements.field.value=key;f.elements.value.value=key==='budget'?c.value/100:String(c.value);f.elements.level.value=c.level==='soft'?'soft':'hard';f.elements.earliest.value=c.earliest??'';f.elements.latest.value=c.latest??'';f.querySelector('[data-time-range]').hidden=key!=='time';f.querySelector('[data-exclusive]').hidden=key!=='deadline';f.elements.exclusive.checked=c.exclusive===true;f.elements.value.focus();}
  });
  get('#requirements-content').addEventListener('change',event=>{
    if(event.target.name!=='field')return;
    const form=event.target.form,field=event.target.value;
    form.querySelector('[data-time-range]').hidden=field!=='time';
    form.querySelector('[data-exclusive]').hidden=field!=='deadline';
    form.elements.exclusive.checked=data.chat?.requirements?.constraints?.[field]?.exclusive===true;
  });
  get('#requirements-content').addEventListener('submit',event=>{
    event.preventDefault();const f=event.target,field=f.elements.field.value,raw=f.elements.value.value.trim();
    const value=field==='budget'?Math.round(Number(raw)*100):field==='quantity'?Number(raw):field==='acceptAddons'?/^(true|yes|是|允许)$/i.test(raw):raw;
    requirementAction({field,value,level:f.elements.level.value,...(field==='time'?{earliest:f.elements.earliest.value||undefined,latest:f.elements.latest.value||undefined}:field==='deadline'?{exclusive:f.elements.exclusive.checked}:{})});
  });
  get('#plan-comparison').addEventListener('change',event=>{if(event.target.id==='plan-ranking')requirementAction({ranking:event.target.value});});
  get('#plan-comparison').addEventListener('click',event=>onCardClick(event));

  get('#what-if-panel').addEventListener('click',event=>{
    const target=event.target.closest('[data-what-if]'), chat=data.chat;
    if(!target||chat?.whatIf?.status!=='pending')return;
    send({type:'message',id:chat.id,revision:chat.revision,messageId:crypto.randomUUID(),
      action:{op:target.dataset.whatIf,proposalId:chat.whatIf.id}});
  });

  function askAgentWithPrompt(promptText) {
    if (busy) return;
    chatForm.elements.text.value = promptText.slice(0, 250);
    if (matchMedia('(max-width: 760px)').matches) {
      get('#chat-title').scrollIntoView({behavior: 'smooth', block: 'start'});
    }
    chatForm.requestSubmit();
  }

  scopeTabs.onclick = event => {
    const btn = event.target.closest('[data-menu-scope]');
    if (!btn) return;
    menuScope = btn.dataset.menuScope;
    scopeTabs.querySelectorAll('[data-menu-scope]').forEach(pill => {
      const active = pill.dataset.menuScope === menuScope;
      pill.classList.toggle('active', active);
      pill.setAttribute('aria-pressed', String(active));
    });
    renderCatalog();
  };

  menuSearch.oninput = () => {
    menuKeyword = menuSearch.value;
    renderCatalog();
  };

  menuCatalog.addEventListener('toggle', event => {
    const details = event.target;
    if (!details.matches?.('details.shop-card') || menuKeyword.trim()) return;
    const id = details.dataset.shopId;
    if (!id) return;
    if (details.open) closedShops.delete(id);
    else closedShops.add(id);
  }, true);

  menuCatalog.onclick = event => {
    const askBtn = event.target.closest('[data-ask-item]');
    if (!askBtn) return;
    event.preventDefault();
    askAgentWithPrompt(say(`我想看看${askBtn.dataset.shop}的${askBtn.dataset.item}，帮我算算怎么拼或凑单最划算？`,
      `What is the best group-order or add-on deal for ${askBtn.dataset.item} from ${askBtn.dataset.shop}?`));
  };

  toggle.onclick = () => setWaiting(waiting.hidden);
  get('#waiting-close').onclick = backdrop.onclick = () => setWaiting(false);
  get('.assistant-layout').onkeydown = event => {
    if (event.key === 'Escape' && !waiting.hidden && !dialog.open) setWaiting(false);
  };

  waitingScope.onclick = event => {
    const modeBtn = event.target.closest('[data-waiting-mode]');
    if (!modeBtn) return;
    waitingModeOverride = modeBtn.dataset.waitingMode;
    renderWaiting();
  };

  filters.forEach(filter => { filter.onchange = renderWaiting; });

  get('#model-status').onclick = event => {
    if (event.target.closest('[data-natural-retry]')) {
      send({type: 'retry-natural', id: data.chat?.id, revision: data.chat?.revision, messageId: crypto.randomUUID()});
    }
  };

  function openCheckout(op, ref, trigger) {
    const chat = data.chat;
    const terms = chat?.pending;
    if (busy || !terms?.time || !terms.point ||
        (op === 'confirm' ? terms.kind !== 'confirm' : terms.ref !== ref)) return;
    const times = terms.times ?? [terms.time];
    checkoutDialog.innerHTML = `<h2 id="checkout-title">下单前确认</h2>
      <form class="subform" id="checkout-form">
        <p><strong>${esc(terms.store)}</strong> · ${esc(terms.product)} × ${esc(terms.quantity)}
          ${terms.pay != null ? ` · ${op==='start'?say('单人上限','Solo limit'):say('本单应付','Your share')} ${rm(terms.pay)}` : ''}</p>
        <p><strong>${deliveryLabel(terms)}</strong></p>
        ${op==='join'?'<p>'+say('申请须由发起人确认后才能成单。','The host must approve your request before the group is confirmed.')+'</p>':''}
        <label>取餐时间（马来西亚时间）<select name="time" required autofocus>
          <option value="">请选择时间</option>
          ${times.map(time=>`<option value="${esc(time)}">${esc(time)}${time===terms.time?'（当前方案）':''}</option>`).join('')}
          ${op==='start'?'<option value="custom">自定义时间</option>':''}
        </select></label>
        ${op==='start' ? '<label data-custom-time hidden>自定义取餐时间<input name="customTime" type="time" disabled></label>' :
          '<small>已有拼单的共同取餐时间固定；想换时间请查询其他方案。</small>'}
        ${op === 'confirm' ? (terms.dorm ? `<p>宿舍楼：${esc(terms.dorm)}</p>` : '') : deliveryFields(terms,{dorm:chat.status?.state === 'waiting' ? chat.status.dorm : undefined})}
        <div class="form-actions"><button type="button" class="btn" data-close-checkout>返回</button>
          <button type="submit" class="btn solid" data-checkout-submit>确认提交</button></div>
      </form>`;
    const form = checkoutDialog.querySelector('form');
    const chosenTime = () => form.elements.time.value === 'custom' ? form.elements.customTime.value : form.elements.time.value;
    function updateTime() {
      if (form.elements.customTime) {
        const show=form.elements.time.value==='custom';
        form.querySelector('[data-custom-time]').hidden=!show;
        form.elements.customTime.disabled=!show;
        form.elements.customTime.required=show;
      }
      const time = chosenTime();
      form.querySelector('[data-checkout-submit]').textContent =
        time && time!==terms.time ? '查看新报价' : '确认提交';
    }
    form.elements.time.addEventListener('change',updateTime);
    form.elements.customTime?.addEventListener('input',updateTime);
    form.querySelector('[data-close-checkout]').onclick=()=>checkoutDialog.close();
    checkoutDialog.onclose=()=>{ if(trigger.isConnected) trigger.focus(); };
    form.onsubmit=event=>{
      event.preventDefault();
      if (!form.reportValidity() || busy) return;
      const checkout = {time:chosenTime(),point:terms.point,deliveryClass:terms.deliveryClass,
        ...(op==='confirm' ? {} : formDelivery(form)),
        ...(terms.groupKey ? {groupKey:terms.groupKey} : {})};
      checkoutDialog.close();
      const actionPayload = {op,...(ref?{ref}:{}),checkout};
      const signature = JSON.stringify({id:chat.id,revision:chat.revision,action:actionPayload});
      if (!unsentAction || unsentAction.signature !== signature) {
        unsentAction = {signature, messageId: crypto.randomUUID()};
      }
      send({type:'message',id:chat.id,revision:chat.revision,messageId:unsentAction.messageId,
        action:actionPayload}, () => { unsentAction = undefined; });
    };
    checkoutDialog.showModal();
  }

  function onCardClick(event) {
    if (event.target.closest('[data-open-latest-match]') && data.matches?.length) {
      openMatch(data.matches.at(-1).key);
      return true;
    }
    const changeBtn = event.target.closest('[data-change-action="confirm_new_plan"]');
    if (changeBtn) {
      const bubble = changeBtn.closest('.change-bubble');
      const target = bubble?.querySelector('.quote-card button[data-card-op]:not([disabled])');
      if (target) target.click();
      return true;
    }
    const opBtn = event.target.closest('[data-card-op]');
    if (!opBtn) return false;
    if (['start','join','confirm'].includes(opBtn.dataset.cardOp)) {
      openCheckout(opBtn.dataset.cardOp,opBtn.dataset.ref,opBtn);
      return true;
    }
    const chat = data.chat;
    send({
      type: 'message',
      id: chat?.id,
      revision: chat?.revision,
      messageId: crypto.randomUUID(),
      action: {op: opBtn.dataset.cardOp, ...(opBtn.dataset.ref ? {ref: opBtn.dataset.ref} : {})},
    });
    return true;
  }

  thread.onclick = event => { onCardClick(event); };

  get('#waiting-list').onclick = event => {
    const button = event.target.closest('[data-waiting-id]');
    const row = (data.waiting ?? []).find(item => item.id === button?.dataset.waitingId);
    if (!row || busy) return;
    if (matchMedia('(max-width: 1080px)').matches) setWaiting(false);
    get('#chat-title').focus();
    askAgentWithPrompt(say(`我想看看${row.shop} ${row.earliest} 的${row.product}拼单，加入的话怎么算？`,
      `What would I pay to join the ${row.product} order from ${row.shop} at ${row.earliest}?`));
  };

  actions.onclick = event => {
    const starter = event.target.closest('[data-starter]');
    if (starter) {
      askAgentWithPrompt(starter.dataset.starter);
      return;
    }
    onCardClick(event);
  };

  chatForm.onsubmit = event => {
    event.preventDefault();
    const text = chatForm.elements.text.value;
    if (!text.trim()) return;
    if (handoffMulti?.(text)) return;
    const chat = data.chat;
    if (unsentMessage?.text !== text || unsentMessage?.revision !== chat?.revision || unsentMessage?.id !== chat?.id) {
      unsentMessage = {type: 'message', id: chat?.id, revision: chat?.revision, text, messageId: crypto.randomUUID()};
    }
    send(unsentMessage, () => {
      unsentMessage = undefined;
      chatForm.reset();
    });
  };

  get('#matched-orders').onclick = event => {
    const match = event.target.closest('[data-match]');
    if (match) openMatch(match.dataset.match);
  };

  const timer = setInterval(async () => {
    if (!isCurrent()) { clearInterval(timer); return; }
    if (busy || polling || checkoutDialog.open || document.hidden) return;
    const started = revision;
    polling = true;
    try {
      const result = await api('assistant');
      if (isCurrent() && started === revision) { data = result; render(); }
    } catch {}
    finally { polling = false; }
  }, 2500);

  render();
}
