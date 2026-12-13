import {normalizeHandoff} from './public/order-checkout.mjs';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {validateCatalog} from './catalog.mjs';
import {evaluate, allocate, requestGoods} from './engine.mjs';
import {aliases} from './intent.mjs';

export const localNow = (at = Date.now()) => new Date(at+8*3600000).toISOString().slice(0,16);
export const demoNow = '2026-12-01T12:10';
const dateOk = s => typeof s==='string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s+'T00:00:00Z')) && new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const timeOk = s => typeof s==='string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const uint = (v,max) => Number.isSafeInteger(v) && v>=0 && v<=max;
function requireValue(condition,message) {if(!condition) throw Error(message);}
function log(s,line){s.activity=[line,...s.activity].slice(0,32);}
function demoMerchant(raw) {
  const {merchant,issues}=validateCatalog(raw);
  if(!merchant) throw Error('Invalid demo fixture: '+JSON.stringify(issues));
  return merchant;
}
const groupDemos = ['group-demos','enriched-demos'].flatMap(file=>
  JSON.parse(readFileSync(new URL('./fixtures/'+file+'.json',import.meta.url))).map(demoMerchant));
const teaDemos = JSON.parse(readFileSync(new URL('./fixtures/tea-demos.json',import.meta.url))).map(demoMerchant);
export function addGroupDemos(s, live = s.directories.live, {member = false} = {}) {
  const fixtures = member ? [...groupDemos,...teaDemos] : groupDemos;
  const added = fixtures.filter(shop => ![...s.directories.demo, ...live].some(m => m.id === shop.id));
  s.directories.demo.push(...structuredClone(added));
  return added.length > 0;
}
export function seed(previous) {
  const merchant=demoMerchant(JSON.parse(readFileSync(new URL('./fixtures/demo.json',import.meta.url))));
  const base={merchant:merchant.id,qty:1,point:merchant.point,date:'2026-12-01',minSaving:0};
  const s={mode:'demo',now:demoNow,directories:{demo:[merchant],live:previous?.directories.live||[]},requests:[{...base,id:'a',alias:'Aster',item:'lunch',earliest:'12:20',latest:'12:50'},{...base,id:'b',alias:'Birch',item:'bowl',earliest:'12:35',latest:'13:00'}],groups:[],waiting:{},activity:[],version:randomUUID()};
  addGroupDemos(s);
  const builtIn = new Set(s.directories.demo.map(shop=>shop.id));
  s.directories.demo.push(...(previous?.directories.demo ?? []).filter(shop=>!builtIn.has(shop.id)));
  s.savedLive=previous?.mode==='live' ? {requests:previous.requests,groups:previous.groups,activity:previous.activity} : previous?.savedLive;
  refresh(s,'Loaded two fictional lunch requests.');
  return s;
}
export function view(s) {
  const {directories,savedLive,...rest}=s;
  return {...rest,groups:s.groups.map(({terms,...g})=>g),merchants:directories[s.mode],language:process.env.CAMPUS_MODEL?'Local model configured':'Local English parser'};
}
export function availableMerchants(s) {
  const used = new Map(Object.entries(s.multiStock?.date===s.now.slice(0,10) ? s.multiStock.units : {}));
  for (const group of s.groups.filter(g=>g.status==='complete')) {
    for (const request of s.requests.filter(r=>group.ids.includes(r.id) && r.date===s.now.slice(0,10))) {
      for (const {item, qty} of [request, ...(request.addons ?? [])]) {
        const key = request.merchant + '/' + item;
        used.set(key, (used.get(key) ?? 0) + qty);
      }
    }
  }
  return s.directories[s.mode].map(shop=>({...shop,items:shop.items.map(item=>
    item.stock == null ? item : {...item,stock:Math.max(0,item.stock-(used.get(shop.id+'/'+item.id)??0))})}));
}

// Called only after final confirmation validated the entire suborder against
// availableMerchants. Refresh legacy quotes against the same inventory.
export function reserveMultiStock(s, order) {
  if (s.multiStock?.date!==order.date) s.multiStock = {date:order.date,units:{}};
  for (const row of order.rows) {
    for (const {item,qty} of row.goods) {
      const key = order.merchant+'/'+item;
      s.multiStock.units[key] = (s.multiStock.units[key]??0)+qty;
    }
  }
  refresh(s,'Rechecked stock after a multi-person suborder was confirmed.');
}
function refresh(s,event,invalid=new Set()){
  const old=s.groups;
  s.groups=old.filter(g=>g.status==='complete' && (g.assistant || !g.ids.some(id=>invalid.has(id))));
  let result, proposed;
  do {
    const pinnedIds=new Set(s.groups.flatMap(g=>g.ids));
    const requests=s.requests.filter(r=>!pinnedIds.has(r.id));
    result=evaluate({requests,merchants:availableMerchants(s),now:s.now});
    proposed=result.groups.map(group=>{
      const orders=group.ids.map(id=>s.requests.find(r=>r.id===id));
      const terms=JSON.stringify([orders,group.pickup,group.until,group.deadline,group.offer,group.rows,group.total,
        ...(group.assistant ? [group.choices] : [])]);
      const prior=old.find(g=>g.terms===terms && !g.ids.some(id=>invalid.has(id)));
      return {...group,terms,key:prior?.key||randomUUID(),confirmed:prior?.confirmed||[],status:'proposed'};
    });
    // A conversational join waits for the host's explicit approval before the order is settled.
    const ready=proposed.find(g=>g.automatic && g.choices.length===1 &&
      !g.ids.some(id=>s.requests.find(r=>r.id===id)?.awaitHost));
    if (!ready) break;
    const request=s.requests.find(r=>r.id===ready.ids[0]);
    const shop=s.directories[s.mode].find(m=>m.id===request.merchant);
    settle(s,ready,shop);
    s.groups.push(ready);
  } while (true);
  s.groups.push(...proposed);
  s.waiting=result.waiting;
  for(const line of result.activity) log(s,line);
  const retired=old.filter(g=>!s.groups.some(n=>n.key===g.key)).length;
  if(retired) log(s,'Released '+retired+' previous group proposal'+(retired===1?'':'s')+'.');
  log(s,event);
  s.version=randomUUID();
}
function settle(s, group, shop) {
  group.status='complete';
  group.confirmed=[...group.ids];
  if (group.assistant) {
    group.summary={shop:shop.name,point:shop.point,date:s.requests.find(r=>r.id===group.ids[0]).date};
    group.rows.forEach(row=>{
      const request=s.requests.find(r=>r.id===row.id);
      row.products=[request,...(request.addons??[])].map(({item,qty})=>({name:shop.items.find(i=>i.id===item).name,qty}));
    });
  }
}
export function tick(s, now=localNow()){
  if(s.mode==='live' && s.now!==now){s.now=now;refresh(s,'Rechecked the board at '+s.now.slice(11)+' MYT.');return true;}
  return false;
}
function cleanRequest(s,input,actor){
  requireValue(input && typeof input==='object','Enter a lunch request.');
  const r=Object.fromEntries(['id','alias','merchant','item','qty','point','date','earliest','latest','minSaving'].map(k=>[k,input[k]]));
  const merchant=s.directories[s.mode].find(m=>m.id===r.merchant);
  requireValue(typeof r.id==='string' && /^[a-zA-Z0-9-]{1,64}$/.test(r.id) && !Object.hasOwn(Object.prototype,r.id),'Invalid request identifier.');
  if(actor){
    r.alias=actor.name;
    r.owner=actor.id;
    r.point=merchant?.point;
    r.minSaving=input.minSaving??0;
    if (input.handoff != null) {
      requireValue(typeof input.handoff==='string' &&
        normalizeHandoff('custom',input.handoff)===input.handoff,'请输入有效的交接地点（最多 80 个字）。');
      r.handoff=input.handoff;
    }
    for(const field of ['budgetPerItem','budgetTotal']){
      if(input[field]==null) continue;
      requireValue(uint(input[field],1000000),'预算必须是 0 至 RM10,000 的有效金额。');
      r[field]=input[field];
    }
    requireValue(input.text==null || (typeof input.text==='string' && input.text.length<=2000),'需求原文最多 2000 个字符。');
    r.text=input.text??'';
    // 是否愿意帮忙去店里把整单取回来（取餐人）。取餐人不参与配送费分摊。
    requireValue(input.willPickup==null || typeof input.willPickup==='boolean','取餐意愿必须是布尔值。');
    if(input.willPickup===true) r.willPickup=true;
    if(input.assistant === true){
      r.assistant=true;
      if (input.manualMatch === true) r.manualMatch=true;
      if (input.awaitHost === true) r.awaitHost=true;
      if (input.targetPeer != null) {
        requireValue(typeof input.targetPeer==='string' && /^[a-zA-Z0-9-]{1,64}$/.test(input.targetPeer) && input.targetPeer!==r.id,'拼单目标无效。');
        r.targetPeer=input.targetPeer;
      }
      requireValue(r.earliest===r.latest,'请选择一个具体取货时段。');
      if(input.offerSelection) r.offerSelection=input.offerSelection;
      if(input.addons?.length){
        requireValue(input.addons.length<=20 && new Set(input.addons.map(i=>i.item)).size===input.addons.length &&
          input.addons.every(i=>merchant?.items.some(product=>product.id===i.item) && uint(i.qty,20) && i.qty>0),'加购商品或数量无效。');
        r.addons=input.addons.map(({item,qty})=>({item,qty}));
      }
    }
  }else{
    requireValue(aliases.includes(r.alias),'Choose a fictional alias from the list.');
    requireValue(!s.requests.some(other=>other.alias===r.alias && other.id!==r.id),'This alias already has a request. Edit that request or choose another alias.');
  }
  requireValue(merchant?.items.some(i=>i.id===r.item),'Select a listed merchant and item.');
  requireValue(r.point===merchant.point,'Select the listed public pickup point.');
  requireValue(uint(r.qty,20) && r.qty>0,'Quantity must be between 1 and 20.');
  requireValue(uint(r.minSaving,1000000),'Enter a non-negative minimum saving up to RM10,000.');
  requireValue(dateOk(r.date) && (actor || r.date>=s.now.slice(0,10)),'Choose a valid pickup date.');
  requireValue(timeOk(r.earliest)&&timeOk(r.latest)&&r.earliest<=r.latest,'Enter a valid pickup window in time order.');
  return r;
}
// 已成单的拼单再有人认领取餐时，平台按该成员原本要分摊的配送费份额报销。
function pickupFeeShare(s,group,requestId){
  const first=s.requests.find(r=>r.id===group.ids[0]);
  const shop=s.directories[s.mode].find(m=>m.id===first?.merchant);
  if(!shop||!shop.fee) return 0;
  const lines=group.ids.map(id=>{
    const request=s.requests.find(r=>r.id===id);
    const goods=request?requestGoods(request,shop):[];
    return {id,amount:goods.reduce((sum,g)=>sum+(g?g.amount:0),0)};
  });
  const shares=allocate(shop.fee,lines);
  return shares[group.ids.indexOf(requestId)]??0;
}
export function transact(s,a,actor){
  switch(a.type){
    case 'reset': return seed(s);
    case 'live': {
      if(s.mode==='live') return s;
      s.mode='live';s.now=localNow();s.requests=s.savedLive?.requests||[];s.groups=s.savedLive?.groups||[];s.activity=s.savedLive?.activity||[];delete s.savedLive;refresh(s,'Opened the public merchant board.');break;
    }
    case 'clock':{
      requireValue(s.mode==='demo','The live board uses the current Malaysian time.');
      requireValue(typeof a.now==='string' && a.now.length===16 && a.now[10]==='T' && dateOk(a.now.slice(0,10)) && timeOk(a.now.slice(11)),'Enter a valid simulation date and time.');
      s.now=a.now;refresh(s,'Moved the simulation clock to '+a.now.replace('T',' ')+'.');break;
    }
    case 'catalog':{
      const {merchant,issues}=validateCatalog(a.raw);
      requireValue(merchant,'Needs review. '+(issues[0]?.message||'Review the catalog.'));
      const directory=merchant.demo?'demo':'live';
      requireValue(!s.directories[merchant.demo?'live':'demo'].some(m=>m.id===merchant.id),'Use a distinct ID for each directory.');
      const list=s.directories[directory];
      const i=list.findIndex(m=>m.id===merchant.id);
      if(i>=0 && JSON.stringify(list[i])===JSON.stringify(merchant)){
        refresh(s,'Verified existing terms for '+merchant.name+'.');return s;
      }
      if(i<0) list.push(merchant);else list[i]=merchant;
      if(directory==='live' && s.mode==='demo' && s.savedLive){
        const ids=new Set(s.savedLive.requests.filter(r=>r.merchant===merchant.id).map(r=>r.id));
        s.savedLive.groups=s.savedLive.groups.filter(g=>!g.ids.some(id=>ids.has(id)));
      }
      const affected=new Set(directory===s.mode?s.requests.filter(r=>r.merchant===merchant.id).map(r=>r.id):[]);
      refresh(s,'Activated reviewed catalog for '+merchant.name+'.',affected);break;
    }
    case 'save':{
      const request=cleanRequest(s,a.request,actor);
      const index=s.requests.findIndex(r=>r.id===request.id);
      // 平台补贴标记由服务端维护，保存时沿用，不能由客户端伪造。
      if(index>=0 && s.requests[index].pickupIncentive) request.pickupIncentive=true;
      requireValue(!s.groups.some(g=>g.assistant && g.status==='complete' && g.ids.includes(request.id)),'配对成功的请求已锁定。');
      if(index<0){
        const settled=s.groups.filter(g=>g.assistant && g.status==='complete').flatMap(g=>g.ids).length;
        requireValue(s.requests.length-settled<12,'The board supports 12 active requests.');
        s.requests.push(request);
      }
      else if(Object.keys(request).length===Object.keys(s.requests[index]).length && Object.keys(request).every(k=>s.requests[index][k]===request[k])) return s;
      else s.requests[index]=request;
      refresh(s,'Checked '+request.alias+'’s '+(index<0?'new':'updated')+' request.',new Set([request.id]));break;
    }
    case 'withdraw':{
      if(!s.requests.some(r=>r.id===a.id)) return s;
      requireValue(!s.groups.some(g=>g.assistant && g.status==='complete' && g.ids.includes(a.id)),'配对成功的请求已锁定。');
      s.requests=s.requests.filter(r=>r.id!==a.id);
      refresh(s,'Withdrew one request and checked the remaining requests.',new Set([a.id]));break;
    }
    case 'volunteer': {
      const request=s.requests.find(r=>r.id===a.id);
      requireValue(request,'这条拼单请求不存在。');
      if(request.willPickup) return s;
      request.willPickup=true;
      const settled=s.groups.find(g=>g.assistant&&g.status==='complete'&&g.ids.includes(request.id));
      if(settled){
        // 已成单的拼单不再改动金额，只登记谁愿意帮忙取餐；平台报销他那一份配送费。
        if(!settled.runner){
          settled.runner=request.id;
          settled.pickupRebate=pickupFeeShare(s,settled,request.id);
        }
        log(s,request.alias+' 愿意帮忙取餐。');
        s.version=randomUUID();
        break;
      }
      // 这单本来没人认领、现在才有人接手：平台出补贴请他取，配送费不由他分摊。
      const pending=s.groups.find(g=>g.ids.includes(request.id) && g.status!=='complete');
      if(pending && !pending.runner) request.pickupIncentive=true;
      refresh(s,request.alias+' 愿意帮忙取餐。',new Set([request.id]));
      break;
    }
    case 'confirm':{
      const g=s.groups.find(g=>g.key===a.key);
      requireValue(g?.ids.includes(a.id),'This proposal has changed. Review the current match before confirming.');
      if(g.confirmed.includes(a.id)) return s;
      requireValue(!g.assistant || g.choices.length===1,'请先在聊天中选择优惠。');
      g.confirmed.push(a.id);
      const alias=s.requests.find(r=>r.id===a.id).alias;
      log(s,alias+' confirmed the displayed price and pickup time.');
      if(g.confirmed.length===g.ids.length){
        const shop=s.directories[s.mode].find(m=>m.id===s.requests.find(r=>r.id===a.id).merchant);
        settle(s,g,shop);
        refresh(s,'All members confirmed. Created one group summary.');
      }
      s.version=randomUUID();break;
    }
    default:throw Error('Unknown board action.');
  }
  return s;
}

