import {emptyMultiMember} from './multi-intake.mjs';

export function mountMultiOrders(main,{api,esc,rm,data,imported,isCurrent}) {
  const en = document.documentElement.lang==='en';
  const l = (zh,english)=>en ? english : zh;
  const t = {
    title:l('多人拼单','Multi-person orders'), mine:l('我','Me'), draft:l('代录草稿','Draft entered by organizer'),
    linked:l('本人账号已加入','Account linked'), submitted:l('已提交到平台','Submitted in app'),
    withdrawn:l('已退出','Withdrawn'), declined:l('已拒绝，等本人更新','Declined; awaiting member update'),
    pending:l('等待确认','Awaiting confirmation'), invalid:l('需重新规划','Needs replanning'),
    combined:l('全部一起拼','All together'), split:l('拆单','Split orders'), partial:l('部分先安排','Arrange some members first'),
    solo:l('个人订单','Individual order'),
    items:l('商品','Items'), budget:l('预算','Budget'), latest:l('最晚取餐','Pickup by'),
    earliest:l('最早取餐','Pickup from'), preferred:l('偏好时间','Preferred time'), pickup:l('取餐意愿','Pickup availability'),
    unknown:l('待定','Undecided'), none:l('不负责取餐','Will not collect'), self:l('只取自己的单','My own order only'),
    group:l('愿取整单','Can collect for the group'), subsidy:l('有取餐补贴才取整单','Can collect with pickup subsidy'),
    product:l('未找到符合条件的商品','No matching item'), stock:l('库存不足','Insufficient stock'),
    time:l('无兼容取餐时间或已过期','No compatible pickup time or expired'),
    minimum:l('未达到该店起送金额','Merchant minimum not met'), point:l('取餐点不符合要求','Pickup point mismatch'),
    terms:l('报价条件已变化','Quote terms changed'), offer:l('优惠已变化','Offer changed'),
    requirements:l('成员需求已变化','Member requirements changed'),
  };
  const errors = {
    multi_invalid:l('请核对商品、数量、预算和公开称呼。','Check the items, quantities, budget and public labels.'),
    multi_window:l('请核对时间窗口和偏好时间。','Check the pickup window and preferred time.'),
    multi_stale:l('条件已变化。请刷新并核对新方案。','Terms changed. Refresh and review the new offer.'),
    multi_invite:l('邀请码无效、已使用或已过期。','The invitation is invalid, used, or expired.'),
    multi_not_found:l('找不到该任务或订单。','This task or order is unavailable.'),
    multi_forbidden:l('请用对应成员的账号操作。','Use the account linked to this member.'),
    multi_waiting:l('请先等待成员加入并确定取餐人。','Wait for members to join and a collector to be assigned.'),
    multi_locked:l('该成员已退出或已有提交记录。','This member withdrew or has a submitted order.'),
    multi_limit:l('每组最多 5 位参与者。','A task supports up to five participants.'),
    multi_already_joined:l('此账号已加入该任务。','This account already belongs to this task.'),
  };
  const types = {name:l('按准确菜单名称','Exact menu name'),sku:l('选择目录商品','Catalog item'),
    'regular-milk-tea':l('普通奶茶，按目录匹配','Regular milk tea from the catalog'),
    'sugar-free':l('目录标明无糖的饮品','Catalog item labeled sugar-free')};
  const pickupModes = ['unknown','none','self','group','subsidy'];
  let editing = imported ? {kind:'create',mode:'demo',requestId:crypto.randomUUID(),...imported} : null;
  let running = false, message = '';
  const taskHash = '#multi-orders';
  const pathFor = id=>id ? 'multi-orders?task='+encodeURIComponent(id) : 'multi-orders';
  const opt = (key,name,selected)=>`<option value="${esc(key)}"${key===selected?' selected':''}>${esc(name)}</option>`;
  const btn = (action,label,id='',style='')=>
    `<button type="button" class="btn small ${style}" data-multi="${action}" data-id="${esc(id)}">${esc(label)}</button>`;
  const input = (name,label,value,props='')=>
    `<label>${label}<input name="${name}" value="${esc(value)}" ${props}></label>`;
  const amount = n=>n==null ? '—' : n<0 ? '−'+rm(-n) : rm(n);
  const products = goods=>goods.map(item=>esc(item.name)+' × '+item.qty).join(' · ');
  const reasonLabel = reason=>reason==='budget' ? l('超出个人预算','Above personal budget') : t[reason];
  const unpaid = l('此记录仅在平台内提交。付款和实际取餐需线下安排。',
    'Submission is recorded in this app. Arrange payment and collection separately.');

  function memberEditor(member,index,shops,allowName) {
    const line = (row,i)=>`<div class="multi-line" data-line>
      <label>${t.items}<select data-match name="match">${Object.entries(types).map(([key,value])=>opt(key,value,row.match)).join('')}</select></label>
      <div data-match-field="name"${row.match==='name'?'':' hidden'}>${input('item',l('准确菜单名称','Exact menu name'),row.match==='name'?row.item:'','maxlength="80"')}</div>
      <label data-match-field="sku"${row.match==='sku'?'':' hidden'}>${l('目录商品','Catalog item')}<select name="sku">
        ${opt('',l('请选择商品','Select an item'),'')}
        ${shops.map(shop=>`<optgroup label="${esc(shop.name)}">${shop.items.map(item=>opt(
          shop.id+'/'+item.id,item.name+' · '+rm(item.price),row.merchant+'/'+row.item)).join('')}</optgroup>`).join('')}
      </select></label>
      <label data-merchant${row.match==='sku'?' hidden':''}>${l('限定店铺','Require a merchant')}<select name="merchant">
        ${opt('',l('不限','Any merchant'),'')}${shops.map(shop=>opt(shop.id,shop.name,row.merchant)).join('')}
      </select></label>
      ${input('qty',l('数量','Quantity'),row.qty,'type="number" min="1" max="20" required')}
      <label class="multi-check"><input type="checkbox" name="sugarFree"${row.sugarFree?' checked':''}>${l('必须无糖','Must be sugar-free')}</label>
      ${btn('remove-line',l('删除这行','Remove item'),index+'/'+i)}
    </div>`;
    return `<fieldset class="multi-member-editor" data-editor-member>
      <legend>${esc(member.name||t.draft)}</legend>
      ${allowName?input('name',l('组内称呼','Name within group'),member.name,'required maxlength="80"'):''}
      <div class="multi-fields">
        ${input('budget',t.budget+' (RM)',member.budget==null?'':(member.budget/100).toFixed(2),'type="number" min="0" max="10000" step="0.01"')}
        ${input('earliest',t.earliest,member.earliest,'type="time"')}
        ${input('latest',t.latest,member.latest,'type="time"')}
        ${input('preferred',t.preferred,member.preferred,'type="time"')}
        <label>${t.pickup}<select name="pickup">${pickupModes.map(mode=>opt(mode,t[mode],member.pickup)).join('')}</select></label>
        <label>${l('限定取餐点','Require a pickup point')}<select name="point">
          ${opt('',l('不限','Any pickup point'),'')}${[...new Set(shops.map(shop=>shop.point))].map(point=>opt(point,point,member.point)).join('')}
        </select></label>
      </div>
      <div class="stack">${member.lines.map(line).join('')}</div>
      ${member.lines.length<6 ? btn('add-line',l('添加商品行','Add item'),index) : ''}
    </fieldset>`;
  }

  function editPanel() {
    if (!editing) return '';
    const create = editing.kind==='create';
    const shops = create ? data.catalogs[editing.mode] : data.task.catalog;
    return `<section class="panel"><form class="stack" id="multi-editor">
      <h2>${create?l('核对并创建草稿','Review and create draft'):l('修改成员需求','Edit participant requirements')}</h2>
      ${create?`<p class="muted">${l('第一位是你。其余需求是代录草稿。请核对商品、预算、时间及未识别的限制；可以先留空。','The first participant is you. The others are drafts. Review items, budgets, times and any unrecognized restrictions. Missing details can stay blank.')}</p>
        ${input('title',l('任务名称','Task name'),editing.title,'required maxlength="80"')}
        <label>${l('目录','Catalog')}<select name="mode" id="multi-mode">${opt('demo',l('演示商家','Demo merchants'),editing.mode)}${opt('live',l('真实商家','Live merchants'),editing.mode)}</select></label>` : ''}
      ${editing.members.map((member,index)=>memberEditor(member,index,shops,create || editing.kind==='add')).join('')}
      <div class="button-row">
        ${create && editing.members.length<5 ? btn('add-person',l('代录另一位成员','Add draft participant')) : ''}
        <button class="btn solid" type="submit">${l('保存需求草稿','Save requirements')}</button>
        ${btn('close-editor',l('返回','Back'))}
      </div></form></section>`;
  }

  function readEditor() {
    const form = main.querySelector('#multi-editor');
    if (!form || !editing) return;
    if (editing.kind==='create') {
      editing.title=form.elements.title.value;
      editing.mode=form.elements.mode.value;
    }
    editing.members = [...form.querySelectorAll('[data-editor-member]')].map((node,i)=>{
      const val = key=>node.querySelector(`[name="${key}"]`).value;
      const lines = [...node.querySelectorAll('[data-line]')].map(line=>{
        const get = key=>line.querySelector(`[name="${key}"]`);
        const match = get('match').value;
        const [merchant,item] = get('sku').value.split('/');
        return {match,merchant:match==='sku'?merchant:get('merchant').value,
          item:match==='sku'?item:match==='name'?get('item').value:null,qty:Number(get('qty').value),
          sugarFree:get('sugarFree').checked};
      });
      return {name:node.querySelector('[name=name]')?.value??editing.members[i].name,lines,
        budget:val('budget')===''?null:Math.round(Number(val('budget'))*100),
        earliest:val('earliest')||null,latest:val('latest')||null,preferred:val('preferred')||null,
        pickup:val('pickup'),point:val('point')||null};
    });
  }

  function price(row) {
    return `<dl class="multi-price"><div><dt>${l('商品金额','Items subtotal')}</dt><dd>${amount(row.subtotal)}</dd></div>
      <div><dt>${l('优惠','Discount')}</dt><dd>${amount(row.discount)}</dd></div>
      <div><dt>${l('配送费','Delivery fee')}</dt><dd>${amount(row.fee)}</dd></div>
      <div><dt>${l('取餐补贴','Pickup subsidy')}</dt><dd>${amount(row.subsidy)}</dd></div>
      <div><dt>${l('应付','Amount due')}</dt><dd><strong>${amount(row.pay??row.total)}</strong></dd></div></dl>`;
  }
  const memberName = id=>data.task?.members.find(member=>member.id===id)?.name;
  const names = ids=>ids.map(id=>esc(memberName(id))).join(' · ');

  function participantCards(task) {
    return `<section class="panel"><h2>${l('成员与需求','Participants and requirements')}</h2><div class="multi-grid">
      ${task.members.map(member=>{
        const r = member.requirements;
        const canEdit = member.status!=='submitted' && member.status!=='withdrawn' &&
          (member.me || (task.host && !member.accountLinked));
        const missing = task.plan.missing.find(m=>m.id===member.id)?.fields ?? [];
        return `<article class="multi-card"><h3>${esc(member.name)}${member.me?' · '+t.mine:''}</h3>
        <p>${t[member.status]??(member.accountLinked?t.linked:t.draft)}</p>
        ${r?`<p>${r.lines.map(row=>esc(row.match==='sku'?
          (task.catalog.find(shop=>shop.id===row.merchant)?.items.find(item=>item.id===row.item)?.name??row.item):
          row.item||types[row.match])+' × '+row.qty+(row.sugarFree?' · '+l('必须无糖','Sugar-free required'):'')).join('<br>') || '—'}</p>
          <p>${t.budget} ${amount(r.budget)} · ${t.earliest} ${esc(r.earliest||'—')} · ${t.latest} ${esc(r.latest||'—')}</p>
          ${r.preferred?`<p>${t.preferred} ${esc(r.preferred)}</p>`:''}<p>${t.pickup} · ${t[r.pickup]}${r.point?' · '+esc(r.point):''}</p>`:''}
        ${missing.length?`<p class="warning">${l('还需补充','Still needed')} · ${missing.map(key=>t[key]).join(' · ')}</p>`:''}
        <div class="button-row">${canEdit?btn('edit',l('编辑需求','Edit requirements'),member.id)+
          btn('withdraw',l('退出此任务','Leave this task'),member.id):''}
          ${canEdit && !member.accountLinked ? btn('invite',member.invite?l('换一个邀请码','Replace invitation'):l('生成邀请码','Create invitation'),member.id) : ''}</div>
        ${member.invite?input('invite',l('请把此码交给这位成员','Share this code with this participant'),member.invite,'readonly'):''}</article>`;
      }).join('')}</div>
      ${task.host && task.members.filter(m=>m.status!=='withdrawn').length<5?btn('add',l('代录另一位成员','Add draft participant')):''}</section>`;
  }

  function orderDetails(order,own=false) {
    const rows = own ? [order.row] : order.rows;
    return `<div class="multi-suborder"><h4>${esc(order.shop)} · ${esc(order.date)} ${esc(order.pickup)} MYT</h4>
      <p>${esc(order.point)} · ${l('取餐人','Collector')} ${order.runner?esc(memberName(order.runner)||order.runnerLabel||t.mine):l('待认领','Needed')}</p>
      ${order.offers.length?`<p>${order.offers.map(esc).join(' + ')}</p>`:''}
      ${own?'':price(order)}
      ${rows.map(row=>`<div class="multi-person-price"><strong>${esc(memberName(row.id)||t.mine)}</strong>
        <p>${products(row.goods)}</p>${price(row)}
        ${row.adjustment!=null?`<small>${l('与偏好时间相差','Change from preferred time')} ${row.adjustment>0?'+':''}${row.adjustment} ${l('分钟','min')}</small>`:''}
        ${row.solo!=null?`<small>${l('同店同商品单买','Same items bought alone at this merchant')} ${rm(row.solo)} · ${l('节省','Saving')} ${amount(row.saving)}</small>`:''}
        </div>`).join('')}</div>`;
  }

  function comparison(task) {
    const {plan} = task;
    return `<section class="panel"><h2>${l('比较方案','Compare plans')}</h2>
      ${plan.expired?`<p class="warning">${l('已过服务日期。请为新日期创建任务。','This service date passed. Create a task for the new date.')}</p>`:''}
      ${plan.proposals.length?`<p class="muted">${l('优先安排更多成员并减少无人取餐的订单。比较总费用时，每多跑一趟按 RM2 的协调成本排序，实际应付不变。成本相同时优先接近成员偏好时间。','Ranks by participant coverage and collector availability first. Each additional pickup trip counts as RM2 for ranking. Ties favor times closer to member preferences.')}</p>`:''}
      <div class="multi-grid">${plan.proposals.map((proposal,i)=>`<article class="multi-card" data-plan-kind="${proposal.kind}">
        <h3>${t[proposal.kind]}${i===0?' · '+l('推荐','Recommended'):''}</h3>
        <p><strong>${amount(proposal.total)}</strong> · ${proposal.pickups} ${l('次取餐','pickup trip(s)')}</p>
        ${proposal.saving==null?`<p>${l('缺少可比的单买基准','No comparable solo baseline')}</p>`:
          `<p>${l('相对同店同商品单买节省','Saving against buying the same items alone')} ${amount(proposal.saving)}</p>`}
        ${proposal.omitted.length?`<p class="warning">${l('尚未安排','Still unassigned')} · ${names(proposal.omitted)}</p>`:''}
        <p>${proposal.draftCount?proposal.draftCount+' '+l('位成员还未用本人账号加入。','participant(s) still need to join. '):''}
          ${proposal.missingPickup?proposal.missingPickup+' '+l('单还缺取餐人。','order(s) still need a collector.'):
          proposal.draftCount?'':l('条件齐备，可以请各成员确认。','Ready for individual confirmation.')}</p>
        ${proposal.orders.map(order=>orderDetails(order)).join('')}
        ${task.host?btn('select',l('选此方案，发起确认','Select and request confirmation'),proposal.ref,'solid'):''}
        </article>`).join('')}</div>
      ${plan.participants>1 && !plan.proposals.some(plan=>plan.kind==='combined') && plan.proposals.length?
        `<p>${l('本次搜索未找到覆盖所有待规划成员的合单。','This search found no combined order for everyone still being planned.')}
          ${plan.combinedConflicts.map(reasonLabel).filter(Boolean).join(' · ')}</p>`:''}
      ${Object.entries(plan.conflicts).filter(([id,reasons])=>reasons.length &&
        !plan.proposals.some(p=>!p.omitted.includes(id))).map(([id,reasons])=>`<p class="warning">${esc(memberName(id))} ·
        ${reasons.map(reasonLabel).filter(Boolean).join(' · ')}</p>`).join('')}
      </section>`;
  }

  function orderStatus(task) {
    if (!task.orders.length) return '';
    const mine = task.members.find(m=>m.me);
    return `<section class="panel"><h2>${l('订单与待办','Orders and next steps')}</h2>
      <p>${l('按子订单分别提交，一单的变化不影响其他有效订单。','Suborders are submitted separately. A change to one does not undo other valid orders.')}</p>
      ${task.submittedCount?`<p role="status">${task.submittedCount} ${l('笔子订单已提交到平台。','suborder(s) submitted in app.')}</p>`:''}
      <div class="multi-grid">${[...task.orders].reverse().map(order=>{
        const id = order.version;
        if (order.status==='invalid') return `<article class="multi-card" data-status="invalid"><h3>${t.invalid} · ${esc(t[order.reason]??order.reason)}</h3>
          <p>${names(order.members)}</p><p>${l('请查看上方新方案。只有受影响的成员需要重新确认。','Review the updated plans above. Only affected members need to confirm again.')}</p></article>`;
        if (order.status==='submitted') return `<article class="multi-card" data-status="submitted"><h3>${t.submitted}</h3>
          ${orderDetails(order,true)}<p>${unpaid}</p></article>`;
        const ids = order.members??order.rows.map(row=>row.id);
        const waiting = ids.filter(id=>!order.confirmed.includes(id));
        return `<article class="multi-card" data-status="pending"><h3>${t.pending} · ${names(ids)}</h3>
          <p>${l('尚待确认','Waiting for confirmation')} · ${names(waiting)}</p>
          ${order.confirmed.length?`<p>${l('已确认','Confirmed')} · ${names(order.confirmed)}</p>`:''}
          ${order.rows ? orderDetails(order) : ''}
          ${order.rows && !order.runner?`<p>${l('请一位成员更新取餐意愿，再选择新方案。','Ask a member to volunteer for pickup, then select an updated plan.')}</p>`:''}
          ${ids.some(id=>!task.members.find(member=>member.id===id)?.accountLinked)?
            `<p>${l('仍有代录成员需要用本人账号加入。','A draft participant still needs to join with their account.')}</p>`:''}
          ${order.canConfirm && !order.confirmed.includes(mine.id)?btn('confirm',l('确认我的订单','Confirm my order'),id,'solid'):''}
          ${ids.includes(mine.id)?btn('decline',l('拒绝这版方案','Decline this version'),id):''}</article>`;
      }).join('')}</div></section>`;
  }

  function render() {
    const {task} = data;
    root.innerHTML = `<div class="multi-page stack"><div class="page-head"><h1>${esc(task?.title??t.title)}</h1>
      <div class="button-row">${task?`<a class="btn small" href="${taskHash}">${t.title}</a>`:btn('create',l('新建任务','New task'),'','solid')}
      ${btn('refresh',l('刷新状态','Refresh status'))}</div></div>
      <p class="warning" role="status"${message?'':' hidden'}>${esc(message)}</p>
      ${editPanel()}
      ${task? `<p class="muted">${task.mode==='demo'?l('演示目录','Demo catalog'):l('真实商家目录','Live catalog')} · ${esc(task.date)} MYT</p>
        ${participantCards(task)}${comparison(task)}${orderStatus(task)}`:
        `<section class="panel"><form class="stack" id="multi-join">
          ${input('code',l('已有邀请码？','Have an invitation code?'),'','required maxlength="36" autocomplete="off"')}
          <button class="btn small" type="submit">${l('用我的账号加入','Join with my account')}</button></form></section>
        ${data.tasks.length?`<section class="panel"><h2>${l('我的任务与订单','My tasks and orders')}</h2><div class="multi-grid">
          ${data.tasks.map(entry=>`<article class="multi-card"><h3><a href="${taskHash}/${esc(entry.id)}">${esc(entry.title)}</a></h3>
            <p>${esc(entry.date)} · ${entry.mode==='demo'?l('演示','Demo'):l('真实商家','Live')}</p>
            ${entry.ownOrders.filter(o=>o.status!=='invalid').map(order=>`<p>${t[order.status]} · ${esc(order.shop)} ·
              ${esc(order.pickup)} · ${rm(order.row.pay)}</p>`).join('')}</article>`).join('')}</div></section>`:''}`}
      </div>`;
  }

  async function transact(work,trigger) {
    if (running) return;
    running=true;
    if (trigger) trigger.disabled=true;
    try {
      const result = await work();
      if (!isCurrent()) return;
      message='';
      data=result;
      editing=null;
      if (data.task) history.replaceState(null,'',taskHash+'/'+data.task.id);
      else if (trigger?.dataset.multi!=='refresh') location.hash=taskHash;
      render();
    } catch (error) {
      if (!isCurrent()) return;
      message=errors[error.message]??l('操作未完成，请刷新后重试。','The action could not be completed. Refresh and try again.');
      const region=main.querySelector('.multi-page > [role=status]');
      region.textContent=message;
      region.hidden=false;
    } finally {
      running=false;
      if (trigger) trigger.disabled=false;
    }
  }

  // Scope handlers to this mount; other routes also use the same main element.
  const root = document.createElement('div');
  main.replaceChildren(root);
  root.addEventListener('click',event=>{
    if (!isCurrent() || running) return;
    const trigger = event.target.closest('[data-multi]');
    if (!trigger) return;
    const {multi:action,id} = trigger.dataset;
    const task = data.task;
    const selected = task?.members.find(member=>member.id===id);
    const send = body=>transact(()=>api('multi-orders',{taskId:task?.id,...body}),trigger);
    if (action==='refresh') {
      if (!editing) transact(()=>api(pathFor(task?.id)),trigger);
      return;
    }
    if (['select','confirm','decline'].includes(action))
      return send(action==='select'?{type:action,ref:id}:{type:action,version:id});
    if (['invite','withdraw'].includes(action)) return send({type:action,memberId:id,revision:selected.revision});
    readEditor();
    if (action==='create') editing={kind:'create',mode:'demo',title:'',requestId:crypto.randomUUID(),members:[emptyMultiMember(t.mine)]};
    if (action==='close-editor') editing=null;
    if (action==='add') editing={kind:'add',members:[emptyMultiMember()]};
    if (action==='edit') editing={kind:'edit',memberId:id,revision:selected.revision,members:[{name:selected.name,...selected.requirements}]};
    if (action==='add-person') editing.members.push(emptyMultiMember());
    if (action==='add-line') editing.members[Number(id)].lines.push({match:'sku',qty:1});
    if (action==='remove-line') {
      const [member,line] = id.split('/').map(Number);
      editing.members[member].lines.splice(line,1);
    }
    render();
  });
  root.addEventListener('change',event=>{
    if (!isCurrent() || !editing) return;
    if (event.target.id==='multi-mode') {
      readEditor();
      render();
    } else if (event.target.matches('[data-match]')) {
      const line=event.target.closest('[data-line]');
      for (const field of line.querySelectorAll('[data-match-field]')) field.hidden=field.dataset.matchField!==event.target.value;
      line.querySelector('[data-merchant]').hidden=event.target.value==='sku';
    }
  });
  root.addEventListener('submit',event=>{
    if (!isCurrent() || !event.target.matches('#multi-join,#multi-editor')) return;
    event.preventDefault();
    if (event.target.id==='multi-join')
      return transact(()=>api('multi-orders',{type:'join',code:event.target.elements.code.value.trim()}),event.submitter);
    readEditor();
    const {task} = data;
    const body = editing.kind==='create' ? {type:'create',title:editing.title,mode:editing.mode,
      requestId:editing.requestId,members:editing.members} : {type:editing.kind,taskId:task.id,
      memberId:editing.memberId,revision:editing.revision??task.revision,member:editing.members[0]};
    return transact(()=>api('multi-orders',body),event.submitter);
  });
  render();
  async function refreshWhileOpen() {
    if (!isCurrent()) return;
    if (!running && !editing && data.task && !document.hidden && !root.contains(document.activeElement)) {
      const atVersion = data;
      try {
        const updated = await api(pathFor(data.task.id));
        if (isCurrent() && !running && !editing && !root.contains(document.activeElement) &&
            data===atVersion && JSON.stringify(data.task)!==JSON.stringify(updated.task)) {
          data=updated;
          render();
        }
      } catch {
        // The manual refresh button reports errors and remains available.
      }
    }
    if (isCurrent()) setTimeout(refreshWhileOpen,5000);
  }
  setTimeout(refreshWhileOpen,5000);
}
