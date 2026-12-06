import {meetingFields, wireMeetingFields} from './order-checkout.mjs';

export function renderContacts(contacts, esc) {
  return `<section class="question order-contacts" aria-label="拼单成员的 WhatsApp"><h4>拼单成员的 WhatsApp</h4>
    ${contacts.map(({nickname,whatsapp})=>whatsapp ? `<p><b>${esc(nickname)}</b> · <strong>${esc(whatsapp)}</strong>
      <a class="btn small" href="https://wa.me/${encodeURIComponent(whatsapp.slice(1))}" target="_blank" rel="noopener noreferrer">在 WhatsApp 联系</a></p>` :
      `<p><b>${esc(nickname)}</b> 尚未填写 WhatsApp 号码。</p>`).join('')}
    ${!contacts.length ? '<p>该拼单没有可显示的联系方式。</p>' : ''}
    <a href="#profile">查看或补填我的 WhatsApp</a></section>`;
}

const WELCOME_TEXT = '嗨！我是你的校园拼单搭子 ✦ 不管是想喝杯奶茶回血、找人平摊配送费，还是凑满减白拿小食，直接跟我聊就行！今天想吃点或喝点什么呀？';

const STARTER_PROMPTS = [
  {text: '想喝杯奶茶，帮我看看怎么拼最省钱', hint: '分步沟通口味、预算与取餐时间'},
  {text: '今晚有没有人正在等奶茶拼单？', hint: '实时寻拼与跨时段、跨店对比'},
  {text: '我想点暮色茶铺 18:00 的经典奶茶', hint: '智能比对跨时段现成单与凑单加购'},
  {text: 'Fern Table 中午点一份鸡饭怎么凑满减最划算？', hint: '满减规则试算与最优小食加购'},
];

export function mountAssistant(main, {api, esc, rm, data, isCurrent}) {
  main.innerHTML = `<div class="page-head assistant-head"><h1>AI 拼单助手</h1>
    <p>直接跟校园拼单搭子聊聊想吃什么、预算或取餐时间；左侧可随时翻看菜单与店铺优惠，点选菜品一键让搭子帮你算最省方案。</p></div>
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
        <div id="chat-thread" class="chat-thread" aria-live="polite" aria-relevant="additions text"></div>
        <div id="chat-thinking" class="chat-thinking" aria-hidden="true" hidden>
          <span class="think-orb"><span class="think-ring"><i></i><i></i><i></i></span><span class="think-core">✦</span></span>
          <span class="think-text"><span>正在翻菜单，看看今天有什么好吃的</span><span>正在比价，帮你算最省的一单</span><span>正在找同一家店的同学…</span></span>
        </div>
        <div id="chat-actions" class="chat-actions"></div>
        <form id="chat-form" class="chat-form"><label class="sr-only" for="chat-input">回复助手</label>
          <input id="chat-input" name="text" maxlength="250" placeholder="例如：想喝杯奶茶，预算 12 块，晚上七点取，怎么拼最划算？" autocomplete="off" required>
          <button class="btn solid" type="submit">发送</button></form>
        <p id="chat-error" class="warning" role="status" hidden></p>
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
            <option value="ready">加入即可成团</option><option value="amount">还差金额</option><option value="people">还差人数</option>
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
  const chatThinking = get('#chat-thinking');
  const error = get('#chat-error'), dialog = get('#match-dialog'), content = get('#match-content');
  const waiting = get('#waiting-panel'), toggle = get('.waiting-toggle'), backdrop = get('.waiting-backdrop');
  const waitingScope = get('#waiting-scope');
  const checkoutDialog = get('#checkout-dialog');
  const filters = ['shop', 'time', 'category', 'status'].map(name => get('#waiting-' + name));

  let busy = false, polling = false, revision = 0, activeMatch;
  let unsentMessage;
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
      const inShop = shop.name.toLowerCase().includes(kw) || shop.point?.toLowerCase().includes(kw) ||
        (shop.offers ?? []).some(o => o.name.toLowerCase().includes(kw));
      const inItems = (shop.items ?? []).some(i => i.name.toLowerCase().includes(kw) || (i.category ?? '').toLowerCase().includes(kw));
      return inShop || inItems;
    });

    const html = visible.map(shop => {
      const isOpen = kw ? true : !closedShops.has(shop.id);
      const feeText = shop.fee ? '配送费 ' + rm(shop.fee) : '免配送费';
      const minText = shop.minimumSubtotal ? '满 ' + rm(shop.minimumSubtotal) + ' 起送' : '';
      const metaParts = [shop.point, feeText, minText].filter(Boolean);
      const offers = (shop.offers ?? []).map(offer =>
        `<span class="offer-pill" title="${esc(offerSummary(offer))}">✦ ${esc(offer.name)}</span>`).join('');
      const items = (shop.items ?? []).filter(item => {
        if (!kw) return true;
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
            : `<button type="button" class="btn small ask-item-btn" data-ask-item data-shop="${esc(shop.name)}" data-item="${esc(item.name)}">问搭子</button>`}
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
  const statusLabels = {ready: '加入即可成团', amount: '还差金额', people: '还差人数', approval: '待确认方案'};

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
      ${esc(match.date)} · ${esc(match.pickup)} 取货 · ${esc(match.point)}</p>
      ${match.handoff && match.handoff !== match.point ? `<p>我的交接偏好：${esc(match.handoff)}</p>` : ''}
      <ul class="match-summary">${match.rows.map(row => `<li>${row.mine ? '我的订单' : '对方的订单'} ·
      ${row.products.map(item => esc(item.name) + ' × ' + item.qty).join('、')} · ${rm(row.pay)}</li>`).join('')}</ul>
      <p>${esc(match.offer)} · 合计 ${rm(match.total)}</p>${match.runner
      ? `<p class="meta">取餐人：${esc(match.runner)}${match.feeSubsidy ? ` · 免配送费分摊 ${rm(match.feeSubsidy)}` : ''}${match.pickupRebate ? ` · 平台取餐补贴 ${rm(match.pickupRebate)}` : ''}。</p>`
      : '<p class="meta">还缺一个去店里帮忙拿的人，平台把配送费那部分补给你。</p>'}${renderContacts(match.contacts, esc)}`;
    if (content.dataset.content !== html) {
      content.innerHTML = html;
      content.dataset.content = html;
    }
  }

  function renderCard(card, interactive, pendingRef) {
    const isJoin = card.type === 'join';
    const priceLine = isJoin
      ? `预计实付 <strong>${rm(card.pay)}</strong>${card.soloPay != null && card.soloPay > card.pay ? ` <span class="quote-solo">（单点 ${rm(card.soloPay)}）</span>` : ''}`
      : `单人上限 <strong>${rm(card.pay)}</strong>${card.estimate != null ? ` · 两人估算约 <strong>${rm(card.estimate)}</strong>` : ''}`;
    const addonsHtml = card.addons?.length
      ? `<div class="quote-addons">${card.addons.map(addon => `+ ${esc(addon.name)} × ${esc(addon.qty)}${addon.unitPrice != null ? `（${rm(addon.unitPrice)}）` : ''}`).join('　')}</div>`
      : '';
    const tags = [
      card.appliedOffer ? `<span class="offer-pill small-pill">已享 ${esc(card.appliedOffer)}</span>` : '',
      card.saving > 0 ? `<span class="quote-saving">立省 ${rm(card.saving)}</span>` : '',
      card.overBudget ? '<span class="quote-overbudget">超出预算</span>' : '',
    ].filter(Boolean).join('');
    const isPending = pendingRef === card.ref;
    const controls = interactive
      ? (isPending
        ? `<div class="quote-actions"><button type="button" class="btn small solid" data-card-op="${isJoin ? 'join' : 'start'}" data-ref="${esc(card.ref)}">${isJoin ? '确认加入' : '确认发起'}</button><button type="button" class="btn small" data-card-op="hold">先不办</button></div>`
        : `<div class="quote-actions"><button type="button" class="btn small" data-card-op="select" data-ref="${esc(card.ref)}">核对这个</button></div>`)
      : '';
    return `<div class="quote-card" data-ref="${esc(card.ref)}">` +
      `<div class="quote-head"><b>${esc(card.store)}</b><span>${esc(card.product)} × ${esc(card.quantity)}</span>` +
      `${card.optBadge ? `<span class="quote-badge" data-opt="${esc(card.optKind || '')}">${esc(card.optBadge)}</span>` : ''}` +
      `${card.mode === 'demo' ? '<small>演示</small>' : ''}</div>` +
      addonsHtml +
      `<div class="quote-meta">${esc(card.time)} · ${esc(card.point)} · ${priceLine}</div>` +
      `${tags ? `<div class="quote-tags">${tags}</div>` : ''}` +
      `${card.reason ? `<small class="quote-reason">${esc(card.reason)}</small>` : ''}` +
      controls +
      `</div>`;
  }

  function render() {
    renderCatalog();
    const chat = data.chat;
    const entries = chat?.history ?? [];
    const lastAssistantIndex = entries.reduce((last, entry, index) => entry.role === 'assistant' ? index : last, -1);
    const pendingRef = chat?.pending?.ref;

    const html = entries.length
      ? entries.map((entry, index) => {
          if (entry.role === 'user') return `<p class="bubble user-bubble">${esc(entry.text)}</p>`;
          if (entry.role === 'notice') {
            const openBtn = entry.kind === 'complete' && data.matches?.length
              ? `<div><button type="button" class="btn small" data-open-latest-match>查看订单详情与联系方式</button></div>`
              : '';
            return `<div class="bubble notice-bubble" data-kind="${esc(entry.kind ?? '')}">${esc(entry.text)}${openBtn}</div>`;
          }
          const cards = (entry.cards ?? []).map(card => renderCard(card, index === lastAssistantIndex, pendingRef)).join('');
          return `<div class="bubble assistant-bubble"><p>${esc(entry.text)}</p>${cards ? `<div class="quote-list">${cards}</div>` : ''}</div>`;
        }).join('')
      : `<div class="bubble assistant-bubble"><p>${esc(WELCOME_TEXT)}</p></div>`;

    if (thread.dataset.content !== html) {
      thread.innerHTML = html;
      thread.dataset.content = html;
      thread.scrollTop = thread.scrollHeight;
    }
    thread.querySelectorAll('button').forEach(button => { button.disabled = busy; });

    let buttons = '';
    if (!chat) {
      buttons = STARTER_PROMPTS.map(sample =>
        `<button type="button" class="chat-choice" data-starter="${esc(sample.text)}"><span>「${esc(sample.text)}」</span><small>${esc(sample.hint)}</small></button>`
      ).join('');
    } else {
      if (chat.pending?.kind === 'confirm') {
        buttons += `<button type="button" class="chat-choice" data-card-op="confirm"><span>确认成单</span><small>同意对方加入你的拼单</small></button>`;
      }
      if (chat.status?.pickup?.needed) {
        buttons += `<button type="button" class="chat-choice" data-pickup-claim><span>我来帮忙取</span><small>这单你去拿，不用分摊配送费</small></button>`;
      }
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
    chatThinking.hidden = !busy;

    const model = get('#model-status');
    const status = chat?.modelStatus;
    const modelHtml = busy
      ? '<span>正在思考并查询实时拼单…</span>'
      : status === 'fallback'
      ? `<span>本轮模型降级（${esc(chat?.modelNote || '暂时不可用')}），已用离线查询，未执行写入。</span><button type="button" class="btn small" data-natural-retry>重试 AI 回复</button>`
      : (status === 'offline' || !data.agentName)
      ? '<span>离线模式 · 实时目录查询，可通过报价卡按钮核对办理</span>'
      : `<span>AI 拼单搭子在线（${esc(data.agentName)}）· 实时比价与凑单优化</span>`;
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
    ++revision;
    error.hidden = true;
    render();
    try {
      const result = await api('assistant', body);
      if (!isCurrent()) return;
      data = result;
      onSuccess?.();
    } catch (err) {
      if (!isCurrent()) return;
      error.textContent = err.message;
      error.hidden = false;
      try { data = await api('assistant'); } catch {}
    } finally {
      busy = false;
      if (isCurrent()) render();
    }
  }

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
    askAgentWithPrompt(`我想看看${askBtn.dataset.shop}的${askBtn.dataset.item}，帮我算算怎么拼或凑单最划算？`);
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
          ${terms.pay != null ? ` · ${op==='start'?'单人上限':'本单应付'} ${rm(terms.pay)}` : ''}</p>
        <p>商家取餐：<strong>${esc(terms.point)}</strong></p>
        <label>取餐时间（马来西亚时间）<select name="time" required autofocus>
          <option value="">请选择时间</option>
          ${times.map(time=>`<option value="${esc(time)}">${esc(time)}${time===terms.time?'（当前方案）':''}</option>`).join('')}
          ${op==='start'?'<option value="custom">自定义时间</option>':''}
        </select></label>
        ${op==='start' ? '<label data-custom-time hidden>自定义取餐时间<input name="customTime" type="time" disabled></label>' :
          '<small>已有拼单的共同取餐时间固定；想换时间请查询其他方案。</small>'}
        ${meetingFields(terms.point,esc)}
        <div class="form-actions"><button type="button" class="btn" data-close-checkout>返回</button>
          <button type="submit" class="btn solid" data-checkout-submit>确认提交</button></div>
      </form>`;
    const form = checkoutDialog.querySelector('form');
    wireMeetingFields(form);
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
      const checkout = {time:chosenTime(),point:terms.point,meeting:form.elements.meeting.value,
        ...(form.elements.meeting.value==='custom' ? {customMeeting:form.elements.customMeeting.value} : {}),
        ...(terms.groupKey ? {groupKey:terms.groupKey} : {})};
      checkoutDialog.close();
      send({type:'message',id:chat.id,revision:chat.revision,messageId:crypto.randomUUID(),
        action:{op,...(ref?{ref}:{}),checkout}});
    };
    checkoutDialog.showModal();
  }

  function onCardClick(event) {
    if (event.target.closest('[data-open-latest-match]') && data.matches?.length) {
      openMatch(data.matches.at(-1).key);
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
    askAgentWithPrompt(`我想看看${row.shop} ${row.earliest} 的${row.product}拼单，加入的话怎么算？`);
  };

  actions.onclick = event => {
    const starter = event.target.closest('[data-starter]');
    if (starter) {
      askAgentWithPrompt(starter.dataset.starter);
      return;
    }
    if (event.target.closest('[data-pickup-claim]')) {
      askAgentWithPrompt('这单我来帮忙拿');
      return;
    }
    onCardClick(event);
  };

  chatForm.onsubmit = event => {
    event.preventDefault();
    const text = chatForm.elements.text.value;
    if (!text.trim()) return;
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
