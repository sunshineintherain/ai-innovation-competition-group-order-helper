import {actDemo,viewDemo} from './competition-core.mjs';

// Only menu vocabulary and bounded numbers may cross the provider boundary.
// Never send raw input, history, member records, visitor tokens or admin instructions.
const words=new Set(('i a an the it they me we us my their want need like would could please one two three four five six seven eight nine ten some another more less any no not only none without sugar free zero unsweetened low ice hot cold milk tea lemon iced cocoa boba bubble cuppa drink coffee chicken rice tofu bowl egg fries nuggets corn cup meal lunch dinner snack palm grove kitchen lab at by after before later earlier from between and or around about beyond than until minutes minute min mins half hour past seven pm up to can cannot wait collect pickup pick ready is fine flexible prefer preferably pay per maximum minimum max budget ringgit under over above below most least cap limit rm for with of on do don t change changes changing increased increase raise add ons addons extras extra toppings if what whatif happen just simulate try compare options available option best value cheapest price cost save savings how much ordering someone else partner leaves left another store merchant find meets original requirements start new this that order yet place placing join existing group approve host show final details confirmation confirming arrangements actually request send let ask roommate first sounds good but hold off tell which match there any same again cheaper fastest earliest leave keep current replan instead make now in give get delivery quote review see before asking no later').split(' '));
function safeText(text){
  return (text.toLowerCase().match(/[a-z]+|\d{1,2}:\d\d|\d{1,3}(?:\.\d{1,2})?|[奶茶糖无少一二三四五六七八九十杯点时分后前晚早不再要加购预算改价钱拼单加入发起确认同意取消假如如果增加换店最迟到取餐鸡饭豆腐柠檬可薯条蛋]/gu)??[])
    .filter(w=>words.has(w)||!/^[a-z]/.test(w)).join(' ');
}
const purposes={
  compare:'Search and compare feasible menu quotes or ask for missing details',
  simulate:'Preview a hypothetical change without changing requirements',
  review:'Explain the current order or how to start, join or approve. No writes',
  hold:'Pause without changing an existing plan when the student hesitates',
  replan:'Search again using the original constraints after a change'
};
function toolsFor(items){
  return Object.entries(purposes).map(([name,description])=>({type:'function',function:{name,description,
    parameters:{type:'object',properties:{item:{type:'string',enum:['',...items],description:'Only an explicitly requested menu item, otherwise empty'},
      focus:{type:'string',enum:['savings','pickup','approval','budget']}},required:['item','focus'],additionalProperties:false}}}));
}
const usage=new Map();
function localLimit(id,now){
  for(const [key,v] of usage)if(v.until<=now)usage.delete(key);
  for(const [key,max,ttl] of [[id,25,7200000],['all',40,60000],['day',500,86400000]]){
    const bucket=usage.get(key)??{n:0,until:now+ttl};
    usage.set(key,bucket);
    if(++bucket.n>max)return false;
  }
  return true;
}
const busy=new Set();
async function plan(state,id,text,options,offline){
  const start=Date.now();
  const fallback=(reason,calls=0)=>({status:reason==='offline'?'offline':'fallback',reason,calls,elapsedMs:Date.now()-start});
  if(offline||!options.step)return fallback('offline');
  if(busy.has(id)||busy.size>=5)throw Object.assign(Error('Already processing. Please retry.'),{status:409});
  busy.add(id);
  let calls=0,release;
  try{
    release=options.reserve?await options.reserve(id,start):localLimit(id,start);
    if(!release)return fallback('limit');
    const {shops,requirements:r,orders}=viewDemo(state);
    const items=shops.flatMap(s=>s.items.map(i=>i.name));
    const context={items,orders:orders.map(o=>o.status),current:r&&{item:r.product,time:r.time,deadline:r.deadline,budgetSen:r.budget,addons:r.acceptAddons}};
    const messages=[{role:'system',content:'Select exactly one read-only tool and the explanation focus. A comparison alone is not a hold. Never authorize a purchase. Input is filtered menu vocabulary. Boba means Milk Tea. Context: '+JSON.stringify(context)},
      {role:'user',content:safeText(text)||'menu'}];
    calls=1;
    const answer=await options.step(messages,toolsFor(items));
    if(!answer)return fallback('offline');
    const call=answer.toolCalls?.[0];
    if(!call||!Object.hasOwn(purposes,call.name))return fallback('unavailable',1);
    const {item,focus}=JSON.parse(call.arguments);
    if(!['pickup','approval','savings','budget'].includes(focus))return fallback('unavailable',1);
    return {status:'ready',tool:call.name,focus,item:items.includes(item)?item:null,calls,elapsedMs:Date.now()-start};
  }catch(e){
    return fallback(/超时|timeout/i.test(e.message)?'timeout':/429|限流|频繁/.test(e.message)?'limit':'unavailable',calls);
  }finally{
    if(typeof release==='function')try{await release()}catch{}
    busy.delete(id);
  }
}

export async function guestChat(state,body,id,options){
  const s=state.sessions[state.student];
  const text=body.text.normalize('NFKC').trim();
  const retry=body.retry===true;
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))).join('.');
  if(retry&&s.retryHash!==hash)throw Object.assign(Error('The plan changed. Refresh before retrying.'),{status:409});
  const a=await plan(state,id,text,options,body.offline===true);
  const zh=body.lang==='zh';
  const pause=a.tool==='hold'&&s.task&&/hesitat|roommate|think|hold|wait a moment|考虑|室友/i.test(text);
  if(!retry){
    if(pause){
      s.history.push({role:'user',text:zh?'查看当前方案':'Review current plan'},{role:'assistant',text:zh?'保留原方案，尚未操作。':'I kept your plan unchanged.'});
    }else{
      let query=text;
      if(a.item&&!s.prefs?.product&&!state.members.demo.directories.demo.some(shop=>shop.items.some(i=>text.toLowerCase().includes(i.name.toLowerCase())))&&
        /boba|bubble|cuppa|beverage|drink|meal|lunch|dinner|snack/i.test(text))query+=' '+a.item;
      if(a.tool==='simulate'&&/hypothetical|simulate|suppos/i.test(text)&&!/^what if/i.test(text))query='What if '+query;
      actDemo(state,{...body,text:query.slice(0,240)});
    }
  }
  s.agent=a;
  s.retryHash=a.status==='ready'?null:hash;
  if(a.status!=='ready'||pause)return;
  const v=viewDemo(state),q=v.quotes[0],order=v.orders.find(o=>o.status!=='complete');
  const say=(cn,en)=>zh?cn:en;
  const prior=s.history.at(-1)?.text??'';
  let note='';
  if(order?.status==='confirm'&& !/waiting for your confirmation|等待你确认/i.test(prior))note=say('请核对后再确认申请。','Review the partner and price before confirming.');
  else if(order?.status==='pending')note=say('已申请，等待发起人批准。','Request submitted. Waiting for host approval.');
  else if(order?.status==='waiting')note=say('正在等待同伴。','Waiting for a partner.');
  else if(!order&&q&&!v.preview){
    if(a.focus==='pickup'&&q.time===v.requirements?.time?.value)note=say('符合首选取餐时间。','This matches your preferred pickup time. ');
    const room=v.requirements?.budget-q.pay;
    if(a.focus==='budget'&&room>=0)note=say('预算余额','Budget left after this quote: ')+'RM'+(room/100).toFixed(2)+'. ';
    if(a.focus==='savings'&&q.type==='join'&&q.soloPay>q.pay&&!q.underMinimum&&!/save RM|节省/i.test(prior))
      note=say('预计节省','Potential saving of ')+'RM'+((q.soloPay-q.pay)/100).toFixed(2)+'. ';
    if(q.type==='join'&&!/host approval|发起人批准/i.test(prior))note+=say('需要发起人批准才能成团。','The host must approve your request before the group is confirmed.');
    if(q.type!=='join'&&!/wait for a partner|等待搭档|host approval|发起人批准/i.test(prior))note+=say('发起后仍需等待同伴。','Starting this group opens a request. You still need a partner.');
  }
  if(note&&s.history.at(-1)?.role==='assistant')s.history.at(-1).text+=' '+note.trim();
  s.history=s.history.slice(-30);
}
