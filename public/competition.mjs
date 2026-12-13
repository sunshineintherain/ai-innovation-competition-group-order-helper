const workspace = document.querySelector('#workspace');
const notice = document.querySelector('#notice');
const language = document.querySelector('#language');
const escape = value => String(value ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const money = sen => 'RM ' + (sen / 100).toFixed(2);
let lang = 'en', view, busy = false;
const t = (en, zh) => lang === 'en' ? en : zh;
const button = (op, label, value = '', primary = false) =>
  `<button type="button" data-op="${op}" data-value="${escape(value)}" class="${primary ? 'primary' : ''}">${escape(label)}</button>`;
const query = item => `1 ${item.product} at ${item.store} ${item.time}`;
const summary = item => `<h3>${escape(item.product)} × ${escape(item.quantity)}</h3>
  <p>${escape(item.store)} · ${escape(item.time)}</p>`;
function quote(q) {
  const join = q.type === 'join';
  return `<article class="card"><div class="row">${summary(q)}</div>
    <p class="muted">${escape(q.point)}${join ? ' · ' + escape(q.partner) : ''}</p>
    <div class="row"><strong>${t('Your share','你的分摊')} · ${money(q.pay)}</strong>
    ${q.saving > 0 ? `<span class="tag">${t('Save','节省')} ${money(q.saving)}</span>` : ''}</div>
    ${q.underMinimum ? `<p class="muted">${t('Group minimum','团购起送金额')} · ${money(q.minimum)}</p>` : ''}
    ${button(join ? 'join' : 'start', join ? t('Join group','加入拼单') : t('Start group','发起拼单'),q.ref,true)}
    </article>`;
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
function render() {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.querySelector('#home').textContent = t('Return to Home','返回首页');
  language.textContent = t('中文','English');
  const {student, students, shops, history, orders, waiting, quotes, scenario} = view;
  const name = students.find(s=>s.id === student).name;
  const peers = waiting.filter(w=>w.student !== name);
  const suggestion = peers[0] ? query(peers[0]) : query({product:shops[0].items[0].name,store:shops[0].name,time:shops[0].pickupSlots?.[0] ?? ''});
  workspace.innerHTML = `<div class="intro"><div><h1>${t('Campus group orders','校园拼单')}</h1>
    <p>${t('Synthetic data · No real purchases or payments','合成数据 · 不会产生真实购买或付款')}</p></div>
    <span class="tag">${t('Scenario','场景')} ${Number(scenario)+1} · XMUM 2026</span></div>
    <div class="controls"><label class="student">${t('Switch Student','切换学生')}
    <select id="student">${students.map(s=>`<option value="${escape(s.id)}" ${s.id===student?'selected':''}>${escape(s.name)}</option>`).join('')}</select></label>
    <div class="actions">${button('scenario',t('Start New Scenario','开始新场景'))}${button('reset',t('Reset Demo','重置演示'))}</div></div>
    <div class="grid"><section class="panel"><div class="row"><h2>${t('Order assistant','拼单助手')}</h2>
    <span class="tag">${escape(name)}</span></div>
    ${!history.length ? `<div class="prompt"><p>${t('Ask for a quote, join a group, then switch to the host to confirm.','询价并加入拼单，再切换到发起人确认成单。')}</p>
    ${button('chat',suggestion,suggestion)}</div>` : ''}
    <div class="history" role="log">${history.map(h=>`<div class="message ${h.role==='user'?'user':''}"><b>${h.role==='user'?escape(name):t('Assistant','助手')}</b>${escape(h.text)}</div>`).join('')}</div>
    <div class="quotes">${quotes.map(quote).join('')}</div>
    <form class="composer"><input name="message" autocomplete="off" maxlength="160" required aria-label="${t('Message','消息')}" placeholder="${escape(suggestion)}"><button class="primary">${t('Send','发送')}</button></form>
    <small>${t('Use menu items, quantities and times only. Keep personal details private.','仅输入商品、数量和时间。请勿提供个人信息。')}</small></section>
    <aside><section class="panel"><h2>${t('My orders','我的请求')}</h2>
    ${orders.map(order).join('') || `<p class="muted">${t('No orders yet.','暂无订单。')}</p>`}</section>
    <section class="panel"><h2>${t('Open groups','等待拼单')}</h2>
    ${peers.map(w=>`<article class="card">${summary(w)}<div class="row"><span>${escape(w.student)}</span>
    ${button('chat',t('Get quote','获取报价'),query(w))}</div></article>`).join('') || `<p class="muted">${t('No open groups.','暂无可加入的拼单。')}</p>`}</section></aside></div>
    <section class="menu"><h2>${t('Explore the menu','浏览菜单')}</h2><div class="shops">${shops.map(shopCard).join('')}</div></section>`;
  const log = workspace.querySelector('.history');
  log.scrollTop = log.scrollHeight;
}
async function request(action) {
  if (busy) return;
  busy = true;
  notice.hidden = true;
  workspace.inert = true;
  language.disabled = true;
  try {
    const response = await fetch('/api/competition', {
      cache:'no-store', credentials:'same-origin',
      ...(action ? {method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...action,lang,expectedStudent:view.student})} : {})
    });
    const data = await response.json();
    if (!response.ok || data.error) throw Error(data.error || t('Please refresh and try again.','请刷新重试。'));
    view = data;
    render();
    if (action?.op === 'chat') workspace.querySelector('.quotes').scrollIntoView({block:'nearest'});
    if (['join','start','confirm','cancel'].includes(action?.op))
      workspace.querySelector('aside').scrollIntoView({block:'nearest'});
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message;
    notice.scrollIntoView({block:'nearest'});
    if (!view) workspace.innerHTML = button('retry',t('Retry','重试'));
  } finally {
    workspace.inert = false;
    language.disabled = false;
    busy = false;
  }
}
language.onclick = () => {
  lang = lang === 'en' ? 'zh' : 'en';
  if (view) {
    const draft = workspace.querySelector('input')?.value ?? '';
    render();
    workspace.querySelector('input').value = draft;
  }
};
workspace.onchange = e => {
  if (e.target.id === 'student') {
    const student = e.target.value;
    e.target.value = view.student;
    request({op:'switch',student});
  }
};
workspace.onsubmit = e => {
  e.preventDefault();
  const text = e.target.elements.message.value.trim();
  if (text) request({op:'chat',text});
};
workspace.onclick = e => {
  const trigger = e.target.closest('[data-op]');
  if (!trigger) return;
  const {op,value} = trigger.dataset;
  if (op === 'retry') return request();
  if (op === 'fill') {
    const input = workspace.querySelector('input');
    input.value = value;
    input.focus();
    return;
  }
  request(op === 'chat' ? {op,text:value} : value ? {op,ref:value} : {op});
};
request();
