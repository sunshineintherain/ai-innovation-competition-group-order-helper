import { renderImport } from './import.mjs';
import {sessionFetch, setSessionToken} from './session.mjs';
import { applyLanguage, getLanguage, saveLanguage, translate, translateBoardText } from './language.mjs';

const main = document.querySelector('#main');
const notice = document.querySelector('#notice');
const languageToggle = document.querySelector('#language-toggle');
const aliases = 'Aster Birch Clover Dune Echo Fern Grove Hazel Iris Jade Kite Lark'.split(' ');
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = value => value == null ? 'N/A' : 'RM' + (value / 100).toFixed(2);
const itemName = (merchant, id) => merchant?.items.find(i => i.id === id)?.name || id;
let language = getLanguage();
const t = (key, values) => translate(language, key, values);
const boardText = value => translateBoardText(language, value);
const fmtDate = date => new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en-GB', { day:'numeric', month:'short', year:'numeric', timeZone:'UTC' }).format(new Date(date.slice(0,10) + 'T00:00:00Z'));
const dateTime = value => fmtDate(value) + ' · ' + value.slice(11,16) + ' MYT';
const options = (values, selected) => values.map(([value,label]) => `<option value="${escape(value)}" ${value === selected ? 'selected' : ''}>${escape(label)}</option>`).join('');
const lookupMerchant = id => state.merchants.find(m => m.id === id);
const lookupRequest = id => state.requests.find(r => r.id === id);
let state, version = 0, busy = false, noticeTimer, draft, questions = [], parseMode = '', editing = false;
let page = '', parseText = '';
const view = () => ['board','catalog','controls','request'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'board';

async function api(path, body) {
  const res = await sessionFetch(path, body);
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.error || data.message || t('requestFailed')), {status:res.status});
  return data;
}
function notify(message, error = false) {
  notice.textContent = message;
  notice.className = error ? 'show error' : 'show';
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => notice.className = '', error ? 8500 : 4500);
}
async function act(type, payload = {}) {
  version++;
  state = await api('/api/action', { type, ...payload });
  version++;
  render();
  return state;
}
function go(next) {
  if (view() === next) render();
  else location.hash = next;
}
function stamp() {
  return `<div class="dateline"><span class="dot"></span>${t(state.mode === 'demo' ? 'demoSession' : 'liveSession')} <span class="rule"></span> ${escape(dateTime(state.now))}</div>`;
}
function card(group) {
  const first = lookupRequest(group.ids[0]);
  const merchant = lookupMerchant(first.merchant);
  const rules = merchant.offers.filter(rule => group.offerIds ? group.offerIds.includes(rule.id) : group.offer === rule.name);
  const done = group.status === 'complete';
  return `<article class="match ${done ? 'complete' : ''}" aria-label="${t(done ? 'confirmedSummary' : 'proposedGroup')}">
    <div class="match-head"><div><div class="eyebrow">${t(done ? 'confirmedSummary' : 'groupRecommendation')}</div><h3>${escape(merchant.name)}</h3></div><span class="pill">${t(done ? 'confirmed' : 'awaitingConfirmation')}</span></div>
    <div class="meta">${merchant.demo ? t('demoMerchant') : ''}${escape(merchant.point)} · ${escape(fmtDate(first.date))}</div>
    <div class="group-facts"><div><small>${t('sharedPickupWindow')}</small><strong>${escape(group.pickup)}–${escape(group.until)}</strong></div><div><small>${t('confirmBy')}</small><strong>${escape(group.deadline)}</strong></div></div>
    <div class="offer"><span class="offer-mark" aria-hidden="true">%</span><div><small>${t(merchant.demo ? 'simulatedOffer' : 'appliedOffer')}</small><b>${escape(group.offer || t('sharedOrderFees'))}</b>${rules.map(rule => `<small>${rule.type==='fee-waiver' ? t('feeWaivedRule',{threshold:money(rule.threshold)}) : t('offerRule',{discount:money(rule.discount),threshold:money(rule.threshold),cap:money(rule.cap ?? rule.discount)})}</small>`).join('')}</div></div>
    <div class="table-wrap"><table><caption class="sr">${t('priceComparison')}</caption><thead><tr><th>${t('member')}</th><th>${t('bestSolo')}</th><th>${t('groupPay')}</th><th>${t('saved')}</th></tr></thead><tbody>${group.rows.map(row => `<tr><th>${escape(lookupRequest(row.id).alias)}${done ? `<small class="line-item">${escape(lookupRequest(row.id).qty)} × ${escape(itemName(merchant,lookupRequest(row.id).item))}</small>` : ''}</th><td>${row.solo==null?t('belowMinimum'):money(row.solo)}</td><td>${money(row.pay)}</td><td class="positive">${money(row.saving)}</td></tr>`).join('')}<tr class="total"><th>${t('total')}</th><td>${money(group.saving==null?null:group.total+group.saving)}</td><td>${money(group.total)}</td><td>${money(group.saving)}</td></tr></tbody></table></div>
    <p class="reason">${escape(boardText(group.reason))}</p>
    <details><summary>${t('splitSummary')}</summary><p>${t('splitExplanation')}</p></details>
    <div class="confirm-zone"><div class="eyebrow">${t(done ? 'pickupSummary' : 'memberConfirmations')} · ${group.confirmed.length}/${group.ids.length}</div>${done ? `<p>${t('pickupAgreement',{point:escape(merchant.point),pickup:escape(group.pickup),fee:money(merchant.fee),total:money(group.total)})}</p>` : ''}<div class="button-row">${group.ids.map(id => group.confirmed.includes(id) ? `<span class="signed">${t('memberConfirmed',{alias:escape(lookupRequest(id).alias)})}</span>` : `<button class="btn small" data-cmd="confirm" data-key="${escape(group.key)}" data-id="${escape(id)}">${t('confirmFor',{alias:escape(lookupRequest(id).alias)})}</button>`).join('')}</div></div>
  </article>`;
}
function requestCard(r) {
  const m = lookupMerchant(r.merchant);
  const reason = state.waiting[r.id];
  return `<li class="request-card"><div class="request-top"><span class="avatar">${escape(r.alias.slice(0,1))}</span><div><h4>${escape(r.alias)}</h4><small>${t(reason ? 'waiting' : 'inGroup')}</small></div><button class="edit-link" data-cmd="edit" data-id="${escape(r.id)}" aria-label="${t('editAlias',{alias:escape(r.alias)})}">${t('edit')}</button></div><p>${escape(r.qty)} × ${escape(itemName(m,r.item))}</p><small>${escape(m?.name || r.merchant)} · ${escape(fmtDate(r.date))}</small><div class="window">${escape(r.earliest)}–${escape(r.latest)} MYT</div>${reason ? `<p class="wait-reason">${escape(boardText(reason))}</p>` : ''}</li>`;
}
function board() {
  const totalSavings = state.groups.some(g=>g.saving==null) ? null : state.groups.reduce((sum,g) => sum + g.saving, 0);
  const heroTitle = [t('lunchBoardPrefix'), `<em>${t('lunchBoardEmphasis')}</em>`, t('lunchBoardSuffix')].filter(Boolean).join(' ');
  return `<section class="hero"><div class="hero-content">${stamp()}<h1>${heroTitle}<span>.</span></h1><p>${t('boardIntro')}</p><button class="btn citrus" data-cmd="new">${t('newRequest')} <span aria-hidden="true">↗</span></button></div>
    <div class="ticket-art" aria-label="${t('boardTotals',{mode:t(state.mode === 'demo' ? 'simulated' : 'current')})}"><div class="back-ticket" aria-hidden="true"></div><div class="ticket"><div class="ticket-cap">${t('groupSavings')} <span>MYR</span></div><div class="ticket-amount">${money(totalSavings)}</div><div class="ticket-perf"></div><div class="ticket-bottom"><div><small>${t(state.mode === 'demo' ? 'simulatedResults' : 'currentResults')}</small><strong>${t('matchedGroups',{count:state.groups.length,suffix:state.groups.length === 1 ? '' : 's'})}</strong></div><span class="barcode" aria-hidden="true"></span></div></div></div></section>
    <div class="board-layout"><section><div class="section-title"><h2>${t('groupMatches')}</h2><span class="count">${state.groups.length}</span></div>${state.groups.length ? state.groups.map(card).join('') : `<div class="empty"><h3>${t('waitingForMatch')}</h3><p>${t(state.requests.length ? 'waitingWithRequests' : 'waitingWithoutRequests')}</p></div>`}</section>
    <aside><div class="section-title"><h2>${t('requests')}</h2><span class="count">${state.requests.length}</span></div><ol class="request-list">${state.requests.map(requestCard).join('')}</ol>${state.requests.length ? '' : `<p class="empty">${t('noRequests')}</p>`}<button class="add-row" data-cmd="new">${t('addRequest')}</button>
    <section class="activity"><div class="eyebrow"><span class="dot"></span> ${t('agentActivity')}</div><ol>${state.activity.slice(0,5).map(x => `<li>${escape(boardText(x))}</li>`).join('') || `<li>${t('waitingForRequest')}</li>`}</ol>${state.activity.length > 5 ? `<details><summary>${t('earlierActions',{count:state.activity.length - 5})}</summary><ol>${state.activity.slice(5).map(x => `<li>${escape(boardText(x))}</li>`).join('')}</ol></details>` : ''}</section></aside></div>`;
}
function newDraft(r) {
  editing = Boolean(r);
  const m = state.merchants[0];
  draft = r ? {...r} : {id:crypto.randomUUID(), alias:aliases.find(name => !state.requests.some(i => i.alias === name)) || aliases[0], merchant:m?.id || '', item:'', qty:1,point:m?.point || '',date:state.now.slice(0,10),earliest:'',latest:'',minSaving:0};
  questions = []; parseText = ''; parseMode = '';
}
function requestForm() {
  if (!draft) newDraft();
  const m = lookupMerchant(draft.merchant);
  if (!state.merchants.length) return `<div class="page-head"><h1>${t('requestTitle')}</h1><p>${t('activateFirst')}</p><a class="btn solid" href="#catalog">${t('openCatalog')}</a></div>`;
  return `<div class="page-head"><a class="back" href="#board">${t('backBoard')}</a><h1>${t(editing ? 'editRequest' : 'requestTitle')}</h1><p>${t('requestIntro')}</p></div><div class="form-layout"><section class="panel"><h2>${t('lunchRequest')}</h2><label for="intent">${t('describeLunch')}</label><small id="intent-hint">${t('intentHint')}</small><textarea aria-describedby="intent-hint" maxlength="700" id="intent" placeholder="${t('intentPlaceholder')}">${escape(parseText)}</textarea><div class="parse-tools"><button class="btn" data-cmd="parse">${t('readRequest')}</button><small>${escape(boardText(parseMode || state.language))}</small></div>${questions.length ? `<div class="question" role="status">${questions.map(q => `<p>${escape(boardText(q))}</p>`).join('')}</div>` : ''}
    <form id="request-form"><h3>${t('reviewDetails')}</h3><div class="fields"><label>${t('studentAlias')}<select name="alias">${options(aliases.map(x=>[x,x]),draft.alias)}</select></label><label>${t('merchant')}<select name="merchant" required><option value="">${t('chooseMerchant')}</option>${options(state.merchants.map(v=>[v.id,v.name]),draft.merchant)}</select></label><label class="wide">${t('menuItem')}<select name="item" required><option value="">${t('chooseItem')}</option>${options((m?.items || []).map(i=>[i.id,i.name+' · '+money(i.price)]),draft.item)}</select></label><label>${t('quantity')}<input name="qty" type="number" min="1" max="20" required value="${escape(draft.qty)}"></label><label>${t('minimumSaving')}<input name="minimum" type="number" min="0" max="10000" step=".01" required value="${(draft.minSaving/100).toFixed(2)}"></label><label>${t('pickupPoint')}<select name="point" required><option value="">${t('choosePoint')}</option>${options(m ? [[m.point,m.point]] : [],draft.point)}</select></label><label>${t('pickupDate')}<input name="date" type="date" required value="${escape(draft.date)}"></label><label>${t('earliestPickup')}<input type="time" name="earliest" required value="${escape(draft.earliest)}"></label><label>${t('latestPickup')}<input type="time" name="latest" required value="${escape(draft.latest)}"></label></div><div class="form-actions"><button class="btn solid" type="submit">${t(editing ? 'saveChanges' : 'publishRequest')}</button>${editing ? `<button type="button" class="edit-link" data-cmd="withdraw">${t('withdrawRequest')}</button>` : `<a class="edit-link" href="#board">${t('cancel')}</a>`}</div></form></section>
    <aside class="panel info">${m ? `<div class="eyebrow">${t('merchantTimings')}</div><h2>${escape(m.name)}</h2><p>${m.demo ? t('demoMerchant') : ''}${escape(m.point)}</p><dl><dt>${t('openingHours')}</dt><dd>${escape(m.open)}–${escape(m.close)}</dd><dt>${t('orderCutoff')}</dt><dd>${escape(m.cutoff)} MYT</dd><dt>${t('preparationTime')}</dt><dd>${escape(m.prep)} ${t('minutes')}</dd><dt>${t('feePerOrder')}</dt><dd>${money(m.fee)}</dd></dl><p>${t('pickupWindowHelp')}</p>` : `<h2>${t('merchantTimings')}</h2><p>${t('selectMerchantHelp')}</p>`}</aside></div>`;
}
function controls() {
  return `<div class="page-head"><h1>${t('controls')}</h1><p>${t('controlsIntro')}</p></div><div class="panel control"><h2>${t('lunchScenario')}</h2><p>${t('scenarioHelp')}</p><div class="button-row"><button class="btn solid" data-cmd="reset">${t('resetDemo')}</button><a class="btn" href="/slides.html">${t('presentationSlides')}</a></div><hr><h2>${t('boardClock')}</h2><p>${escape(dateTime(state.now))} · ${t('modeLabel',{mode:t(state.mode === 'demo' ? 'demoMode' : 'liveMode')})}</p>${state.mode === 'demo' ? `<form id="clock-form"><label>${t('simulatedMalaysiaTime')}<input type="datetime-local" required name="now" value="${escape(state.now.slice(0,16))}"></label><button class="btn" type="submit">${t('updateTime')}</button></form>` : ''}<hr><h2>${t('publicBoard')}</h2><p>${t('publicBoardHelp')}</p><button class="btn" data-cmd="live">${t('openPublicBoard')}</button></div>`;
}
function render() {
  if (!state) return;
  const next = view();
  if (page === 'request' && next !== 'request') draft = null;
  page = next;
  document.querySelectorAll('[data-tab]').forEach(a => a.dataset.tab === page ? a.setAttribute('aria-current','page') : a.removeAttribute('aria-current'));
  document.querySelector('#board-status').textContent = t(state.mode === 'demo' ? 'demoWorkspace' : 'liveWorkspace');
  main.innerHTML = page === 'board' ? board() : page === 'request' ? requestForm() : page === 'controls' ? controls() : `<div class="page-head"><h1>${t('catalog')}</h1><p>${t('catalogIntro')}</p></div><div id="catalog-panel" class="panel catalog"></div>`;
  if (page === 'catalog') renderImport(main.querySelector('#catalog-panel'),state,act,{t,translateText:boardText});
  applyLanguage(main, language);
}

applyLanguage(document, language);
languageToggle.addEventListener('click', () => {
  language = saveLanguage(language === 'en' ? 'zh' : 'en');
  applyLanguage(document, language);
  render();
});
function capture() {
  const form = main.querySelector('#request-form');
  if (!form) return;
  const f = Object.fromEntries(new FormData(form));
  const [rm, sen = ''] = f.minimum.split('.');
  Object.assign(draft, {alias:f.alias,merchant:f.merchant,item:f.item,point:f.point,qty:Number(f.qty),date:f.date,earliest:f.earliest,latest:f.latest,minSaving:Number(rm)*100 + Number(sen.padEnd(2,'0'))});
  parseText = main.querySelector('#intent').value;
}
main.addEventListener('change', e => {
  if (e.target.name !== 'merchant' || !main.querySelector('#request-form')?.contains(e.target)) return;
  capture();
  draft.item = ''; draft.point = lookupMerchant(draft.merchant)?.point || '';
  render();
});
async function run(fn) {
  if (busy) return;
  busy = true;
  try { await fn(); } catch(e) { notify(boardText(e.message), true); } finally { busy = false; }
}
main.addEventListener('click', e => {
  const btn = e.target.closest('[data-cmd]');
  if (!btn) return;
  run(async () => {
    const cmd = btn.dataset.cmd;
    if (cmd === 'new' || cmd === 'edit') { newDraft(cmd==='edit' ? lookupRequest(btn.dataset.id) : null); go('request'); }
    if (cmd === 'parse') {
      capture();
      if (!parseText.trim()) { main.querySelector('#intent').focus(); notify(t('describeFirst')); return; }
      const result = await api('/api/parse', {text:parseText,merchant:draft.merchant});
      const fields = result.fields || {};
      for (const key of ['merchant','item','point','date','earliest','latest']) draft[key] = fields[key] ?? '';
      draft.qty = fields.qty ?? 1;
      draft.minSaving = fields.minSaving ?? 0;
      questions = result.questions || []; parseMode = result.mode;
      render(); notify(t(questions.length ? 'reviewMissing' : 'requestUnderstood'));
    }
    if (cmd === 'confirm') { await act('confirm',{id:btn.dataset.id,key:btn.dataset.key}); notify(t('confirmationRecorded')); }
    if (cmd === 'withdraw') { await act('withdraw',{id:draft.id}); go('board'); notify(t('requestWithdrawn')); }
    if (cmd === 'reset') { await act('reset'); go('board'); notify(t('demoRestored')); }
    if (cmd === 'live') { await act('live'); go('board'); }
  });
});
main.addEventListener('submit', e => {
  if (!['request-form','clock-form'].includes(e.target.id)) return;
  e.preventDefault();
  run(async () => {
    if (e.target.id === 'clock-form') {await act('clock',{now:new FormData(e.target).get('now')}); go('board'); return;}
    capture();
    if(draft.earliest > draft.latest) throw new Error(t('invalidPickupOrder'));
    await act('save',{request:{...draft}}); go('board'); notify(t('requestSaved'));
  });
});
window.addEventListener('hashchange', () => {render(); window.scrollTo(0,0);});
async function refresh() {
  if (busy) return;
  const currentVersion = version;
  try {
    const next = await api('/api/state');
    if (version !== currentVersion || busy) return;
    const changed = JSON.stringify(state) !== JSON.stringify(next);
    state = next;
    if ((page === '' || page === 'board') && changed) render();
  } catch(e) {
    if (e.status===401 || e.status===403) {
      if (e.status===401) setSessionToken(null);
      location.replace('/#admin');
      return;
    }
    if (!state) main.innerHTML = `<div class="empty"><h2>${t('boardOpenFailed')}</h2><p>${t('checkServer')}</p></div>`;
    notify(e.message,true);
  }
}
await refresh();
setInterval(refresh, 4000);

