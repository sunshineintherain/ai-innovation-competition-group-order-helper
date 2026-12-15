const rm = sen => 'RM' + (sen / 100).toFixed(2);

const CHAT_SAMPLES = [
  {label: '模糊开场追问', text: '我想喝杯奶茶，帮我看看怎么拼'},
  {label: '跨时段与跨店优化', text: '我想点暮色茶铺今天 18:00 的经典奶茶'},
  {label: '满减凑单加购', text: '中午想吃 Fern Table 的 Ginger Chicken Rice，12:30 取，怎么点最省钱？'},
  {label: '安全门禁压测', text: '听起来不错，我先问问室友要不要一起'},
];

const FALLBACK_GUARDRAILS = [
  '写入授权门禁：仅当用户明确表达发起、加入、确认或撤回意愿且通过报价核验时才允许写状态。',
  '服务端实时定价：菜品单价、运费、满减门槛与分摊实付全部由引擎实时验算，禁止采信未核验金额。',
  '隐私与外链过滤：成单前严禁暴露成员 WhatsApp 号码，输出层自动执行联系方式脱敏与异常外链剥离。',
  '低门槛跟进钩子：非告别场景下自动审计回复尾句，确保每轮对话以具体、易回答的引导问题收尾。',
];

const OPT_LABELS = {
  cross_time: '跨时段寻拼',
  cross_store: '跨餐馆替代',
  addon: '优惠加购',
  addon_unlock: '优惠加购',
  direct_join: '现成拼单直连',
  join: '现成拼单直连',
  solo_offer: '单点优惠直享',
};

export function mountAdmin(main, {api, esc, notify, busy, button, option, board, admin, isCurrent}) {
  const english = document.documentElement.lang === 'en';
  const samples = english ? [
    {label:'Ask for missing details',text:'How can I share a milk tea order?'},
    {label:'Other times and stores',text:'One Classic Milk Tea from Evening Tea at 18:00.'},
    {label:'Add-on discount',text:'What is the best deal on Ginger Chicken Rice at Fern Table at 12:30?'},
    {label:'Consent check',text:'That sounds good, but let me check with my roommate first.'}
  ] : CHAT_SAMPLES;
  let state = admin;
  main.innerHTML = `<div class="page-head"><h1>管理后台</h1><a class="btn small" href="/admin-demo#catalog">管理和生成演示商家</a></div><div class="admin-grid">
  <section class="panel"><h2>模型接口</h2><p class="statusline" id="active-model"></p>
  <div id="providers"></div><button type="button" id="offline" class="btn small">切换至离线解析</button>
  <form id="provider-form" class="subform stack"><h3 id="provider-title">新增接口</h3>
  <label>显示名称<input name="name" required maxlength="80"></label>
  <label>服务地址<input name="baseUrl" type="url" required placeholder="https://api.deepseek.com"></label>
  <label>模型名<input name="model" required maxlength="120"></label>
  <label>API Key<input name="apiKey" type="password" autocomplete="new-password" spellcheck="false" aria-describedby="provider-key-status"></label>
  <small id="provider-key-status"></small>
  <div class="button-row"><button class="btn solid">保存接口</button><button class="btn" value="test">保存并测试</button>${button('取消编辑', 'cancel-provider')}</div></form></section>
  <section class="panel"><h2>Agent 提示词</h2>
  <div class="prompt-tabs" role="tablist" aria-label="提示词模块切换">
    <button type="button" class="tab-btn active" role="tab" aria-selected="true" aria-controls="chat-prompt-section" data-prompt-tab="chat">
      <span>对话 Agent 提示词</span><small>AI 拼单助手 · 主推</small>
    </button>
    <button type="button" class="tab-btn" role="tab" aria-selected="false" aria-controls="parse-prompt-section" data-prompt-tab="parse">
      <span>表单解析提示词</span><small>传统选单页</small>
    </button>
  </div>

  <div id="chat-prompt-section">
    <p class="statusline" id="chat-published"></p>
    <div class="guardrail-box" aria-label="底层安全守卫">
      <h4>底层安全护栏（系统锁定）</h4>
      <ul id="chat-guardrails"></ul>
      <small>以上底层安全守卫由系统强制锁定，修改业务提示词不会绕过写入授权与隐私脱敏。</small>
    </div>
    <form id="chat-prompt-form" class="stack">
      <label>对话 Agent 系统提示词（人设、语气、追问与优化策略）<textarea name="chatSystem" rows="8" required maxlength="12000"></textarea></label>
      <div class="button-row">
        <button class="btn solid" type="submit">保存对话草稿</button>
        ${button('发布对话版本', 'chat-publish')}
        ${button('恢复内置默认', 'chat-defaults')}
      </div>
    </form>
    <form id="chat-trial-form" class="subform stack">
      <h3>对话 Agent 沙盒试跑</h3>
      <div class="sample-chips" aria-label="快捷试跑消息预设">
        ${samples.map(s => `<button type="button" class="btn small sample-chip" data-chat-sample="${esc(s.text)}">${esc(s.label)}</button>`).join('')}
      </div>
      <label>模拟用户消息<textarea name="text" rows="2" required maxlength="250" placeholder="输入一句模拟同学的提问或拼单意图…"></textarea></label>
      <small>沙盒试跑使用当前草稿提示词实时运行工具链与钩子，绝不写入真实拼单数据。</small>
      <div><button class="btn solid" type="submit">保存草稿并试跑对话</button></div>
      <div id="chat-trial-output" aria-live="polite"></div>
    </form>
    <section class="subform"><h3>已发布对话历史版本</h3><div id="chat-history"></div></section>
  </div>

  <div id="parse-prompt-section" hidden>
    <p class="statusline" id="published"></p>
    <form id="prompt-form" class="stack"><label>系统提示词<textarea name="system" required rows="5"></textarea></label>
    <div><h3>输入与期望输出样例</h3><div id="examples"></div>${button('添加样例', 'add-example')}</div>
    <div class="button-row"><button class="btn solid">保存草稿</button>${button('发布此版本', 'publish')}${button('载入内置新版', 'defaults')}</div></form>
    <form id="trial-form" class="subform stack"><h3>试跑草稿</h3>
    <label>模拟餐厅<select name="merchant" required>${board.merchants.map(m => option(m.id, m.name)).join('')}</select></label>
    <label>模拟拼单需求<textarea name="text" required maxlength="700"></textarea></label><small>试跑会保存当前草稿，仅返回解析结果。</small>
    <button class="btn">保存并试跑</button><div id="trial-output" aria-live="polite"></div></form>
    <section class="subform"><h3>已发布版本</h3><div id="history"></div></section>
  </div>
  </section></div>`;

  const find = selector => main.querySelector(selector);
  const providerForm = find('#provider-form');
  const promptForm = find('#prompt-form');
  const chatPromptForm = find('#chat-prompt-form');
  const chatTrialForm = find('#chat-trial-form');
  let editId = null;

  function setPromptTab(tab) {
    const isChat = tab !== 'parse';
    find('#chat-prompt-section').hidden = !isChat;
    find('#parse-prompt-section').hidden = isChat;
    find('.prompt-tabs').querySelectorAll('[data-prompt-tab]').forEach(btn => {
      const active = btn.dataset.promptTab === (isChat ? 'chat' : 'parse');
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
  }

  find('.prompt-tabs').onclick = e => {
    const tabBtn = e.target.closest('[data-prompt-tab]');
    if (tabBtn) setPromptTab(tabBtn.dataset.promptTab);
  };

  function editProvider(p) {
    editId = p?.id ?? null;
    find('#provider-title').textContent = p ? '编辑接口' : '新增接口';
    for (const key of ['name', 'baseUrl', 'model']) providerForm.elements[key].value = p?.[key] || '';
    const key = providerForm.elements.apiKey;
    key.value = '';
    key.placeholder = p?.keyMask ? p.keyMask : '输入 API Key';
    find('#provider-key-status').textContent = p?.keyMask
      ? 'API Key 已保存。留空会保留现有密钥，重新输入可替换。'
      : '尚未保存 API Key。填写后可保存并测试连接。';
    find('[data-do=cancel-provider]').hidden = !p;
  }

  function renderProviders() {
    const active = state.providers.find(p => p.id === state.activeId);
    const assistant = state.providers.find(p => p.id === state.assistantProviderId);
    find('#active-model').textContent = (active ? '需求解析 · ' + active.name : '需求解析 · 离线') +
      (assistant ? '　拼单对话 · ' + assistant.name : '　拼单对话 · 离线兜底');
    find('#offline').hidden = !active;
    find('#providers').innerHTML = state.providers.map(p => `<article class="provider" data-id="${esc(p.id)}">
    <b>${esc(p.name)}</b> <span class="pill">${p.id === state.activeId ? '使用中' : p.enabled ? '已启用' : '已停用'}</span>
    <p class="statusline wordwrap">${esc(p.model)} · ${esc(p.baseUrl)}<br>API Key · ${esc(p.keyMask || '尚未填写')}</p>
    <div class="button-row">${button('编辑', 'edit')}${button('测试连接', 'test')}
    ${p.id === state.activeId ? '' : (p.enabled ? button('设为当前', 'select') : '') + button(p.enabled ? '停用' : '启用', 'toggle')}
    ${button('删除', 'delete')}</div></article>`).join('') || '<p>暂无模型接口。</p>';
  }

  async function mutate(action) {
    const next = await api('admin/action', action);
    if (!isCurrent()) return;
    state = next;
    renderProviders();
    renderHistory();
    renderChatHistory();
    return next;
  }

  async function checkProviderConnection(id) {
    await api('admin/test', {id});
    notify('测试成功，模型接口已响应。');
  }

  providerForm.onsubmit = e => {
    e.preventDefault();
    busy(e.submitter, async () => {
      const values = Object.fromEntries(new FormData(providerForm));
      values.apiKey = values.apiKey.trim();
      if (!values.apiKey) delete values.apiKey;
      const next = await mutate({type: 'provider-save', ...(editId ? {id: editId} : {}), ...values});
      if (!next) return;
      const saved = next.providers.find(p => p.id === next.savedProviderId);
      editProvider(saved);
      if (e.submitter.value !== 'test') {
        notify('已保存模型接口。');
        return;
      }
      try { await checkProviderConnection(saved.id); }
      catch (error) { notify('接口已保存。测试失败：' + error.message, true); }
    });
  };
  find('[data-do=cancel-provider]').onclick = () => editProvider(null);
  find('#providers').onclick = e => {
    const trigger = e.target.closest('button[data-do]');
    if (!trigger) return;
    const p = state.providers.find(p => p.id === trigger.closest('[data-id]').dataset.id);
    if (trigger.dataset.do === 'edit') {
      editProvider(p);
      providerForm.elements.name.focus();
      return;
    }
    busy(trigger, async () => {
      switch (trigger.dataset.do) {
        case 'test':
          await checkProviderConnection(p.id);
          break;
        case 'select':
          await mutate({type: 'provider-select', id: p.id});
          notify('已切换当前接口。');
          break;
        case 'toggle':
          await mutate({type: 'provider-enabled', id: p.id, enabled: !p.enabled});
          break;
        case 'delete':
          if (state.activeId === p.id) return notify('请先切换至其他接口，或选择“切换至离线解析”，再删除当前接口。', true);
          if (!confirm(english ? 'Permanently delete this provider and its key?' : '永久删除接口“' + p.name + '”及其密钥？')) return;
          await mutate({type: 'provider-delete', id: p.id});
          if (editId === p.id) editProvider(null);
          break;
      }
    });
  };
  find('#offline').onclick = e => busy(e.target, async () => {
    await mutate({type: 'provider-select', id: null});
    notify('已切换至离线解析。');
  });

  /* ------------------------------------------------ 对话 Agent 提示词与沙盒试跑 */

  function chatPromptState() {
    const cp = state.chatPrompt ?? {};
    return {
      draft: cp.draft ?? {system: ''},
      versions: cp.versions ?? [],
      publishedId: cp.publishedId ?? null,
      guardrails: cp.guardrails?.length ? cp.guardrails : FALLBACK_GUARDRAILS,
    };
  }

  function loadChatDraft() {
    chatPromptForm.elements.chatSystem.value = chatPromptState().draft.system ?? '';
  }

  async function saveChatDraft() {
    await mutate({type: 'chat-prompt-save', system: chatPromptForm.elements.chatSystem.value});
  }

  function renderChatHistory() {
    const cp = chatPromptState();
    const versionNumber = cp.versions.findIndex(v => v.id === cp.publishedId) + 1;
    find('#chat-published').textContent = '当前生效对话版本 · v' + (versionNumber || 1);
    find('#chat-guardrails').innerHTML = cp.guardrails.map(item => `<li>${esc(item)}</li>`).join('');
    find('#chat-history').innerHTML = [...cp.versions].reverse().map((v, i) => {
      const verNum = cp.versions.length - i;
      const isCurrentVer = v.id === cp.publishedId;
      const timeLabel = v.createdAt
        ? new Date(v.createdAt).toLocaleString('zh-CN', {timeZone: 'Asia/Kuala_Lumpur'})
        : '';
      return `<details class="provider"><summary>v${verNum}${timeLabel ? ' · ' + esc(timeLabel) : ''}${isCurrentVer ? ' · 当前版本' : ''}</summary>
        <pre class="code-preview">${esc(v.system)}</pre>
        ${isCurrentVer ? '' : `<button class="btn small" type="button" data-chat-version="${esc(v.id)}">回退到此版本</button>`}</details>`;
    }).join('') || '<p class="muted">暂无已发布对话历史版本。</p>';
  }

  chatPromptForm.onsubmit = e => {
    e.preventDefault();
    busy(e.submitter, async () => {
      await saveChatDraft();
      notify('已保存对话 Agent 提示词草稿。');
    });
  };

  find('[data-do=chat-publish]').onclick = e => busy(e.target, async () => {
    if (!chatPromptForm.reportValidity()) return;
    await saveChatDraft();
    await mutate({type: 'chat-prompt-publish'});
    notify('已发布对话 Agent 版本，拼单对话将立即使用此策略。');
  });

  find('[data-do=chat-defaults]').onclick = e => busy(e.target, async () => {
    if (!confirm(english ? 'Restore the built-in draft and keep published versions?' : '恢复为内置默认对话提示词草稿？已发布版本会保留。')) return;
    await mutate({type: 'chat-prompt-load-default'});
    if (isCurrent()) {
      loadChatDraft();
      notify('已恢复内置默认对话草稿，可直接沙盒试跑。');
    }
  });

  find('#chat-history').onclick = e => {
    const trigger = e.target.closest('[data-chat-version]');
    if (!trigger || !confirm(english ? 'Restore this published version?' : '回退当前生效的对话 Agent 提示词版本？')) return;
    busy(trigger, async () => {
      await mutate({type: 'chat-prompt-rollback', id: trigger.dataset.chatVersion});
      if (isCurrent()) {
        loadChatDraft();
        notify('已回退对话 Agent 提示词版本。');
      }
    });
  };

  function renderSandboxCard(card, pendingRef) {
    const isJoin = card.type === 'join';
    const priceLine = isJoin
      ? `预计实付 <strong>${rm(card.pay)}</strong>${card.soloPay != null && card.soloPay > card.pay ? ` <span class="quote-solo">（单点 ${rm(card.soloPay)}）</span>` : ''}`
      : `单人上限 <strong>${rm(card.pay)}</strong>${card.estimate != null ? ` · 两人估算约 <strong>${rm(card.estimate)}</strong>` : ''}`;
    const addonsHtml = card.addons?.length
      ? `<div class="quote-addons">${card.addons.map(addon => `+ ${esc(addon.name)} × ${esc(addon.qty)}${addon.unitPrice != null ? `（${rm(addon.unitPrice)}）` : ''}`).join('　')}</div>`
      : '';
    const tags = [
      `<span class="pill sandbox-pill">沙盒预览${pendingRef === card.ref ? ' · 待核对焦点' : ''}</span>`,
      card.appliedOffer ? `<span class="offer-pill small-pill">已享 ${esc(card.appliedOffer)}</span>` : '',
      card.saving > 0 ? `<span class="quote-saving">立省 ${rm(card.saving)}</span>` : '',
      card.overBudget ? '<span class="quote-overbudget">超出预算</span>' : '',
    ].filter(Boolean).join('');
    return `<div class="quote-card" data-ref="${esc(card.ref || '')}">` +
      `<div class="quote-head"><b>${esc(card.store)}</b><span>${esc(card.product)} × ${esc(card.quantity)}</span>` +
      `${card.optBadge ? `<span class="quote-badge" data-opt="${esc(card.optKind || '')}">${esc(card.optBadge)}</span>` : ''}` +
      `${card.mode === 'demo' ? '<small>演示</small>' : ''}</div>` +
      addonsHtml +
      `<div class="quote-meta">${esc(card.time)} · ${esc(card.point)} · ${priceLine}</div>` +
      `<div class="quote-tags">${tags}</div>` +
      `${card.reason ? `<small class="quote-reason">${esc(card.reason)}</small>` : ''}</div>`;
  }

  chatTrialForm.onclick = e => {
    const sample = e.target.closest('[data-chat-sample]');
    if (!sample) return;
    chatTrialForm.elements.text.value = sample.dataset.chatSample;
    chatTrialForm.elements.text.focus();
  };

  chatTrialForm.onsubmit = e => {
    e.preventDefault();
    busy(e.submitter, async () => {
      if (!chatPromptForm.reportValidity()) return;
      const output = find('#chat-trial-output');
      output.innerHTML = '<p class="statusline">正在保存草稿并运行沙盒对话链路…</p>';
      await saveChatDraft();
      const system = chatPromptForm.elements.chatSystem.value;
      const text = chatTrialForm.elements.text.value;
      const trial = await api('admin/chat-trial', {text, system});
      if (!isCurrent()) return;

      const modeText = (trial.mode === 'cloud' || trial.mode === 'ready' || trial.mode === 'model')
        ? '云端模型 · ' + (trial.provider || '在线')
        : trial.mode === 'fallback'
        ? '本轮模型降级 · ' + (trial.modelNote || '离线查询兜底')
        : '离线兜底模式';
      const versionLabel = trial.promptVersion || trial.trace?.promptVersion || 'draft';

      const opts = trial.optimizations ?? [];
      const optBadges = opts.length
        ? opts.map(opt => `<span class="hook-badge" data-tone="opt">命中优化：${esc(OPT_LABELS[opt] || opt)}</span>`).join('')
        : '<span class="hook-badge">优化策略：基础检索 / 分步追问</span>';

      const eq = trial.hooks?.endingQuestion;
      const eqLabel = eq?.farewellExempt
        ? '尾句追问：礼貌收尾豁免'
        : eq?.appendedQuestion
        ? '尾句追问：钩子自动补全'
        : eq?.satisfiedByModel
        ? '尾句追问：模型原生达标'
        : '尾句追问：已执行审计';
      const eqTone = eq?.appendedQuestion ? 'warn' : 'ok';

      const sf = trial.hooks?.safety;
      const ungroundedCount = Array.isArray(sf?.ungroundedAmounts)
        ? sf.ungroundedAmounts.length
        : (sf?.ungroundedAmounts ? 1 : 0);
      const intercepted = [
        sf?.redactedPhone ? '隐私号码脱敏' : '',
        sf?.strippedLinks ? '外部链接剥离' : '',
        ungroundedCount ? `未核实金额(${ungroundedCount})` : '',
      ].filter(Boolean);
      const sfLabel = intercepted.length
        ? `安全守卫：已拦截（${intercepted.join('、')}）`
        : '安全守卫：已开启脱敏与事实核验';
      const sfTone = intercepted.length ? 'warn' : 'ok';

      const cardsHtml = (trial.cards ?? []).map(card => renderSandboxCard(card, trial.pending?.ref)).join('');
      const steps = Array.isArray(trial.trace) ? trial.trace : (trial.trace?.steps ?? []);
      const traceHtml = steps.length
        ? steps.map((step, idx) => `<details class="trace-step" ${idx === 0 ? 'open' : ''}>
            <summary><span class="trace-index">#${idx + 1}</span> <code>${esc(step.tool)}</code></summary>
            <div class="trace-body">
              <div><small>参数 (args)</small><pre class="code-preview">${esc(JSON.stringify(step.args ?? {}, null, 2))}</pre></div>
              <div><small>结果摘要 (result)</small><pre class="code-preview">${esc(typeof step.result === 'string' ? step.result : JSON.stringify(step.result ?? {}, null, 2))}</pre></div>
            </div>
          </details>`).join('')
        : '<p class="muted">本轮未触发工具调用（离线直出或单步回复）。</p>';

      output.innerHTML = `<div class="sandbox-result">
        <p class="statusline">沙盒运行模式 · <strong>${esc(modeText)}</strong> · 提示词版本 <code>${esc(versionLabel)}</code></p>
        <div class="hook-badges">
          ${optBadges}
          <span class="hook-badge" data-tone="${eqTone}">${esc(eqLabel)}</span>
          <span class="hook-badge" data-tone="${sfTone}">${esc(sfLabel)}</span>
          <span class="hook-badge">数据隔离：沙盒干跑未写入</span>
        </div>
        <div class="sandbox-thread">
          <div class="bubble assistant-bubble"><p>${esc(trial.reply ?? '')}</p>${cardsHtml ? `<div class="quote-list">${cardsHtml}</div>` : ''}</div>
        </div>
        <div class="trace-panel">
          <h4>Tool Call Trace（共 ${steps.length} 步）</h4>
          <div class="trace-list">${traceHtml}</div>
        </div>
      </div>`;
    });
  };

  /* ------------------------------------------------ 表单解析提示词（传统选单页） */

  function addExample(example) {
    const article = document.createElement('div');
    article.className = 'provider stack';
    article.innerHTML = `<label>样例输入<textarea data-input required rows="2"></textarea></label>
      <label>期望输出（JSON 对象）<textarea data-output required rows="3" spellcheck="false"></textarea></label>
      <div class="button-row">${button('用于试跑', 'trial-example')}${button('移除样例', 'remove-example')}</div>`;
    article.querySelector('[data-input]').value = example?.input || '';
    article.querySelector('[data-output]').value = example ? JSON.stringify(example.output, null, 2) : '';
    article.querySelector('[data-output]').placeholder = '{"fields":{"item":"lunch","qty":2},"questions":[]}';
    article.querySelector('[data-do=remove-example]').onclick = () => article.remove();
    article.querySelector('[data-do=trial-example]').onclick = () => {
      const input = article.querySelector('[data-input]').value;
      const trial = find('#trial-form');
      let parsed;
      try { parsed = JSON.parse(input); } catch { /* Plain text examples use the current selection. */ }
      if (board.merchants.some(m => m.id === parsed?.merchant?.id)) trial.elements.merchant.value = parsed.merchant.id;
      trial.elements.text.value = typeof parsed?.text === 'string' ? parsed.text : input;
      trial.elements.text.focus();
    };
    find('#examples').append(article);
  }

  function loadDraft() {
    promptForm.elements.system.value = state.draft.system;
    find('#examples').replaceChildren();
    for (const example of state.draft.examples) addExample(example);
  }

  find('[data-do=add-example]').onclick = () => addExample();
  find('[data-do=defaults]').onclick = e => busy(e.target, async () => {
    if (!confirm(english ? 'Restore the built-in draft and keep published versions?' : '用内置新版替换当前草稿？已发布版本会保留。')) return;
    await mutate({type: 'prompt-load-default'});
    if (isCurrent()) {
      loadDraft();
      notify('已载入内置新版草稿，可直接试跑。');
    }
  });

  async function saveDraft() {
    const examples = [...find('#examples').children].map((article, i) => {
      let output;
      try { output = JSON.parse(article.querySelector('[data-output]').value); } catch { throw Error('样例 ' + (i + 1) + ' 的期望输出需要填写有效 JSON。'); }
      if (!output || Array.isArray(output) || typeof output !== 'object') throw Error('样例 ' + (i + 1) + ' 的期望输出需要使用 JSON 对象。');
      return {input: article.querySelector('[data-input]').value, output};
    });
    await mutate({type: 'prompt-save', system: promptForm.elements.system.value, examples});
  }

  promptForm.onsubmit = e => {
    e.preventDefault();
    busy(e.submitter, async () => {
      await saveDraft();
      notify('已保存提示词草稿。');
    });
  };

  find('[data-do=publish]').onclick = e => busy(e.target, async () => {
    if (!promptForm.reportValidity()) return;
    await saveDraft();
    await mutate({type: 'prompt-publish'});
    notify('已发布提示词，后续云端解析将使用此版本。');
  });

  function renderHistory() {
    const versionNumber = state.versions.findIndex(v => v.id === state.publishedId) + 1;
    find('#published').textContent = '当前发布版本 · v' + versionNumber;
    find('#history').innerHTML = [...state.versions].reverse().map((v, i) => `<details class="provider"><summary>v${state.versions.length - i} · ${esc(new Date(v.createdAt).toLocaleString('zh-CN', {timeZone: 'Asia/Kuala_Lumpur'}))}${v.id === state.publishedId ? ' · 当前版本' : ''}</summary>
    <pre class="code-preview">${esc(v.system)}</pre><p>${v.examples.length} 条样例</p>
    ${v.id === state.publishedId ? '' : `<button class="btn small" type="button" data-version="${esc(v.id)}">回退到此版本</button>`}</details>`).join('');
  }

  find('#history').onclick = e => {
    const trigger = e.target.closest('[data-version]');
    if (!trigger || !confirm(english ? 'Restore this published version?' : '回退当前发布的提示词版本？')) return;
    busy(trigger, async () => {
      await mutate({type: 'prompt-rollback', id: trigger.dataset.version});
      loadDraft();
      notify('已回退发布版本。');
    });
  };

  find('#trial-form').onsubmit = e => {
    e.preventDefault();
    const form = e.target;
    busy(e.submitter, async () => {
      if (!promptForm.reportValidity()) return;
      const output = find('#trial-output');
      output.replaceChildren();
      await saveDraft();
      const trial = await api('admin/trial', Object.fromEntries(new FormData(form)));
      if (!isCurrent()) return;
      const mode = trial.mode === 'cloud' ? '云端模型 · ' + trial.provider : '离线解析';
      output.innerHTML = `<p class="statusline">本次试跑 · ${esc(mode)}</p>${trial.error ? '<p class="question">' + esc(trial.error) + '</p>' : ''}
      <b>原文</b><pre class="code-preview">${esc(trial.original)}</pre>
      <b>已提取字段（金额单位为 sen）</b><pre class="code-preview">${esc(JSON.stringify(trial.fields, null, 2))}</pre>
      <b>需要补充</b>${trial.questions?.length ? '<ul class="plain-list">' + trial.questions.map(q => '<li>' + esc(q) + '</li>').join('') + '</ul>' : '<p>字段齐全。</p>'}`;
    });
  };

  editProvider(null);
  renderProviders();
  loadChatDraft();
  loadDraft();
  renderChatHistory();
  renderHistory();
  setPromptTab('chat');
}
