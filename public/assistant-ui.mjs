export function renderContacts(contacts, esc) {
  return `<section class="question order-contacts" aria-label="拼单成员的 WhatsApp"><h4>拼单成员的 WhatsApp</h4>
    ${contacts.map(({nickname,whatsapp})=>whatsapp ? `<p><b>${esc(nickname)}</b> · <strong>${esc(whatsapp)}</strong>
      <a class="btn small" href="https://wa.me/${encodeURIComponent(whatsapp.slice(1))}" target="_blank" rel="noopener noreferrer">在 WhatsApp 联系</a></p>` :
      `<p><b>${esc(nickname)}</b> 尚未填写 WhatsApp 号码。</p>`).join('')}
    ${!contacts.length ? '<p>该拼单没有可显示的联系方式。</p>' : ''}
    <a href="#profile">查看或补填我的 WhatsApp</a></section>`;
}

export function mountAssistant(main,{api,esc,rm,data,isCurrent}) {
  main.innerHTML = `<div class="page-head assistant-head"><h1>AI 拼单助手</h1>
    <p>直接在右侧对话框用自然语言告诉 AI 客服想吃什么、预算、时间或找人拼单；左侧也可按商品快捷发起。</p></div>
    <div class="assistant-layout">
      <section class="panel product-panel" aria-labelledby="product-title"><h2 id="product-title">快捷选择商品</h2>
        <form id="product-form" class="stack">
          <div class="product-field"><label for="product-select">商品</label><select id="product-select" name="product" required></select></div>
          <div id="product-detail" class="product-detail"></div>
          <label>数量<input name="qty" type="number" min="1" max="20" value="1" required></label>
          <button class="btn solid" type="submit">开始拼单</button>
        </form>
        <section id="matched-orders" hidden><h2>已配对</h2><div></div></section>
      </section>
      <section class="panel assistant-chat" aria-labelledby="chat-title">
        <header><span class="assistant-symbol" aria-hidden="true">✦</span><h2 id="chat-title" tabindex="-1">拼单对话</h2>
          <button class="btn small waiting-toggle" type="button" aria-expanded="false" aria-controls="waiting-panel">等待拼单</button></header>
        <div id="chat-thread" class="chat-thread" aria-live="polite" aria-relevant="additions text"></div>
        <div id="chat-actions" class="chat-actions"></div>
        <form id="chat-form" class="chat-form"><label class="sr-only" for="chat-input">回复助手</label>
          <input id="chat-input" name="text" maxlength="250" placeholder="例如：我想拼一杯奶茶，预算 12 块，晚上七点取" autocomplete="off" required>
          <button class="btn solid" type="submit">发送</button></form>
        <p id="chat-error" class="warning" role="status" hidden></p>
        <div id="model-status" class="model-status" role="status"></div>
      </section>
      <aside class="panel waiting-panel" id="waiting-panel" aria-labelledby="waiting-title" hidden>
        <header><h2 id="waiting-title" tabindex="-1">等待拼单</h2><button type="button" class="btn small" id="waiting-close">关闭</button></header>
        <p id="waiting-scope" class="statusline"></p>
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
      <form method="dialog"><button class="btn small" type="submit">关闭</button></form></dialog>`;
  const get = selector=>main.querySelector(selector);
  const productForm=get('#product-form'), select=productForm.elements.product;
  const chatForm=get('#chat-form'), thread=get('#chat-thread'), actions=get('#chat-actions');
  const error=get('#chat-error'), dialog=get('#match-dialog'), content=get('#match-content');
  const waiting=get('#waiting-panel'), toggle=get('.waiting-toggle'), backdrop=get('.waiting-backdrop');
  const filters=['shop','time','category','status'].map(name=>get('#waiting-'+name));
  let products = [], busy = false, polling = false, revision = 0, activeMatch, modelRevision, modelBusy=false;
  let unsentMessage;
  const shown = new Set();

  function productDetail() {
    const chosen=products.find(product=>product.key===select.value);
    const quantity=productForm.elements.qty;
    quantity.max=Math.max(1,Math.min(20,chosen?.item.stock??20));
    productForm.querySelector('button').disabled=busy || !chosen || chosen.item.stock===0;
    get('#product-detail').innerHTML=chosen ? `<strong>${rm(chosen.item.price)}</strong>
      <span>${esc(chosen.shop.point)}${chosen.shop.demo?' · 演示店铺':''}</span>` : '';
  }
  function renderProducts() {
    const chosen=select.value;
    products=data.merchants.flatMap(shop=>shop.items.map(item=>({key:shop.id+'/'+item.id,item,shop})));
    const html='<option value="">请选择商品</option>'+data.merchants.map(shop=>
      `<optgroup label="${esc(shop.name)}${shop.demo?' · 演示':''}">${shop.items.map(item=>
        `<option value="${esc(shop.id+'/'+item.id)}" ${item.stock===0?'disabled':''}>${esc(item.name)} · ${rm(item.price)}${item.stock===0?'（售罄）':''}</option>`).join('')}</optgroup>`).join('');
    if (select.dataset.content!==html) {
      select.innerHTML=html;
      select.dataset.content=html;
      if (products.some(product=>product.key===chosen && product.item.stock!==0)) select.value=chosen;
    }
    productDetail();
  }
  const timeLabel = row=>row.earliest===row.latest ? row.earliest : row.earliest+'–'+row.latest;
  const statusLabels={ready:'加入即可成团',amount:'还差金额',people:'还差人数',approval:'待确认方案'};
  function renderWaiting() {
    const chosen=products.find(product=>product.key===select.value);
    const mode=data.selection?.mode ?? (chosen?.shop ? chosen.shop.demo?'demo':'live' :
      data.waiting.some(row=>row.mode==='demo') || !data.merchants.some(shop=>!shop.demo) ? 'demo':'live');
    const merchant=data.selection?.merchant ?? chosen?.shop.id;
    get('#waiting-scope').textContent=mode==='demo'?'演示目录':'真实商家目录';
    const rows=data.waiting.filter(row=>row.mode===mode);
    const [shopFilter,timeFilter,categoryFilter,statusFilter]=filters;
    shopFilter.disabled=!merchant;
    if (!merchant) shopFilter.value='';
    function populate(control,label,values) {
      const previous=control.value;
      const html='<option value="">'+label+'</option>'+values.map(value=>
        `<option value="${esc(value)}">${esc(value)}</option>`).join('');
      if (control.dataset.content!==html) {
        control.innerHTML=html;
        control.dataset.content=html;
        if (values.includes(previous)) control.value=previous;
      }
    }
    populate(timeFilter,'全部时段',[...new Set(rows.map(timeLabel))].sort());
    populate(categoryFilter,'全部类别',[...new Set(rows.map(row=>row.category))].sort());
    const filtered=rows.filter(row=>(!shopFilter.value || (shopFilter.value==='same')===(row.merchant===merchant)) &&
      (!timeFilter.value || timeLabel(row)===timeFilter.value) && (!categoryFilter.value || row.category===categoryFilter.value) &&
      (!statusFilter.value || row.status===statusFilter.value));
    const list=get('#waiting-list');
    const html=filtered.map(row=>`<li><strong>${esc(row.shop)}${row.mine?' · 我的请求':''}</strong>
      <span>${row.products.map(product=>esc(product.name)+' × '+product.qty).join('、')}</span>
      <span>${esc(timeLabel(row))} 取货 · ${esc(row.category)}</span>
      <span class="waiting-state" data-status="${esc(row.status)}">${statusLabels[row.status]}${row.gap?' '+rm(row.gap):row.status==='people'?' · 1 人':''}</span>
      ${row.mine?'':`<button class="btn small" type="button" data-waiting-id="${esc(row.id)}">查看详情</button>`}</li>`).join('') ||
      '<li class="muted">当前筛选下没有等待拼单的请求。</li>';
    if (list.dataset.content!==html) {list.innerHTML=html;list.dataset.content=html;}
    list.querySelectorAll('button').forEach(button=>button.disabled=busy);
  }
  function setWaiting(open) {
    waiting.hidden=!open;
    backdrop.hidden=!open;
    toggle.setAttribute('aria-expanded',String(open));
    get('.assistant-layout').classList.toggle('waiting-open',open);
    if (open) {
      renderWaiting();
      get('#waiting-title').focus();
    } else toggle.focus();
  }
  function renderMatch() {
    const match=data.matches.find(match=>match.key===activeMatch);
    if (!match) { if(dialog.open) dialog.close(); return; }
    const html=`<h2 id="match-title">拼单配对成功</h2><p><strong>${esc(match.shop)}</strong><br>
      ${esc(match.date)} · ${esc(match.pickup)} 取货 · ${esc(match.point)}</p>
      <ul class="match-summary">${match.rows.map(row=>`<li>${row.mine?'我的订单':'对方的订单'} ·
      ${row.products.map(item=>esc(item.name)+' × '+item.qty).join('、')} · ${rm(row.pay)}</li>`).join('')}</ul>
      <p>${esc(match.offer)} · 合计 ${rm(match.total)}</p>${renderContacts(match.contacts,esc)}`;
    if (content.dataset.content!==html) {
      content.innerHTML=html;
      content.dataset.content=html;
    }
  }
  function renderCard(card, interactive, pendingRef) {
    const isJoin=card.type==='join';
    const priceLine=isJoin ? `预计实付 <strong>${rm(card.pay)}</strong>` :
      `单人上限 <strong>${rm(card.pay)}</strong>${card.estimate!=null?` · 两人估算约 <strong>${rm(card.estimate)}</strong>`:''}`;
    const isPending=pendingRef===card.ref;
    const controls=interactive ? (isPending ?
      `<div class="quote-actions"><button type="button" class="btn small solid" data-card-op="${isJoin?'join':'start'}" data-ref="${esc(card.ref)}">${isJoin?'确认加入':'确认发起'}</button><button type="button" class="btn small" data-card-op="hold">先不办</button></div>` :
      `<div class="quote-actions"><button type="button" class="btn small" data-card-op="select" data-ref="${esc(card.ref)}">核对这个</button></div>`) : '';
    return `<div class="quote-card" data-ref="${esc(card.ref)}"><div class="quote-head"><b>${esc(card.store)}</b><span>${esc(card.product)} × ${card.quantity}</span>${card.mode==='demo'?'<small>演示</small>':''}</div><div class="quote-meta">${esc(card.time)} · ${esc(card.point)} · ${priceLine}</div>${card.reason?`<small class="quote-reason">${esc(card.reason)}</small>`:''}${controls}</div>`;
  }
  function render() {
    renderProducts();
    const chat=data.chat;
    const natural=chat?.workflow==='natural';
    let html;
    if (natural) {
      const entries=chat.history??[];
      const lastAssistantIndex=entries.reduce((last,entry,index)=>entry.role==='assistant'?index:last,-1);
      const pendingRef=chat.pending?.ref;
      html=entries.map((entry,index)=>{
        if (entry.role==='user') return `<p class="bubble user-bubble">${esc(entry.text)}</p>`;
        if (entry.role==='notice') {
          const openBtn=entry.kind==='complete' && data.matches.length ?
            `<div><button type="button" class="btn small" data-open-latest-match>查看订单详情与联系方式</button></div>` : '';
          return `<div class="bubble notice-bubble" data-kind="${esc(entry.kind??'')}">${esc(entry.text)}${openBtn}</div>`;
        }
        const cards=(entry.cards??[]).map(card=>renderCard(card,index===lastAssistantIndex && !chat.matched,pendingRef)).join('');
        return `<div class="bubble assistant-bubble"><p>${esc(entry.text)}</p>${cards?`<div class="quote-list">${cards}</div>`:''}</div>`;
      }).join('') || `<p class="bubble assistant-bubble">想拼什么？直接告诉我商品、预算或取货时间，或者问我今晚有没有人一起拼。</p>`;
    } else {
      html=(chat?.history??[]).map(entry=>`<p class="bubble ${entry.role==='assistant'?'assistant-bubble':'user-bubble'}">${esc(entry.text??entry)}</p>`).join('')+
        (chat?.retryText?`<p class="bubble user-bubble">${esc(chat.retryText)}</p>`:'')+
        `<p class="bubble assistant-bubble">${esc(chat?.message??'想拼什么？直接告诉我商品、预算或取货时间，或者问我今晚有没有人一起拼。')}</p>`;
    }
    if (thread.dataset.content!==html) {
      thread.innerHTML=html;
      thread.dataset.content=html;
      thread.scrollTop=thread.scrollHeight;
    }
    thread.querySelectorAll('button').forEach(button=>button.disabled=busy);
    let buttons='';
    if (!chat) {
      buttons=[
        '想喝奶茶，12块以内，晚上七点拿',
        '今晚有没有人一起拼奶茶？',
        '看看 Fern Table 中午十二点半有什么推荐',
      ].map(sample=>`<button type="button" class="chat-choice" data-starter="${esc(sample)}"><span>「${esc(sample)}」</span><small>点击直接发给 AI 客服</small></button>`).join('');
    } else if (natural) {
      if (chat.pending?.kind==='confirm') buttons+=`<button type="button" class="chat-choice" data-card-op="confirm"><span>确认成单</span><small>同意对方加入你的拼单</small></button>`;
      if (chat.matched && data.matches.length) buttons+=`<button type="button" class="chat-choice" data-open-latest-match><span>查看订单详情与联系方式</span><small>打开配对订单和对方 WhatsApp</small></button>`;
    } else {
      buttons=(chat?.actions??[]).map(action=>
        `<button type="button" class="chat-choice" data-key="${esc(action.key)}" data-type="${esc(action.type)}"><span>${esc(action.label)}</span>${action.details?`<small>${esc(action.details)}</small>`:''}</button>`).join('');
    }
    if (actions.dataset.content!==buttons) { actions.innerHTML=buttons; actions.dataset.content=buttons; }
    actions.querySelectorAll('button').forEach(button=>button.disabled=busy);
    for (const control of chatForm.elements) control.disabled=busy;
    const model=get('#model-status');
    const status=chat?.modelStatus;
    const modelHtml=status==='error' ?
      '<span>模型暂时未能回复，可重试或使用上方快捷选项。</span><button type="button" class="btn small" data-model-retry>重试 AI 回复</button>' :
      status==='fallback' ? `<span>本轮模型降级（${esc(chat?.modelNote||'暂时不可用')}），已用离线查询，未执行写入。</span><button type="button" class="btn small" data-natural-retry>重试 AI 回复</button>` :
      natural && status==='offline' ? '<span>离线模式 · 可通过报价卡按钮办理</span>' :
      natural && status==='ready' && !busy ? '<span>AI 客服 · 实时拼单数据</span>' :
      natural && status==='button' && !busy ? '<span>快捷核对 · 实时拼单数据</span>' :
      !chat && data.agentName && !busy ? `<span>AI 客服在线（${esc(data.agentName)}）· 支持自由对话查单、比价、发起与加入</span>` :
      !chat && !data.agentName && !busy ? '<span>离线模式 · 请管理员配置模型接口以启用 AI 客服</span>' :
      (busy || status==='pending') ? '<span>正在回复…</span>' : '';
    if (model.dataset.content!==modelHtml) {model.innerHTML=modelHtml;model.dataset.content=modelHtml;}
    if (!waiting.hidden) renderWaiting();
    const orders=get('#matched-orders');
    orders.hidden=!data.matches.length;
    const orderButtons=data.matches.map(match=>`<button type="button" class="chat-choice" data-match="${esc(match.key)}">
      <span>${esc(match.shop)} · ${esc(match.pickup)}</span><small>查看拼单与联系方式</small></button>`).join('');
    const orderList=orders.querySelector('div');
    if (orderList.dataset.content!==orderButtons) {orderList.innerHTML=orderButtons;orderList.dataset.content=orderButtons;}
    if (dialog.open) renderMatch();
    else {
      const match=data.matches.find(match=>!shown.has(match.key));
      if (match) openMatch(match.key);
    }
  }
  function openMatch(key) {
    activeMatch=key;
    shown.add(key);
    renderMatch();
    if (!dialog.open) dialog.showModal();
  }
  async function send(body,onSuccess) {
    if(busy) return;
    busy=true;
    ++revision;
    error.hidden=true;
    render();
    try {
      const result=await api('assistant',body);
      if (!isCurrent()) return;
      data=result;
      onSuccess?.();
    } catch (err) {
      if (!isCurrent()) return;
      error.textContent=err.message;
      error.hidden=false;
      try { data=await api('assistant'); } catch {}
    } finally {
      busy=false;
      if (isCurrent()) render();
    }
  }
  select.onchange=()=>{productDetail();if(!waiting.hidden)renderWaiting();};
  productForm.onsubmit=event=>{
    event.preventDefault();
    const chosen=products.find(product=>product.key===select.value);
    if (!chosen) return;
    send({type:'start',merchant:chosen.shop.id,item:chosen.item.id,qty:productForm.elements.qty.valueAsNumber,price:chosen.item.price});
  };
  const reply = (body,onSuccess)=>send({type:'reply',id:data.chat?.id,...body},onSuccess);
  toggle.onclick=()=>setWaiting(waiting.hidden);
  get('#waiting-close').onclick=backdrop.onclick=()=>setWaiting(false);
  get('.assistant-layout').onkeydown=event=>{
    if (event.key==='Escape' && !waiting.hidden && !dialog.open) setWaiting(false);
  };
  filters.forEach(filter=>filter.onchange=renderWaiting);
  get('#model-status').onclick=event=>{
    if (event.target.closest('[data-model-retry]')) send({type:'retry-model',id:data.chat?.id});
    if (event.target.closest('[data-natural-retry]'))
      send({type:'retry-natural',id:data.chat?.id,revision:data.chat?.revision,messageId:crypto.randomUUID()});
  };
  function onCardClick(event) {
    if (event.target.closest('[data-open-latest-match]') && data.matches.length) {
      openMatch(data.matches.at(-1).key);
      return true;
    }
    const opBtn=event.target.closest('[data-card-op]');
    if (!opBtn) return false;
    const chat=data.chat;
    send({type:'message',id:chat?.id,revision:chat?.revision,messageId:crypto.randomUUID(),
      action:{op:opBtn.dataset.cardOp,...(opBtn.dataset.ref?{ref:opBtn.dataset.ref}:{})}});
    return true;
  }
  thread.onclick=event=>{ onCardClick(event); };
  get('#waiting-list').onclick=event=>{
    const button=event.target.closest('[data-waiting-id]');
    const row=data.waiting.find(row=>row.id===button?.dataset.waitingId);
    if (!row) return;
    const done=()=>{
      if (matchMedia('(max-width: 1080px)').matches) setWaiting(false);
      get('#chat-title').focus();
    };
    if (!data.chat || data.chat.workflow==='natural') {
      chatForm.elements.text.value=`我想看看${row.shop} ${row.earliest} 的${row.product}拼单，多少钱？`;
      chatForm.requestSubmit();
      done();
      return;
    }
    if (data.chat && !data.chat.matched) {
      send({type:'waiting-detail',id:data.chat.id,target:row.id},done);
      return;
    }
    const chosen=products.find(product=>product.key===select.value && product.shop.demo===(row.mode==='demo'));
    send({type:'start',merchant:chosen?.shop.id??row.merchant,item:chosen?.item.id??row.item,
      price:chosen?.item.price??row.price,qty:chosen?productForm.elements.qty.valueAsNumber:1,target:row.id},done);
  };
  actions.onclick=event=>{
    const starter=event.target.closest('[data-starter]');
    if (starter) {
      chatForm.elements.text.value=starter.dataset.starter;
      chatForm.requestSubmit();
      return;
    }
    if (onCardClick(event)) return;
    const choice=event.target.closest('[data-key]');
    if (!choice) return;
    reply({key:choice.dataset.key},choice.dataset.type==='modify'?()=>select.focus():undefined);
  };
  chatForm.onsubmit=event=>{
    event.preventDefault();
    const text=chatForm.elements.text.value;
    const chat=data.chat;
    const legacyTimeStep=chat && !chat.matched && chat.workflow!=='natural' &&
      (chat.actions?.some(action=>action.type==='time') || chat.actions?.some(action=>action.label===text.trim()));
    if (legacyTimeStep) {
      reply({text,confirmKey:chat.actions.find(action=>action.type==='confirm')?.key},()=>chatForm.reset());
      return;
    }
    if (unsentMessage?.text!==text || unsentMessage?.revision!==chat?.revision || unsentMessage?.id!==chat?.id)
      unsentMessage={type:'message',id:chat?.id,revision:chat?.revision,text,messageId:crypto.randomUUID()};
    send(unsentMessage,()=>{unsentMessage=undefined;chatForm.reset();});
  };
  get('#matched-orders').onclick=event=>{
    const match=event.target.closest('[data-match]');
    if (match) openMatch(match.dataset.match);
  };
  async function syncModel() {
    const chat=data.chat;
    if (modelBusy || busy || chat?.modelStatus!=='pending' || modelRevision===chat.modelRevision) return;
    modelRevision=chat.modelRevision;
    const started=revision;
    modelBusy=true;
    try {
      const result=await api('assistant',{type:'sync-model',id:chat.id});
      if (isCurrent() && started===revision && data.chat?.modelRevision===chat.modelRevision) {data=result;render();}
    } catch {modelRevision=null;}
    finally {modelBusy=false;}
  }
  const timer=setInterval(async()=>{
    if(!isCurrent()) {clearInterval(timer);return;}
    if(busy || polling || document.hidden) return;
    const started=revision;
    polling=true;
    try {
      const result=await api('assistant');
      if(isCurrent() && started===revision) {data=result;render();void syncModel();}
    } catch {}
    finally {polling=false;}
  },2500);
  render();
  void syncModel();
}
