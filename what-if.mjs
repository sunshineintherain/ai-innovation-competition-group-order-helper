// A preview is intentionally not a quote identifier or an order action.
import {editTask, planTask} from './task-planner.mjs';
import {clock, merchantMatches, minutes} from './optimizer.mjs';

const englishNumbers={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,fifteen:15,twenty:20,thirty:30,forty:40,fifty:50,sixty:60};
function amount(s){
  if(/^\d+(?:\.\d{1,2})?$/.test(s))return Number(s);
  if(Object.hasOwn(englishNumbers,s))return englishNumbers[s];
  const digits='零一二三四五六七八九';
  const chars=s.replaceAll('两','二');
  if(chars==='十')return 10;
  if(chars.length===1)return digits.indexOf(chars);
  const match=chars.match(/^([一二三四五六七八九])?十([一二三四五六七八九])?$/);
  return match?(match[1]?digits.indexOf(match[1]):1)*10+(match[2]?digits.indexOf(match[2]):0):NaN;
}
const numeric='\\d+(?:\\.\\d{1,2})?|[a-z]+|[零一二两三四五六七八九十]{1,3}';
const patterns=[
  ['raise_budget',new RegExp('^what if (?:i |we )?(?:increase|raise) (?:my |the )?budget by (?:rm\\s*('+numeric+')|('+numeric+')\\s*(?:ringgit|rm))$'),'money'],
  ['raise_budget',new RegExp('^(?:如果|假如|假设|要是)(?:我|我们)?(?:把)?预算(?:提高|增加|多|再加)\\s*(?:rm\\s*)?('+numeric+')\\s*(?:马币|令吉|块|元)?(?:呢|会怎样)?$'),'money'],
  ['wait_longer',new RegExp('^what if (?:i |we )?(?:can |could )?wait (?:another |an extra )?('+numeric+')(?: more)? (?:minutes?|mins?)(?: longer)?$')],
  ['wait_longer',new RegExp('^(?:如果|假如|假设|要是)(?:我|我们)?(?:(?:再|多|晚)等|晚)\\s*('+numeric+')\\s*分钟(?:取餐?|拿)?(?:呢|会怎样|可以吗)?$')],
  ['allow_store',/^what if (?:i |we )?(?:(?:accept|try|switch to|change to) (?:another|a different) (?:store|shop)|(?:change|switch) (?:stores?|shops?))$/],
  ['allow_store',/^(?:如果|假如|假设|要是)(?:我|我们)?(?:(?:接受|换到|改用|换成|换)(?:另一?家|其他|别家|一家)(?:店|店铺|餐馆)?|(?:换|改换)(?:店|店铺|餐馆))(?:呢|会怎样)?$/],
  ['allow_snack',/^(?:would adding a snack (?:make it cheaper|save money)|what if (?:i |we )?add (?:a snack|snacks?))$/],
  ['allow_snack',/^(?:(?:如果|假如|假设|要是)(?:我|我们)?(?:再)?加(?:个|一份|一项|点)?(?:小食|零食)(?:呢|会更便宜吗|会便宜吗|能省钱吗|会怎样)?|加(?:个|一份|一项|点)?(?:小食|零食)(?:会|能)?(?:更便宜吗|便宜吗|省钱吗))$/],
];
const targetBudgetPatterns=[
  ['partner_leaves',/^(?:what if (?:my |the )?partner leaves|如果(?:我的?)?(?:搭档|伙伴|拼友)退出(?:了|呢)?)$/],
  ['earlier_pickup',/^(?:what if i need (?:the order|it|pickup) earlier|如果我(?:要|需要)?提前取餐(?:呢)?)$/],
  ['no_addons',/^(?:what if i (?:do not|don['’]?t) want (?:any )?add[- ]?ons?|如果我?不(?:想|要)?加购(?:呢)?)$/],
  ['allow_store',/^what if i (?:change|switch) (?:the )?(?:merchant|store)$/],
  ['set_budget',new RegExp('^what if (?:(?:i |we )?(?:increase|raise|set|change|lower|reduce|adjust|update) (?:my |the )?budget to|(?:my |the )?budget (?:is|were|was)) (?:rm\\s*('+numeric+')|('+numeric+')(?:\\s*(?:ringgit|rm))?)$'),'money'],
  ['set_budget',new RegExp('^(?:如果|假如|假设|要是)(?:(?:我|我们)(?:把|的)?|把)?预算(?:(?:提高|增加|调高?|调低?|改|设|设定|降|降低|减|调整)(?:到|为|成)|(?:到|是|为))\\s*(?:rm\\s*)?('+numeric+')\\s*(?:马币|令吉|块|元|rm)?(?:呢|会怎样)?$'),'money'],
];

export function parseWhatIf(text,options={}){
  if(typeof text!=='string'||text.length>180)return null;
  const normalized=text.normalize('NFKC').toLowerCase().trim().replace(/[?！。.!]+$/u,'').replace(/\s+/g,' ')
    .replace(/^what would happen if /,'what if ')
    .replace(/^what if (i|we) (increase|raise)d /,'what if $1 $2 ')
    .replace(/\? just compare (?:the )?options without changing (?:my |the )?(?:current )?order$/,'');
  const list=options?.allowTargetBudget?[...patterns,...targetBudgetPatterns]:patterns;
  for(const [kind,rx,unit] of list){
    const match=normalized.match(rx);
    if(!match)continue;
    if(!['raise_budget','set_budget','wait_longer'].includes(kind))return {kind};
    const number=amount(match[1]??match[2]), value=unit==='money'?Math.round(number*100):number;
    const max=kind==='set_budget'?1000000:unit==='money'?20000:180;
    if(!Number.isSafeInteger(value)||value<1||value>max)return null;
    return {kind,value};
  }
  return null;
}
function editsFor(task,scenario){
  const {constraints:c,rejections}=task;
  switch(scenario.kind){
    case 'no_addons': return [{field:'acceptAddons',value:false,level:'hard'}];
    case 'partner_leaves': return [];
    case 'earlier_pickup': {
      const until = [c.time?.value,c.deadline?.value].filter(Boolean).sort()[0];
      if(!until)throw new RangeError('A pickup time is needed.');
      return [...(c.time?[{field:'time',remove:true}]:[]),{field:'deadline',value:until,exclusive:true,level:'hard'}];
    }
    case 'raise_budget': {
      const base=c.budget?.value;
      if(!Number.isSafeInteger(base)||base+scenario.value>1000000)throw new RangeError('A known current budget is needed.');
      return [{field:'budget',value:base+scenario.value,level:'hard'}];
    }
    case 'set_budget': {
      if(!c.product&&!c.merchant&&!c.budget)throw new RangeError('An active order request is needed to preview a budget change.');
      if(!Number.isSafeInteger(scenario.value)||scenario.value<1||scenario.value>1000000)throw new RangeError('Preview change is out of range.');
      return [{field:'budget',value:scenario.value,level:'hard'}];
    }
    case 'wait_longer': {
      const t=c.time, hard=c.deadline;
      const origin=hard?.value??t?.latest??t?.value;
      if(!origin||minutes(origin)+scenario.value>1439)throw new RangeError('A pickup time in the current day is needed.');
      const end=clock(minutes(origin)+scenario.value);
      const earliest=t?(t.earliest??(t.value<=end?t.value:end)):null;
      return [
        ...(t?[{field:'time',value:t.value,level:'soft',earliest:earliest<=end?earliest:end,latest:end}]:[]),
        {field:'deadline',value:end,level:'hard',...(hard?.exclusive ? {exclusive:true} : {})},
      ];
    }
    case 'allow_store':
      if(!c.merchant)throw new RangeError('A preferred store is needed to compare another store.');
      return [...rejections.filter(r=>r.strategy==='cross_store').map(r=>({removeRejection:r.id})),
        {field:'merchant',value:c.merchant.value,level:'soft',allowAny:true}];
    case 'allow_snack':
      return [...rejections.filter(r=>r.strategy==='addon'||(r.strategy==='addon_category'&&r.item==='snack')).map(r=>({removeRejection:r.id})),{field:'acceptAddons',value:true,level:'hard'}];
    default: throw new RangeError('Unsupported preview.');
  }
}

export function runWhatIf(state,user,task,scenario,{onProgress}={}){
  if(!scenario||typeof scenario!=='object'||!Object.hasOwn(scenario,'kind'))throw new RangeError('Missing scenario.');
  const needsValue=['raise_budget','set_budget','wait_longer'].includes(scenario.kind);
  const maxValue=scenario.kind==='set_budget'?1000000:scenario.kind==='raise_budget'?20000:180;
  if(needsValue&&(!Number.isSafeInteger(scenario.value)||scenario.value<1||
    scenario.value>maxValue))throw new RangeError('Preview change is out of range.');
  if(Object.keys(scenario).some(k=>k!=='kind'&&(k!=='value'||!needsValue)))throw new RangeError('Unexpected scenario field.');
  const proposedChanges=editsFor(task,scenario);
  const original=structuredClone(task), revised=structuredClone(task);
  for(const edit of proposedChanges)editTask(revised,edit);
  const baseline=planTask(state,user,original,{onProgress});
  let simulation=state;
  if(scenario.kind==='partner_leaves'){
    const target=baseline.candidates.find(o=>o.type==='join');
    if(!target)throw new RangeError('A joinable partner is needed.');
    simulation=structuredClone(state);
    const board=simulation.members[target.mode];
    board.requests=board.requests.filter(r=>r.id!==target.target);
  }
  const proposed=planTask(simulation,user,revised,{onProgress,snackOnly:scenario.kind==='allow_snack'});
  const eligible=proposed.candidates.filter(option=>{
    if(scenario.kind==='allow_store'){
      const shop=state.members[option.mode].directories[option.mode].find(s=>s.id===option.merchant);
      return shop&&!merchantMatches(shop,task.constraints.merchant.value);
    }
    if(scenario.kind==='wait_longer'){
      const cutoff=task.constraints.deadline;
      const max=cutoff?.value??task.constraints.time?.latest??task.constraints.time?.value;
      return cutoff?.exclusive&&option.time===max || option.time>max;
    }
    return true;
  });
  const after=(scenario.kind==='allow_snack'
    ? eligible.find(o=>!o.underMinimum&&(o.type==='join'||o.soloFeasible))
    : eligible[0])?.decision??null;
  const before=(after?baseline.candidates.find(o=>o.mode===after.mode):baseline.candidates[0])?.decision??null;
  const conflicts=[...proposed.conflicts];
  if(!after&&scenario.kind==='allow_snack')conflicts.push({code:'no_verified_snack',certainty:proposed.search.limited?'unknown':'not_found'});
  if(!after&&scenario.kind==='allow_store')conflicts.push({code:'no_verified_other_store',certainty:proposed.search.limited?'unknown':'not_found'});
  if(!after&&scenario.kind==='wait_longer')conflicts.push({code:'no_verified_later_pickup',certainty:proposed.search.limited?'unknown':'not_found'});
  // Only sanitized facts leave the simulator. Never pass optimizer refs, peers, profiles or a write capability.
  return {scenario:{...scenario},proposedChanges,before,after,conflicts,requiresApproval:true};
}
