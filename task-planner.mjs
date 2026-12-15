import {compareOptions,decisionFacts,shortlistOptions} from './decision-comparison.mjs';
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
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const own=(obj,key)=>Object.hasOwn(obj,key);
const entry=(value,level='hard',extra={})=>({value,level,source:'user',...extra});
function snapshot(task) {
  return structuredClone({constraints:task.constraints,rejections:task.rejections,ranking:task.ranking,clarifications:task.clarifications??{}});
}
function remember(task,before) {
  const after=snapshot(task);
  if(same(before,after))return;
  const history=task.requirementHistory??={fields:{},rejections:{}};
  const track=(section,keys,get)=>{
    for(const key of keys) {
      const prev=get(before,key),next=get(after,key);
      if(same(prev,next))continue;
      const row=own(history[section],key)?history[section][key]:(history[section][key]={undo:[],redo:[]});
      row.undo=[...row.undo,prev??null].slice(-12);
      row.redo=[];
    }
  };
  track('fields',fields,(s,k)=>s.constraints[k]);
  track('rejections',new Set([...before.rejections,...after.rejections].map(r=>r.id)),(s,k)=>s.rejections.find(r=>r.id===k));
  task.revision++;
  task.asked=[];
}
export function taskUndoView(task) {
  const fields=Object.entries(task.requirementHistory?.fields??{});
  const rejections=Object.entries(task.requirementHistory?.rejections??{});
  return {
    undoable:[...fields,...rejections].filter(([,h])=>h.undo.length).map(([key])=>key),
    redoable:[...fields,...rejections].filter(([,h])=>h.redo.length).map(([key])=>key),
  };
}
function replayEdit(task,edit) {
  const byRejection=typeof edit.rejectionId==='string' && /^(?:addon|addon_category|item|cross_store|cross_time):[^\s]{1,120}$/.test(edit.rejectionId);
  const key=byRejection?edit.rejectionId:edit.field;
  if(!byRejection && !fields.includes(key))throw Error('Invalid requirement');
  const table=task.requirementHistory?.[byRejection?'rejections':'fields']??{};
  const row=own(table,key)?table[key]:null;
  if(!row?.[edit.operation]?.length)throw Error('No requirement history to '+edit.operation);
  const source=row[edit.operation], dest=row[edit.operation==='undo'?'redo':'undo'];
  const current=byRejection?task.rejections.find(r=>r.id===key):task.constraints[key];
  const next=source.pop();
  dest.push(structuredClone(current??null));
  if(byRejection){
    task.rejections=task.rejections.filter(r=>r.id!==key);
    if(next)task.rejections.push(next);
    // The implicit add-on toggle belongs to the rejection, not to a later explicit panel edit.
    if(key==='addon:all') {
      const c=task.constraints.acceptAddons;
      if(!next && c?.rejectionId===key)delete task.constraints.acceptAddons;
      if(next && !c)task.constraints.acceptAddons=entry(false,'hard',{rejectionId:key});
    }
  } else {
    const prev=task.constraints[key];
    if(next)task.constraints[key]=next;else delete task.constraints[key];
    if(key==='acceptAddons' && prev?.rejectionId && !next?.rejectionId)task.rejections=task.rejections.filter(r=>r.id!==prev.rejectionId);
    if(key==='acceptAddons' && next?.rejectionId && !task.rejections.some(r=>r.id===next.rejectionId))
      task.rejections.push({id:next.rejectionId,strategy:'addon'});
    if(task.clarifications)delete task.clarifications[key];
  }
  task.revision++;
  task.asked=[];
}
export function editTask(task, edit) {
  if (!edit || typeof edit!=='object') throw Error('Invalid requirement edit');
  if(edit.expectedRevision!=null && edit.expectedRevision!==task.revision)throw Error('Requirement revision changed; reload before editing');
  if(edit.operation!=null) {
    if(!['undo','redo'].includes(edit.operation))throw Error('Invalid requirement operation');
    replayEdit(task,edit);
    return;
  }
  const before=snapshot(task);
  if (edit.ranking) {
    if (!['preserve','fast','price','earliest'].includes(edit.ranking)) throw Error('Invalid ranking');
    task.ranking=edit.ranking;
  } else if (typeof edit.removeRejection==='string') {
    const removed=task.rejections.find(r=>r.id===edit.removeRejection);
    task.rejections=task.rejections.filter(r=>r.id!==edit.removeRejection);
    if (removed?.strategy==='addon' && task.constraints.acceptAddons?.rejectionId===removed.id) delete task.constraints.acceptAddons;
  } else {
    const key=edit.field;
    if (!fields.includes(key)) throw Error('Invalid requirement');
    if (edit.remove===true) delete task.constraints[key];
    else {
      if (!valid(key,edit.value) || !['hard','soft','unconfirmed'].includes(edit.level??'hard')) throw Error('Invalid requirement value');
      const c=entry(edit.value,edit.level??'hard');
      if (key==='budget' && edit.locked===true)c.locked=true;
      if (key==='time') for (const bound of ['earliest','latest']) {
        if (edit[bound]!=null) { if(!timeRx.test(edit[bound])) throw Error('Invalid time range'); c[bound]=edit[bound]; }
      }
      if(c.earliest && c.latest && c.earliest>c.latest) throw Error('Invalid time range');
      if(key==='merchant' && c.level==='soft' && edit.allowAny===true)c.allowAny=true;
      if(['deadline','earliest'].includes(key) && edit.exclusive===true)c.exclusive=true;
      task.constraints[key]=c;
    }
    if(task.clarifications)delete task.clarifications[key];
  }
  remember(task,before);
}

const durationWords=['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen','twenty','thirty','forty','fifty','sixty'];
export function pickupDelay(text) {
  if (/cannot wait|can['’]?t wait|no (?:delay|later pickup)|不能晚|不能再等/i.test(text)) return;
  if(/晚半小时(?:也没事|也行|可以)|(?:an?other |up to )?half an hour later is (?:fine|ok)|(?:can|could) wait (?:another )?half an hour/i.test(text))return 30;
  const m=text.match(/(?:可以|允许|接受|can|up to|allow)\s*(?:再(?:多)?等|晚|(?:wait (?:another |up to )?|later(?: by)?\s*))\s*(\d{1,3}|[一二两三四五六七八九十]{1,3}|[a-z]+(?:-[a-z]+)?)\s*(?:分钟|minutes?|mins?)/i)
    ??text.match(/晚\s*(\d{1,3}|[一二两三四五六七八九十]{1,3})\s*分钟(?:取|拿)?(?:也行|也可以|也没事)/)
    ??text.match(/(?:\bup to\s+)?(\d{1,3})\s*(?:minutes?|mins?) later(?: is (?:fine|ok|okay))?\b/i);
  if(!m)return;
  const [first,unit]=m[1].toLowerCase().split('-'), i=durationWords.indexOf(first);
  const end=unit?durationWords.indexOf(unit):0;
  if(unit&&(i<20||end<1||end>9))return;
  const n=(i===20?20:i>=21?(i-18)*10:i>=0?i:number(first))+end;
  return Number.isInteger(n)&&n>0&&n<1440?n:undefined;
}
function pickupTokens(text,prior) {
  const parts=[...text.matchAll(/(?:(上午|中午|下午|晚上|傍晚|凌晨)\s*)?(?<!\d)(\d{1,2}):([0-5]\d)\s*(a\.?m\.?|p\.?m\.?)?(?![\d])/gi)]
    .map(m=>({index:m.index,label:m[0],period:m[4]?.[0]?.toLowerCase()??m[1],hour:Number(m[2]),min:Number(m[3]),marked24:m[2].startsWith('0')||Number(m[2])>=12}));
  for(const m of text.matchAll(/(?:(上午|中午|下午|晚上|傍晚|凌晨)\s*)?([零一二两三四五六七八九十]{1,3}|\d{1,2})点(半|([零一二两三四五六七八九十]{1,3}|\d{1,2})分?)?/g)) {
    const hour=number(m[2]), min=m[3]==='半'?30:m[4]?number(m[4]):0;
    parts.push({index:m.index,label:m[0],period:m[1],hour,min,marked24:hour>12});
  }
  parts.sort((a,b)=>a.index-b.index);
  const meridiem=parts.find(p=>p.period)?.period;
  return parts.filter(p=>p.hour>=0&&p.hour<=23&&p.min>=0&&p.min<60).map(p=>{
    let h=p.hour;
    const period=p.period??(!p.marked24?meridiem:undefined);
    if(period) {
      if(['a','上午','凌晨'].includes(period))h=h===12?0:h;
      else if(['p','下午','晚上','傍晚','中午'].includes(period))h=h<12?h+12:h;
    } else if (!p.marked24 && h>0 && h<=12) {
      if(!prior)return {...p,ambiguous:true};
      const target=minutes(prior);
      h=[h%12,h%12+12].sort((a,b)=>Math.abs(a*60+p.min-target)-Math.abs(b*60+p.min-target))[0];
    }
    return {...p,value:clock(h*60+p.min)};
  });
}

export function normalizePickupClocks(text,prior) {
  for (const t of pickupTokens(text,prior).reverse()) {
    if (t.value && /点|上午|中午|下午|晚上|傍晚|凌晨/.test(t.label))
      text=text.slice(0,t.index)+t.value+text.slice(t.index+t.label.length);
  }
  return text;
}
const isSnack=i=>/snacks?|sides?|小食|零食/i.test(i?.category??'');
const enQty={one:1,two:2,three:3,four:4,five:5};
function parseQtyWord(v) {
  if (typeof v==='number') return v;
  if (typeof v!=='string') return NaN;
  const s=v.trim().toLowerCase().replace(/\s*(?:cups?|portions?|items?|bowls?|[杯份碗个])$/,'');
  if (own(enQty,s)) return enQty[s];
  if (/^(?:\d{1,2}|[一二两三四五])$/.test(s)) return number(s);
  return NaN;
}
export function refusalPolicy(text) {
  const lockBudget=/no (?:changes? to (?:my |the )?budget|budget (?:changes?|increases?))|(?:do not|don['’]?t) (?:change|raise|increase) (?:the |my )?budget|预算(?:不能改|不变|不能提高)|不(?:要|能)?(?:增加|提高|调整|改)预算/i.test(text);
  const cap = /(?:at most|maximum budget is|预算上限|预算最多|预算不超过)\s*(?:rm\s*)?(\d+(?:\.\d{1,2})?)/i.exec(text);
  const explicitCap = cap ? Math.round(Number(cap[1])*100) : null;
  const replaceBudget=!lockBudget && /(?:change|set|raise|increase|update|lower) (?:my |the )?budget to|预算(?:改为|改到|调为|调整为|提高到)/i.test(text);
  const sameStore=/(?:do not|don['’]?t) (?:switch|change) (?:the |my )?(?:merchants?|shops?|stores?)|same merchant only|不(?:要)?换商家/i.test(text);
  const noDelay=/(?:can['’]?t|cannot|won['’]?t) wait (?:any )?(?:later|longer)|no (?:delay|later pickup)|do not delay|不能再等|不(?:能|要|接受)?延后/i.test(text);
  return {lockBudget,replaceBudget,sameStore,noDelay,explicitCap};
}
export function updateTask(task,text,changes={},state,{focusedAddon,sanitizeReasons}={}) {
  text=String(text??'').normalize('NFKC');
  if(/^\s*(?:what (?:would happen )?if\b|would\b|suppose\b|假如|假设|如果|要是)/i.test(text))return task;
  const before=snapshot(task), c=task.constraints;
  const policy=refusalPolicy(text);
  const clarification={...before.clarifications};
  const splitRx=/[，,。;；]|\bbut\b|\bwith(?=\s+no\b)|但是|不过|但(?=不)/gi;
  const spans=[];
  let cursor=0;
  for(const m of text.matchAll(splitRx)){
    spans.push({text:text.slice(cursor,m.index),start:cursor,end:m.index});
    cursor=m.index+m[0].length;
  }
  spans.push({text:text.slice(cursor),start:cursor,end:text.length});
  const parts=spans.map(s=>s.text);
  const clause=value=>parts.find(p=>p.toLowerCase().includes(String(value).toLowerCase()))??text;
  const soft=t=>/最好|理想|尽量|偏好|倾向|左右|大约|prefer|ideally|around/i.test(t);
  const hard=t=>/必须|一定|只能|不超过|最多|最晚|不得|以内|以下|\bmust\b|\bonly\b|at most|no later|maximum|\bunder\b|\bbelow\b|\bwithin\b/i.test(t);
  const timeHard=t=>/必须|一定|只能|固定|exact(?:ly)?|\bmust\b|\bonly\b/i.test(t);
  const explicit=t=>hard(t)||/改成|改为|改到|换成|收紧|设为|调整(?:为|到)|change\b.{0,45}\bto\b|set\b.{0,45}\bto\b|switch to|(?:my\s+)?budget\s+is\b/i.test(t);
  const question=/^\s*(?:what|which|when|where|how|is there|are there|do you)\b.{0,180}[?？]\s*$/i.test(text)||/[吗么]\s*[?？]?\s*$/.test(text);
  const tokens=pickupTokens(text,c.time?.value??c.deadline?.value??c.earliest?.value);
  const hasBoundKeyword=/最晚|截止|不接受晚于|不能晚于|不晚于|不迟于|no later than|deadline|最早|不早于|不能早于|no earlier than|earliest/i.test(text);
  const lookUpStores=state?modes.flatMap(m=>state.members?.[m]?.directories?.[m]??[]):[];
  const allAddons=/(?:不(?:要|接受|允许|想要|需要)?|别)加购|\bno add.?ons?\b|\bwithout add.?ons?\b|\bdo not add\b(?!\s+(?:any\s+)?snacks?\b)|(?:don['’]?t|do not) want (?:any )?add.?ons?\b/i.test(text);
  const allSnacks=/不加小食|不要(?:任何)?(?:零食|小食)|no (?:any )?snacks?\b|without (?:any )?snacks?\b|(?:don['’]?t|do not) want (?:any )?snacks?\b/i.test(text);
  const particular=/(?:不要|不想要)\s*(?:这[一]?(?:款|个|份|种)|那[一]?(?:款|个|份|种))|(?:don['’]?t|do not) want (?:this|that)(?: particular)? (?:snack|item|add.?on)\b/i.test(text);
  const itemRejectRx=/不要|不想要|不接受|\bno\b(?!\s+(?:later|earlier|store|other\s+stores?)\b)|don['’]?t want|do not want/i;
  const rejectWord=itemRejectRx.test(text);
  const namedRejected=rejectWord&&!allSnacks&&!allAddons ? [...new Map(lookUpStores.flatMap(s=>s.items).filter(i=>
    i.name.length>=2 && parts.some(part=>itemRejectRx.test(part)&&part.toLowerCase().includes(i.name.toLowerCase()))
  ).map(i=>[i.id,i])).values()] : [];
  const focusedItem=particular && !namedRejected.length && modes.includes(focusedAddon?.mode)
    ?state?.members?.[focusedAddon.mode]?.directories?.[focusedAddon.mode]
      ?.find(s=>s.id===focusedAddon.merchant)?.items
      ?.find(i=>i.id===focusedAddon.item && isSnack(i))
    :null;
  const rejectStore=/(?:不要?|不接受|别)换(?:其他|别家)?店(?:铺)?|不换别家|same store only|keep (?:the )?same store|no (?:other stores?|store (?:switch(?:es)?|changes?))|(?:don['’]?t|do not) (?:change|switch) stores?/i.test(text);
  const allowStore=/(?:可以|允许)换店|店(?:铺)?可以换|other stores? (?:are )?(?:ok|fine)|allow other stores|\bcan (?:switch|change) stores\b/i.test(text)&&!rejectStore;
  const retainProduct=/商品(?:不能|不可以|不要|不得)换|不(?:能|要|得)换商品|but not (?:the )?products?\b|same product only|do not (?:change|switch) products?/i.test(text);
  const reject=(strategy,item)=>{
    const id=strategy+':'+(item??'all');
    if(!task.rejections.some(r=>r.id===id))
      task.rejections.push({id,strategy,...(item?{item}:{}),...(sanitizeReasons?{}:{reason:text.slice(0,180)})});
  };
  function set(key,value,level,extra={},permit=false) {
    if(!valid(key,value))return;
    const old=c[key];
    if(key==='budget' && old && (old.locked || policy.lockBudget) && !policy.replaceBudget && policy.explicitCap!==value)return;
    if(old?.value===value && old.level==='hard' && level!=='hard')return;
    if(old?.level==='hard' && !permit && (old.value!==value||level!=='hard'))return;
    c[key]=entry(value,level,extra);
    delete clarification[key];
  }
  if(!question) {
    for (const [key,rawValue] of Object.entries(changes)) {
      const value=key==='quantity'&&typeof rawValue==='string'?parseQtyWord(rawValue):rawValue;
      if (!fields.includes(key) || !valid(key,value)) continue;
      if(key==='time' && (tokens.length||hasBoundKeyword))continue;
      const scope=clause(value);
      const productStatedPositively=scope!==text && !itemRejectRx.test(scope);
      if(key==='product' && (particular||allSnacks||allAddons||namedRejected.length||retainProduct) && !productStatedPositively)continue;
      const level=soft(scope)?'soft':['budget','quantity','sugar'].includes(key)||hard(scope)?'hard':'unconfirmed';
      if(c[key]?.value===value && level==='unconfirmed')continue;
      set(key,value,level,{},explicit(scope)&&level==='hard');
    }
    const budget=text.match(/(?:budget(?:\s*(?:is|of|up to|at most|to))?|at most|maximum|\bunder\b|\bbelow\b|\bwithin\b|最多|预算(?:上限)?(?:最多|不超过|改成|改为|改到|设为|调整(?:为|到))?|不超过)\s*[:：]?\s*(?:RM\s*)?(\d+(?:\.\d{1,2})?|[一二两三四五六七八九十]{1,3})(?!\d|:|\s*(?:分钟|minutes?|mins?|cups?|portions?|items?|bowls?|杯|份|碗|个))/i)
      ??text.match(/\bbudget\b.{0,20}\bto\s*(?:RM\s*)?(\d+(?:\.\d{1,2})?)/i)
      ??text.match(/(?<![\d:])(?:RM\s*(\d+(?:\.\d{1,2})?)\s*(?:以内|以下)|(\d+(?:\.\d{1,2})?|[一二两三四五六七八九十]{1,3})\s*(?:元|块|马币|令吉|RM)\s*(?:以内|以下))/i);
    if(budget) {
      const scope=clause(budget[0]), next=Math.round(number(budget[1]??budget[2])*100), isSoft=soft(scope)&&!hard(scope);
      set('budget',next,isSoft?'soft':'hard',{},!isSoft&&(explicit(scope)||next<(c.budget?.value??Infinity)));
    }
    const qtyMatch=text.match(/\b(\d{1,2}|one|two|three|four|five)\s*(?:cups?|portions?|items?|bowls?)\b/i)
      ??text.match(/(?<![这那每另加])(\d{1,2}|[一二两三四五])\s*[杯份碗个](?!人|小时|分钟|月|星期|周)/)
      ??text.match(/(?<!\b(?:this|that|another|which|any|every|each|no|not|by|at|after|before|from|to|or|wait|extra)\s+)\b(one|two|three|four|five)\s+(?!(?:minutes?|mins?|hours?|hrs?|seconds?|secs?|days?|rm\b|ringgit|more\b|less\b|later\b|earlier\b|longer\b|store\b|stores\b|shop\b|shops\b|option\b|options\b|time\b|times\b|please\b|is\b|was\b|are\b|of\s+those\b|particular\b))[a-z\u4e00-\u9fff]/i);
    if(qtyMatch) {
      const qScope=clause(qtyMatch[0]);
      const qtyPrefix=text.slice(Math.max(0,qtyMatch.index-24),qtyMatch.index);
      const qtyRefused=/(?:不要|不想要|不接受|别|\bno\b|don['’]?t want|do not want)\s*(?:any\s+|more\s+)?$/i.test(qtyPrefix);
      if(!qtyRefused) {
        const qVal=parseQtyWord(qtyMatch[1]);
        set('quantity',qVal,'hard',{},explicit(qScope));
      }
    }
    if(tokens.length) {
      let parsedWindow=null, parsedEarliest=null, parsedDeadline=null, parsedIdeal=null, windowInvalid=false;
      const isWindowPair=(t0,t1,spanStart)=>{
        const between=text.slice(t0.index+t0.label.length,t1.index);
        if(/^\s*(?:到|至|[-–~]|to)\s*$/i.test(between))return true;
        if(/^\s*and\s*$/i.test(between) && /\bbetween\b/i.test(text.slice(spanStart,t0.index)))return true;
        return false;
      };
      for(const span of spans) {
        const st=tokens.filter(t=>t.index>=span.start&&t.index<span.end);
        if(!st.length)continue;
        let i=0;
        while(i<st.length) {
          if(i+1<st.length && isWindowPair(st[i],st[i+1],span.start)) {
            const min=st[i], max=st[i+1];
            if(min.ambiguous)clarification.earliest='ambiguous_daypart';
            if(max.ambiguous)clarification.deadline='ambiguous_daypart';
            if(min.value&&max.value&&min.value>max.value) {
              clarification.deadline='invalid_window';
              windowInvalid=true;
            } else {
              if(min.value)parsedEarliest={token:min,exclusive:false};
              if(max.value)parsedDeadline={token:max,exclusive:false};
              if(min.value&&max.value)parsedWindow={min:min.value,max:max.value};
            }
            i+=2;
            continue;
          }
          const t=st[i];
          const segStart=i===0?span.start:st[i-1].index+st[i-1].label.length;
          const segEnd=i===st.length-1?span.end:st[i+1].index;
          const beforeText=text.slice(segStart,t.index);
          const afterText=text.slice(t.index+t.label.length,segEnd);
          const localClause=text.slice(segStart,segEnd);
          const isNotBefore=/\bnot\s+before\b/i.test(beforeText);
          const isNotAfter=/\bnot\s+after\b/i.test(beforeText);
          const hasBeforePrep=/\bbefore\s+(?:around\s+)?$/i.test(beforeText)&&!isNotBefore;
          const hasAfterPrep=/\bafter\s+(?:around\s+)?$/i.test(beforeText)&&!isNotAfter;
          const hasTrailingBefore=/^\s*(?:以前|之前|前)/.test(afterText);
          const hasTrailingAfter=/^\s*(?:以后|之后)/.test(afterText);
          const isDeadline=/最晚|截止|不接受晚于|不能晚于|不晚于|不迟于|不能等到|不能超过|no later than|deadline|\blatest\b|(?:cannot|can['’]?t) wait (?:beyond|past)/i.test(beforeText)
            || isNotAfter
            || /\bby\s+(?:around\s+)?$/i.test(beforeText)
            || hasBeforePrep
            || hasTrailingBefore
            || /^\s*(?:为止|截止)/.test(afterText)
            || /^\s*(?:at (?:the )?latest|or earlier)\b/i.test(afterText);
          const isEarliest=!isDeadline && (
            /最早|不早于|不能早于|no earlier than|earliest/i.test(beforeText)
            || isNotBefore
            || (/\bfrom\s+(?:around\s+)?$/i.test(beforeText)&&!isNotAfter)
            || hasAfterPrep
            || hasTrailingAfter
            || /^\s*(?:at (?:the )?earliest|or later)\b/i.test(afterText)
          );
          if(isDeadline) {
            const exclusive=hasBeforePrep||(hasTrailingBefore&&!/不晚于|不迟于/.test(beforeText));
            if(t.ambiguous)clarification.deadline='ambiguous_daypart';
            else parsedDeadline={token:t,exclusive};
          } else if(isEarliest) {
            const exclusive=hasAfterPrep||(hasTrailingAfter&&!/不早于|不能早于/.test(beforeText));
            if(t.ambiguous)clarification.earliest='ambiguous_daypart';
            else parsedEarliest={token:t,exclusive};
          } else if(!parsedIdeal) {
            parsedIdeal={token:t,clauseText:localClause};
          }
          i+=1;
        }
      }
      const pairInvalid=parsedEarliest?.token.value&&parsedDeadline?.token.value&&(
        parsedEarliest.token.value>parsedDeadline.token.value||
        (parsedEarliest.token.value===parsedDeadline.token.value&&(parsedEarliest.exclusive||parsedDeadline.exclusive))
      );
      if(pairInvalid) {
        clarification.deadline='invalid_window';
      } else if(!windowInvalid) {
        if(parsedEarliest?.token.value)set('earliest',parsedEarliest.token.value,'hard',parsedEarliest.exclusive?{exclusive:true}:{},true);
        if(parsedDeadline?.token.value)set('deadline',parsedDeadline.token.value,'hard',parsedDeadline.exclusive?{exclusive:true}:{},true);
      }
      const hasBound=Boolean(parsedEarliest||parsedDeadline||parsedWindow);
      if(parsedIdeal) {
        const t=parsedIdeal.token;
        if(t.ambiguous)clarification.time='ambiguous_daypart';
        else {
          const level=timeHard(parsedIdeal.clauseText)?'hard':(soft(parsedIdeal.clauseText)||hasBound)?'soft':'unconfirmed';
          const extra=parsedWindow&&!pairInvalid?{earliest:parsedWindow.min,latest:parsedWindow.max}:{};
          set('time',t.value,level,extra,level==='hard'||(explicit(parsedIdeal.clauseText)&&!soft(parsedIdeal.clauseText)));
        }
      } else if(parsedWindow&&!pairInvalid) {
        set('time',parsedWindow.min,'soft',{earliest:parsedWindow.min,latest:parsedWindow.max});
      }
      if(c.earliest?.value&&c.deadline?.value&&(c.earliest.value>c.deadline.value||(c.earliest.value===c.deadline.value&&(c.earliest.exclusive||c.deadline.exclusive))))
        clarification.deadline='invalid_window';
    }
    const delay=pickupDelay(text);
    if(delay) {
      if(!c.time?.value||c.time.source==='legacy')clarification.time='missing_anchor';
      else if(c.time.level==='hard')clarification.time='would_relax_pickup';
      else {
        const target=minutes(c.time.value)+delay, deadline=c.deadline;
        if(target>=1440)clarification.time='crosses_midnight';
        else if(deadline?.level==='hard' && (target>minutes(deadline.value)||deadline.exclusive&&target===minutes(deadline.value)))clarification.time='would_relax_deadline';
        else {
          c.time={...c.time,level:'soft',earliest:c.time.earliest??c.time.value,latest:clock(target)};
          delete clarification.time;
        }
      }
    }
  }
  const sideOnly=/(?:加|带上|\badd)\s*(?:一|1|a|one)?\s*(?:份|个)?/i.test(text) && !/不加|no add|without|不要/i.test(text);
  if(!question && sideOnly && changes.product && before.constraints.product && changes.product!==before.constraints.product.value) {
    c.product=before.constraints.product;
    if(before.constraints.quantity)c.quantity=before.constraints.quantity;else delete c.quantity;
    if(c.acceptAddons?.value!==false)c.acceptAddons=entry(true);
    else clarification.acceptAddons='would_relax_addons';
  }
  if(!question && allAddons) {
    c.acceptAddons=entry(false,'hard',{rejectionId:'addon:all'});
    reject('addon');
  } else if(!question && /可以加购|接受加购|allow add.?ons?|add.?ons? (?:are )?ok/i.test(text)) {
    c.acceptAddons=entry(true);
    task.rejections=task.rejections.filter(r=>r.strategy!=='addon');
    delete clarification.acceptAddons;
  }
  if(!question && allSnacks)reject('addon_category','snack');
  if(!question && (rejectStore || policy.sameStore))reject('cross_store');
  if(policy.lockBudget && c.budget)c.budget={...c.budget,level:'hard',locked:true};
  if(policy.noDelay && c.time && (!c.deadline || c.deadline.value>c.time.value))
    c.deadline=entry(c.time.value);
  if(!question && allowStore) {
    task.rejections=task.rejections.filter(r=>r.strategy!=='cross_store');
    if(c.merchant)c.merchant={...c.merchant,level:'soft',allowAny:true};
    if(retainProduct) {
      if(c.product)c.product={...c.product,level:'hard',exact:true};
      else clarification.product='unknown_product';
    }
  }
  const rejectedItem=namedRejected.length===1?namedRejected[0]:focusedItem;
  if(!question && rejectedItem) {
    reject('item',rejectedItem.id);
    delete clarification.rejections;
  }
  if(!question && (particular||namedRejected.length>1)&&!rejectedItem)clarification.rejections='unknown_rejected_item';
  for(const [key,label] of Object.entries(names))
    if(new RegExp('^(?:\\s*(?:please\\s+)?remove '+key+'\\b|\\s*(?:请)?(?:取消|撤销|删除)'+label+')','i').test(text)){
      delete c[key];delete clarification[key];
    }
  if(/尽快成团|fastest|join quickly/i.test(text))task.ranking='fast';
  if(/最早取餐|earliest pickup/i.test(text))task.ranking='earliest';
  if(/优先低价|cheapest|lowest price/i.test(text))task.ranking='price';
  if(/尽量不改|preserve|fewest changes/i.test(text))task.ranking='preserve';
  task.clarifications=clarification;
  remember(task,before);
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
    if(key==='deadline')same=c.exclusive?o.time<c.value:o.time<=c.value;
    if(key==='earliest')same=c.exclusive?o.time>c.value:o.time>=c.value;
    if(key==='merchant'){same=merchantMatches(shop??{id:o.merchant??'',name:o.store??''},c.value);allowed=c.level==='soft' && c.allowAny===true;}
    if(key==='product')same=!!item && (c.exact?[item.id,item.name].some(v=>v?.toLowerCase()===c.value.toLowerCase()):itemFits({...item,stock:Infinity},{product:c.value}));
    if(key==='sugar')same=!!item && itemFits({...item,stock:Infinity},{sugar:c.value});
    if(key==='acceptAddons')same=c.value || !o.addons?.length;
    if(same)retained.push(key);else {
      const change={field:key,from:c.value,to:key==='budget'?o.pay:key==='time'||key==='deadline'||key==='earliest'?o.time:key==='merchant'?o.store:key==='quantity'?o.quantity:key==='acceptAddons'?true:key==='sugar'?null:o.product,allowed};
      changes.push(change);
      if(!allowed)conflicts.push({code:key==='budget'?'budget':key==='deadline'||key==='time'||key==='earliest'?'deadline':'requirement',field:key,certainty:'confirmed'});
    }
  }
  for(const r of task.rejections)if((r.strategy==='addon' && o.addons?.length) ||
    (r.strategy==='addon_category' && r.item==='snack' && (isSnack(item)||o.addons?.some(a=>isSnack(shop?.items.find(i=>i.id===a.item))))) ||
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
export function planTask(state,user,task,{onProgress=()=>{}, snackOnly=false}={}) {
  const prefs=taskPrefs(task), started=Date.now();
  const activeStages=new Set();
  const stage=name=>{
    if(!activeStages.has(name)){activeStages.add(name);onProgress(name,'started');}
  };
  const end=(name,facts)=>{if(activeStages.delete(name))onProgress(name,'done',facts);};
  onProgress('checking_stores','started');
  const allShops=modes.flatMap(m=>availableMerchants(state.members[m]));
  const shops=allShops.filter(s=>merchantMatches(s,prefs.merchant));
  const items=shops.flatMap(s=>s.items).filter(i=>itemFits({...i,stock:Infinity},{...prefs,quantity:1}));
  onProgress('checking_stores','done',{checkedStores:new Set(allShops.map(s=>s.id)).size});
  const search={attempts:0,maxAttempts:1800,maxMs:150,limited:false,scope:'current catalogs and currently open orders',stage};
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
  end('finding_partners');
  end('calculating_prices');
  stage('comparing_alternatives');
  const conflicts=[],candidates=[],proposals=[];
  for(const o of raw) {
    if(snackOnly){
      const shop=state.members[o.mode].directories[o.mode].find(s=>s.id===o.merchant);
      if(!o.addons?.some(a=>shop?.items.some(i=>i.id===a.item&&/snack|sides?|小食|零食/i.test(i.category??''))))continue;
    }
    const v=assessOption(task,o,state);
    const option={...o,taskRevision:task.revision,retained:v.retained,changes:v.changes,matchStatus:v.allowed?(o.type==='join'?'joinable':'waiting'):'approval_required'};
    option.decision=decisionFacts(option,task.constraints.time?.value);
    if(v.allowed)candidates.push(option);
    else if(!v.conflicts.some(c=>c.code==='rejected'))proposals.push(option);
    conflicts.push(...v.conflicts);
  }
  // Evidence distinguishes unavailable inventory from absence of a current match.
  if(!items.length)conflicts.push({code:'product_unknown',certainty:'unknown'});
  else if(items.every(i=>(i.stock??Infinity)<(prefs.quantity??1)))conflicts.push({code:'stock',certainty:'confirmed'});
  if(!candidates.some(o=>o.type==='join'))conflicts.push({code:'no_partner',certainty:search.limited?'unknown':'not_found'});
  if(candidates.some(o=>o.underMinimum))conflicts.push({code:'minimum',certainty:'confirmed'});
  if(!raw.length && items.length && !conflicts.some(c=>c.code==='stock'))conflicts.push({code:'pickup_unavailable',certainty:'not_found'});
  const valid=compareOptions(candidates,task.ranking);
  const pending=compareOptions(proposals,task.ranking).sort((a,b)=>
    Number(a.mode==='demo')-Number(b.mode==='demo') ||
    Number(a.type!=='join')-Number(b.type!=='join') ||
    a.changes.filter(c=>!c.allowed).length-b.changes.filter(c=>!c.allowed).length ||
    Math.abs(minutes(a.time)-minutes(prefs.time??a.time))-Math.abs(minutes(b.time)-minutes(prefs.time??b.time)));

  // Keep one recommendation, then materially different actionable alternatives.
  // A single blocked alternative is useful only after the valid ones.
  const selected=shortlistOptions(valid);
  if(selected.length<3 && pending.length)selected.push(pending[0]);
  end('comparing_alternatives',{comparedOptions:valid.length});
  const unknown=Object.entries(task.constraints).find(([k,c])=>c.level==='unconfirmed' && selected.some(o=>o.changes.some(x=>x.field===k)) && !task.asked.includes(k));
  if(unknown)task.asked.push(unknown[0]);
  delete search.stage;
  search.elapsedMs=Date.now()-started;
  return {version:planningVersion(state,task),taskRevision:task.revision,candidates:valid,proposals:pending.slice(0,1),selected,
    conflicts:[...new Map(conflicts.map(c=>[c.code+':'+(c.field??''),c])).values()],
    question:unknown?{field:unknown[0],value:unknown[1].value}:null,search};
}
export function refreshTaskPlan(state,user,draft,{force=false,cause='requirements_changed',onProgress}={}) {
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
  const plan=planTask(state,user,task,{onProgress});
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
