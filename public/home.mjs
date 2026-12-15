import {deliveryFields, deliveryLabel, formDelivery, timeChoices} from './order-checkout.mjs';
import {mountAdmin} from './admin.mjs';
import {mountAssistant,renderContacts} from './assistant-ui.mjs';
import {mountDemoConsole} from './demo-console.mjs';
import {sessionFetch, sessionToken, setSessionToken} from './session.mjs';
import {installHomeLanguage} from './home-language.mjs';
import {mountMultiOrders} from './multi-ui.mjs';
import {intakeMultiOrder} from './multi-intake.mjs';

installHomeLanguage();

// A recently verified model turn in the same tab is the only positive signal.
function demoLink() {
  let live = false;
  try {
    const age = Date.now() - Number(sessionStorage.getItem('competition.lastLive'));
    live = age >= 0 && age < 300000;
  } catch {}
  return '<a href="/competition">' + (live ? 'Try Live AI Demo' : 'Try Live Demo') + '</a>';
}

const main = document.querySelector('#main');
const nav = document.querySelector('#nav');
const account = document.querySelector('#account');
const notice = document.querySelector('#notice');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const rm = sen => 'RM' + (sen / 100).toFixed(2);
const savingLabel = sen => sen == null ? '不适用' : rm(sen);
const button = (name, action, style='') => `<button type="button" class="btn small ${style}" data-do="${action}">${name}</button>`;
const option = (id, name, selected) => `<option value="${esc(id)}" ${id === selected ? 'selected' : ''}>${esc(name)}</option>`;
let user, board, route, noticeTimer, boardGeneration = 0, pollBusy = false;
let importedMultiDraft;
let demoHost = null, demoStarted = false;

/* 竞赛演示模式：把「场景控制台」挂在主内容之后，评委点开即可操作。 */
async function ensureDemoConsole() {
  if (demoStarted) return;
  demoStarted = true;
  if (!demoHost) {
    demoHost = document.createElement('div');
    demoHost.id = 'demo-console-host';
    demoHost.className = 'shell';
    main.parentElement.insertBefore(demoHost, main.nextSibling);
  }
  try {
    await mountDemoConsole(demoHost, {api, esc, rm, onChanged: refreshViews});
  } catch (error) {
    demoHost.replaceChildren();
  }
}

/* 场景事件之后，重新拉取看板与助手视图，让变化卡片立刻出现在对话里。 */
async function refreshViews() {
  if (route === 'board' || route === 'assistant') await openRoute();
}

function notify(message, error=false) {
  clearTimeout(noticeTimer);
  notice.setAttribute('role', error ? 'alert' : 'status');
  notice.textContent = message;
  notice.className = error ? 'show error' : 'show';
  noticeTimer = setTimeout(() => notice.className = '', error ? 9000 : 4000);
}
function showLoadError(message, retry) {
  main.innerHTML = `<section class="panel" role="alert"><h2>无法读取页面</h2><p>${esc(message)}</p><button type="button" class="btn solid" data-retry-load>重试</button></section>`;
  main.querySelector('[data-retry-load]').onclick = () => retry().catch(err => {
    notify(err.message, true);
    showLoadError(err.message, retry);
  });
}
async function api(path, body) {
  const token = sessionToken();
  if (body && (path === 'assistant' || path === 'admin/chat-trial')) {
    body = {...body, language: document.documentElement.lang === 'en' ? 'en' : 'zh'};
  }
  let response;
  try {
    response = await sessionFetch('/api/' + path, body, token);
  } catch {
    throw Object.assign(Error('无法连接服务，请检查网络后重试。'), {status: 0});
  }
  const data = await response.json().catch(() => null);
  if (token !== sessionToken()) throw Object.assign(Error('登录状态已更新，请重试。'), {status: 409});
  if (!response.ok) {
    if (response.status === 401 && user && path !== 'login' && path !== 'register') {
      setSessionToken(null);
      user = null;
      demoStarted = false;
      if (demoHost) demoHost.replaceChildren();
      authView();
      notify('登录已过期，请重新登录。', true);
    }
    const fallback = response.status >= 500 ? '服务暂时不可用，请稍后重试。' : '请求未完成，请重试。';
    throw Object.assign(Error(data?.error || fallback), {status: response.status, serviceDate: data?.serviceDate, reason: data?.reason});
  }
  if (data === null) throw Object.assign(Error('服务暂时不可用，请稍后重试。'), {status: response.status});
  return data;
}
async function busy(trigger, task) {
  if (trigger) trigger.disabled = true;
  try { await task(); } catch (error) { notify(error.message, true); }
  finally { if (trigger) trigger.disabled = false; }
}
function header() {
  nav.innerHTML = user ? `<a href="#" ${route==='assistant'?'aria-current="page"':''}>AI 拼单助手</a>${demoLink()}
    <a href="#multi-orders" ${route==='multi'?'aria-current="page"':''}>多人拼单</a>
    <a href="#orders" ${route==='board'?'aria-current="page"':''}>我的请求</a>
    <a href="#profile" ${route==='profile'?'aria-current="page"':''}>${user.whatsappBound?'个人资料':'补填 WhatsApp'}</a>` +
    (user.role === 'admin' ? `<a href="#admin" ${route==='admin'?'aria-current="page"':''}>管理后台</a><a href="/admin-demo">目录与演示</a>` : '') : '';
  account.innerHTML = user ? `<span>${esc(user.name)}</span>` + button('退出','logout') : '';
}
account.onclick = e => {
  if (e.target.closest('[data-do=logout]')) busy(e.target, async () => {
    await api('logout', {});
    setSessionToken(null);
    user = null;
    demoStarted = false;
    if (demoHost) demoHost.replaceChildren();
    history.replaceState(null,'',location.pathname);
    authView();
  });
};
function authView(register=false) {
  ++boardGeneration;
  board = null;
  route = 'auth'; header();
  main.innerHTML = `<div class="auth-layout"><section class="auth-hero"><h1>校园拼单</h1>
    <p>告诉助手你想拼什么、预算和取货时间，也可以从菜单选商品。</p>
    <div class="competition-links">${demoLink()}
      <a href="#auth" data-auth="login">Sign In</a>
      <a href="#auth" data-auth="register">Create Account</a></div>
    <small>Competition Demo · No registration needed</small></section>
    <section class="panel"><div class="auth-title"><h2>${register?'注册账号':'账号登录'}</h2>
    ${button(register?'已有账号，去登录':'注册账号','switch')}</div>
    <form id="auth" class="stack"><label>用户名<input name="name" autocomplete="username" required${register?' aria-describedby="username-hint"':''}></label>
    ${register?'<small id="username-hint">用户名可包含空格、符号和表情，共 2 至 40 个字符。</small>':''}
    <label>密码<input name="password" type="password" autocomplete="${register?'new':'current'}-password" required ${register?'minlength="10"':''} maxlength="128"></label>
    ${register?'<small>密码至少 10 个字符。</small>'+whatsappField():''}<button class="btn solid">${register?'注册并登录':'登录'}</button></form></section></div><div class="auth-mascot" aria-hidden="true"><img src="/pigeon-dance.webp" alt=""></div>`;
  for (const link of main.querySelectorAll('[data-auth]')) link.onclick = event => {
    event.preventDefault();
    authView(link.dataset.auth === 'register');
    main.querySelector('#auth input').focus();
  };
  main.querySelector('[data-do=switch]').onclick = () => authView(!register);
  main.querySelector('form').onsubmit = e => {
    e.preventDefault();
    busy(e.submitter, async () => {
      const result = await api(register?'register':'login', Object.fromEntries(new FormData(e.target)));
      if (!e.target.isConnected) return;
      setSessionToken(result.token);
      user = (await api('me')).user;
      await openRoute();
    });
  };
}
function whatsappField() {
  return '<label>WhatsApp 号码<input name="whatsapp" type="tel" autocomplete="tel" placeholder="+60 12 345 6789" required maxlength="32"></label><small>请填写含国家或地区区号的号码。拼单成功后，号码只向该笔拼单的其他成员显示。</small>';
}
function profileView() {
  const generation = boardGeneration;
  main.innerHTML=`<div class="auth-layout"><section class="auth-hero"><h1>个人资料</h1>
    <p>拼单成功后，你可以在订单详情查看其他成员的 WhatsApp。</p></section>
    <section class="panel"><h2>WhatsApp 联系方式</h2>${user.whatsappBound ? '<p>已绑定 WhatsApp。</p><a href="#orders">查看我的请求</a>' :
      `<form class="stack">${whatsappField()}<button class="btn solid">绑定并进入商品页</button></form>`}</section></div>`;
  const form=main.querySelector('form');
  if (!form) return;
  form.onsubmit = event => {
    event.preventDefault();
    busy(event.submitter,async()=>{
      const result = await api('whatsapp',Object.fromEntries(new FormData(event.target)));
      if (!user) return;
      user = result.user;
      // Binding can finish after someone has navigated away. Keep the newer route.
      if (generation !== boardGeneration || location.hash !== '#profile') {
        header();
        return;
      }
      history.replaceState(null,'',location.pathname);
      await openRoute();
    });
  };
}
async function openRoute() {
  if (!user) return authView();
  const generation = ++boardGeneration;
  const multiRoute = location.hash.match(/^#multi-orders(?:\/([a-f0-9-]{36}))?$/i);
  route = user.role === 'admin' && location.hash === '#admin' ? 'admin' :
    multiRoute ? 'multi' : location.hash === '#orders' ? 'board' : location.hash === '#profile' ? 'profile' : 'assistant';
  header();
  if (route==='profile') return profileView();
  main.innerHTML = '<p class="loading">正在读取…</p>';
  if (route==='multi') {
    let data;
    try { data=await api('multi-orders'+(multiRoute[1]?'?task='+multiRoute[1]:'')); }
    catch (error) {
      if (error.message!=='multi_not_found') throw error;
      data=await api('multi-orders');
    }
    if (generation===boardGeneration) {
      mountMultiOrders(main,{api,esc,rm,data,imported:importedMultiDraft,isCurrent:()=>boardGeneration===generation});
      importedMultiDraft=undefined;
    }
    return;
  }
  if (route==='assistant') {
    const data=await api('assistant');
    function handoffMulti(text) {
      const draft=intakeMultiOrder(text,document.documentElement.lang==='en');
      if (!draft) return false;
      importedMultiDraft=draft;
      location.hash='#multi-orders';
      return true;
    }
    if (generation===boardGeneration) mountAssistant(main,{api,esc,rm,data,handoffMulti,isCurrent:()=>boardGeneration===generation});
    await ensureDemoConsole();
    return;
  }
  const data = await api('my-board');
  if (generation !== boardGeneration) return;
  board = data;
  if (route === 'admin') {
    const admin = await api('admin');
    if (generation === boardGeneration) mountAdmin(main,{api,esc,notify,busy,button,option,board,admin,isCurrent:()=>boardGeneration===generation});
  } else boardView();
  await ensureDemoConsole();
}
function menu(id) { return board.merchants.find(m => m.id === id); }
function clock(shop) { return shop.demo && board.demoNow ? board.demoNow : board.now; }
function restaurantOptions(merchants, selected) {
  return [true,false].map(demo=>{
    const shops=merchants.filter(m=>m.demo===demo);
    return shops.length ? `<optgroup label="${demo?'演示商家':'真实商家'} · ${shops.length} 家">${shops.map(m=>option(m.id,m.name+' · '+deliveryLabel(m),selected)).join('')}</optgroup>` : '';
  }).join('');
}
function boardView() {
  main.innerHTML = `<div class="page-head"><h1>我的拼单</h1><a class="btn small" href="#multi-orders">查看多人订单</a></div><div class="home-grid">
  <section class="panel" id="composer"><h2>发布需求</h2><form class="stack" id="intent-form">
  <label>选择餐厅<select name="merchant" required>${restaurantOptions(board.merchants)}</select></label>
  <small id="restaurant-count"></small>
  <div class="menu-note" id="menu"></div>
  <label>拼单需求<textarea name="text" maxlength="700" placeholder="例如：我想在 Demo Café 拼两份 Lunch Set，今天 12:30 到 12:50 能取，每份预算不超过 RM15。"></textarea></label>
  <div><p class="statusline" id="service-mode"></p><div class="button-row"><button class="btn solid" type="submit">解析需求</button>
  ${button('手动填写','manual')}</div></div></form><section id="review" aria-live="polite"></section></section>
  <section class="panel" id="mine"><h2>请求与方案</h2><div id="orders"></div><small id="sync"></small></section></div>`;
  const input = main.querySelector('#intent-form');
  const review = main.querySelector('#review');
  let editId = null;
  let revision = 0;
  let parsedFields = {};
  let dateConflict = false;
  const selected = () => menu(input.elements.merchant.value);
  let catalog = board.merchants;
  let pickupDate = selected() ? clock(selected()).slice(0,10) : '';
  input.addEventListener('catalog-refresh', () => {
    const demos = board.merchants.filter(m=>m.demo).length;
    main.querySelector('#restaurant-count').textContent = `目录共有 ${demos} 家演示商家、${board.merchants.length-demos} 家真实商家。`;
    if (JSON.stringify(catalog)!==JSON.stringify(board.merchants)) {
      input.elements.merchant.innerHTML=restaurantOptions(board.merchants,input.elements.merchant.value);
      catalog=board.merchants;
      updateMenu();
    }
  });
  function updateMenu() {
    const shop = selected();
    main.querySelector('#menu').innerHTML = shop ? `<p><b>${deliveryLabel(shop)}</b> · ${esc(shop.open)}–${esc(shop.close)} 营业</p>
      <p>${shop.items.map(i=>esc(i.name)+' '+rm(i.price)).join(' · ')}</p>
      <p>每单费用 ${rm(shop.fee)}${shop.minimumSubtotal ? ' · 起送商品小计 '+rm(shop.minimumSubtotal) : ''}</p>
      ${shop.offers.map(o=>`<p>${esc(o.name)} · 合资格商品小计满 ${rm(o.threshold)} ${o.type==='fee-waiver'?'免配送费':'减 '+rm(Math.min(o.discount,o.cap))} · ${o.scope==='group'?'合单适用':o.scope==='solo'?'单点适用':'单点及合单适用'}</p>`).join('')}
      <p id="pickup-day">取餐日期 · ${esc(pickupDate)} MYT</p>
      ${shop.demo?`<p>固定演示时间 · ${esc(clock(shop).replace('T',' '))} MYT</p>`:''}` : '当前没有可选餐厅。';
  }
  function resetEditor(){
    editId=null; revision++; parsedFields={}; dateConflict=false; review.replaceChildren(); input.reset();
    pickupDate=selected()?clock(selected()).slice(0,10):'';
    input.querySelector('[type=submit]').textContent='解析需求';
    main.querySelector('#composer h2').textContent='发布需求'; updateMenu();
  }
  input.oninput = () => {revision++; parsedFields={}; dateConflict=false; review.replaceChildren();};
  input.elements.merchant.onchange = () => {
    if (!editId && selected()) pickupDate=clock(selected()).slice(0,10);
    updateMenu();
  };
  function acceptUpdatedDate(error, enteredFields) {
    if (!error.serviceDate || editId) return;
    pickupDate=error.serviceDate;
    parsedFields={...parsedFields,...enteredFields,earliest:undefined,latest:undefined};
    updateMenu();
    if (review.querySelector('form')) showReview(parsedFields);
  }
  input.onsubmit = e => {
    e.preventDefault();
    if (!input.elements.text.value.trim()) return notify('请先写下需求，或选择手动填写。', true);
    const token=++revision;
    busy(e.submitter,async () => {
      let draft;
      try {
        draft = await api('my-parse',{...Object.fromEntries(new FormData(input)),serviceDate:pickupDate,...(editId?{id:editId}:{})});
      } catch (error) {
        if (token===revision && input.isConnected) acceptUpdatedDate(error);
        throw error;
      }
      if(token!==revision || !input.isConnected) return;
      parsedFields=draft.fields;
      dateConflict=!!draft.dateConflict;
      showReview(parsedFields,draft);
      input.querySelector('[type=submit]').textContent='重新解析';
    });
  };
  function showReview(fields={}, draft={mode:'manual'}) {
    const shop=selected();
    if (!shop) return;
    const hint = draft.mode==='cloud' ? '云端模型 · '+(draft.provider || '') : draft.mode==='offline'?'离线解析':'手动填写';
    const moneyField=(name,label)=>`<label>${label}<input name="${name}" type="number" min="0" max="10000" step=".01" placeholder="不限" value="${fields[name]==null?'':esc((fields[name]/100).toFixed(2))}"></label>`;
    const now=clock(shop).slice(11);
    const mins = time => Number(time.slice(0,2))*60 + Number(time.slice(3));
    const quickTimes=now>=shop.open && now<=shop.cutoff
      ? timeChoices((shop.pickupSlots ?? ['12:30','13:00','18:00','18:30']).filter(t=>mins(t)>=mins(now)+shop.prep && t<=shop.close))
      : [];
    review.innerHTML=`<form class="subform" id="review-form"><h3>${editId?'修改请求':'核对后发布'}</h3><p class="statusline">本次填写方式 · ${esc(hint)}</p>
    ${draft.error?`<p class="question" role="alert">${esc(draft.error)}。可重新解析或直接补齐下方字段。</p>`:''}
    ${draft.questions?.length?`<div class="question"><b>请补充或核对</b><ul>${draft.questions.map(q=>'<li>'+esc(q)+'</li>').join('')}</ul></div>`:''}
    ${dateConflict && draft.mode==='manual'?'<p class="question">当前只支持当天取餐。请修改原文中的日期，并重新确认当天的取餐时间。</p>':''}
    <p class="summary">${esc(shop.name)} · ${deliveryLabel(shop)}</p><div class="fields">
    <label>菜品<select required name="item">${option('','请选择菜品',fields.item)}${shop.items.map(i=>option(i.id,i.name+' · '+rm(i.price),fields.item)).join('')}</select></label>
    <label>数量<input required name="qty" type="number" min="1" max="20" step="1" value="${esc(fields.qty??(draft.mode==='manual'?1:''))}"></label>
    <p class="wide">取餐日期 · <strong>${esc(pickupDate)}</strong> MYT</p>
    <div class="wide checkout-quick" aria-label="常用取餐时间（可手动修改）">${quickTimes.map(t=>`<button type="button" class="btn small" data-quick-time="${esc(t)}">${esc(t)}</button>`).join('')}</div>
    <label>最早取餐<input required name="earliest" type="time" value="${esc(fields.earliest)}"></label>
    <label>最晚取餐<input required name="latest" type="time" value="${esc(fields.latest)}"></label>
    <div class="wide checkout-location">${deliveryFields(shop,fields)}</div>
    ${moneyField('budgetPerItem','每份预算上限（RM）')}${moneyField('budgetTotal','总预算上限（RM）')}${moneyField('minSaving','最低节省金额（RM）')}</div>
    <div class="form-actions"><button class="btn solid" ${dateConflict?'disabled':''}>${editId?'保存修改':'确认发布'}</button>${button('取消','cancel')}</div></form>`;
    const form=review.querySelector('form');
    form.querySelectorAll('[data-quick-time]').forEach(btn=>btn.onclick=()=>{
      form.elements.earliest.value=btn.dataset.quickTime;
      form.elements.latest.value=btn.dataset.quickTime;
    });
    form.querySelector('[data-do=cancel]').onclick=resetEditor;
    form.onsubmit=e=>{
      e.preventDefault();
      busy(e.submitter,async()=>{
        const values=Object.fromEntries(new FormData(form));
        const request={merchant:shop.id,item:values.item,qty:Number(values.qty),serviceDate:pickupDate,...formDelivery(form),
          earliest:values.earliest,latest:values.latest,text:input.elements.text.value,minSaving:Math.round(Number(values.minSaving)*100)};
        if(editId) request.id=editId;
        for(const k of ['budgetPerItem','budgetTotal']) if(values[k]!=='') request[k]=Math.round(Number(values[k])*100);
        try { await change({type:'save',request}); }
        catch (error) { if (form.isConnected) acceptUpdatedDate(error,request); throw error; }
        if (!form.isConnected) return;
        resetEditor();notify('已保存请求，并重新检查匹配。');
      });
    };
    review.scrollIntoView({block:'nearest'});
  }
  input.querySelector('[data-do=manual]').onclick=()=>{revision++;showReview(parsedFields);};
  const pendingKey = 'campus-pending-' + user.id;
  function readPendingMap() {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(pendingKey) || '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch { return {}; }
  }
  function writePendingMap(map) {
    try { sessionStorage.setItem(pendingKey, JSON.stringify(map)); } catch {}
  }
  async function change(action){
    const token=++boardGeneration;
    const signature=JSON.stringify(action);
    const pendingMap=readPendingMap();
    const requestId=pendingMap[signature] || crypto.randomUUID();
    pendingMap[signature]=requestId;
    writePendingMap(pendingMap);
    const payload={...action, requestId};
    try {
      const updated=await api('my-action',payload);
      const after=readPendingMap();
      if (after[signature]===requestId) { delete after[signature]; writePendingMap(after); }
      if(token!==boardGeneration || !input.isConnected) return;
      board=updated; renderOrders();
    } catch (error) {
      if (error.status && error.status < 500) {
        const after=readPendingMap();
        if (after[signature]===requestId) { delete after[signature]; writePendingMap(after); }
      }
      if (error.status === 409 && input.isConnected) {
        try {
          const fresh = await api('my-board');
          if (token===boardGeneration && input.isConnected) { board=fresh; renderOrders(); }
        } catch {}
      }
      throw error;
    }
  }
  main.querySelector('#orders').onclick=e=>{
    const trigger=e.target.closest('button[data-do]');
    if(!trigger) return;
    const r=board.requests.find(r=>r.id===trigger.closest('[data-request]').dataset.request);
    if(!r) return;
    if(trigger.dataset.do==='edit'){
      revision++;editId=r.id;parsedFields=r;dateConflict=false;pickupDate=r.date;input.elements.merchant.value=r.merchant;input.elements.text.value=r.text||'';
      main.querySelector('#composer h2').textContent='编辑需求';
      updateMenu();showReview(r);main.querySelector('#composer').scrollIntoView({block:'start'});
    }else if(trigger.dataset.do==='withdraw'){
      const promptText = document.documentElement.lang === 'en'
        ? 'Withdraw this request? Any existing group offer will be recalculated.'
        : '撤回这条请求？已有的拼单方案会重新计算。';
      if(confirm(promptText)) busy(trigger,async()=>{
        await change({type:'withdraw',id:r.id}); if(editId===r.id) resetEditor();notify('已撤回请求。');
      });
    }else if(trigger.dataset.do==='confirm') busy(trigger,async()=>{
      await change({type:'confirm',id:r.id,key:trigger.closest('[data-key]').dataset.key});notify('已确认自己的金额和取餐时间。');
    });
  };
  updateMenu();renderOrders();
}
const waitingReasons = new Map([
  ['Waiting for another request at this merchant and pickup point.','正在等同一家餐厅、同一栋宿舍楼的同学发布请求。'],
  ['Your pickup windows do not overlap.','取餐时段没有交集。可调整自己的时段，或继续等待其他同学。'],
  ['Your pickup window has expired.','这条请求的取餐时间已过。'],
  ['Waiting for the merchant to accept orders on your pickup date.','待取餐当日餐厅接受下单后重新匹配。'],
  ['Waiting for the merchant to open.','正在等餐厅开始营业。'],
  ['The order cutoff has passed.','今天的下单截止时间已过。'],
  ['Merchant preparation or closing time falls outside your pickup window.','备餐时间或打烊时间与取餐时段冲突。'],
  ['This group would have no net saving over the best solo prices.','当前组合比各自单点没有更省钱。'],
  ['The offer has expired. This group would have no net saving.','优惠已过期，当前组合没有节省金额。'],
  ['Another feasible group was selected for the board.','系统已为其他成员安排了更合适的方案，您的请求会继续匹配。'],
  ['This item is unavailable.','当前菜单已下架此菜品，请编辑请求。']
]);
function renderOrders(){
  const orders=document.querySelector('#orders');
  if(!orders) return;
  document.querySelector('#intent-form').dispatchEvent(new Event('catalog-refresh'));
  document.querySelector('#service-mode').textContent='当前解析服务 · '+board.mode;
  const html=board.requests.map(r=>{
    const shop=menu(r.merchant);
    const group=board.groups.find(g=>g.ids.includes(r.id));
    const item=shop?.items.find(i=>i.id===r.item);
    const addonItems=(r.addons??[]).map(a=>({
      name:shop?.items.find(i=>i.id===a.item)?.name??a.item,
      price:shop?.items.find(i=>i.id===a.item)?.price??0,
      qty:a.qty,
    }));
    const ownSubtotal=(item?item.price*r.qty:0)+addonItems.reduce((sum,a)=>sum+a.price*a.qty,0);
    const belowMinimum=item && ownSubtotal < shop.minimumSubtotal;
    const addonLabel=addonItems.length ? '、'+addonItems.map(a=>`${esc(a.name)} × ${esc(a.qty)}`).join('、') : '';
    const terms=[r.budgetPerItem!=null?'每份上限 '+rm(r.budgetPerItem):'',r.budgetTotal!=null?'总预算 '+rm(r.budgetTotal):'',r.minSaving?'至少节省 '+rm(r.minSaving):''].filter(Boolean);
    const assistant = r.assistant;
    return `<article class="own-card" data-request="${esc(r.id)}"><h3>${esc(shop?.name)}</h3>
    <p>${esc(item?.name)} × ${esc(r.qty)}${addonLabel}<br>${esc(r.date)} · ${esc(r.earliest)}–${esc(r.latest)}</p>
    ${r.dorm ? `<p class="meta">宿舍楼：${esc(r.dorm)}</p>` : r.handoff ? `<p class="meta">我的交接偏好：${esc(r.handoff)}</p>` : ''}
    ${belowMinimum && !group?`<p class="meta">单点商品小计 ${rm(ownSubtotal)}，低于 ${rm(shop.minimumSubtotal)} 起送门槛。可等待合单。</p>`:''}
    ${terms.length?`<p class="meta">${esc(terms.join(' · '))}</p>`:''}
    ${group?proposal(group,r):`<p class="question"><b>等待匹配</b><br>${esc((document.documentElement.lang==='en' ? null : waitingReasons.get(board.waiting[r.id]))||board.waiting[r.id])}</p>`}
    <div class="button-row">${assistant?'<a class="btn small" href="#">打开 AI 拼单助手</a>'+demoLink():button('编辑请求','edit')+(group?.status==='complete'&&group.assistant?'':button('撤回请求','withdraw'))}</div></article>`;
  }).join('')||'<p class="muted">还没有发布请求。发布后可在这里查看匹配进展。</p>';
  if(orders.dataset.content!==html){orders.innerHTML=html;orders.dataset.content=html;}
  document.querySelector('#sync').textContent='页面会自动更新拼单状态。';
}
function pickupSection(g){
  if (!g.dorm) {
    const runner = g.runnerAlias ? `<p class="meta">取餐人：${esc(g.runnerAlias)}。</p>` : '';
    const subsidy = g.feeSubsidy ? `<p class="meta">当时取餐人免配送费分摊 ${rm(g.feeSubsidy)}。</p>` : '';
    const rebate = g.pickupRebate ? `<p class="meta">当时平台取餐补贴 ${rm(g.pickupRebate)}。</p>` : '';
    return runner + subsidy + rebate;
  }
  if (g.deliveryClass===1) return '<p class="meta">餐厅直送宿舍楼下。</p>';
  if (!g.runnerAlias) return '';
  return `<p class="meta">${g.runnerAssignment==='random' ? '随机指定取餐人：' : '取餐人：'}${esc(g.runnerAlias)}，
    从学校门口取整单，带到 ${esc(g.dorm)} 楼下。</p>`;
}
function proposal(g,r){
  const own=g.rows.find(row=>row.id===r.id);
  return `<section class="match" data-key="${esc(g.key)}"><h3>${g.status==='complete'?'全员已确认':'拼单方案'}</h3>
    <p>共同取餐 <b>${esc(g.pickup)}–${esc(g.until)}</b> · ${r.dorm ? esc(r.dorm)+' 楼下' : esc(r.point)}<br><small>请在 ${esc(g.deadline)} 前确认 · ${esc(g.offer)}</small></p>
    <div class="group-facts"><div><small>我应付</small><strong>${rm(own.pay)}</strong></div><div><small>我预计节省</small><strong>${savingLabel(own.saving)}</strong></div></div>
    ${g.saving==null?`<p class="meta">${own.solo==null?'我单点未达起送金额。':''} 合单已达到起送金额，单点不可行的成员没有可比较的节省金额。</p>`:''}
    <div class="table-wrap"><table><thead><tr><th scope="col">成员</th><th scope="col">应付</th><th scope="col">节省</th><th scope="col">确认</th></tr></thead><tbody>
    ${g.rows.map(row=>{
      const lineLabel=row.products?.length
        ? row.products.map(p=>`${esc(p.name)} × ${esc(p.qty)}`).join('、')
        : `${esc(menu(r.merchant)?.items.find(i=>i.id===row.item)?.name)} × ${esc(row.qty)}`;
      return `<tr><th scope="row">${row.id===r.id?'我':esc(row.alias||'拼单成员')}
      <small class="line-item">${lineLabel}</small></th>
      <td>${rm(row.pay)}</td><td>${savingLabel(row.saving)}</td><td>${g.confirmed.includes(row.id)?'已确认':'待确认'}</td></tr>`;
    }).join('')}
    </tbody><tfoot><tr class="total"><th scope="row">合计</th><td>${rm(g.total)}</td><td>${savingLabel(g.saving)}</td><td></td></tr></tfoot>
    </table></div>${pickupSection(g)}${g.status==='complete'?renderContacts(g.contacts??[],esc):g.confirmed.includes(r.id)?'':
      r.assistant || g.choices?.length>1?'等待聊天中的优惠选择':button('确认我的方案','confirm','solid')}</section>`;
}
setInterval(async()=>{
  if(!user || route!=='board' || !document.querySelector('#orders') || pollBusy || document.hidden) return;
  const generation=boardGeneration;
  pollBusy=true;
  try {
    const next=await api('my-board');
    if(generation===boardGeneration){board=next;renderOrders();}
  } catch {const sync=document.querySelector('#sync');if(sync)sync.textContent='更新暂时失败，正在重试…';}
  finally {pollBusy=false;}
},3000);
async function boot() {
  user=(await api('me')).user;
  if (!user) setSessionToken(null);
  await openRoute();
}
window.addEventListener('hashchange',()=>openRoute().catch(e=>{
  notify(e.message,true);
  if (user) showLoadError(e.message, openRoute);
}));
boot().catch(error=>{
  notify(error.message,true);
  showLoadError(error.message, boot);
});

