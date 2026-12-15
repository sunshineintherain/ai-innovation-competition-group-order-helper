/* 竞赛演示模式：评委用的「场景控制台」。
   只在 GET /api/demo/session 返回 enabled:true 时挂载；所有写操作都走 POST /api/demo/...，
   服务器返回什么就显示什么，绝不自行编造金额或结果。 */

const OPERATIONS = [
  {type:'partner-leaves', label:'搭档退出', labelEn:'Partner leaves', fields:['participant']},
  {type:'product-sold-out', label:'商品售罄', labelEn:'Product sold out', fields:['merchant','item']},
  {type:'stock-reduced', label:'商品库存减少', labelEn:'Product stock reduced', fields:['merchant','item','stock']},
  {type:'price-increases', label:'价格上涨', labelEn:'Price increases', fields:['merchant','item','price']},
  {type:'delivery-fee-changes', label:'配送费变化', labelEn:'Delivery fee changes', fields:['merchant','fee']},
  {type:'new-partner-joins', label:'新搭档加入等待列表', labelEn:'New partner joins waiting list', fields:['merchant','item','qty','time']},
  {type:'pickup-window-changes', label:'取餐时段变化', labelEn:'Pickup window changes', fields:['merchant','slots']},
  {type:'promotion-expires', label:'优惠到期', labelEn:'Promotion expires', fields:['merchant','offer']},
  {type:'store-becomes-unavailable', label:'店铺暂不可用', labelEn:'Store becomes unavailable', fields:['merchant']},
  {type:'reset-scenario', label:'重置场景', labelEn:'Reset scenario', fields:[]},
];

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_STOCK = 999;
const MAX_QTY = 20;
const MAX_PRICE = 999;
const MAX_FEE = 99;
const MAX_SLOTS = 8;

export async function mountDemoConsole(container, {api, esc, rm, onChanged, session}) {
  let state = session ?? null;
  let globalError = '';
  // 每次重渲染都会重建 <details>，折叠状态要自己记住，否则事件一触发面板就自己合上了。
  let panelOpen = false;
  const values = {};
  const errors = {};

  const english = document.documentElement.lang === 'en';
  const root = document.createElement('section');
  root.className = 'demo-console';
  root.setAttribute('aria-label', '演示场景控制台');
  container.replaceChildren(root);

  const merchants = () => state?.merchants ?? [];
  const isAdmin = () => !!state?.isAdmin;
  const currentSpace = () => state?.space ?? null;
  const merchantById = id => merchants().find(shop => shop.id === id);
  const slotsOf = shop => shop?.slots ?? shop?.pickupSlots ?? [];

  function options(list, selected) {
    return '<option value="">请选择</option>' + list.map(item =>
      `<option value="${esc(item.value)}"${item.value === selected ? ' selected' : ''}>${esc(item.label)}</option>`).join('');
  }

  function fieldHtml(op) {
    const value = values[op.type] ?? {};
    const shop = merchantById(value.merchantId);
    const parts = [];
    for (const field of op.fields) {
      if (field === 'participant') {
        const people = (state?.participants ?? []).map(person => ({
          value: person.requestId,
          label: [person.alias, person.merchantId, person.itemId, person.time].filter(Boolean).join(' · '),
        }));
        parts.push(`<label>参与成员<select data-field="requestId">${options(people, value.requestId)}</select></label>`);
      } else if (field === 'merchant') {
        parts.push(`<label>店铺<select data-field="merchantId">${options(merchants().map(item => ({value: item.id, label: item.name})), value.merchantId)}</select></label>`);
      } else if (field === 'item') {
        const items = (shop?.items ?? []).map(item => ({value: item.id, label: `${item.name} · ${rm(item.price)}`}));
        parts.push(`<label>商品<select data-field="itemId">${options(items, value.itemId)}</select></label>`);
      } else if (field === 'offer') {
        const offers = (shop?.offers ?? []).map(item => ({value: item.id, label: item.name}));
        parts.push(`<label>优惠<select data-field="offerId">${options(offers, value.offerId)}</select></label>`);
      } else if (field === 'stock') {
        parts.push(`<label>新库存（件）<input type="number" inputmode="numeric" data-field="stock" min="0" max="${MAX_STOCK}" step="1" value="${esc(value.stock ?? '')}"></label>`);
      } else if (field === 'price') {
        parts.push(`<label>新价格（RM）<input type="number" inputmode="decimal" data-field="price" min="0.01" max="${MAX_PRICE}" step="0.01" value="${esc(value.price ?? '')}"></label>`);
      } else if (field === 'fee') {
        parts.push(`<label>新配送费（RM）<input type="number" inputmode="decimal" data-field="fee" min="0" max="${MAX_FEE}" step="0.01" value="${esc(value.fee ?? '')}"></label>`);
      } else if (field === 'qty') {
        parts.push(`<label>数量（份）<input type="number" inputmode="numeric" data-field="qty" min="1" max="${MAX_QTY}" step="1" value="${esc(value.qty ?? '')}"></label>`);
      } else if (field === 'time') {
        const listId = `demo-slots-${op.type}`;
        parts.push(`<label>取货时间<input type="text" data-field="time" list="${listId}" value="${esc(value.time ?? '')}" placeholder="18:30">
          <datalist id="${listId}">${slotsOf(shop).map(slot => `<option value="${esc(slot)}"></option>`).join('')}</datalist></label>`);
      } else if (field === 'slots') {
        parts.push(`<label>新取餐时段（逗号分隔）<input type="text" data-field="slots" value="${esc(value.slots ?? '')}" placeholder="18:30,19:00"></label>`);
      }
    }
    return parts.join('');
  }

  function opHtml(op) {
    const error = errors[op.type] ?? '';
    return `<section class="demo-op" data-op="${esc(op.type)}">
      <h4><span>${esc(english ? op.labelEn : op.label)}</span></h4>
      <div class="demo-op-fields">${fieldHtml(op)}</div>
      <p class="demo-op-error" role="alert"${error ? '' : ' hidden'}>${esc(error)}</p>
      <button type="button" class="btn small solid" data-fire="${esc(op.type)}">触发 / Fire</button>
    </section>`;
  }

  function logHtml() {
    const events = state?.events ?? [];
    if (!events.length) return '<li class="demo-log-empty">还没有事件。</li>';
    return events.map(event => `<li><span class="demo-log-seq">#${esc(event.seq ?? '?')}</span>
      <b>${esc(event.type ?? '')}</b><span>${esc(event.summary ?? '')}</span>
      <small>${esc(event.at ?? '')}</small></li>`).join('');
  }

  function render() {
    if (!state?.enabled) {
      root.replaceChildren();
      return;
    }
    const space = currentSpace();
    const spaces = state?.spaces ?? [];
    root.innerHTML = `<details class="demo-console-panel"${panelOpen ? ' open' : ''}>
      <summary><span class="demo-console-title">${english ? 'Scenario Controls' : '演示场景控制台'}</span></summary>
      <div class="demo-console-body">
        <p class="demo-console-error" role="alert" data-console-error${globalError ? '' : ' hidden'}>${esc(globalError)}</p>
        <div class="demo-space">
          <div class="demo-space-now">
            <span class="demo-space-label">当前空间 / Current space</span>
            <p class="demo-space-code">${esc(space?.code ?? '—')}</p>
            <p class="demo-space-meta">${esc(space?.label ?? '尚未加入空间')}
              ${space?.eventCount != null ? `· ${esc(space.eventCount)} 个事件` : ''}
              ${space?.participants?.length ? `· ${esc(space.participants.length)} 位成员` : ''}</p>
          </div>
          ${isAdmin() ? `<form class="demo-space-form" data-space-create>
            <label>空间名称<input type="text" data-space-label maxlength="40" placeholder="评委 A"></label>
            <button type="submit" class="btn small">创建空间 / Create</button>
          </form>` : ''}
          <form class="demo-space-form" data-space-enter>
            <label>空间代码 / Space code<input type="text" data-space-code required maxlength="6" autocomplete="off" placeholder="AB12CD"></label>
            <button type="submit" class="btn small">进入空间 / Enter</button>
          </form>
          ${space ? '<button type="button" class="btn small" data-space-leave>退出空间 / Leave space</button>' : ''}
          ${isAdmin() && spaces.length ? `<p class="demo-space-list">现有空间：${spaces.map(item =>
            `<span class="demo-space-chip">${esc(item.code)} · ${esc(item.label)}（${esc(item.participantCount ?? 0)} 人）</span>`).join('')}</p>` : ''}
          ${!isAdmin() ? '<p class="demo-console-note">事件由评委在控制台触发；你可以在这里看到空间代码与事件记录。</p>' : ''}
        </div>
        ${isAdmin() ? `<div class="demo-ops">${OPERATIONS.map(opHtml).join('')}</div>` : ''}
        <div class="demo-log">
          <h3>事件记录 / Event log</h3>
          <ul>${logHtml()}</ul>
        </div>
      </div>
    </details>`;
  }

  function setError(type, message) {
    errors[type] = message;
    const block = root.querySelector(`[data-op="${type}"]`);
    if (!block) return;
    block.outerHTML = opHtml(OPERATIONS.find(op => op.type === type));
  }

  function setGlobalError(message) {
    globalError = message;
    const node = root.querySelector('[data-console-error]');
    if (!node) return;
    node.textContent = message;
    node.hidden = !message;
  }

  function readValues() {
    const op = OPERATIONS.find(item => item.type === currentType);
    if (!op) return {};
    const value = values[op.type] ?? {};
    for (const field of op.fields) {
      const node = root.querySelector(`[data-op="${op.type}"] [data-field="${field}"]`);
      if (node) value[field] = node.value.trim();
    }
    values[op.type] = value;
    return value;
  }

  let currentType = null;

  function buildTarget(op, value) {
    const fail = message => ({error: message});
    if (op.fields.includes('participant') && !value.requestId) return fail('请先选择要退出的成员。');
    if (op.fields.includes('merchant') && !value.merchantId) return fail('请先选择店铺。');
    if (op.fields.includes('item') && !value.itemId) return fail('请先选择商品。');
    if (op.fields.includes('offer') && !value.offerId) return fail('请先选择优惠。');
    if (op.fields.includes('stock')) {
      const stock = Number(value.stock);
      if (!Number.isInteger(stock) || stock < 0 || stock > MAX_STOCK) return fail(`库存必须是 0–${MAX_STOCK} 之间的整数。`);
      return {merchantId: value.merchantId, itemId: value.itemId, stock};
    }
    if (op.fields.includes('price')) {
      const price = Number(value.price);
      if (!Number.isFinite(price) || price <= 0 || price > MAX_PRICE) return fail(`新价格必须大于 0 且不超过 RM${MAX_PRICE}。`);
      return {merchantId: value.merchantId, itemId: value.itemId, price: Math.round(price * 100)};
    }
    if (op.fields.includes('fee')) {
      const fee = Number(value.fee);
      if (!Number.isFinite(fee) || fee < 0 || fee > MAX_FEE) return fail(`配送费必须介于 RM0 与 RM${MAX_FEE} 之间。`);
      return {merchantId: value.merchantId, fee: Math.round(fee * 100)};
    }
    if (op.fields.includes('qty')) {
      const qty = Number(value.qty);
      if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return fail(`数量必须是 1–${MAX_QTY} 之间的整数。`);
      if (!TIME_PATTERN.test(value.time ?? '')) return fail('取货时间请使用 HH:MM 格式，例如 18:30。');
      return {merchantId: value.merchantId, itemId: value.itemId, qty, time: value.time};
    }
    if (op.fields.includes('slots')) {
      const slots = (value.slots ?? '').split(/[,，、\s]+/).filter(Boolean);
      if (!slots.length || slots.length > MAX_SLOTS) return fail(`请填写 1–${MAX_SLOTS} 个取餐时段。`);
      if (!slots.every(slot => TIME_PATTERN.test(slot))) return fail('取餐时段请使用 HH:MM 格式，例如 18:30,19:00。');
      return {merchantId: value.merchantId, slots};
    }
    if (op.fields.includes('merchant')) return {merchantId: value.merchantId};
    if (op.fields.includes('participant')) return {requestId: value.requestId};
    return {};
  }

  async function refresh() {
    try {
      state = await api('demo/session');
    } catch (error) {
      setGlobalError(error.message);
    }
    render();
  }

  let busy = false;
  function setBusy(next) {
    busy = next;
    root.querySelectorAll('button').forEach(btn => { btn.disabled = busy; });
  }

  async function fire(type) {
    if (busy) return;
    const op = OPERATIONS.find(item => item.type === type);
    if (!op) return;
    currentType = type;
    setGlobalError('');
    errors[type] = '';
    const value = readValues();
    const space = currentSpace();
    if (!space?.id) {
      setError(type, '请先创建或进入一个空间。');
      return;
    }
    const target = buildTarget(op, value);
    if (target.error) {
      setError(type, target.error);
      return;
    }
    setBusy(true);
    try {
      const payload = {type, target, ...(Number.isInteger(space.seq) ? {expectedSeq: space.seq} : {})};
      const result = await api(`demo/spaces/${encodeURIComponent(space.id)}/events`, payload);
      if (result && result.ok === false) {
        setError(type, result.reason || result.error || '服务器拒绝了这次事件。');
        return;
      }
      await refresh();
      await onChanged?.();
    } catch (error) {
      setError(type, error.reason || error.message);
    } finally {
      setBusy(false);
    }
  }

  async function createSpace(event) {
    event.preventDefault();
    if (busy) return;
    setGlobalError('');
    const label = root.querySelector('[data-space-label]')?.value.trim();
    if (!label) {
      setGlobalError('请先填写空间名称。');
      return;
    }
    setBusy(true);
    try {
      await api('demo/spaces', {label});
      await refresh();
      await onChanged?.();
    } catch (error) {
      setGlobalError(error.reason || error.message);
    } finally {
      setBusy(false);
    }
  }

  async function changeSpace(leave) {
    if (busy) return;
    setGlobalError('');
    setBusy(true);
    try {
      if (leave) await api('demo/leave', {});
      else await api('demo/enter', {code:root.querySelector('[data-space-code]').value.trim()});
      await refresh();
      await onChanged?.();
    } catch (error) {
      setGlobalError(error.reason || error.message);
    } finally {
      setBusy(false);
    }
  }

  root.addEventListener('toggle', event => {
    const panel = event.target;
    if (panel?.classList?.contains('demo-console-panel')) panelOpen = panel.open;
  }, true);

  root.addEventListener('click', event => {
    if (event.target.closest('[data-space-leave]')) return changeSpace(true);
    const trigger = event.target.closest('[data-fire]');
    if (!trigger) return;
    fire(trigger.dataset.fire);
  });

  root.addEventListener('change', event => {
    const field = event.target.closest('[data-field]');
    if (!field) return;
    const block = field.closest('[data-op]');
    if (!block) return;
    const op = OPERATIONS.find(item => item.type === block.dataset.op);
    if (!op) return;
    const value = values[op.type] ?? {};
    value[field.dataset.field] = field.value.trim();
    if (field.dataset.field === 'merchantId') {
      delete value.itemId;
      delete value.offerId;
    }
    values[op.type] = value;
    block.outerHTML = opHtml(op);
  });

  root.addEventListener('submit', event => {
    if (event.target.matches('[data-space-create]')) {
      event.preventDefault();
      createSpace(event);
      return;
    }
    if (event.target.matches('[data-space-enter]')) {
      event.preventDefault();
      changeSpace(false);
    }
  });

  if (!state) {
    try {
      state = await api('demo/session');
    } catch {
      state = {enabled: false};
    }
  }
  if (!state?.enabled) {
    root.replaceChildren();
    return null;
  }
  render();
  return {refresh, state: () => state};
}
