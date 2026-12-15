const workspace = document.querySelector('#workspace');
const notice = document.querySelector('#notice');
const language = document.querySelector('#language');
const escape = value => String(value ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const money = sen => 'RM ' + (Number(sen) / 100).toFixed(2);
let lang = 'en', view, busy = false, editingReqs = false, scenarioOpen = false, scValues = {};
// The server owns the task for each student. Only the UI language is tab-local.
const languageKey = 'competition.language';
try { if (sessionStorage.getItem(languageKey) === 'zh') lang = 'zh'; } catch {}
const t = (en, zh) => lang === 'en' ? en : zh;
const button = (op, label, value = '', primary = false, extraClass = '') =>
  `<button type="button" data-op="${escape(op)}" data-value="${escape(value)}" class="${[primary ? 'primary' : '', extraClass].filter(Boolean).join(' ')}">${escape(label)}</button>`;
const query = item => `1 ${item.product} at ${item.store} ${item.time}`;
const summary = item => `<h3>${escape(item.product)} × ${escape(item.quantity)}</h3>
  <p>${escape(item.store)} · ${escape(item.time)}</p>`;

function fieldLabel(key) {
  const map = {
    product: t('Product', '商品'),
    store: t('Store', '店铺'),
    merchant: t('Store', '店铺'),
    quantity: t('Quantity', '数量'),
    budget: t('Budget', '预算'),
    time: t('Pickup time', '取餐时间'),
    earliest: t('Earliest pickup', '最早取餐'),
    deadline: t('Deadline', '最晚时间'),
    addons: t('Add-ons', '加购'),
    acceptAddons: t('Add-ons', '加购偏好'),
    noStoreChanges: t('No store changes', '不换店'),
    pickupPoint: t('Pickup point', '取餐点')
  };
  return map[key] ?? String(key ?? '');
}

function formatChangeValue(field, val) {
  if (val == null || val === '') return t('None', '无');
  if (field === 'budget' && typeof val === 'number') return money(val);
  if (typeof val === 'boolean') return val ? t('Yes', '是') : t('No', '否');
  return String(val);
}

function formatChangeItem(ch) {
  if (typeof ch === 'string') return ch;
  if (!ch || typeof ch !== 'object') return '';
  const field = fieldLabel(ch.field ?? ch.key ?? '');
  const hasFromTo = ch.from != null || ch.to != null;
  const transition = hasFromTo
    ? `${formatChangeValue(ch.field, ch.from)} → ${formatChangeValue(ch.field, ch.to)}`
    : (ch.description ?? ch.label ?? '');
  const status = ch.requiresApproval || ch.approvalRequired
    ? t('needs approval', '需要批准')
    : t('allowed', '已允许');
  return `${field}${transition ? ': ' + transition : ''} (${status})`;
}

function formatRejection(rej) {
  if (!rej) return '';
  if (rej.strategy === 'cross_store') return t('No store changes', '不换店');
  if (rej.strategy === 'addon') return rej.item ? t('No add-on: ', '不加购：') + rej.item : t('No add-ons', '不加购');
  if (rej.strategy === 'later_pickup') return t('No later pickup', '不延后取餐');
  return String(rej.id ?? rej.strategy ?? '');
}

function requirementPills(r) {
  if (!r) return [];
  const {levels = {}} = r;
  const pills = [];
  const add = (field, label, softOverride) => {
    const soft = softOverride !== undefined
      ? softOverride
      : (levels[field] === 'soft' || (field === 'time' && levels[field] !== 'hard'));
    pills.push({field, label, soft, rejectionId: ''});
  };
  if (r.product) add('product', r.quantity != null ? `${r.product} × ${r.quantity}` : r.product);
  else if (r.quantity != null) add('quantity', t('Quantity ', '数量 ') + r.quantity);
  if (r.merchant) add('merchant', r.merchant, levels.merchant === 'soft' && !r.noStoreChanges);
  if (r.budget != null) add('budget', t('Budget ≤ ', '预算 ≤ ') + money(r.budget));
  if (r.time) add('time', (levels.time === 'hard' ? t('Exactly ', '固定 ') : t('Ideal ', '理想 ')) + r.time);
  if (r.earliest) add('earliest', (r.exclusiveEarliest ? t('After ', '晚于 ') : t('From ', '最早 ')) + r.earliest);
  if (r.deadline) add('deadline', (r.exclusiveDeadline ? t('Before ', '早于 ') : t('By ', '最晚 ')) + r.deadline);
  if (r.sugar === 'none') add('sugar', t('Sugar-free', '无糖'));
  if (r.acceptAddons === false) add('acceptAddons', t('No add-ons', '不加购'));
  if (r.noStoreChanges) add('noStoreChanges', t('No store changes', '不换店'));
  if (Array.isArray(r.rejections)) {
    for (const rej of r.rejections) {
      if (!rej?.id) continue;
      if (rej.strategy === 'cross_store' && r.noStoreChanges) continue;
      if (rej.strategy === 'addon' && !rej.item && r.acceptAddons === false) continue;
      pills.push({field: '', label: formatRejection(rej), soft: false, rejectionId: rej.id});
    }
  }
  return pills;
}

function shopProducts(shops, selectedMerchant) {
  const list = [];
  const seen = new Set();
  const source = selectedMerchant
    ? shops.filter(s => s.name === selectedMerchant)
    : shops;
  for (const shop of source) {
    for (const item of (shop.items ?? [])) {
      if (!seen.has(item.name)) {
        seen.add(item.name);
        list.push(item.name);
      }
    }
  }
  return list;
}

function renderReqForm(r, shops) {
  const cur = r ?? {};
  const selectedMerchant = cur.merchant ?? '';
  const products = shopProducts(shops ?? [], selectedMerchant);
  const selectedProduct = cur.product ?? '';
  if (selectedProduct && !products.includes(selectedProduct)) products.unshift(selectedProduct);
  const budgetVal = cur.budget != null ? (cur.budget / 100).toFixed(2) : '';
  const timeLevel = cur.levels?.time === 'hard' ? 'hard' : 'soft';
  return `<form class="req-form" data-form="requirements">
    <div class="req-form-grid">
      <label class="req-field"><span>${escape(t('Store', '店铺'))}</span>
        <select name="merchant">
          <option value="">${escape(t('Any store', '不限店铺'))}</option>
          ${(shops ?? []).map(s => `<option value="${escape(s.name)}" ${s.name === selectedMerchant ? 'selected' : ''}>${escape(s.name)}</option>`).join('')}
        </select>
      </label>
      <label class="req-field"><span>${escape(t('Product', '商品'))}</span>
        <select name="product">
          <option value="">${escape(t('Any item', '不限商品'))}</option>
          ${products.map(p => `<option value="${escape(p)}" ${p === selectedProduct ? 'selected' : ''}>${escape(p)}</option>`).join('')}
        </select>
      </label>
      <label class="req-field"><span>${escape(t('Quantity', '数量'))}</span>
        <input type="number" name="quantity" min="1" max="20" step="1" placeholder="1" value="${cur.quantity != null ? escape(cur.quantity) : ''}">
      </label>
      <label class="req-field"><span>${escape(t('Budget (RM)', '预算 (RM)'))}</span>
        <input type="number" name="budget" min="0" step="0.50" placeholder="12.00" value="${escape(budgetVal)}">
      </label>
      <label class="req-field"><span>${escape(t('Preferred pickup', '理想取餐时间'))}</span>
        <input type="time" name="time" value="${escape(cur.time ?? '')}">
      </label>
      <label class="req-field"><span>${escape(t('Time priority', '时间要求'))}</span>
        <select name="timeLevel">
          <option value="soft" ${timeLevel === 'soft' ? 'selected' : ''}>${escape(t('Flexible', '灵活偏好'))}</option>
          <option value="hard" ${timeLevel === 'hard' ? 'selected' : ''}>${escape(t('Exact', '固定时间'))}</option>
        </select>
      </label>
      <label class="req-field"><span>${escape(t('Earliest pickup', '最早取餐'))}</span>
        <input type="time" name="earliest" value="${escape(cur.earliest ?? '')}">
      </label>
      <label class="req-field"><span>${escape(t('Latest cutoff', '最晚取餐'))}</span>
        <input type="time" name="deadline" value="${escape(cur.deadline ?? '')}">
      </label>
    </div>
    <div class="req-checks">
      <label class="req-check"><input type="checkbox" name="noAddons" ${cur.acceptAddons === false ? 'checked' : ''}><span>${escape(t('No add-ons', '不加购'))}</span></label>
      <label class="req-check"><input type="checkbox" name="noStoreChanges" ${cur.noStoreChanges ? 'checked' : ''}><span>${escape(t('No store changes', '不换店'))}</span></label>
    </div>
    <div class="actions req-form-actions">
      <button type="submit" class="primary">${escape(t('Save requirements', '保存要求'))}</button>
      <button type="button" data-op="cancel_edit_reqs">${escape(t('Cancel', '取消'))}</button>
    </div>
  </form>`;
}

function requirementsSection(r, shops) {
  const pills = requirementPills(r);
  if (!pills.length && !editingReqs) {
    return `<div class="requirements-launcher">
      <button type="button" class="btn-sm" data-op="toggle_edit_reqs">${escape(t('Set My Requirements', '设置我的要求'))}</button>
    </div>`;
  }
  const title = t('My Requirements', '我的要求');
  const required = pills.filter(p => !p.soft);
  const flexible = pills.filter(p => p.soft);
  const renderPill = p => `<span class="req-pill${p.soft ? ' soft' : ''}">
    <span>${escape(p.label)}</span>
    <button type="button" class="pill-remove" data-op="remove_req" data-field="${escape(p.field)}" data-rejection-id="${escape(p.rejectionId)}" aria-label="${escape(t('Remove ', '移除 ') + p.label)}">×</button>
  </span>`;
  const renderGroup = (label, list) => list.length
    ? `<div class="req-group"><span class="req-group-label">${escape(label)}</span><div class="req-pills">${list.map(renderPill).join('')}</div></div>`
    : '';
  const canUndo = Array.isArray(r?.undo?.undoable) && r.undo.undoable.length > 0;
  const canRedo = Array.isArray(r?.undo?.redoable) && r.undo.redoable.length > 0;
  return `<section class="requirements" aria-label="${escape(title)}">
    <div class="row req-header">
      <h3>${escape(title)}</h3>
      <div class="actions req-actions">
        ${canUndo ? `<button type="button" class="btn-sm" data-op="req_undo">${escape(t('Undo', '撤销'))}</button>` : ''}
        ${canRedo ? `<button type="button" class="btn-sm" data-op="req_redo">${escape(t('Redo', '重做'))}</button>` : ''}
        <button type="button" class="btn-sm" data-op="toggle_edit_reqs" aria-expanded="${editingReqs ? 'true' : 'false'}">${escape(editingReqs ? t('Close', '收起') : t('Edit', '编辑'))}</button>
        ${pills.length ? `<button type="button" class="btn-sm" data-op="chat" data-value="${escape(t('New task', '新任务'))}">${escape(t('New task', '新任务'))}</button>` : ''}
      </div>
    </div>
    ${renderGroup(t('Required', '必须满足'), required)}
    ${renderGroup(t('Flexible', '灵活偏好'), flexible)}
    ${editingReqs ? renderReqForm(r, shops) : ''}
  </section>`;
}

function constraintItems(r) {
  if (!r) return [];
  const items = [];
  if (r.product) items.push(r.product + ' × ' + (r.quantity ?? 1));
  else if (r.quantity) items.push(t('Quantity ','数量 ') + r.quantity);
  if (r.merchant) items.push(r.merchant + (r.levels?.merchant === 'soft' && !r.noStoreChanges ? t(' (or other stores)','（可换店）') : ''));
  if (r.budget != null) items.push(t('Budget ≤ ','预算 ≤ ') + money(r.budget));
  if (r.time) items.push((r.levels?.time === 'hard' ? t('Exactly ','固定 ') : t('Ideal ','理想 ')) + r.time);
  if (r.earliest) items.push((r.exclusiveEarliest ? t('After ','晚于 ') : t('From ','最早 ')) + r.earliest);
  if (r.deadline) items.push((r.exclusiveDeadline ? t('Before ','早于 ') : t('By ','最晚 ')) + r.deadline);
  if (r.acceptAddons === true) items.push(t('Snacks allowed','允许加购小食'));
  else if (r.acceptAddons === false) items.push(t('No add-ons','不加购'));
  if (r.noStoreChanges) items.push(t('No store changes','不换店'));
  return items;
}

function matchLabel(plan, feasible) {
  if (!plan || feasible === false) return t('No match','无匹配');
  if (plan.type === 'join' || plan.matchingStatus === 'joinable') return t('Matched','可匹配');
  return t('Matched · Waiting for partner','可匹配 · 等待拼单');
}

function conflictText(conflicts) {
  const code = conflicts?.[0]?.code;
  if (code === 'no_verified_later_pickup') return t('No later pickup slot in that window.','该延后时段内暂无可用取餐档期。');
  if (code === 'no_verified_other_store') return t('No other store carries a matching item right now.','目前没有其他店铺提供同款可匹配商品。');
  if (code === 'no_verified_snack') return t('No verified snack add-on makes this order cheaper right now.','当前暂无可核验的加购小食能进一步省钱。');
  if (code === 'budget') return t('Still outside the preview budget.','仍超出试算预算。');
  if (code === 'stock') return t('Insufficient stock for this preview.','当前库存不足。');
  return t('No matching option under this preview.','此试算条件下暂无可匹配方案。');
}

function previewDiff(p) {
  const parts = [];
  const orig = p.originalRequirements ?? p.originalPrefs ?? view?.prefs ?? view?.requirements ?? {};
  const next = p.requirements ?? p.prefs ?? {};
  const kind = p.scenario?.kind ?? p.kind;
  const beforePlan = p.before && p.feasibleBefore !== false ? p.before : null;
  const afterPlan = p.after && p.feasibleAfter !== false ? p.after : null;
  if (orig.budget !== next.budget && next.budget != null) {
    parts.push(t('Budget ','预算 ') + (orig.budget != null ? money(orig.budget) + ' → ' : '') + money(next.budget));
  }
  if (orig.deadline !== next.deadline && next.deadline) {
    parts.push(t('Deadline ','最晚 ') + (orig.deadline ? orig.deadline + ' → ' : '') + next.deadline);
  }
  if (kind === 'allow_store') parts.push(t('Other stores allowed','允许换店'));
  if (kind === 'allow_snack') parts.push(t('Snack add-ons allowed','允许加购小食'));
  const delta = p.deltaPay ?? (beforePlan?.pay != null && afterPlan?.pay != null ? afterPlan.pay - beforePlan.pay : null);
  if (beforePlan && afterPlan && delta != null) {
    if (delta < 0) parts.push(t('Save ','省 ') + money(-delta));
    else if (delta > 0) parts.push('+' + money(delta));
    else parts.push(t('Same price','价格不变'));
  } else if (!beforePlan && afterPlan) {
    parts.push(t('Unlocks a match','解锁可匹配方案'));
  } else if (beforePlan && !afterPlan) {
    parts.push(t('No match under preview','试算条件无匹配'));
  }
  if (beforePlan?.time && afterPlan?.time && beforePlan.time !== afterPlan.time) {
    parts.push(`${beforePlan.time} → ${afterPlan.time}`);
  }
  return parts;
}

function previewColumn(heading, reqs, plan, conflicts, isAfter, feasible) {
  const activePlan = plan && feasible !== false ? plan : null;
  const items = constraintItems(reqs);
  const amount = activePlan?.pay != null ? money(activePlan.pay) : (activePlan ? t('Below minimum','未满起送') : '—');
  const time = activePlan?.time ?? reqs?.deadline ?? reqs?.time ?? '—';
  const addons = activePlan?.addons?.length
    ? `<p class="muted">${t('Add-ons','加购')} · ${escape(activePlan.addons.map(a => `${a.name} × ${a.qty}`).join(', '))}</p>`
    : '';
  const tagClass = !activePlan ? 'tag nomatch' : 'tag';
  return `<div class="preview-col${isAfter ? ' after' : ''}">
    <div class="row"><h4>${escape(heading)}</h4><span class="${tagClass}">${escape(matchLabel(plan, feasible))}</span></div>
    ${items.length ? `<p class="muted">${escape(items.join(' · '))}</p>` : ''}
    <dl class="preview-facts">
      <div><dt>${t('Status','匹配状态')}</dt><dd>${escape(matchLabel(plan, feasible))}</dd></div>
      <div><dt>${t('Amount','金额')}</dt><dd><strong>${escape(amount)}</strong></dd></div>
      <div><dt>${t('Time','时间')}</dt><dd>${escape(time)}</dd></div>
      ${activePlan?.store ? `<div><dt>${t('Order','方案')}</dt><dd>${escape(activePlan.product)} × ${escape(activePlan.quantity ?? 1)} · ${escape(activePlan.store)}</dd></div>` : ''}
    </dl>
    ${addons}
    ${!activePlan && conflicts ? `<p class="muted">${escape(conflictText(conflicts))}</p>` : ''}</div>`;
}

function previewCard(p) {
  if (!p) return '';
  const title = t('What-if comparison','假设试算对比');
  const scenario = p.scenario?.kind;
  const previewLabel = ({
    partner_leaves:t('If the partner leaves','如果伙伴退出'),
    earlier_pickup:t('Earlier pickup','提前取餐'),
    no_addons:t('Without add-ons','不加购')
  })[scenario];
  const diff = previewDiff(p);
  return `<section class="preview" aria-label="${title}">
    <div class="row"><h3>${title}</h3><span class="tag draft">${t('Preview only · No order placed','仅试算 · 未提交订单')}</span></div>
    ${previewLabel ? '<h4>'+escape(previewLabel)+'</h4>' : ''}
    <p class="muted">${scenario === 'partner_leaves' ? t('Read-only simulation. Your partner and order are unchanged.','仅供试算，伙伴和订单均未改变。') : t('Applying changes updates your requirements only. Orders stay unchanged.','应用只更新要求，不会改变订单。')}</p>
    ${diff.length ? `<p class="preview-delta"><b>${t('Changes','差异')}</b> · ${escape(diff.join(' · '))}</p>` : ''}
    <div class="preview-grid">
      ${previewColumn(t('Original','原方案'), p.originalRequirements ?? p.originalPrefs ?? view.prefs ?? view.requirements, p.before, null, false, p.feasibleBefore)}
      ${previewColumn(t('Preview','试算方案'), p.requirements ?? p.prefs, p.after, p.conflicts, true, p.feasibleAfter)}
    </div>
    <div class="actions">
      ${scenario === 'partner_leaves' ? '' : button('apply_preview', t('Apply Changes','应用调整'), p.id ?? '', true)}
      ${button('keep_original', t('Keep Original','保留原方案'), p.id ?? '', false)}
    </div></section>`;
}

// This reflects the last server result, never the presence of a configured provider.
let offline = false;
// The server stores structured summaries only. Retry needs the original wording in this tab.
const retryText = new Map();
function agentLabel() {
  const {status, reason} = view?.agent ?? {};
  if (status === 'ready') return t('Live AI Agent · Last request', '实时 AI 助手 · 上轮已调用模型');
  if (status === 'fallback') {
    const why = ({
      timeout:t('Model timed out','模型响应超时'),
      limit:t('Usage limit reached','已达到用量上限'),
      unavailable:t('Temporarily unavailable','模型暂不可用')
    })[reason] ?? t('Model unavailable','模型不可用');
    return why + ' · ' + t('Using offline fallback', '已切换到离线解析');
  }
  if (status === 'offline') return t('Offline mode · Rule-based parser', '离线模式 · 规则解析');
  return t('Guest demo · No AI request yet', '访客演示 · 尚未请求模型');
}

function impactSummary(impact) {
  if (!impact) return '';
  const cost = value => Number.isSafeInteger(value) ? money(value) : t('Unavailable','暂不可比');
  const entries = [
    [t('Your solo cost','你的单买金额'), cost(impact.soloPay)],
    [t('Your share','你的应付'), cost(impact.pay)],
    [t('Your savings','你的节省'), cost(impact.saving) + (Number.isFinite(impact.savingsPercent) ? ' (' + impact.savingsPercent.toFixed(2) + '%)' : '')],
    [t('Group cost','全团合计'), cost(impact.groupPay)],
    [t('Group savings','全团节省'), cost(impact.groupSavings)],
    [t('Shared delivery fee','全团配送费'), cost(impact.fee)],
    [t('Group discounts','全团优惠'), cost(impact.discount)],
    [t('Participants','参与人数'), impact.participants],
  ];
  return '<dl class="decision-metrics">' + entries.map(([label,value]) =>
    '<div><dt>' + escape(label) + '</dt><dd>' + escape(value) + '</dd></div>').join('') + '</dl>';
}

function renderExecution(exec, isBusy) {
  if (isBusy) {
    return `<section class="execution pending" role="status" aria-live="polite">
      <span class="exec-dot" aria-hidden="true"></span>
      <span>${escape(t('Processing…', '正在处理…'))}</span>
    </section>`;
  }
  const events = exec?.events;
  if (!Array.isArray(events) || !events.length) return '';
  const collapsed = new Map();
  for (const ev of events) {
    if (!ev?.stage) continue;
    collapsed.set(ev.stage, ev);
  }
  const rows = [...collapsed.values()];
  if (!rows.length) return '';
  const stageName = (stage, status) => {
    const done = status === 'done';
    return ({
      understanding: done ? t('Parsed requirements', '已解析要求') : t('Parsing requirements', '正在解析要求'),
      checking_stores: done ? t('Checked stores', '已核查店铺') : t('Checking stores', '正在核查店铺'),
      finding_partners: done ? t('Checked partners', '已查找伙伴') : t('Checking partners', '正在查找伙伴'),
      calculating_prices: done ? t('Calculated prices', '已核算价格') : t('Calculating prices', '正在核算价格'),
      comparing_alternatives: done ? t('Compared options', '已比较方案') : t('Comparing options', '正在比较方案'),
      waiting_for_approval: t('Waiting for your approval', '等待你的批准'),
    }[stage] ?? String(stage ?? ''));
  };
  const formatFacts = (stage, facts) => {
    if (!facts || typeof facts !== 'object') return '';
    const parts = [];
    const stores = facts.checkedStores ?? facts.storesChecked;
    if (Number.isSafeInteger(stores) && stores >= 0) {
      parts.push(t(`${stores} ${stores === 1 ? 'store' : 'stores'} checked`, `已核查 ${stores} 家店铺`));
    }
    const compared = facts.comparedOptions ?? facts.validOptions ?? facts.totalCandidates;
    if (Number.isSafeInteger(compared) && compared >= 0) {
      parts.push(t(`${compared} valid ${compared === 1 ? 'option' : 'options'} compared`, `已比较 ${compared} 个有效方案`));
    }
    return parts.join(' · ');
  };
  return `<section class="execution" role="status" aria-live="polite">
    <div class="exec-head">
      <span class="exec-mode">${escape(t('Agent activity · Verified pricing engine', '助手动态 · 实际计价引擎'))}</span>
    </div>
    <ul class="exec-list">${rows.map(ev => {
      const factsText = formatFacts(ev.stage, ev.facts);
      return `<li><span class="exec-stage">${escape(stageName(ev.stage, ev.status))}</span>${factsText ? `<span class="exec-facts">${escape(factsText)}</span>` : ''}</li>`;
    }).join('')}</ul>
  </section>`;
}

function setBusyExecution(isBusy) {
  const slot = workspace.querySelector('#execution-slot');
  if (slot) slot.innerHTML = renderExecution(view?.execution, isBusy);
}

function renderRankingBar(quotes, comparison, reqs) {
  if (view.preview) return '';
  if (!quotes.length && !comparison) return '';
  const active = comparison?.ranking ?? reqs?.ranking ?? 'preserve';
  const recCount = quotes.filter(q => q.role === 'recommended').length || (quotes.length > 0 ? 1 : 0);
  const altCount = Math.max(0, quotes.length - recCount);
  const total = comparison?.totalCandidates ?? quotes.length;
  const summaryText = quotes.length === 0
    ? t(`0 valid options (from ${total} checked)`, `0 个有效方案（共检查 ${total} 个）`)
    : altCount > 0
      ? t(`${recCount} recommended + ${altCount} ${altCount === 1 ? 'alternative' : 'alternatives'} (from ${total} valid ${total === 1 ? 'option' : 'options'})`,
          `${recCount} 个主推 + ${altCount} 个备选（共比较 ${total} 个有效方案）`)
      : t(`${recCount} recommended (from ${total} valid ${total === 1 ? 'option' : 'options'})`,
          `${recCount} 个主推（共比较 ${total} 个有效方案）`);
  const options = [
    {id: 'preserve', label: t('Best Match', '最佳匹配')},
    {id: 'price', label: t('Lowest Price', '最低价格')},
    {id: 'earliest', label: t('Earliest Pickup', '最早取餐')},
    {id: 'fast', label: t('Fastest Match', '最快成团')}
  ];
  return `<div class="ranking-wrap">
    <div class="ranking-bar" role="group" aria-label="${escape(t('Rank options', '排序方式'))}">
      ${options.map(opt => `<button type="button" class="rank-btn${active === opt.id ? ' active' : ''}" data-op="rank" data-value="${opt.id}" aria-pressed="${active === opt.id ? 'true' : 'false'}">${escape(opt.label)}</button>`).join('')}
    </div>
    <p class="ranking-summary muted">${escape(summaryText)}</p>
  </div>`;
}

function localizedReason(q, d, join, sav) {
  if (lang === 'en') {
    if (d.reason) return d.reason;
    const parts = [];
    parts.push(join ? 'Joinable group available now' : 'Starts a new group at your pickup slot');
    if (sav > 0) parts.push(`saves ${money(sav)} vs solo`);
    if (d.waitingMinutes === 0) parts.push('no extra wait');
    else if (d.waitingMinutes > 0) parts.push(`+${d.waitingMinutes} min wait`);
    if (!d.changesRequired?.length) parts.push('preserves all your requirements');
    return parts.join('; ') + '.';
  }
  const parts = [];
  if (d.requiresApproval || d.matchingStatus === 'needs_approval') {
    parts.push('需先批准条件调整后才可下单');
  } else if (join) {
    parts.push('已有可立即加入的拼单');
  } else {
    parts.push('需发起新拼单并等待伙伴加入');
  }
  const groupPrice = d.groupPrice ?? (join ? q.pay : null);
  if (groupPrice != null) parts.push(`拼单价 ${money(groupPrice)}`);
  else if (q.pay != null) parts.push(`预计分摊 ${money(q.pay)}`);
  if (sav > 0) parts.push(`比单买省 ${money(sav)}`);
  if (d.waitingMinutes === 0) parts.push('无需额外等待');
  else if (d.waitingMinutes > 0) parts.push(`需多等 ${d.waitingMinutes} 分钟`);
  if (!d.changesRequired?.length) parts.push('完整保留你的要求');
  else parts.push(`需调整 ${d.changesRequired.length} 项条件`);
  return parts.join('，') + '。';
}

function quote(q, idx) {
  const d = q.decision ?? {};
  const isRec = q.role ? q.role === 'recommended' : idx === 0;
  const altNum = q.rankIndex != null && q.rankIndex > 0 ? q.rankIndex : idx;
  const roleLabel = isRec ? t('Recommended', '主推方案') : t(`Alternative ${altNum}`, `备选方案 ${altNum}`);
  const join = q.type === 'join' || d.matchingStatus === 'joinable';
  const addons = q.addons?.length ? q.addons : (d.addons ?? []);
  const soloPrice = d.soloPrice ?? q.soloPay;
  const soloText = soloPrice != null
    ? money(soloPrice)
    : (q.underMinimum ? t('Below minimum', '未满起送') : t('N/A', '无'));
  const groupPrice = d.groupPrice ?? (join ? q.pay : null);
  const groupText = groupPrice != null
    ? money(groupPrice)
    : `${t('Waiting for partner', '待拼单')}${q.pay != null ? ` (${money(q.pay)})` : ''}`;
  const sav = d.savings != null ? d.savings : (q.saving ?? null);
  const savText = sav != null
    ? (sav > 0 ? `${t('Save', '省')} ${money(sav)}` : money(0))
    : '—';
  const waitText = d.waitingMinutes != null
    ? (d.waitingMinutes === 0 ? t('0 min', '0 分钟') : t(`+${d.waitingMinutes} min`, `多等 ${d.waitingMinutes} 分钟`))
    : '—';
  const statusText = (d.requiresApproval || d.matchingStatus === 'needs_approval')
    ? t('Needs approval', '需要批准调整')
    : (join ? t('Available to join · Host approval required', '可申请加入 · 需发起人确认') : t('Waiting for partner', '等待伙伴加入'));
  const preserved = Array.isArray(d.requirementsPreserved) ? d.requirementsPreserved : [];
  const changes = Array.isArray(d.changesRequired) ? d.changesRequired : [];
  const reqMerchant = view?.requirements?.merchant;
  const separateStore = reqMerchant && q.store && q.store.toLowerCase() !== reqMerchant.toLowerCase();
  const reasonText = localizedReason(q, d, join, sav);
  const addonLine = addons.length
    ? `<p class="muted quote-addons"><b>${escape(t('Add-ons', '加购'))}</b> · ${escape(addons.map(a => `${a.name} × ${a.qty}${a.unitPrice != null ? ' (' + money(a.unitPrice) + ')' : ''}`).join(', '))}</p>`
    : '';
  return `<article class="card quote-card ${isRec ? 'recommended' : 'alternative'}">
    <div class="row quote-badges">
      <span class="tag ${isRec ? 'role-rec' : 'role-alt'}">${escape(roleLabel)}</span>
      ${q.appliedOffer ? `<span class="tag offer">${escape(q.appliedOffer)}</span>` : ''}
      ${separateStore ? `<span class="tag warn">${escape(t('Separate store checkout', '跨店方案需单独结算'))}</span>` : ''}
    </div>
    <div class="quote-title">
      <h3>${escape(q.product)} × ${escape(q.quantity)}</h3>
      <p class="muted">${escape(q.store)} · ${escape(q.time)} · ${escape(q.point)}${join && q.partner ? ' · ' + escape(q.partner) : ''}</p>
    </div>
    ${addonLine}
    <dl class="decision-metrics">
      <div><dt>${escape(t('Solo price', '原价'))}</dt><dd>${escape(soloText)}</dd></div>
      <div><dt>${escape(t('Group price', '拼单价'))}</dt><dd><strong>${escape(groupText)}</strong></dd></div>
      <div><dt>${escape(t('Quoted savings', '报价节省'))}</dt><dd class="${sav > 0 ? 'metric-save' : ''}">${escape(savText)}</dd></div>
      <div><dt>${escape(t('Extra wait', '额外等待'))}</dt><dd>${escape(waitText)}</dd></div>
      <div class="metric-wide"><dt>${escape(t('Match status', '匹配状态'))}</dt><dd>${escape(statusText)}</dd></div>
    </dl>
    <div class="quote-meta">
      <p><b>${escape(t('Preserved conditions', '保留条件'))}:</b> ${preserved.length ? escape(preserved.map(fieldLabel).join(' · ')) : escape(t('Core request', '核心需求'))}</p>
      <p><b>${escape(t('Changes required', '需要改变'))}:</b> ${changes.length ? escape(changes.map(formatChangeItem).filter(Boolean).join('; ')) : escape(t('None', '无需调整'))}</p>
      <p><b>${escape(t('Why recommended', '推荐理由'))}:</b> ${escape(reasonText)}</p>
    </div>
    ${q.underMinimum && q.minimum != null ? `<p class="muted">${escape(t('Group minimum', '团购起送金额'))} · ${money(q.minimum)}</p>` : ''}
    <div class="quote-action">
      ${button(join ? 'join' : 'start', join ? t('Request to join','申请加入') : t('Start group','发起拼单'), q.ref, isRec, isRec ? '' : 'alt-cta')}
    </div>
  </article>`;
}

function renderProposal(proposal) {
  if (!proposal || view.preview || view.quotes?.length > 0) return '';
  const d = proposal.decision ?? proposal;
  const changes = Array.isArray(d.changesRequired) ? d.changesRequired : [];
  const sav = d.savings ?? proposal.saving ?? null;
  const reasonText = localizedReason(proposal, d, d.matchingStatus === 'joinable', sav);
  const priceText = d.groupPrice != null
    ? money(d.groupPrice)
    : (proposal.pay != null ? money(proposal.pay) : '—');
  return `<section class="proposal-box" aria-label="${escape(t('Approval-required adjustment', '需批准的最小调整'))}">
    <div class="row">
      <h3>${escape(t('Minimal adjustment needing approval', '需批准的最小调整建议'))}</h3>
      <span class="tag draft">${escape(t('Needs approval · No order placed', '需要批准 · 未提交订单'))}</span>
    </div>
    ${proposal.product ? `<p class="proposal-title"><strong>${escape(proposal.product)} × ${escape(proposal.quantity ?? 1)}</strong> · ${escape(proposal.store ?? '')}${proposal.time ? ' · ' + escape(proposal.time) : ''}</p>` : ''}
    <dl class="decision-metrics">
      <div><dt>${escape(t('Estimated share', '预计分摊'))}</dt><dd><strong>${escape(priceText)}</strong></dd></div>
      <div><dt>${escape(t('Match status', '匹配状态'))}</dt><dd>${escape(t('Needs approval', '需要批准调整'))}</dd></div>
    </dl>
    <div class="quote-meta">
      <p><b>${escape(t('Changes required', '需要改变'))}:</b> ${changes.length ? escape(changes.map(formatChangeItem).filter(Boolean).join('; ')) : escape(t('Relax one constraint', '需放宽一项限制'))}</p>
      <p><b>${escape(t('Why suggested', '建议说明'))}:</b> ${escape(reasonText)}</p>
    </div>
    <p class="muted">${escape(t('Edit My Requirements or tell the assistant if you approve this adjustment.', '如同意此调整，请点击上方“编辑”修改要求，或在输入框中回复助手。'))}</p>
  </section>`;
}

function order(o) {
  const labels = {
    waiting:t('Waiting for a partner','等待拼单'),
    confirm:t('Review request','请确认申请'),
    pending:t('Waiting for host','等待发起人确认'),
    complete:t('Complete','已成单')
  };
  return `<article class="card"><div class="row"><span class="tag">${escape(labels[o.status])}</span>
    <strong>${o.pay == null ? '' : money(o.pay)}</strong></div>${summary(o)}
    <p class="muted">${escape(o.point)}${o.partner ? ' · ' + escape(o.partner) : ''}</p>
    ${o.status === 'complete' ? impactSummary(o.impact) + '<small>' + t('Simulated contact only. Switch students to see each side.', '仅模拟联系，可切换学生查看各自视角。') + '</small>' : ''}
    ${o.status === 'pending' && o.partner ? `<p>${t('Switch to','切换到')} ${escape(o.partner)} ${t('to confirm the group.','确认拼单。')}</p>` : ''}
    <div class="actions">${o.status === 'confirm' ? button('confirm',t('Confirm group','确认成单'),'',true) : ''}
    ${o.status !== 'complete' ? button('cancel',t('Cancel request','撤回请求')) : ''}</div></article>`;
}

function shopCard(shop) {
  return `<article class="panel"><h3>${escape(shop.name)}</h3>
    <p>${escape(shop.open)}–${escape(shop.close)} · ${escape(shop.point)}</p>
    <p class="muted">${t('Delivery','配送费')} ${money(shop.fee ?? 0)} · ${t('Minimum','起送')} ${money(shop.minimumSubtotal ?? 0)}</p>
    <p class="muted">${escape(shop.pickupSlots?.join(' · '))}</p>
    ${(shop.offers ?? []).map(offer=>`<p class="tag">${escape(offer.name ?? offer)}</p>`).join('')}
    ${shop.items.map(item=>`<button type="button" class="item" data-op="fill" data-value="${escape(query({product:item.name,store:shop.name,time:shop.pickupSlots?.[0] ?? ''}))}">
    <span>${escape(item.name)}<small>${escape(item.stock)} ${t('in stock','份库存')}</small></span><span>${money(item.price)} ＋</span></button>`).join('')}</article>`;
}

function scControlLabel(type) {
  const control = view?.scenarioControls?.controls?.find(c => c.id === type);
  if (control) return lang === 'zh' ? (control.labelZh || control.label) : control.label;
  const fallback = {
    'partner-leaves': t('Partner leaves', '伙伴退出'),
    'product-sold-out': t('Product sold out', '商品售罄'),
    'price-increases': t('Price increases', '价格上涨'),
    'new-partner-joins': t('New partner arrives', '新伙伴到达'),
    'promotion-expires': t('Promotion expires', '优惠到期'),
    'reset-scenario': t('Reset scenario', '重置场景')
  };
  return fallback[type] ?? String(type ?? '');
}

function matchShopByPref(merchants, prefMerchant) {
  if (!prefMerchant) return null;
  const low = String(prefMerchant).trim().toLowerCase();
  return merchants.find(m => m.id.toLowerCase() === low || m.name.toLowerCase() === low) ?? null;
}

function pickDefaultItem(shop, prefProduct, requireStock = true) {
  if (!shop?.items?.length) return null;
  if (prefProduct) {
    const low = String(prefProduct).trim().toLowerCase();
    const matched = shop.items.find(i => i.id.toLowerCase() === low || i.name.toLowerCase() === low);
    if (matched && (!requireStock || (matched.stock ?? 0) > 0)) return matched;
  }
  if (requireStock) {
    const inStock = shop.items.find(i => (i.stock ?? 0) > 0);
    if (inStock) return inStock;
  }
  return shop.items[0];
}

function scenarioControlsSection(sc, eventNotice) {
  if (!sc || !Array.isArray(sc.controls)) return '';
  const merchants = Array.isArray(sc.merchants) ? sc.merchants : [];
  const participants = Array.isArray(sc.participants) ? sc.participants : [];
  const events = Array.isArray(sc.events) ? sc.events : [];
  const prefs = view?.prefs ?? {};
  const prefShop = matchShopByPref(merchants, prefs.merchant);

  const renderControl = ctrl => {
    const id = ctrl.id;
    const label = lang === 'zh' ? (ctrl.labelZh || ctrl.label) : ctrl.label;
    const saved = scValues[id] ?? {};

    if (id === 'partner-leaves') {
      const peer = participants.find(p => !p.isCurrentStudent) ?? participants[0] ?? null;
      const selectedId = participants.some(p => p.requestId === saved.requestId)
        ? saved.requestId
        : (peer?.requestId ?? '');
      return `<div class="sc-card" data-sc-card="${id}">
        <label class="sc-field"><span>${escape(t('Waiting participant', '待拼单伙伴'))}</span>
          <select data-sc-control="${id}" data-sc-field="requestId" ${!participants.length ? 'disabled' : ''}>
            ${participants.length
              ? participants.map(p => `<option value="${escape(p.requestId)}" ${p.requestId === selectedId ? 'selected' : ''}>${escape(`${p.alias} · ${p.store} · ${p.product} × ${p.qty} (${p.time})`)}</option>`).join('')
              : `<option value="">${escape(t('No active partners', '暂无活跃伙伴'))}</option>`}
          </select>
        </label>
        <button type="button" data-sc-fire="${id}" ${!participants.length ? 'disabled' : ''}>${escape(label)}</button>
      </div>`;
    }

    if (id === 'product-sold-out') {
      const defaultShop = (prefShop && prefShop.items.some(i => (i.stock ?? 0) > 0))
        ? prefShop
        : (merchants.find(m => m.items.some(i => (i.stock ?? 0) > 0)) ?? prefShop ?? merchants[0] ?? null);
      const shop = merchants.find(m => m.id === saved.merchantId) ?? defaultShop;
      const items = shop?.items ?? [];
      const defaultItem = pickDefaultItem(shop, prefs.product, true);
      const item = items.find(i => i.id === saved.itemId) ?? defaultItem;
      return `<div class="sc-card" data-sc-card="${id}">
        <label class="sc-field"><span>${escape(t('Store', '店铺'))}</span>
          <select data-sc-control="${id}" data-sc-field="merchantId" ${!merchants.length ? 'disabled' : ''}>
            ${merchants.map(m => `<option value="${escape(m.id)}" ${m.id === shop?.id ? 'selected' : ''}>${escape(m.name)}</option>`).join('')}
          </select>
        </label>
        <label class="sc-field"><span>${escape(t('Item', '商品'))}</span>
          <select data-sc-control="${id}" data-sc-field="itemId" ${!items.length ? 'disabled' : ''}>
            ${items.map(i => `<option value="${escape(i.id)}" ${i.id === item?.id ? 'selected' : ''}>${escape(`${i.name} (${money(i.price)} · ${i.stock} ${t('in stock', '份库存')})`)}</option>`).join('')}
          </select>
        </label>
        <button type="button" data-sc-fire="${id}" ${!item ? 'disabled' : ''}>${escape(label)}</button>
      </div>`;
    }

    if (id === 'price-increases') {
      const defaultShop = prefShop ?? merchants[0] ?? null;
      const shop = merchants.find(m => m.id === saved.merchantId) ?? defaultShop;
      const items = shop?.items ?? [];
      const defaultItem = pickDefaultItem(shop, prefs.product, true);
      const item = items.find(i => i.id === saved.itemId) ?? defaultItem;
      const defaultPriceRm = item ? ((item.price + 200) / 100).toFixed(2) : '8.50';
      const savedNum = saved.priceRm !== undefined && saved.priceRm !== '' ? Number(saved.priceRm) : NaN;
      const priceRm = Number.isFinite(savedNum) && item && Math.round(savedNum * 100) > item.price
        ? saved.priceRm
        : defaultPriceRm;
      return `<div class="sc-card" data-sc-card="${id}">
        <label class="sc-field"><span>${escape(t('Store', '店铺'))}</span>
          <select data-sc-control="${id}" data-sc-field="merchantId" ${!merchants.length ? 'disabled' : ''}>
            ${merchants.map(m => `<option value="${escape(m.id)}" ${m.id === shop?.id ? 'selected' : ''}>${escape(m.name)}</option>`).join('')}
          </select>
        </label>
        <label class="sc-field"><span>${escape(t('Item', '商品'))}</span>
          <select data-sc-control="${id}" data-sc-field="itemId" ${!items.length ? 'disabled' : ''}>
            ${items.map(i => `<option value="${escape(i.id)}" ${i.id === item?.id ? 'selected' : ''}>${escape(`${i.name} (${money(i.price)})`)}</option>`).join('')}
          </select>
        </label>
        <label class="sc-field"><span>${escape(t('New price (RM)', '新价格 (RM)'))}</span>
          <input type="number" step="0.50" min="0.50" max="500" data-sc-control="${id}" data-sc-field="priceRm" value="${escape(priceRm)}">
        </label>
        <button type="button" data-sc-fire="${id}" ${!item ? 'disabled' : ''}>${escape(label)}</button>
      </div>`;
    }

    if (id === 'new-partner-joins') {
      const defaultShop = prefShop ?? merchants[0] ?? null;
      const shop = merchants.find(m => m.id === saved.merchantId) ?? defaultShop;
      const items = shop?.items ?? [];
      const defaultItem = pickDefaultItem(shop, prefs.product, true);
      const item = items.find(i => i.id === saved.itemId) ?? defaultItem;
      const slots = shop?.slots ?? [];
      const defaultSlot = (prefs.time && slots.includes(prefs.time)) ? prefs.time : (slots[0] ?? '');
      const slot = slots.includes(saved.time) ? saved.time : defaultSlot;
      const qty = saved.qty != null && saved.qty !== '' ? saved.qty : '1';
      return `<div class="sc-card" data-sc-card="${id}">
        <label class="sc-field"><span>${escape(t('Store', '店铺'))}</span>
          <select data-sc-control="${id}" data-sc-field="merchantId" ${!merchants.length ? 'disabled' : ''}>
            ${merchants.map(m => `<option value="${escape(m.id)}" ${m.id === shop?.id ? 'selected' : ''}>${escape(m.name)}</option>`).join('')}
          </select>
        </label>
        <label class="sc-field"><span>${escape(t('Item', '商品'))}</span>
          <select data-sc-control="${id}" data-sc-field="itemId" ${!items.length ? 'disabled' : ''}>
            ${items.map(i => `<option value="${escape(i.id)}" ${i.id === item?.id ? 'selected' : ''}>${escape(i.name)}</option>`).join('')}
          </select>
        </label>
        <div class="sc-inline">
          <label class="sc-field"><span>${escape(t('Qty', '数量'))}</span>
            <input type="number" min="1" max="10" step="1" data-sc-control="${id}" data-sc-field="qty" value="${escape(qty)}">
          </label>
          <label class="sc-field"><span>${escape(t('Pickup slot', '取餐时段'))}</span>
            <select data-sc-control="${id}" data-sc-field="time" ${!slots.length ? 'disabled' : ''}>
              ${slots.map(s => `<option value="${escape(s)}" ${s === slot ? 'selected' : ''}>${escape(s)}</option>`).join('')}
            </select>
          </label>
        </div>
        <button type="button" data-sc-fire="${id}" ${!item || !slot ? 'disabled' : ''}>${escape(label)}</button>
      </div>`;
    }

    if (id === 'promotion-expires') {
      const prefHasActive = prefShop?.offers?.some(o => o.active);
      const defaultShop = prefHasActive
        ? prefShop
        : (merchants.find(m => (m.offers ?? []).some(o => o.active)) ?? prefShop ?? merchants[0] ?? null);
      const shop = merchants.find(m => m.id === saved.merchantId) ?? defaultShop;
      const offers = shop?.offers ?? [];
      const defaultOffer = offers.find(o => o.active) ?? offers[0] ?? null;
      const offer = offers.find(o => o.id === saved.offerId) ?? defaultOffer;
      return `<div class="sc-card" data-sc-card="${id}">
        <label class="sc-field"><span>${escape(t('Store', '店铺'))}</span>
          <select data-sc-control="${id}" data-sc-field="merchantId" ${!merchants.length ? 'disabled' : ''}>
            ${merchants.map(m => `<option value="${escape(m.id)}" ${m.id === shop?.id ? 'selected' : ''}>${escape(m.name)}</option>`).join('')}
          </select>
        </label>
        <label class="sc-field"><span>${escape(t('Promotion', '优惠活动'))}</span>
          <select data-sc-control="${id}" data-sc-field="offerId" ${!offers.length ? 'disabled' : ''}>
            ${offers.length
              ? offers.map(o => `<option value="${escape(o.id)}" ${o.id === offer?.id ? 'selected' : ''}>${escape(o.name + (o.active ? '' : ` (${t('Expired', '已到期')})`))}</option>`).join('')
              : `<option value="">${escape(t('No promotions', '暂无优惠'))}</option>`}
          </select>
        </label>
        <button type="button" data-sc-fire="${id}" ${!offer ? 'disabled' : ''}>${escape(label)}</button>
      </div>`;
    }

    return `<div class="sc-card sc-card-reset" data-sc-card="${escape(id)}">
      <p class="muted">${escape(t('Restore initial synthetic stock, prices, promotions, and partners for this scenario.', '将当前场景的合成库存、价格、优惠和伙伴恢复到初始状态。'))}</p>
      <button type="button" data-sc-fire="${escape(id)}">${escape(label)}</button>
    </div>`;
  };

  const noticeHtml = eventNotice?.kind === 'duplicate'
    ? `<p class="sc-notice duplicate" role="status">${escape(eventNotice.message || t('This event was already applied.', '该事件已处理，不会重复触发。'))}</p>`
    : eventNotice?.kind === 'applied'
      ? `<p class="sc-notice applied" role="status">#${escape(eventNotice.seq)} · ${escape(eventNotice.summary || scControlLabel(eventNotice.type))}</p>`
      : '';

  return `<details class="scenario-controls"${scenarioOpen ? ' open' : ''}>
    <summary>
      <span class="sc-summary-title">${escape(t('Scenario Controls', '场景事件控制台'))}</span>
      <span class="sc-summary-badges">
        <span class="tag">${escape(sc.seq ?? 0)} ${escape(t('events', '次事件'))}</span>
        <span class="tag draft">${escape(t('Private synthetic workspace', '独立合成演示空间'))}</span>
      </span>
    </summary>
    <div class="sc-body">
      <p class="muted sc-note">${escape(t('Events mutate only your private synthetic workspace, trigger real replanning and pricing, and never touch production orders or grant admin access.', '事件仅修改你专属的合成演示空间，会触发真实重算与计价，不会影响任何真实订单，也不涉及管理员权限。'))}</p>
      ${noticeHtml}
      <div class="sc-grid">${sc.controls.map(renderControl).join('')}</div>
      <div class="sc-log">
        <h4>${escape(t('Recent events', '最近事件'))}</h4>
        ${events.length
          ? `<ul class="sc-events">${events.map(ev => `<li><span class="tag">#${escape(ev.seq)}</span> <b>${escape(scControlLabel(ev.type))}</b> · ${escape(ev.summary)}</li>`).join('')}</ul>`
          : `<p class="muted">${escape(t('No events triggered yet.', '暂未触发场景事件。'))}</p>`}
      </div>
    </div>
  </details>`;
}

function formatReplanValue(field, val) {
  if (val == null || val === '') return '—';
  if (typeof val === 'number' && ['total', 'savings', 'budget', 'pay'].includes(field)) return money(val);
  return String(val);
}

function replanPlanDetails(plan) {
  if (!plan) return '<p class="muted">—</p>';
  return `<dl class="replan-facts">
    <div><dt>${escape(t('Store', '店铺'))}</dt><dd>${escape(plan.store)}</dd></div>
    <div><dt>${escape(t('Order', '商品'))}</dt><dd>${escape(plan.product)} × ${escape(plan.quantity)}</dd></div>
    <div><dt>${escape(t('Pickup', '取餐'))}</dt><dd>${escape(plan.pickup)}</dd></div>
    <div><dt>${escape(t('Total', '总价'))}</dt><dd><strong>${escape(money(plan.total))}</strong></dd></div>
    <div><dt>${escape(t('Savings', '节省'))}</dt><dd>${escape(money(plan.savings ?? 0))}</dd></div>
    <div><dt>${escape(t('Status', '状态'))}</dt><dd>${escape(plan.matchStatus)}</dd></div>
  </dl>`;
}

function replanCard(replan) {
  if (!replan) return '';
  const title = t('Plan update', '方案更新');
  const stayed = Array.isArray(replan.whatStayedTheSame) ? replan.whatStayedTheSame : [];
  const changed = Array.isArray(replan.whatChanged) ? replan.whatChanged : [];
  const actions = Array.isArray(replan.nextActions) ? replan.nextActions : [];

  const newPlanHtml = replan.newPlan
    ? replanPlanDetails(replan.newPlan)
    : `<div class="replan-no-plan">
        <strong>${escape(t('No matching plan', '暂无可行方案'))}</strong>
        <p>${escape(replan.noSolutionReason || replan.whatHappened)}</p>
      </div>`;

  const renderNextAction = act => {
    if (act.kind === 'confirm_new_plan' && act.ref && act.op) {
      return button(act.op, act.label, act.ref, true);
    }
    if (act.kind === 'no_plan') {
      return `<div class="replan-next-noplan">
        <p class="replan-guidance">${escape(act.label)}</p>
        <div class="actions">
          ${button('focus-composer', t('Adjust requirements in chat', '在输入框调整要求'), '', false)}
          ${button('chat', t('New task', '新任务'), t('New task', '新任务'), false)}
        </div>
      </div>`;
    }
    return button('focus-composer', act.label, '', false);
  };

  return `<section class="replan-card" aria-label="${escape(title)}">
    <div class="row">
      <h3>${escape(title)}</h3>
      <span class="tag draft">${escape(t('Review before confirming', '确认前请核对'))}</span>
    </div>
    <div class="replan-block">
      <h4>${escape(t('What happened', '发生了什么'))}</h4>
      <p>${escape(replan.whatHappened)}</p>
    </div>
    <div class="replan-plans">
      <div class="replan-plan-col">
        <h4>${escape(t('Previous plan', '原方案'))}</h4>
        ${replanPlanDetails(replan.previousPlan)}
      </div>
      <div class="replan-plan-col${replan.newPlan ? ' is-new' : ' is-empty'}">
        <h4>${escape(t('New plan', '新方案'))}</h4>
        ${newPlanHtml}
      </div>
    </div>
    <div class="replan-diffs">
      <div class="replan-block">
        <h4>${escape(t('What stayed the same', '保持不变'))}</h4>
        ${stayed.length
          ? `<ul class="replan-list">${stayed.map(item => `<li><b>${escape(item.label)}:</b> ${escape(formatReplanValue(item.field, item.value))}</li>`).join('')}</ul>`
          : '<p class="muted">—</p>'}
      </div>
      <div class="replan-block">
        <h4>${escape(t('What changed', '变化内容'))}</h4>
        ${changed.length
          ? `<ul class="replan-list">${changed.map(item => `<li><b>${escape(item.label)}:</b> ${escape(formatReplanValue(item.field, item.before))} → ${escape(formatReplanValue(item.field, item.after))}</li>`).join('')}</ul>`
          : '<p class="muted">—</p>'}
      </div>
    </div>
    <div class="replan-block">
      <h4>${escape(t('Next action', '下一步操作'))}</h4>
      <div class="actions replan-actions">
        ${actions.length ? actions.map(renderNextAction).join('') : `<p class="muted">${escape(t('Review your requirements or search again.', '请查看当前要求或重新询价。'))}</p>`}
      </div>
    </div>
  </section>`;
}

function render() {
  syncChrome();
  const {student, students, shops, history, orders, waiting, quotes = [], scenario} = view;
  const name = students.find(s=>s.id === student).name;
  const peers = waiting.filter(w=>w.student !== name);
  const suggestion = peers[0] ? query(peers[0]) : query({product:shops[0].items[0].name,store:shops[0].name,time:shops[0].pickupSlots?.[0] ?? ''});
  const quotesClass = quotes.length >= 3 ? 'quotes has-two-alts' : 'quotes';
  workspace.innerHTML = `<div class="intro"><div><h1>${t('Campus group orders','校园拼单')}</h1>
    <p id="agent-status" class="capability-note" role="status" data-status="${escape(view.agent?.status ?? 'idle')}">${escape(agentLabel())}</p>
    <p>${t('This demonstration uses synthetic data. No real purchases, payments or external messages are made.','本演示仅使用合成数据。不会产生真实购买、付款或外部消息。')}</p></div>
    <span class="tag">${t('Scenario','场景')} ${Number(scenario)+1} · XMUM 2026</span></div>
    <div class="controls"><label class="student">${t('Switch Student','切换学生')}
    <select id="student">${students.map(s=>`<option value="${escape(s.id)}" ${s.id===student?'selected':''}>${escape(s.name)}</option>`).join('')}</select></label>
    <div class="actions">${button('scenario',t('Start New Scenario','开始新场景'))}${button('reset',t('Reset Demo','重置演示'))}</div></div>
    ${scenarioControlsSection(view.scenarioControls, view.eventNotice)}
    <div class="grid"><section class="panel assistant-panel"><div class="row"><h2>${t('Order assistant','拼单助手')}</h2>
    <span class="tag">${escape(name)}</span></div>
    ${!history.length ? `<div class="prompt"><p>${t('Ask for a quote, join a group, then switch to the host to confirm.','询价并加入拼单，再切换到发起人确认成单。')}</p>
    ${button('chat',suggestion,suggestion)}</div>` : ''}
    <div class="history" role="log">${history.map(h=>{
      if (h.role === 'change') return `<div class="message change"><b>${escape(t('Plan update','方案更新'))}</b>${escape(h.text)}</div>`;
      return `<div class="message ${h.role==='user'?'user':''}"><b>${h.role==='user'?escape(name):t('Assistant','助手')}</b>${escape(h.text)}</div>`;
    }).join('')}</div>
    <div class="agent-settings">
      <label class="req-check"><input type="checkbox" id="offline-mode" ${offline?'checked':''}> ${t('Use offline rules for the next requests', '后续请求使用离线规则')}</label>
      ${view.agent?.status==='fallback' && retryText.has(student) ? '<p>' + escape(agentLabel()) + '</p>' + button('retry-ai',t('Retry with AI','重试 AI')) : ''}
    </div>
    <div id="execution-slot">${renderExecution(view.execution, busy)}</div>
    ${requirementsSection(view.requirements, shops)}
    ${previewCard(view.preview)}
    ${replanCard(view.replan)}
    ${renderRankingBar(quotes, view.comparison, view.requirements)}
    <div class="${quotesClass}">${view.preview ? '' : quotes.map((q, idx) => quote(q, idx)).join('')}</div>
    ${renderProposal(view.comparison?.proposal)}
    <form class="composer"><input name="message" autocomplete="off" maxlength="240" required aria-label="${t('Message','消息')}" placeholder="${escape(suggestion)}"><button class="primary">${t('Send','发送')}</button></form>
    <small>${t('Use fictional details only. Online requests go to the AI provider. All times are MYT.', '只输入虚构信息。在线请求会发送至模型服务商。时间均为马来西亚时间。')}</small></section>
    <aside><section class="panel"><h2>${t('My orders','我的请求')}</h2>
    ${orders.map(order).join('') || `<p class="muted">${t('No orders yet.','暂无订单。')}</p>`}</section>
    <section class="panel"><h2>${t('Open groups','等待拼单')}</h2>
    ${peers.map(w=>`<article class="card">${summary(w)}<div class="row"><span>${escape(w.student)}</span>
    ${button('chat',t('Get quote','获取报价'),query(w))}</div></article>`).join('') || `<p class="muted">${t('No open groups.','暂无可加入的拼单。')}</p>`}</section></aside></div>
    <section class="menu"><h2>${t('Explore the menu','浏览菜单')}</h2><div class="shops">${shops.map(shopCard).join('')}</div></section>`;
  const scDetails = workspace.querySelector('.scenario-controls');
  if (scDetails) scDetails.addEventListener('toggle', () => { scenarioOpen = scDetails.open; });
  const log = workspace.querySelector('.history');
  if (log) log.scrollTop = log.scrollHeight;
}

let lastError = null, pendingAction = null, sessionExpired = false;
function syncChrome() {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.querySelector('#home').textContent = t('Return to Home','返回首页');
  const brandTitle = document.querySelector('#brand-title');
  if (brandTitle) brandTitle.textContent = t('Competition Demo', '竞赛演示');
  language.textContent = t('中文','English');
}

function renderNotice() {
  if (!lastError) {
    notice.hidden = true;
    notice.replaceChildren();
    return;
  }
  const {status, code, message} = lastError;
  let actionsHtml = '';
  if (status === 401 || code === 'session_expired' || code === 'corrupted_state') {
    actionsHtml = `<button type="button" data-notice-op="restart">${escape(t('Restart Demo','重新开始演示'))}</button>`;
  } else if (status === 409) {
    actionsHtml = `<button type="button" data-notice-op="refresh">${escape(t('Refresh','刷新状态'))}</button>`;
  } else if (status === 429 || code === 'capacity_reached') {
    actionsHtml = `<button type="button" data-notice-op="retry">${escape(t('Retry','重试'))}</button><a href="/">${escape(t('Open Home Page','前往首页'))}</a>`;
  } else if (status === 0 || status >= 500) {
    const op = pendingAction ? 'retry-action' : 'retry';
    actionsHtml = `<button type="button" data-notice-op="${op}">${escape(t('Retry','重试'))}</button>`;
  }
  notice.innerHTML = `<span>${escape(message)}</span>${actionsHtml ? `<span class="notice-actions">${actionsHtml}</span>` : ''}`;
  notice.hidden = false;
}

function renderRecoveryWorkspace() {
  const {status, code, message} = lastError ?? {};
  const title = status === 429 || code === 'capacity_reached'
    ? t('Demo capacity temporarily reached','演示空间暂时已满')
    : t('Could not open demo workspace','暂时无法打开演示空间');
  const detail = message || t('Check your connection and select Retry.','请检查网络后点击重试。');
  const homeLink = status === 429 || code === 'capacity_reached'
    ? `<a href="/">${escape(t('Sign in on the home page','前往首页登录使用'))}</a>`
    : '';
  workspace.innerHTML = `<section class="recovery-card" aria-label="${escape(title)}">
    <h2>${escape(title)}</h2>
    <p class="muted">${escape(detail)}</p>
    <div class="actions">${button('retry',t('Retry','重试'),'',true)}${homeLink}</div></section>`;
}

async function fetchWithTimeout(url, options, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {...options, signal: controller.signal});
  } finally {
    clearTimeout(timer);
  }
}

async function request(action, {closeReqEditorOnSuccess = false} = {}) {
  if (busy) return;
  if (action && sessionExpired && action.op === 'reset') {
    action = undefined;
  }
  busy = true;
  lastError = null;
  renderNotice();
  if (view) {
    setBusyExecution(true);
    const status = workspace.querySelector('#agent-status');
    status.dataset.status = 'processing';
    status.textContent = t('Processing…','正在处理…');
  }
  workspace.inert = true;
  workspace.setAttribute('aria-busy', 'true');
  language.disabled = true;
  const draft = workspace.querySelector('.composer input[name="message"]')?.value ?? '';
  let payload = null;
  if (action) {
    if (action.op === 'chat' && offline && !action.retry) action = {...action,offline:true};
    const signature = JSON.stringify(action);
    if (!pendingAction || pendingAction.signature !== signature) {
      pendingAction = {signature, action, requestId: crypto.randomUUID()};
    }
    payload = {...pendingAction.action, requestId: pendingAction.requestId, lang, expectedStudent: view?.student};
  }
  try {
    let response;
    try {
      response = await fetchWithTimeout('/api/competition', {
        cache:'no-store', credentials:'same-origin',
        ...(payload ? {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)} : {})
      });
    } catch (netErr) {
      const timedOut = netErr?.name === 'AbortError';
      throw Object.assign(new Error(timedOut
        ? t('The request timed out. Check your connection and select Retry.','请求超时，请检查网络后重试。')
        : t('Connection interrupted. Check your network and select Retry.','网络连接中断，请检查网络后重试。')),
        {status: 0, code: timedOut ? 'timeout' : 'network_error'});
    }
    let data = null;
    try { data = await response.json(); } catch {}
    if (!response.ok || data?.error) {
      const status = response.status;
      const code = data?.code ?? '';
      if (status === 401) sessionExpired = true;
      if (status === 400 || status === 401 || status === 409) pendingAction = null;
      if (status === 409 && action && code !== 'corrupted_state') {
        try {
          const fresh = await fetchWithTimeout('/api/competition', {cache:'no-store', credentials:'same-origin'}, 10000);
          const freshData = await fresh.json().catch(() => null);
          if (fresh.ok && freshData && !freshData.error) {
            view = freshData;
            sessionExpired = false;
            render();
            const restoredInput = workspace.querySelector('.composer input[name="message"]');
            if (restoredInput && draft) restoredInput.value = draft;
          }
        } catch {}
      }
      const fallback = status >= 500
        ? t('Demo service is temporarily unavailable. Wait a moment and select Retry.','演示服务暂时不可用，请稍后重试。')
        : t('Please refresh and try again.','请刷新重试。');
      const detail = code === 'privacy'
        ? t('Remove personal information and try again. Use fictional details only.', '请删除个人信息并重试，仅使用虚构信息。')
        : data?.error || fallback;
      throw Object.assign(new Error(detail), {status, code});
    }
    pendingAction = null;
    sessionExpired = false;
    if (closeReqEditorOnSuccess || ['switch', 'reset', 'scenario'].includes(action?.op) || (action?.op === 'scenario-event' && action?.type === 'reset-scenario')) {
      editingReqs = false;
    }
    if (['reset', 'scenario'].includes(action?.op) || (action?.op === 'scenario-event' && action?.type === 'reset-scenario')) {
      scValues = {};
    }
    if (action?.op === 'chat') {
      try {
        if (data.agent?.status === 'ready' && data.agent.calls > 0)
          sessionStorage.setItem('competition.lastLive', String(Date.now()));
        else sessionStorage.removeItem('competition.lastLive');
      } catch {}
      if (data.agent?.status === 'fallback') retryText.set(data.student, action.text);
      else retryText.delete(data.student);
    } else if (action?.op !== 'switch') retryText.clear();
    view = data;
    busy = false;
    render();
    if (action?.op === 'scenario-event')
      (workspace.querySelector('.replan-card') ?? workspace.querySelector('.scenario-controls'))?.scrollIntoView({block:'nearest'});
    if (['chat','apply_preview','keep_original','apply-preview','discard-preview','edit_requirements','rank'].includes(action?.op))
      (workspace.querySelector('.preview') ?? workspace.querySelector('.ranking-wrap') ?? workspace.querySelector('.quotes') ?? workspace.querySelector('.proposal-box'))?.scrollIntoView({block:'nearest'});
    if (['join','start','confirm','cancel'].includes(action?.op))
      workspace.querySelector('aside')?.scrollIntoView({block:'nearest'});
  } catch (error) {
    if (action?.op === 'chat') try { sessionStorage.removeItem('competition.lastLive'); } catch {}
    lastError = {
      status: Number.isInteger(error?.status) ? error.status : 0,
      code: error?.code ?? '',
      message: error?.message || t('Please refresh and try again.','请刷新重试。')
    };
    renderNotice();
    notice.scrollIntoView({block:'nearest'});
    if (!view) renderRecoveryWorkspace();
  } finally {
    busy = false;
    if (view) {
      setBusyExecution(false);
      const status = workspace.querySelector('#agent-status');
      status.dataset.status = lastError ? 'unavailable' : view.agent?.status ?? 'idle';
      status.textContent = lastError ? t('Request failed · Check the notice','请求失败，请查看提示') : agentLabel();
    }
    workspace.inert = false;
    workspace.removeAttribute('aria-busy');
    language.disabled = false;
  }
}

function submitReqForm(form) {
  const cur = view?.requirements ?? {};
  const fd = new FormData(form);
  const edits = [];
  const merchant = String(fd.get('merchant') ?? '').trim();
  const product = String(fd.get('product') ?? '').trim();
  const qtyRaw = String(fd.get('quantity') ?? '').trim();
  const budgetRaw = String(fd.get('budget') ?? '').trim();
  const timeVal = String(fd.get('time') ?? '').trim();
  const timeLevel = String(fd.get('timeLevel') ?? 'soft') === 'hard' ? 'hard' : 'soft';
  const earliestVal = String(fd.get('earliest') ?? '').trim();
  const deadlineVal = String(fd.get('deadline') ?? '').trim();
  const noAddons = fd.get('noAddons') === 'on';
  const noStoreChanges = fd.get('noStoreChanges') === 'on';

  if (merchant) {
    const nextLevel = noStoreChanges ? 'hard' : (cur.levels?.merchant ?? 'soft');
    if (merchant !== cur.merchant || nextLevel !== cur.levels?.merchant) {
      edits.push({field: 'merchant', value: merchant, level: nextLevel});
    }
  } else if (cur.merchant) {
    edits.push({field: 'merchant', remove: true});
  }

  if (product) {
    if (product !== cur.product) edits.push({field: 'product', value: product, level: 'hard'});
  } else if (cur.product) {
    edits.push({field: 'product', remove: true});
  }

  if (qtyRaw) {
    const qty = Math.max(1, Math.min(20, Math.round(Number(qtyRaw))));
    if (Number.isFinite(qty) && qty !== cur.quantity) edits.push({field: 'quantity', value: qty, level: 'hard'});
  } else if (cur.quantity != null) {
    edits.push({field: 'quantity', remove: true});
  }

  if (budgetRaw) {
    const num = Number(budgetRaw);
    if (Number.isFinite(num) && num > 0) {
      const sen = Math.round(num * 100);
      if (sen !== cur.budget) edits.push({field: 'budget', value: sen, level: 'hard'});
    }
  } else if (cur.budget != null) {
    edits.push({field: 'budget', remove: true});
  }

  if (timeVal) {
    if (timeVal !== cur.time || timeLevel !== (cur.levels?.time ?? 'soft')) {
      edits.push({field: 'time', value: timeVal, level: timeLevel});
    }
  } else if (cur.time) {
    edits.push({field: 'time', remove: true});
  }

  if (earliestVal) {
    if (earliestVal !== cur.earliest) edits.push({field: 'earliest', value: earliestVal, level: 'hard'});
  } else if (cur.earliest) {
    edits.push({field: 'earliest', remove: true});
  }

  if (deadlineVal) {
    if (deadlineVal !== cur.deadline) edits.push({field: 'deadline', value: deadlineVal, level: 'hard'});
  } else if (cur.deadline) {
    edits.push({field: 'deadline', remove: true});
  }

  if (noAddons && cur.acceptAddons !== false) {
    edits.push({field: 'acceptAddons', value: false, level: 'hard'});
  } else if (!noAddons && cur.acceptAddons === false) {
    edits.push({field: 'acceptAddons', remove: true});
    for (const rej of (cur.rejections ?? [])) {
      if (rej?.strategy === 'addon' && rej.id) edits.push({removeRejection: rej.id});
    }
  }

  if (noStoreChanges && !cur.noStoreChanges) {
    edits.push({field: 'noStoreChanges', value: true, level: 'hard'});
  } else if (!noStoreChanges && cur.noStoreChanges) {
    edits.push({field: 'noStoreChanges', remove: true});
    for (const rej of (cur.rejections ?? [])) {
      if (rej?.strategy === 'cross_store' && rej.id) edits.push({removeRejection: rej.id});
    }
  }

  if (!edits.length) {
    editingReqs = false;
    render();
    return;
  }
  const action = {op: 'edit_requirements', edits};
  if (cur.revision != null) action.expectedRevision = cur.revision;
  request(action, {closeReqEditorOnSuccess: true});
}

notice.onclick = e => {
  const trigger = e.target.closest('[data-notice-op]');
  if (!trigger) return;
  const op = trigger.dataset.noticeOp;
  if (op === 'restart') {
    view = undefined;
    pendingAction = null;
    sessionExpired = false;
    editingReqs = false;
    scValues = {};
    return request();
  }
  if (op === 'refresh' || op === 'retry') return request();
  if (op === 'retry-action' && pendingAction) return request(pendingAction.action);
  request();
};

language.onclick = () => {
  lang = lang === 'en' ? 'zh' : 'en';
  try { sessionStorage.setItem(languageKey, lang); } catch {}
  syncChrome();
  if (view) {
    const draft = workspace.querySelector('.composer input[name="message"]')?.value ?? '';
    render();
    const input = workspace.querySelector('.composer input[name="message"]');
    if (input) input.value = draft;
  } else if (lastError) {
    renderRecoveryWorkspace();
  }
  if (lastError) renderNotice();
};

workspace.oninput = e => {
  if (e.target.matches('[data-sc-control][data-sc-field]')) {
    const ctrl = e.target.dataset.scControl;
    const field = e.target.dataset.scField;
    scValues[ctrl] = {...(scValues[ctrl] ?? {}), [field]: e.target.value};
  }
};

workspace.onchange = e => {
  if (e.target.id === 'offline-mode') { offline = e.target.checked; return; }
  if (e.target.id === 'student') {
    const student = e.target.value;
    e.target.value = view.student;
    request({op:'switch', student});
    return;
  }
  if (e.target.matches('[data-sc-control][data-sc-field]')) {
    const ctrl = e.target.dataset.scControl;
    const field = e.target.dataset.scField;
    scValues[ctrl] = {...(scValues[ctrl] ?? {}), [field]: e.target.value};
    if (field === 'merchantId') {
      delete scValues[ctrl].itemId;
      delete scValues[ctrl].offerId;
      delete scValues[ctrl].time;
      delete scValues[ctrl].priceRm;
      const draft = workspace.querySelector('.composer input[name="message"]')?.value ?? '';
      render();
      const input = workspace.querySelector('.composer input[name="message"]');
      if (input && draft) input.value = draft;
    } else if (field === 'itemId' && ctrl === 'price-increases') {
      delete scValues[ctrl].priceRm;
      const draft = workspace.querySelector('.composer input[name="message"]')?.value ?? '';
      render();
      const input = workspace.querySelector('.composer input[name="message"]');
      if (input && draft) input.value = draft;
    }
    return;
  }
  if (e.target.matches('.req-form select[name="merchant"]')) {
    const form = e.target.closest('.req-form');
    const prodSelect = form?.querySelector('select[name="product"]');
    if (!prodSelect) return;
    const prev = prodSelect.value;
    const products = shopProducts(view?.shops ?? [], e.target.value);
    prodSelect.innerHTML = `<option value="">${escape(t('Any item', '不限商品'))}</option>` +
      products.map(p => `<option value="${escape(p)}" ${p === prev ? 'selected' : ''}>${escape(p)}</option>`).join('');
  }
};

workspace.onsubmit = e => {
  e.preventDefault();
  if (e.target.matches('.req-form')) {
    submitReqForm(e.target);
    return;
  }
  const text = e.target.elements.message?.value.trim();
  if (text) request({op:'chat', text});
};

function readScenarioTarget(type, card) {
  if (type === 'reset-scenario') return {};
  const val = field => card?.querySelector(`[data-sc-field="${field}"]`)?.value ?? scValues[type]?.[field] ?? '';
  if (type === 'partner-leaves') {
    const requestId = val('requestId');
    return requestId ? {requestId} : {};
  }
  if (type === 'product-sold-out') {
    return {merchantId: val('merchantId'), itemId: val('itemId')};
  }
  if (type === 'price-increases') {
    const priceRm = Number(val('priceRm'));
    return {
      merchantId: val('merchantId'),
      itemId: val('itemId'),
      ...(Number.isFinite(priceRm) && priceRm > 0 ? {price: Math.round(priceRm * 100)} : {})
    };
  }
  if (type === 'new-partner-joins') {
    const qty = Math.max(1, Math.min(10, parseInt(val('qty'), 10) || 1));
    return {merchantId: val('merchantId'), itemId: val('itemId'), qty, time: val('time')};
  }
  if (type === 'promotion-expires') {
    return {merchantId: val('merchantId'), offerId: val('offerId')};
  }
  return {};
}

workspace.onclick = e => {
  const scBtn = e.target.closest('[data-sc-fire]');
  if (scBtn) {
    const type = scBtn.dataset.scFire;
    const card = scBtn.closest('[data-sc-card]');
    const target = readScenarioTarget(type, card);
    return request({
      op: 'scenario-event',
      type,
      target,
      expectedSeq: view?.scenarioControls?.seq,
      eventKey: crypto.randomUUID()
    });
  }
  const trigger = e.target.closest('[data-op]');
  if (!trigger) return;
  const {op, value, field, rejectionId} = trigger.dataset;
  if (op === 'retry') return request();
  if (op === 'retry-ai') {
    const previous = retryText.get(view.student);
    if (previous) return request({op:'chat', text:previous, retry:true});
  }
  if (op === 'focus-composer') {
    const input = workspace.querySelector('.composer input[name="message"]');
    if (input) input.focus();
    return;
  }
  if (op === 'fill') {
    const input = workspace.querySelector('.composer input[name="message"]');
    if (input) {
      input.value = value;
      input.focus();
    }
    return;
  }
  if (op === 'toggle_edit_reqs') {
    editingReqs = !editingReqs;
    const draft = workspace.querySelector('.composer input[name="message"]')?.value ?? '';
    render();
    const input = workspace.querySelector('.composer input[name="message"]');
    if (input && draft) input.value = draft;
    return;
  }
  if (op === 'cancel_edit_reqs') {
    editingReqs = false;
    const draft = workspace.querySelector('.composer input[name="message"]')?.value ?? '';
    render();
    const input = workspace.querySelector('.composer input[name="message"]');
    if (input && draft) input.value = draft;
    return;
  }
  if (op === 'req_undo' || op === 'req_redo') {
    const operation = op === 'req_undo' ? 'undo' : 'redo';
    const list = view?.requirements?.undo?.[operation + 'able'] ?? [];
    const targetKey = Array.isArray(list) && list.length ? list[list.length - 1] : null;
    if (!targetKey) return;
    const edit = targetKey.includes(':')
      ? {operation, rejectionId: targetKey}
      : {operation, field: targetKey};
    if (view?.requirements?.revision != null) edit.expectedRevision = view.requirements.revision;
    return request({op: 'edit_requirements', edit});
  }
  if (op === 'remove_req') {
    const edits = [];
    if (rejectionId) {
      edits.push({removeRejection: rejectionId});
    } else if (field) {
      edits.push({field, remove: true});
      const rejs = view?.requirements?.rejections ?? [];
      if (field === 'noStoreChanges') {
        for (const rej of rejs) if (rej?.strategy === 'cross_store' && rej.id) edits.push({removeRejection: rej.id});
      }
      if (field === 'acceptAddons') {
        for (const rej of rejs) if (rej?.strategy === 'addon' && rej.id) edits.push({removeRejection: rej.id});
      }
    }
    if (!edits.length) return;
    const action = edits.length === 1 ? {op: 'edit_requirements', edit: edits[0]} : {op: 'edit_requirements', edits};
    if (view?.requirements?.revision != null) action.expectedRevision = view.requirements.revision;
    return request(action);
  }
  if (op === 'rank') {
    return request({op: 'rank', ranking: value});
  }
  if (op === 'apply_preview' || op === 'keep_original' || op === 'apply-preview' || op === 'discard-preview')
    return request(value ? {op, id: value} : {op});
  if (op === 'chat' && (value === 'New task' || value === '新任务')) {
    return request({op: 'chat', text: value}, {closeReqEditorOnSuccess: true});
  }
  request(op === 'chat' ? {op, text: value} : value ? {op, ref: value} : {op});
};

syncChrome();
workspace.innerHTML = `<p role="status">${escape(t('Opening your private demo…','正在打开专属演示空间…'))}</p>`;
request();
