import {sessionFetch} from './session.mjs';
import {deliveryClassOf} from './order-checkout.mjs';

const rm = sen => 'RM' + (sen / 100).toFixed(2);
const el = (tag, text) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
};
const pretty = obj => JSON.stringify(obj, null, 2);
let draft = '';
let approvedSource = false;
let generatedDraft = false;

export function renderImport(container, state, act, i18n) {
  const t = i18n.t;
  const translateText = i18n.translateText;
  const scopeName = scope => t(scope === 'solo' ? 'scopeSolo' : scope === 'group' ? 'scopeGroup' : 'scopeAny');
  container.innerHTML = `
    <section class="catalog-import" aria-label="${t('importLabel')}">
      <style>
        .catalog-import{max-width:1050px;margin:auto;color:inherit}
        .catalog-import *{box-sizing:border-box;min-width:0}
        .catalog-import h2{margin:0 0 .5rem;font-size:clamp(26px,4vw,38px)}
        .catalog-import h3,.catalog-import h4{margin:0 0 .55rem}
        .catalog-import p{line-height:1.55;margin:.4rem 0 .85rem}
        .catalog-import .ci-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px;margin-top:18px}
        .catalog-import .ci-pane,.catalog-import .ci-directory{border:1px solid #e5dcc0;background:white;border-radius:16px;padding:clamp(16px,2vw,25px)}
        .catalog-import .ci-directory{margin-top:16px}
        .catalog-import .ci-tools,.catalog-import .ci-dirrow{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
        .catalog-import .ci-dirrow{justify-content:space-between;padding:6px 0}
        .catalog-import button,.catalog-import .ci-file{font:inherit;cursor:pointer;border:1px solid #c9a227;background:#fff;color:#252d44;border-radius:6px;padding:.5rem .75rem;line-height:1.35}
        .catalog-import .ci-primary{background:#252d44;color:#f6f1e6;border-color:#252d44}
        .catalog-import button:disabled{opacity:.45;cursor:default}
        .catalog-import .ci-path{display:block;font:11px/1.5 monospace;color:#5b6472;overflow-wrap:anywhere}
        .catalog-import .ci-entry{padding:.55rem 0;border-bottom:1px solid #e5dcc0;overflow-wrap:anywhere}
        .catalog-import .ci-review{color:#252d44;font-weight:650}
        .catalog-import label{display:block;font:inherit}
        .catalog-import textarea{width:100%;display:block;background:#fffdf6;color:#1f2430;border:1px solid #d9cba3;border-radius:8px;padding:.7rem;font:13px/1.5 monospace;margin:.35rem 0 .7rem;resize:vertical}
        .catalog-import .ci-public{display:flex;gap:8px;align-items:flex-start;margin:.8rem 0;line-height:1.45}
        .catalog-import .ci-public input{width:auto;margin:.3rem 0 0}
        .catalog-import .ci-fix{width:100%;font:inherit;color:inherit;border:1px solid #d9cba3;border-radius:6px;padding:.45rem;margin:.3rem 0 .6rem;background:white}
        .catalog-import input[type=file]{width:100%;font:inherit;font-size:.85rem;margin:.4rem 0 .7rem}
        .catalog-import .ci-download{display:inline-block;margin:.55rem 1rem .2rem 0;font-size:.85rem;color:#252d44;text-decoration:underline}
        @media(max-width:720px){.catalog-import .ci-grid{grid-template-columns:1fr}}
      </style>
      <div class="ci-directory" data-directory></div>
      <details class="ci-directory" data-generator>
        <summary>${t('generateMerchant')}</summary>
        <p>${t('generateHelp')}</p>
        <label>${t('menuTheme')}<textarea data-theme rows="2" maxlength="240" placeholder="${t('menuThemePlaceholder')}"></textarea></label>
        <button type="button" data-generate>${t('generateDraft')}</button>
        <p data-generate-status role="status"></p>
        <details data-prompt><summary>${t('viewPrompt')}</summary>
          <label>${t('generationPrompt')}<textarea data-prompt-text rows="8" readonly spellcheck="false"></textarea></label>
        </details>
      </details>
      <div class="ci-grid">
        <section class="ci-pane">
          <h3>${t('importMerchant')}</h3>
          <p>${t('importHelp')}</p>
          <label>${t('merchantFile')}<input data-upload type="file" accept=".json,application/json"></label>
          <div class="ci-tools"><button type="button" data-sample>${t('loadReviewExample')}</button></div>
          <a class="ci-download" href="/fixtures/demo.json" download="demo.json">${t('downloadValid')}</a>
          <a class="ci-download" href="/fixtures/needs-review.json" download="needs-review.json">${t('downloadReview')}</a>
          <label>${t('editableJson')}<textarea data-source rows="13" spellcheck="false" placeholder="${t('jsonPlaceholder')}"></textarea></label>
          <button class="ci-primary" type="button" data-preview>${t('checkTerms')}</button>
        </section>
        <section class="ci-pane"><h3>${t('importPreview')}</h3>
          <div data-result aria-live="polite"></div>
          <label class="ci-public" data-approval hidden><input type="checkbox">${t('publicApproval')}</label>
          <button class="ci-primary" type="button" data-activate disabled>${t('confirmActivate')}</button>
          <p data-status role="status"></p>
        </section>
      </div>
    </section>`;
  const get = selector => container.querySelector(selector);
  const source = get('[data-source]');
  const result = get('[data-result]');
  const status = get('[data-status]');
  const activate = get('[data-activate]');
  const approval = get('[data-approval]');
  const check = approval.querySelector('input');
  const generate = get('[data-generate]');
  const generationStatus = get('[data-generate-status]');
  const prompt = get('[data-prompt]');
  let accepted = null;
  let revision = 0;
  source.value = draft;

  function invalidate(clearApproval = true) {
    revision++;
    accepted = null;
    activate.disabled = true;
    approval.style.display = 'none';
    if (clearApproval) approvedSource = false;
    check.checked = approvedSource;
    status.textContent = '';
    result.replaceChildren(el('p', t('checkSource')));
  }
  function setSource(text, generated = false) {
    draft = text;
    generatedDraft = generated;
    source.value = text;
    invalidate();
  }
  function entry(box, text, path) {
    const row = el('div', text);
    row.className = 'ci-entry';
    const key = el('small', path);
    key.className = 'ci-path';
    row.append(key);
    box.append(row);
  }
  function showMerchant(m) {
    result.replaceChildren(el('h4', t('readyConfirmation')));
    entry(result, m.name + ' · ' + t(m.demo ? 'demoMerchant' : 'publicMerchant'), '$.name · $.demo');
    entry(result, t('counterPickup',{point:m.point}), '$.point');
    const delivery = el('label',t('deliveryClass'));
    const deliverySelect = el('select');
    for (const level of [1,2]) {
      const option = el('option',t(level===1 ? 'dormDelivery' : 'gateDelivery'));
      option.value = level;
      deliverySelect.append(option);
    }
    deliverySelect.value = deliveryClassOf(m);
    deliverySelect.onchange = () => {
      setSource(pretty({...m,deliveryClass:Number(deliverySelect.value)}),generatedDraft);
      preview();
    };
    delivery.append(deliverySelect);
    result.append(delivery);
    entry(result, t('merchantHours',{open:m.open,close:m.close,cutoff:m.cutoff,prep:m.prep}), '$.open · $.close · $.cutoff · $.prep');
    entry(result, t('feePerOrder') + ' ' + rm(m.fee), '$.fee');
    if (m.minimumSubtotal != null) entry(result, t('minimumSubtotal',{amount:rm(m.minimumSubtotal)}), '$.minimumSubtotal');
    if (m.pickupSlots) entry(result, t('pickupTimes',{times:m.pickupSlots.join(', ')}), '$.pickupSlots');
    m.items.forEach((item,i) => {
      const base = '$.items[' + i + ']';
      entry(result, item.name + ' · ' + rm(item.price), base + '.name · ' + base + '.price');
      if (item.stock != null) entry(result, t('serviceStock',{count:item.stock}), base + '.stock');
      if (item.category) entry(result, t('itemCategory',{category:item.category}), base + '.category');
      if (item.countsTowardMinimum === false) entry(result, t('excludedMinimum'), base + '.countsTowardMinimum');
    });
    m.offers.forEach((o,i) => {
      const base = '$.offers[' + i + ']';
      entry(result, t(m.demo ? 'simulatedOfferPrefix' : 'offerPrefix') + o.name + ' · ' + t('orderScope',{scope:scopeName(o.scope)}), base + '.name · ' + base + '.scope');
      entry(result, o.type==='fee-waiver' ? t('spendFeeWaiver',{threshold:rm(o.threshold)}) : t('spendOffer',{threshold:rm(o.threshold),discount:rm(o.discount),cap:rm(o.cap)}), base + '.thresholdBasis · .threshold · ' + (o.type==='fee-waiver'?'.type':'.discount · .cap'));
      entry(result, t('eligibleItems',{items:o.eligible.map(id => m.items.find(item => item.id === id).name).join(', ')}), base + '.eligible');
      entry(result, t('offerValidity',{start:o.start.replace('T',' '),end:o.end.replace('T',' '),stack:t(o.stack ? 'stackable' : 'exclusive')}), base + '.start · .end · .stack');
    });
    if (!m.offers.length) entry(result, t('noOffers'), '$.offers');
    approval.style.display = m.demo ? 'none' : 'flex';
    activate.disabled = !m.demo && !check.checked;
  }
  async function preview() {
    invalidate(false);
    const token = revision;
    try {
      let raw;
      try { raw = JSON.parse(source.value); }
      catch { throw new Error(t('jsonNeedsReview')); }
      const response = await sessionFetch('/api/preview', {raw});
      if (!response.ok) throw new Error(t('previewFailed'));
      const data = await response.json();
      if (token !== revision) return;
      if (data.issues.length || !data.merchant) {
        const title = el('h4',t('needsReview'));
        title.className = 'ci-review';
        result.replaceChildren(title, el('p',t('correctTerms')));
        const fixes = [];
        for (const x of data.issues) {
          entry(result, translateText(x.message), x.path);
          const match = /^\$\.offers\[(\d+)\]\.(thresholdBasis|start|end)$/.exec(x.path);
          if (!match) continue;
          const i = Number(match[1]);
          const key = match[2];
          const label = el('label', key === 'thresholdBasis' ? t('verifiedBasis') : t('verifiedValidity',{field:t(key === 'start' ? 'validityStart' : 'validityEnd')}));
          const control = el(key === 'thresholdBasis' ? 'select' : 'input');
          control.className = 'ci-fix';
          if (key === 'thresholdBasis') {
            const empty = el('option', t('chooseBasis'));
            empty.value = '';
            const option = el('option', t('eligibleSubtotal'));
            option.value = 'eligible-subtotal';
            control.append(empty, option);
          } else control.type = 'datetime-local';
          label.append(control);
          result.append(label);
          fixes.push({i, key, control});
        }
        if (fixes.length) {
          const apply = el('button', t('applyCorrections'));
          apply.type = 'button';
          apply.onclick = () => {
            for (const {i,key,control} of fixes) if (control.value) raw.offers[i][key] = control.value;
            setSource(pretty(raw),generatedDraft);
            preview();
          };
          result.append(apply);
        }
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
          const details = el('details');
          details.append(el('summary', t('inspectTerms')));
          for (const [field, value] of Object.entries(raw)) {
            if (field === 'items' || field === 'offers') {
              if (Array.isArray(value)) value.forEach((item,i) => {
                entry(details, JSON.stringify(item), '$.' + field + '[' + i + ']');
              });
            } else entry(details, String(value), '$.' + field);
          }
          result.append(details);
        }
      } else {
        accepted = data.merchant;
        showMerchant(accepted);
      }
    } catch (err) { if (revision === token) status.textContent = translateText(err.message); }
  }
  const directory = get('[data-directory]');
  const directories = state.mode ? [state.mode === 'demo'] : [true, false];
  for (const demo of directories) {
    directory.append(el('h4', t(demo ? 'demoDirectory' : 'publicDirectory')));
    const members = (state.merchants || []).filter(m => m.demo === demo);
    if (!members.length) directory.append(el('p', t(demo ? 'noDemoMerchants' : 'noPublicMerchants')));
    for (const m of members) {
      const row = el('div');
      row.className = 'ci-dirrow';
      const edit = el('button', t('reviewTerms'));
      edit.type = 'button';
      edit.setAttribute('aria-label', t('reviewTermsFor',{name:m.name}));
      edit.onclick = () => { setSource(pretty(m)); preview(); };
      row.append(el('span', m.name + ' · ' + t(deliveryClassOf(m)===1 ? 'dormDelivery' : 'gateDelivery')), edit);
      directory.append(row);
    }
  }
  source.oninput = () => { draft = source.value; invalidate(); };
  prompt.ontoggle = async () => {
    const field = get('[data-prompt-text]');
    if (!prompt.open || field.value) return;
    try {
      const response = await sessionFetch('/api/admin/demo-prompt');
      if (!response.ok) throw Error();
      const data = await response.json();
      field.value = data.prompt;
      if (!data.active && !generate.disabled) generationStatus.textContent = t('selectCloudModel');
    } catch { generationStatus.textContent = t('promptLoadFailed'); }
  };
  generate.onclick = async () => {
    const token = revision;
    generate.disabled = true;
    generationStatus.textContent = t('generatingDraft');
    try {
      const response = await sessionFetch('/api/admin/demo-generate', {theme:get('[data-theme]').value});
      const data = await response.json();
      if (!response.ok) throw Error(data.error || t('generationFailed'));
      if (!generate.isConnected) return;
      if (token !== revision) {
        generationStatus.textContent = t('sourceChanged');
        return;
      }
      setSource(pretty(data.merchant),true);
      await preview();
      if (accepted && generate.isConnected) {
        generationStatus.textContent = t('draftReady');
        result.scrollIntoView({block:'nearest'});
      }
    } catch (err) { generationStatus.textContent = err.message; }
    finally { generate.disabled = false; }
  };
  check.onchange = () => { approvedSource = check.checked; activate.disabled = !accepted || !check.checked; };
  get('[data-preview]').onclick = preview;
  get('[data-sample]').onclick = async () => {
    try {
      const res = await fetch('/fixtures/needs-review.json');
      if (!res.ok) throw new Error();
      setSource(await res.text());
      await preview();
    } catch { status.textContent = t('exampleFailed'); }
  };
  get('[data-upload]').onchange = async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 128 * 1024) { setSource(''); status.textContent = t('fileTooLarge'); return; }
    try { setSource(await file.text()); await preview(); }
    catch { status.textContent = t('fileReadFailed'); }
  };
  activate.onclick = async () => {
    if (!accepted || activate.disabled) return;
    const raw = accepted;
    activate.disabled = true;
    try {
      await act(generatedDraft?'catalog-create':'catalog', {raw});
      const activeStatus = status.isConnected ? status : document.querySelector('.catalog-import [data-status]');
      if (activeStatus) activeStatus.textContent = t('catalogActivated');
    } catch (err) { status.textContent = translateText(err.message) || t('activationFailed'); activate.disabled = false; }
  };
  invalidate(false);
}
