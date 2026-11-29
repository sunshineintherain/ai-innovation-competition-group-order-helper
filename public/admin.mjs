export function mountAdmin(main,{api,esc,notify,busy,button,option,board,admin,isCurrent}) {
  let state=admin;
  main.innerHTML=`<div class="page-head"><h1>管理后台</h1><a class="btn small" href="/demo#catalog">管理和生成演示商家</a></div><div class="admin-grid">
  <section class="panel"><h2>模型接口</h2><p class="statusline" id="active-model"></p>
  <div id="providers"></div><button type="button" id="offline" class="btn small">切换至离线解析</button>
  <form id="provider-form" class="subform stack"><h3 id="provider-title">新增接口</h3>
  <label>显示名称<input name="name" required maxlength="80"></label>
  <label>服务地址<input name="baseUrl" type="url" required placeholder="https://api.deepseek.com"></label>
  <label>模型名<input name="model" required maxlength="120"></label>
  <label>API Key<input name="apiKey" type="password" autocomplete="new-password" spellcheck="false"></label>
  <div class="button-row"><button class="btn solid">保存接口</button>${button('取消编辑','cancel-provider')}</div></form></section>
  <section class="panel"><h2>Agent 提示词</h2><p class="statusline" id="published"></p>
  <form id="prompt-form" class="stack"><label>系统提示词<textarea name="system" required rows="5"></textarea></label>
  <div><h3>输入与期望输出样例</h3><div id="examples"></div>${button('添加样例','add-example')}</div>
  <div class="button-row"><button class="btn solid">保存草稿</button>${button('发布此版本','publish')}${button('载入内置新版','defaults')}</div></form>
  <form id="trial-form" class="subform stack"><h3>试跑草稿</h3>
  <label>模拟餐厅<select name="merchant" required>${board.merchants.map(m=>option(m.id,m.name)).join('')}</select></label>
  <label>模拟拼单需求<textarea name="text" required maxlength="700"></textarea></label><small>试跑会保存当前草稿，仅返回解析结果。</small>
  <button class="btn">保存并试跑</button><div id="trial-output" aria-live="polite"></div></form>
  <section class="subform"><h3>已发布版本</h3><div id="history"></div></section></section></div>`;
  const find=selector=>main.querySelector(selector);
  const providerForm=find('#provider-form');
  const promptForm=find('#prompt-form');
  let editId=null;
  function editProvider(p){
    editId=p?.id??null;
    find('#provider-title').textContent=p?'编辑接口':'新增接口';
    for(const key of ['name','baseUrl','model']) providerForm.elements[key].value=p?.[key]||'';
    const key=providerForm.elements.apiKey;
    key.value='';
    key.placeholder=p?.keyMask ? '已保存 '+p.keyMask+'，留空沿用' : '输入 API Key';
    find('[data-do=cancel-provider]').hidden=!p;
  }
  function renderProviders(){
    const active=state.providers.find(p=>p.id===state.activeId);
    const assistant=state.providers.find(p=>p.id===state.assistantProviderId);
    find('#active-model').textContent=(active?'需求解析 · '+active.name:'需求解析 · 离线')+
      (assistant?'　拼单对话 · '+assistant.name:'　拼单对话 · 快捷选项');
    find('#offline').hidden=!active;
    find('#providers').innerHTML=state.providers.map(p=>`<article class="provider" data-id="${esc(p.id)}">
    <b>${esc(p.name)}</b> <span class="pill">${p.id===state.activeId?'使用中':p.enabled?'已启用':'已停用'}</span>
    <p class="statusline wordwrap">${esc(p.model)} · ${esc(p.baseUrl)}<br>API Key · ${esc(p.keyMask||'尚未填写')}</p>
    <div class="button-row">${button('编辑','edit')}${button('测试连接','test')}
    ${p.id===state.activeId?'':(p.enabled?button('设为当前','select'):'')+button(p.enabled?'停用':'启用','toggle')}
    ${button('删除','delete')}</div></article>`).join('') || '<p>暂无模型接口。</p>';
  }
  async function mutate(action) {
    const next=await api('admin/action',action);
    if (!isCurrent()) return;
    state=next;renderProviders();renderHistory();
  }
  providerForm.onsubmit=e=>{
    e.preventDefault();
    busy(e.submitter,async()=>{
      const values=Object.fromEntries(new FormData(providerForm));
      if(!values.apiKey) delete values.apiKey;
      await mutate({type:'provider-save',...(editId?{id:editId}:{}),...values});
      editProvider(null);notify('已保存模型接口。');
    });
  };
  find('[data-do=cancel-provider]').onclick=()=>editProvider(null);
  find('#providers').onclick=e=>{
    const trigger=e.target.closest('button[data-do]');
    if(!trigger) return;
    const p=state.providers.find(p=>p.id===trigger.closest('[data-id]').dataset.id);
    if(trigger.dataset.do==='edit'){
      editProvider(p);providerForm.elements.name.focus();return;
    }
    busy(trigger,async()=>{
      switch(trigger.dataset.do){
        case 'test':
          await api('admin/test',{id:p.id});notify('测试成功，模型接口已响应。');break;
        case 'select':
          await mutate({type:'provider-select',id:p.id});notify('已切换当前接口。');break;
        case 'toggle':
          await mutate({type:'provider-enabled',id:p.id,enabled:!p.enabled});break;
        case 'delete':
          if(state.activeId===p.id) return notify('请先切换至其他接口，或选择“切换至离线解析”，再删除当前接口。',true);
          if(!confirm('永久删除接口“'+p.name+'”及其密钥？')) return;
          await mutate({type:'provider-delete',id:p.id});if(editId===p.id) editProvider(null);break;
      }
    });
  };
  find('#offline').onclick=e=>busy(e.target,async()=>{
    await mutate({type:'provider-select',id:null});notify('已切换至离线解析。');
  });
  function addExample(example) {
    const article=document.createElement('div');
    article.className='provider stack';
    article.innerHTML=`<label>样例输入<textarea data-input required rows="2"></textarea></label>
      <label>期望输出（JSON 对象）<textarea data-output required rows="3" spellcheck="false"></textarea></label>
      <div class="button-row">${button('用于试跑','trial-example')}${button('移除样例','remove-example')}</div>`;
    article.querySelector('[data-input]').value=example?.input||'';
    article.querySelector('[data-output]').value=example ? JSON.stringify(example.output,null,2) : '';
    article.querySelector('[data-output]').placeholder='{"fields":{"item":"lunch","qty":2},"questions":[]}';
    article.querySelector('[data-do=remove-example]').onclick=()=>article.remove();
    article.querySelector('[data-do=trial-example]').onclick=()=>{
      const input=article.querySelector('[data-input]').value;
      const trial=find('#trial-form');
      let example;
      try { example=JSON.parse(input); } catch { /* Plain text examples use the current selection. */ }
      if (board.merchants.some(m=>m.id===example?.merchant?.id)) trial.elements.merchant.value=example.merchant.id;
      trial.elements.text.value=typeof example?.text==='string'?example.text:input;
      trial.elements.text.focus();
    };
    find('#examples').append(article);
  }
  function loadDraft(){
    promptForm.elements.system.value=state.draft.system;
    find('#examples').replaceChildren();
    for(const example of state.draft.examples) addExample(example);
  }
  find('[data-do=add-example]').onclick=()=>addExample();
  find('[data-do=defaults]').onclick=e=>busy(e.target,async()=>{
    if (!confirm('用内置新版替换当前草稿？已发布版本会保留。')) return;
    await mutate({type:'prompt-load-default'});
    if (isCurrent()) { loadDraft();notify('已载入内置新版草稿，可直接试跑。'); }
  });
  async function saveDraft() {
    const examples=[...find('#examples').children].map((article,i)=>{
      let output;
      try{output=JSON.parse(article.querySelector('[data-output]').value);}catch{throw Error('样例 '+(i+1)+' 的期望输出需要填写有效 JSON。');}
      if(!output||Array.isArray(output)||typeof output!=='object') throw Error('样例 '+(i+1)+' 的期望输出需要使用 JSON 对象。');
      return {input:article.querySelector('[data-input]').value,output};
    });
    await mutate({type:'prompt-save',system:promptForm.elements.system.value,examples});
  }
  promptForm.onsubmit=e=>{e.preventDefault();busy(e.submitter,async()=>{await saveDraft();notify('已保存提示词草稿。');});};
  find('[data-do=publish]').onclick=e=>busy(e.target,async()=>{
    if(!promptForm.reportValidity()) return;
    await saveDraft();await mutate({type:'prompt-publish'});notify('已发布提示词，后续云端解析将使用此版本。');
  });
  function renderHistory(){
    const versionNumber=state.versions.findIndex(v=>v.id===state.publishedId)+1;
    find('#published').textContent='当前发布版本 · v'+versionNumber;
    find('#history').innerHTML=[...state.versions].reverse().map((v,i)=>`<details class="provider"><summary>v${state.versions.length-i} · ${esc(new Date(v.createdAt).toLocaleString('zh-CN',{timeZone:'Asia/Kuala_Lumpur'}))}${v.id===state.publishedId?' · 当前版本':''}</summary>
    <pre class="code-preview">${esc(v.system)}</pre><p>${v.examples.length} 条样例</p>
    ${v.id===state.publishedId?'':`<button class="btn small" type="button" data-version="${esc(v.id)}">回退到此版本</button>`}</details>`).join('');
  }
  find('#history').onclick=e=>{
    const trigger=e.target.closest('[data-version]');
    if(!trigger||!confirm('回退当前发布的提示词版本？')) return;
    busy(trigger,async()=>{await mutate({type:'prompt-rollback',id:trigger.dataset.version});loadDraft();notify('已回退发布版本。');});
  };
  find('#trial-form').onsubmit=e=>{
    e.preventDefault();
    const form=e.target;
    busy(e.submitter,async()=>{
      if(!promptForm.reportValidity()) return;
      const output=find('#trial-output');
      output.replaceChildren();
      await saveDraft();
      const trial=await api('admin/trial',Object.fromEntries(new FormData(form)));
      if(!isCurrent()) return;
      const mode=trial.mode==='cloud'?'云端模型 · '+trial.provider:'离线解析';
      output.innerHTML=`<p class="statusline">本次试跑 · ${esc(mode)}</p>${trial.error?'<p class="question">'+esc(trial.error)+'</p>':''}
      <b>原文</b><pre class="code-preview">${esc(trial.original)}</pre>
      <b>已提取字段（金额单位为 sen）</b><pre class="code-preview">${esc(JSON.stringify(trial.fields,null,2))}</pre>
      <b>需要补充</b>${trial.questions?.length?'<ul class="plain-list">'+trial.questions.map(q=>'<li>'+esc(q)+'</li>').join('')+'</ul>':'<p>字段齐全。</p>'}`;
    });
  };
  editProvider(null);renderProviders();loadDraft();renderHistory();
}

