// Task requirements are user-owned. Model tool arguments are never edit authority.
import {availableMerchants} from './board.mjs';
import {digest, modes, minutes, clock, itemFits, merchantMatches, listOptions, findCrossStoreOptions, findAddonOptimizations, revalidate, publicCard} from './optimizer.mjs';

const fields = ['budget','time','deadline','earliest','merchant','product','quantity','sugar','acceptAddons'];
const timeRx = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const names = {budget:'预算上限',time:'理想时间',deadline:'最晚取餐',earliest:'最早取餐',merchant:'店铺',product:'商品',quantity:'数量',sugar:'糖度',acceptAddons:'接受加购'};
const cnDigits='零一二三四五六七八九';
function number(value) {
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value);
  const [tens,units]=value.replaceAll('两','二').split('十');
  return units===undefined?cnDigits.indexOf(tens):(tens?cnDigits.indexOf(tens):1)*10+(units?cnDigits.indexOf(units):0);
}
export function ensureTask(draft) {
  if (draft.task?.version === 1) return draft.task;
  const constraints = {};
  for (const key of fields) if (draft.prefs?.[key] != null)
    constraints[key] = {value:draft.prefs[key],level:'unconfirmed',source:'legacy'};
  return draft.task = {version:1,revision:0,constraints,rejections:[],ranking:'preserve',asked:[]};
}
function valid(key,value) {
  if (['time','deadline','earliest'].includes(key)) return typeof value==='string' && timeRx.test(value);
  if (key==='budget') return Number.isInteger(value) && value>0 && value<=1000000;
  if (key==='quantity') return Number.isInteger(value) && value>0 && value<=20;
  if (key==='acceptAddons') return typeof value==='boolean';
  if (key==='sugar') return ['none','less'].includes(value);
  return typeof value==='string' && value.trim().length>0 && value.length<=80;
}
export function editTask(task, edit) {
  if (!edit || typeof edit!=='object') throw Error('Invalid requirement edit');
  if (edit.ranking) {
    if (!['preserve','fast','price'].includes(edit.ranking)) throw Error('Invalid ranking');
    task.ranking=edit.ranking;
  } else if (typeof edit.removeRejection==='string') {
    const removed=task.rejections.find(r=>r.id===edit.removeRejection);
    task.rejections=task.rejections.filter(r=>r.id!==edit.removeRejection);
    if (removed?.strategy==='addon') delete task.constraints.acceptAddons;
  } else {
    const key=edit.field;
    if (!fields.includes(key)) throw Error('Invalid requirement');
    if (edit.remove===true) delete task.constraints[key];
    else {
      if (!valid(key,edit.value) || !['hard','soft','unconfirmed'].includes(edit.level??'hard')) throw Error('Invalid requirement value');
      const c={value:edit.value,level:edit.level??'hard',source:'user'};
      if (key==='time') for (const bound of ['earliest','latest']) {
        if (edit[bound]!=null) { if(!timeRx.test(edit[bound])) throw Error('Invalid time range'); c[bound]=edit[bound]; }
      }
      if(c.earliest && c.latest && c.earliest>c.latest) throw Error('Invalid time range');
      task.constraints[key]=c;
    }
  }
  task.revision++;
  task.asked=[];
}
export function updateTask(task,text,changes={},state) {
  const before=JSON.stringify([task.constraints,task.rejections,task.ranking]);
  const c=task.constraints;
  const oldConstraints=structuredClone(c);
  const parts=text.split(/[，,。;；]/);
  const clause=value=>parts.find(p=>p.toLowerCase().includes(String(value).toLowerCase()))??text;
  const soft=t=>/最好|理想|尽量|偏好|prefer|ideally|ideally|around/i.test(t);
  const hard=t=>/必须|一定|只能|不超过|最多|最晚|不得|must|only|at most|no later|maximum|under|within/i.test(t);
  for (const [key,value] of Object.entries(changes)) {
    if (!fields.includes(key) || !valid(key,value)) continue;
    const scope=clause(value);
    const level=['budget','quantity','sugar'].includes(key)||hard(scope)?'hard':soft(scope)?'soft':'unconfirmed';
    if(c[key]?.value===value && (level==='unconfirmed'||(c[key].level==='hard'&&level==='soft')))continue;
    if(c[key]?.level==='hard' && /[?？]\s*$/.test(text) && !hard(scope) && !/改成|改为|换成|收紧|change to|set to|switch to/i.test(scope))continue;
    c[key]={value,level,source:'user'};
  }
  const budget=text.match(/(?:budget(?:\s*(?:is|of|up to))?|at most|maximum|最多|预算(?:上限)?|不超过)\s*[:：]?\s*(?:RM\s*)?(\d+(?:\.\d{1,2})?|[一二两三四五六七八九十]{1,3})(?!\d|:|\s*(?:分钟|minutes?))/i);
  if(budget && valid('budget',Math.round(number(budget[1])*100))) c.budget={value:Math.round(number(budget[1])*100),level:hard(clause(budget[0]))?'hard':soft(clause(budget[0]))?'soft':'hard',source:'user'};
  const qty=text.match(/\b(\d{1,2})\s*(?:cups?|portions?|items?|bowls?)\b/i);
  if(qty && Number(qty[1])<=20)c.quantity={value:Number(qty[1]),level:'hard',source:'user'};
  const times=[...text.matchAll(/\b(\d{1,2}):([0-5]\d)\b/g)].map(m=>m[1].padStart(2,'0')+':'+m[2]).filter(t=>timeRx.test(t));
  if(times.length>=2 && /到|至|[-–]|between|window|until/i.test(text)) {
    c.earliest={value:times[0],level:'hard',source:'user'};
    c.deadline={value:times[1],level:'hard',source:'user'};
    c.time={value:times[0],level:'soft',earliest:times[0],latest:times[1],source:'user'};
  } else if(times.length && /最晚|截止|不接受晚于|不能晚于|no later than|deadline|by\s|before\s|not after/i.test(text)) {
    c.deadline={value:times.at(-1),level:'hard',source:'user'};
    // A deadline edit does not replace the ideal time.
    if(changes.time && before) {
      const old=JSON.parse(before)[0].time;
      if(old)c.time=old;else delete c.time;
    }
  }
  const delay=text.match(/(?:可以|允许|接受|can|up to|allow)\s*(?:晚|later(?: by)?\s*)\s*(\d{1,3}|[一二两三四五六七八九十]{1,3})\s*(?:分钟|minutes?|mins?)/i)
    ?? text.match(/晚\s*(\d{1,3}|[一二两三四五六七八九十]{1,3})\s*分钟(?:取|拿)?(?:也行|也可以|也没事)/);
  if(delay && c.time) {
    const n=number(delay[1]);
    c.time={...c.time,level:'soft',earliest:c.time.value,latest:clock(Math.min(1439,minutes(c.time.value)+n))};
  }
  if(/晚半小时(?:也没事|也行|可以)|half an hour later is (?:fine|ok)/i.test(text) && c.time)
    c.time={...c.time,level:'soft',earliest:c.time.value,latest:clock(Math.min(1439,minutes(c.time.value)+30))};
  const reject=(strategy,item)=>{
    const id=strategy+':'+(item??'all');
    if(!task.rejections.some(r=>r.id===id))task.rejections.push({id,strategy,...(item?{item}:{}),reason:text.slice(0,180)});
  };
  // Adding a side must not replace the requested main item or its quantity.
  if(/(?:加|带上|add)\s*(?:一|1|a|one)?\s*(?:份|个)?/i.test(text) && !/不加|no add|without|不要/i.test(text) && changes.product && oldConstraints.product && changes.product!==oldConstraints.product.value) {
    c.product=oldConstraints.product;
    if(oldConstraints.quantity)c.quantity=oldConstraints.quantity;else delete c.quantity;
    c.acceptAddons={value:true,level:'hard',source:'user'};
  }
  if(/不(?:要|接受|允许)?加购|不加小食|no add.?ons?|without add.?ons?|do not add/i.test(text)) {
    c.acceptAddons={value:false,level:'hard',source:'user'}; reject('addon');
  } else if(/可以加购|接受加购|allow add.?ons?|add.?ons? (?:are )?ok/i.test(text)) {
    c.acceptAddons={value:true,level:'hard',source:'user'};
    task.rejections=task.rejections.filter(r=>r.strategy!=='addon');
  }
  if(/不换店|不接受换店|same store only|no (?:other stores|store switch)/i.test(text)) reject('cross_store');
  if(/可以换店|允许换店|other stores? (?:are )?(?:ok|fine)|allow other stores/i.test(text)) {
    task.rejections=task.rejections.filter(r=>r.strategy!=='cross_store');
    if(c.merchant)c.merchant={...c.merchant,level:'soft',allowAny:true};
  }
  if(/不要|不想要|不接受|no |not |don't want/i.test(text) && !/不加购|no add.?ons/i.test(text)) {
    const shops=state?modes.flatMap(m=>state.members[m].directories[m]):[];
    for(const item of shops.flatMap(s=>s.items))if(text.toLowerCase().includes(item.name.toLowerCase())) {
      reject('item',item.id);
      if(changes.product===item.name) {
        const old=JSON.parse(before)[0].product;
        if(old)c.product=old;else delete c.product;
      }
    }
  }
  for(const [key,label] of Object.entries(names))if(new RegExp(`(?:取消|撤销|删除)${label}|remove ${key}`,'i').test(text))delete c[key];
  if(/尽快成团|fastest|join quickly/i.test(text))task.ranking='fast';
  if(/优先低价|cheapest|lowest price/i.test(text))task.ranking='price';
  if(/尽量不改|preserve|fewest changes/i.test(text))task.ranking='preserve';
  if(before!==JSON.stringify([c,task.rejections,task.ranking])) {task.revision++;task.asked=[];}
  return task;
}
export function taskPrefs(task) {
  const prefs=Object.fromEntries(Object.entries(task.constraints).filter(([k])=>!['deadline','earliest','acceptAddons'].includes(k)).map(([k,c])=>[k,c.value]));
  if(!prefs.time)prefs.time=task.constraints.deadline?.value??task.constraints.earliest?.value;
  return prefs;
}
export function assessOption(task,o,state) {
  const changes=[],retained=[],conflicts=[];
  const shop=state?.members[o.mode]?.directories[o.mode]?.find(s=>s.id===o.merchant);
  const item=shop?.items.find(i=>i.id===o.item);
  for(const [key,c] of Object.entries(task.constraints)) {
    let same=true,allowed=false;
    if(key==='budget')same=o.pay<=c.value;
    if(key==='quantity')same=o.quantity===c.value;
    if(key==='time'){same=o.time===c.value;allowed=c.level==='soft' && !!(c.earliest||c.latest) && o.time>=(c.earliest??c.value) && o.time<=(c.latest??c.value);}
    if(key==='deadline')same=o.time<=c.value;
    if(key==='earliest')same=o.time>=c.value;
    if(key==='merchant'){same=merchantMatches(shop??{id:o.merchant??'',name:o.store??''},c.value);allowed=c.level==='soft' && c.allowAny===true;}
    if(key==='product')same=!!item && itemFits({...item,stock:Infinity},{product:c.value});
    if(key==='sugar')same=!!item && itemFits({...item,stock:Infinity},{sugar:c.value});
    if(key==='acceptAddons')same=c.value || !o.addons?.length;
    if(same)retained.push(key);else {
      const change={field:key,from:c.value,to:key==='budget'?o.pay:key==='time'||key==='deadline'||key==='earliest'?o.time:key==='merchant'?o.store:key==='quantity'?o.quantity:key==='acceptAddons'?true:key==='sugar'?null:o.product,allowed};
      changes.push(change);
      if(!allowed)conflicts.push({code:key==='budget'?'budget':key==='deadline'||key==='time'||key==='earliest'?'deadline':'requirement',field:key,certainty:'confirmed'});
    }
  }
  for(const r of task.rejections)if((r.strategy==='addon' && o.addons?.length) ||
    (r.strategy==='cross_store' && changes.some(c=>c.field==='merchant')) ||
    (r.strategy==='item' && (o.item===r.item||o.addons?.some(a=>a.item===r.item))))conflicts.push({code:'rejected',certainty:'confirmed',rejection:r.id});
  if(o.addons?.length && task.constraints.acceptAddons?.value!==true && !conflicts.some(c=>c.code==='rejected')) {
    changes.push({field:'acceptAddons',from:null,to:true,allowed:false});conflicts.push({code:'permission',field:'acceptAddons',certainty:'unknown'});
  }
  return {allowed:!conflicts.length,changes,retained,conflicts};
}
export function planningVersion(state,task) {
  return digest([task.revision,...modes.map(m=>{const b=state.members[m];return [b.now,b.directories[m],b.requests.map(({owner,id,merchant,item,qty,earliest,latest,addons,targetPeer,date})=>({owner,id,merchant,item,qty,earliest,latest,addons,targetPeer,date})),b.groups.map(g=>[g.key,g.ids,g.confirmed])];})]);
}
export function planTask(state,user,task) {
  const prefs=taskPrefs(task), started=Date.now();
  const search={attempts:0,maxAttempts:1800,maxMs:150,limited:false,scope:'current catalogs and currently open orders'};
  const raw=listOptions(state,user,{...prefs,budget:undefined},{limit:1800,budget:search,deadline:started+search.maxMs});
  if(prefs.merchant && !task.rejections.some(r=>r.strategy==='cross_store') && !search.limited)
    raw.push(...listOptions(state,user,{...prefs,merchant:undefined,budget:undefined},{limit:1800,budget:search,deadline:started+search.maxMs}));
  if(prefs.merchant && !task.rejections.some(r=>r.strategy==='cross_store') && !search.limited) {
    const known={};findCrossStoreOptions(state,user,prefs,{known,primaryOptions:raw,limit:3,budget:search,deadline:started+search.maxMs});raw.push(...Object.values(known));
  }
  // Reuse the existing single-store addon optimizer, only when the user has not rejected it.
  if(task.constraints.acceptAddons?.value!==false && !search.limited && prefs.time) {
    const known={};findAddonOptimizations(state,user,prefs,{known,primaryOptions:raw,limit:3,budget:search,deadline:started+search.maxMs});
    raw.push(...Object.values(known));
  }
  const conflicts=[],candidates=[],proposals=[];
  for(const o of raw) {
    const v=assessOption(task,o,state);
    const option={...o,taskRevision:task.revision,retained:v.retained,changes:v.changes,matchStatus:v.allowed?(o.type==='join'?'joinable':'waiting'):'approval_required'};
    if(v.allowed)candidates.push(option);
    else if(!v.conflicts.some(c=>c.code==='rejected'))proposals.push(option);
    conflicts.push(...v.conflicts);
  }
  // Evidence distinguishes unavailable inventory from absence of a current match.
  const shops=modes.flatMap(m=>availableMerchants(state.members[m])).filter(s=>merchantMatches(s,prefs.merchant));
  const items=shops.flatMap(s=>s.items).filter(i=>itemFits({...i,stock:Infinity},{...prefs,quantity:1}));
  if(!items.length)conflicts.push({code:'product_unknown',certainty:'unknown'});
  else if(items.every(i=>(i.stock??Infinity)<(prefs.quantity??1)))conflicts.push({code:'stock',certainty:'confirmed'});
  if(!candidates.some(o=>o.type==='join'))conflicts.push({code:'no_partner',certainty:'not_found'});
  if(candidates.some(o=>o.underMinimum))conflicts.push({code:'minimum',certainty:'confirmed'});
  if(!raw.length && items.length && !conflicts.some(c=>c.code==='stock'))conflicts.push({code:'pickup_unavailable',certainty:'not_found'});
  const score=o=>o.changes.reduce((n,c)=>n+(c.allowed?1:10),0);
  const rank=(a,b)=>task.ranking==='price' ? a.pay-b.pay||score(a)-score(b) : task.ranking==='fast' ? Number(a.type!=='join')-Number(b.type!=='join')||a.time.localeCompare(b.time)||score(a)-score(b) : score(a)-score(b)||Number(a.type!=='join')-Number(b.type!=='join')||a.pay-b.pay;
  const unique=rows=>{const seen=new Set();return rows.sort(rank).filter(o=>{const k=[o.merchant,o.item,o.type,o.time,JSON.stringify(o.addons)].join('|');if(seen.has(k))return false;seen.add(k);return true;});};
  const valid=unique(candidates), pending=unique(proposals).sort((a,b)=>
    Number(a.type!=='join')-Number(b.type!=='join') || score(a)-score(b) ||
    Math.abs(minutes(a.time)-minutes(prefs.time??a.time))-Math.abs(minutes(b.time)-minutes(prefs.time??b.time))||rank(a,b));
  const selected=[];
  for(const o of valid)if(!selected.length||selected.every(p=>p.merchant!==o.merchant||p.type!==o.type||p.item!==o.item||Boolean(p.addons.length)!==Boolean(o.addons.length))) {selected.push(o);if(selected.length===3)break;}
  if(selected.length<3 && pending.length)selected.push(pending[0]);
  const unknown=Object.entries(task.constraints).find(([k,c])=>c.level==='unconfirmed' && selected.some(o=>o.changes.some(x=>x.field===k)) && !task.asked.includes(k));
  if(unknown)task.asked.push(unknown[0]);
  search.elapsedMs=Date.now()-started;
  return {version:planningVersion(state,task),taskRevision:task.revision,candidates:valid,proposals:pending.slice(0,1),selected,
    conflicts:[...new Map(conflicts.map(c=>[c.code+':'+(c.field??''),c])).values()],
    question:unknown?{field:unknown[0],value:unknown[1].value}:null,search};
}
export function refreshTaskPlan(state,user,draft,{force=false,cause='requirements_changed'}={}) {
  const task=ensureTask(draft);
  if(!Object.keys(task.constraints).length && !task.rejections.length && !draft.plan)return false;
  const version=planningVersion(state,task);
  if(!force && draft.plan?.version===version)return false;
  const oldPlan=draft.plan;
  const previous=oldPlan?.selected??[];
  const staged=draft.pending?.kind==='option'?draft.known[draft.pending.ref]:null;
  const watched=staged && !previous.some(option=>option.ref===staged.ref)?[staged,...previous]:previous;
  const affected=watched.map(option=>({option,verdict:revalidate(state,user,option)}))
    .filter(({option,verdict})=>option.taskRevision!==task.revision || verdict.status!=='available');
  const plan=planTask(state,user,task);
  draft.plan={...plan,candidates:plan.candidates.slice(0,24)};
  for(const o of plan.selected)draft.known[o.ref]=o;
  draft.presented=[...new Set([...(draft.presented??[]),...plan.selected.map(o=>o.ref)])].slice(-24);
  if(affected.length) {
    const {option:old,verdict}=affected[0], fresh=plan.selected[0];
    const event=old.taskRevision!==task.revision?'requirements_changed':verdict.status==='withdrawn'?'partner_withdrew':verdict.status==='full'?'seat_taken':verdict.status==='price_changed'?'quote_changed':cause;
    draft.replan={id:version,cause:event,affected:affected.map(({option})=>option.ref),before:publicCard(old),after:fresh?publicCard(fresh):null,
      retained:fresh?.retained??Object.keys(task.constraints),changes:fresh?['store','product','quantity','time','pay','type'].filter(k=>old[k]!==fresh[k]).map(field=>({field,from:old[field],to:fresh[field]})):[]};
    const refs=new Set(affected.map(({option})=>option.ref));
    for(const entry of draft.history??[])for(const card of entry.cards??[])if(refs.has(card.ref))card.invalid=true;
    if(draft.pending?.kind==='option') {
      const staged=draft.known[draft.pending.ref];
      if(!staged || refs.has(staged.ref) || !assessOption(task,staged,state).allowed || revalidate(state,user,staged).status!=='available')draft.pending=null;
    }
  }
  const visibleChanged=!oldPlan || oldPlan.taskRevision!==task.revision ||
    JSON.stringify(oldPlan.selected.map(publicCard))!==JSON.stringify(plan.selected.map(publicCard)) ||
    JSON.stringify(oldPlan.conflicts)!==JSON.stringify(plan.conflicts);
  if(visibleChanged || affected.length)draft.revision++;
  return true;
}
