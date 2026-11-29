import {createHash, randomUUID} from 'node:crypto';
import {fail} from './auth.mjs';
import {availableMerchants} from './board.mjs';
import {allocate, evaluate, hasStock, inspect, quoteOptions} from './engine.mjs';
import {memberAction} from './member-board.mjs';
import {assistantProvider} from './agent.mjs';
import {naturalView} from './natural-assistant.mjs';
import {completedContacts} from './order-contacts.mjs';

const modes = ['demo', 'live'];
const rm = sen => 'RM' + (sen / 100).toFixed(2);
const timeValue = time => Number(time.slice(0,2))*60 + Number(time.slice(3));
const timeLabel = value => [Math.floor(value/60),value%60].map(n=>String(n).padStart(2,'0')).join(':');
const fingerprint = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function context(state, shopId) {
  for (const mode of modes) {
    const board = state.members[mode];
    const merchants = availableMerchants(board);
    const shop = merchants.find(m=>m.id===shopId);
    if (shop) return {board, merchants, shop};
  }
  fail(409,'这家店已下架，请重新选择商品。');
}

function slots(shop, now) {
  const current = now.slice(11);
  if (current < shop.open || current > shop.cutoff) return [];
  const first = timeValue(current) + shop.prep;
  if (shop.pickupSlots) return shop.pickupSlots.filter(slot=>timeValue(slot)>=first).sort();
  const result = [];
  for (let at=Math.ceil(first/15)*15; at<=timeValue(shop.close); at+=15) result.push(timeLabel(at));
  return result;
}

function candidateOrders(board, shop, request) {
  const busy = new Set(board.groups.filter(group=>group.status==='complete' ||
    group.ids.some(id=>id!==request.id && group.confirmed.includes(id))).flatMap(group=>group.ids));
  return board.requests.filter(peer=>peer.owner!==request.owner && peer.merchant===shop.id &&
    peer.date===request.date && peer.earliest<=request.earliest && request.earliest<=peer.latest && !busy.has(peer.id));
}

function pair(board, shop, request, peer, {match = true} = {}) {
  const lines = [request, peer].map(order=>inspect(order,shop,board.now));
  if (lines.some(line=>typeof line==='string') || !hasStock(shop,lines.flatMap(line=>line.goods))) return null;
  const pricing = quoteOptions(shop,lines,board.now);
  const group = match ? evaluate({merchants:[shop],requests:[request,peer],now:board.now}).groups[0] : null;
  return {lines, pricing, group};
}

function slotRequest(user, draft, slot) {
  return {id:draft.orderId ?? draft.id, owner:user.id, alias:user.name, assistant:true, minSaving:0,
    merchant:draft.merchant, item:draft.item, qty:draft.qty, point:draft.point, date:draft.date,
    earliest:slot, latest:slot};
}

function alternatives({board,merchants,shop}, request) {
  const original = shop.items.find(i=>i.id===request.item);
  if (request.addons?.length || request.offerSelection || !original) return [];
  const candidates = [];
  for (const other of merchants) {
    if (other.id===shop.id || !slots(other,board.now).includes(request.earliest)) continue;
    for (const item of other.items) {
      const exact = item.name.toLowerCase()===original.name.toLowerCase();
      if (!exact && (!original.category || original.category!==item.category)) continue;
      const order = {...request, merchant:other.id, point:other.point, item:item.id};
      for (const peer of candidateOrders(board,other,order)) {
        const preview = pair(board,other,order,peer);
        const group = preview?.group;
        if (!group?.automatic || group.choices.length!==1) continue;
        const pay = group.rows.find(row=>row.id===request.id).pay;
        const label = other.name + ' · ' + item.name;
        candidates.push({type:'switch',label,merchant:other.id,item:item.id,peer:peer.id,pay,exact,
          details:(exact?'相同商品':'原选 '+original.name+' → '+item.name)+' · '+request.earliest+' 取货 · 预计实付 '+rm(pay),
          terms:[preview.lines.map(line=>line.goods),group.offerIds,group.rows,group.total,other.point]});
      }
    }
  }
  return candidates.sort((a,b)=>Number(b.exact)-Number(a.exact) || a.pay-b.pay || a.label.localeCompare(b.label) || a.peer.localeCompare(b.peer))
    .filter((option,index,all)=>index===all.findIndex(other=>other.merchant===option.merchant && other.item===option.item)).slice(0,3);
}

function addOns(board, shop, order, peer, before) {
  const options = [];
  for (const item of shop.items) {
    if (!(item.stock>0) || item.id===order.item || item.countsTowardMinimum===false && before.minimumShortfall ||
        order.addons?.some(addon=>addon.item===item.id) ||
        (!before.minimumShortfall && !shop.offers.some(offer=>offer.scope!=='solo' && offer.start<=board.now &&
          board.now<=offer.end && offer.eligible.includes(item.id)))) continue;
    const addons = [...(order.addons ?? []),{item:item.id,qty:1}];
    if (addons.length>20) continue;
    const preview = pair(board,shop,{...order,addons},peer);
    if (!preview) continue;
    const {lines,pricing,group} = preview;
    const shortfall = before.minimumShortfall ? pricing.minimumShortfall : pricing.shortfall;
    if (!group && !(shortfall < (before.minimumShortfall || before.shortfall))) continue;
    const total = pricing.minimumShortfall ? lines[0].amount + lines[1].amount + shop.fee : pricing.options[0].total;
    const pay = group?.rows.find(row=>row.id===order.id).pay ?? allocate(total,lines)[0];
    const meets = !shortfall || (!before.minimumShortfall && pricing.options.some(option=>option.offers.length));
    const outcome = meets ? '加购后达标' : '加购后仍差 '+rm(shortfall);
    options.push({type:'addon',label:item.name,details:rm(item.price)+' · '+outcome+' · '+(group?'预计实付 ':'暂估分摊 ') + rm(pay),
      addons,peer:peer.id,pay,meets,price:item.price,ready:Boolean(group), terms:[lines.map(line=>line.goods),pricing.options,group?.rows,shortfall]});
  }
  return options.sort((a,b)=>Number(b.meets)-Number(a.meets) || a.price-b.price || a.label.localeCompare(b.label)).slice(0,3);
}

const amountGap = pricing => pricing.minimumShortfall ||
  (Number.isFinite(pricing.shortfall) && !pricing.options.some(option=>option.offers.length) ? pricing.shortfall : 0);

function joinPreview(user, draft, board, shop, peer) {
  const originalShop = draft && board.directories[board.mode].find(m=>m.id===draft.merchant);
  const original = originalShop?.items.find(item=>item.id===draft.item);
  const peerItem = shop.items.find(item=>item.id===peer.item);
  const product = originalShop?.id===shop.id ? original : shop.items.find(item=>item.name===original?.name) ??
    shop.items.find(item=>original?.category && item.category===original.category && (item.stock??Infinity)>=(draft?.qty??1)) ?? peerItem;
  if (!product || !peerItem) return {};
  const existing = board.requests.find(r=>r.id===draft?.orderId && r.owner===user.id);
  const eligible = slots(shop,board.now).filter(slot=>peer.earliest<=slot && slot<=peer.latest);
  const time = eligible.includes(existing?.earliest) ? existing.earliest : eligible[0];
  if (!time || peer.date!==board.now.slice(0,10)) return {product,peerItem};
  const order = {...slotRequest(user,draft??{id:'preview',qty:1},time),merchant:shop.id,item:product.id,point:shop.point,
    date:peer.date,...(peer.manualMatch ? {targetPeer:peer.id} : {}),
    ...(existing?.merchant===shop.id && existing.addons?.length ? {addons:existing.addons} : {})};
  const preview = pair(board,shop,order,peer);
  if (!preview) return {product,peerItem,time};
  const {group,lines,pricing} = preview;
  const gap = amountGap(pricing);
  const pay = group?.rows.find(row=>row.id===order.id)?.pay ??
    (gap ? allocate(pricing.minimumShortfall ? lines[0].amount+lines[1].amount+shop.fee : pricing.options[0].total,lines)[0] : null);
  return {product,peerItem,time,gap,pay,group,order,existing,terms:[lines.map(line=>line.goods),pricing.options,group?.rows,shop.point]};
}

function waitingEntries(state,user,draft) {
  const results = [];
  for (const mode of modes) {
    const board = state.members[mode];
    const unavailable = new Set(board.groups.flatMap(group=>group.ids));
    const merchants = availableMerchants(board);
    const current = board.requests.find(r=>r.id===draft?.orderId && r.owner===user.id);
    for (const peer of board.requests) {
      if (unavailable.has(peer.id) || peer.date!==board.now.slice(0,10)) continue;
      const shop = merchants.find(shop=>shop.id===peer.merchant);
      const item = shop?.items.find(item=>item.id===peer.item);
      if (!item) continue;
      const first = Math.max(timeValue(shop.open),timeValue(board.now.slice(11)))+shop.prep;
      const earliest = Math.max(first,timeValue(peer.earliest));
      const latest = Math.min(timeValue(peer.latest),timeValue(shop.close));
      const goods = [peer,...(peer.addons??[])];
      if (board.now.slice(11)>shop.cutoff || earliest>latest ||
          (shop.pickupSlots && !shop.pickupSlots.some(slot=>earliest<=timeValue(slot) && timeValue(slot)<=latest)) ||
          goods.some(line=>!shop.items.some(product=>product.id===line.item)) || !hasStock(shop,goods)) continue;
      const mine = peer.owner===user.id;
      const preview = mine ? {} : joinPreview(user,draft?.merchant && merchants.some(m=>m.id===draft.merchant) ? draft : null,board,shop,peer);
      const other = mine && candidateOrders(board,shop,peer).map(candidate=>pair(board,shop,peer,candidate,{match:false})).find(Boolean);
      const gap = preview.gap || (other ? amountGap(other.pricing) : 0);
      const ready = !!(preview.group?.automatic && preview.group.choices.length===1);
      const status = ready ? 'ready' : gap ? 'amount' : preview.group ? 'approval' : 'people';
      results.push({peer,shop,preview,public:{
        id:peer.id,mode,merchant:shop.id,shop:shop.name,item:item.id,product:item.name,price:item.price,
        products:goods.map(line=>({name:shop.items.find(product=>product.id===line.item).name,qty:line.qty})),
        category:item.category??'其他',earliest:peer.earliest,latest:peer.latest,date:peer.date,
        sameTime:!!current && peer.earliest<=current.earliest && current.earliest<=peer.latest,
        mine,status,...(gap ? {gap} : {}),
      }});
    }
  }
  const rank={ready:0,approval:1,amount:2,people:3};
  return results.sort((a,b)=>Number(b.public.sameTime)-Number(a.public.sameTime) ||
    rank[a.public.status]-rank[b.public.status] || a.public.earliest.localeCompare(b.public.earliest) ||
    a.shop.name.localeCompare(b.shop.name));
}

function targetPrompt(state,user,draft) {
  const back={type:'leave-detail',label:'返回当前拼单'};
  const target=waitingEntries(state,user,draft).find(entry=>entry.peer.id===draft.target && !entry.public.mine);
  if (!target) return {message:'这条等待请求已变更，请查看最新列表。',actions:[back]};
  const {shop,preview,public:row} = target;
  const {product,order,existing,group,gap,pay} = preview;
  const current = context(state,draft.merchant).shop.items.find(item=>item.id===draft.item)?.name;
  const difference = product && current!==product.name ? ` · 商品由 ${current} 改为 ${product.name}` : '';
  const addonNote = existing?.addons?.length && existing.merchant!==shop.id ? ' · 原店加购将随换店移除' : '';
  const opening = `${shop.name} · 对方选了 ${row.products.map(line=>line.name+' × '+line.qty).join('、')}。`;
  if (!order || (!group && !gap)) return {message:opening+' 当前商品、库存或取货条件下暂无可加入方案。',actions:[back]};
  const details = `${product.name} × ${order.qty}${difference}${addonNote} · ${order.earliest} 取货 · ${gap?'暂估分摊':'预计实付'} ${rm(pay)}`+
    (gap ? ` · 合单还差 ${rm(gap)}，加入后继续等待达标` : group.automatic && group.choices.length===1 ?
      ' · 加入即可成团' : ' · 加入后继续确认拼单方案');
  return {message:opening+' '+details+'。',actions:[{
    type:'join',label:'加入此拼单',details,order,peer:target.peer.id,pay,
    ready:!!group,terms:preview.terms,
  },back]};
}

function prompt(state, user, draft) {
  let ctx;
  try { ctx = context(state,draft.merchant); }
  catch { return {message:'这家店已下架，请重新选择商品。',actions:[{type:'modify',label:'修改商品'}]}; }
  const {board,shop} = ctx;
  const order = board.requests.find(r=>r.id===draft.orderId && r.owner===user.id);
  const product = shop.items.find(i=>i.id===draft.item);
  const group = order && board.groups.find(g=>g.ids.includes(order.id));
  const modify = {type:'modify',label:'修改商品'};
  if (group?.status==='complete') {
    const row = group.rows.find(row=>row.id===order.id);
    const products = row.products.map(product=>product.name+' × '+product.qty).join('、');
    return {message:`拼单配对成功。你订了 ${products}，应付 ${rm(row.pay)}，${group.pickup} 在 ${group.summary?.point??shop.point} 取货。请在订单详情查看 WhatsApp 联系方式。`,
      actions:[],matched:true};
  }
  if (draft.target) return targetPrompt(state,user,draft);
  if (group) {
    const row = group.rows.findIndex(r=>r.id===order.id);
    const choices = group.choices;
    if (choices.length>1) {
      const best = choices.reduce((a,b)=>a.payments[row]<=b.payments[row]?a:b);
      return {message:`这单有 ${choices.length} 种可用优惠。${best.name}的预计实付最低。你想用哪一个？`,
        actions:choices.map(choice=>({type:'offer',label:choice.name,details:'预计实付 '+rm(choice.payments[row]),
          offer:choice.id,peer:group.ids.find(id=>id!==order.id),pay:choice.payments[row],terms:group.key})).concat(modify)};
    }
    return {message:group.confirmed.includes(order.id) ? '已确认方案，正在等待对方确认。' :
      `找到同一时段的拼单。你将于 ${group.pickup} 取货，预计实付 ${rm(group.rows[row].pay)}。`,
      actions:group.confirmed.includes(order.id) ? [modify] :
        [{type:'approve',label:'确认我的方案',group:group.key},modify]};
  }
  if (draft.date!==board.now.slice(0,10) || !product || (product.stock ?? Infinity)<draft.qty)
    return {message:'原商品、库存或取货日期已变更，请重新选择。',actions:[modify]};
  const availableSlots = slots(shop,board.now);
  if (!order) return availableSlots.length ? {message:'你想几点取货？',actions:availableSlots.map(slot=>({type:'time',label:slot,slot})).concat(modify)}
    : {message:'这家店目前没有可选取货时段。',actions:[modify]};
  const changeTime = {type:'retime',label:'修改取货时间'};
  const wait = {type:'wait',label:'继续等待'};
  const own = inspect(order,shop,board.now);
  if (typeof own==='string' || !availableSlots.includes(order.earliest))
    return {message:'已选取货时段或商品库存当前不可用。',actions:[changeTime,modify]};
  const peers = candidateOrders(board,shop,order);
  const comparable = peers.map(peer=>({peer,preview:pair(board,shop,order,peer,{match:false})}))
    .filter(({preview})=>preview);
  if (!peers.length) {
    const recommendations = draft.keep ? [] : alternatives(ctx,order);
    return {message:`当前店铺 ${order.earliest} 取货的拼单还差 1 人。` + (recommendations.length ?
      '同一时段有其他店铺的拼单，加入即可成团。' : draft.keep ? '已保留原店，正在等待。' : '暂无可立即成团的相似商品。'),
      actions:[...(recommendations.length ? (draft.showRecommendations ? recommendations :
        [{type:'recommend',label:'查看推荐'}]) : []),{type:'wait',label:'继续等这家'},changeTime,modify]};
  }
  const blocked = comparable.filter(({preview:{pricing}})=>pricing.minimumShortfall ||
    (Number.isFinite(pricing.shortfall) && !pricing.options.some(option=>option.offers.length)))
    .sort((a,b)=>(a.preview.pricing.minimumShortfall || a.preview.pricing.shortfall)-
      (b.preview.pricing.minimumShortfall || b.preview.pricing.shortfall) || a.peer.id.localeCompare(b.peer.id))[0];
  if (blocked) {
    const {pricing} = blocked.preview;
    const options = addOns(board,shop,order,blocked.peer,pricing);
    return {message:`人数已凑齐，距离${pricing.minimumShortfall?'最低起送金额':'优惠门槛'}还差 ${rm(pricing.minimumShortfall || pricing.shortfall)}。` +
      (options.length ? '可以选一件加购商品。' : '目前没有合适的在库加购商品。'),
      actions:[...options,wait,changeTime,modify]};
  }
  return {message:order.offerSelection ? '已选优惠当前不可用。可以重新核对优惠或继续等待。' :
    '当前组合的库存或其他拼单条件未满足。',actions:[
    ...(order.offerSelection?[{type:'reset-offer',label:'重新选择优惠'}]:[]),wait,changeTime,modify]};
}

function keyed(actions, id) {
  return actions.map(action=>({...action,key:fingerprint([id,action])}));
}

function currentChoices(state,user,draft) {
  const current = prompt(state,user,draft);
  return {...current,actions:keyed(current.actions,draft.id)};
}

const confirmTypes = new Set(['switch','addon','offer','reset-offer','join']);
const confirmationLabels = {switch:'换店',addon:'加购',offer:'优惠','reset-offer':'重新选择',join:'加入'};

function conversation(state,user,draft) {
  if (!draft) return null;
  const current = currentChoices(state,user,draft);
  const pending = draft.pending && current.actions.find(action=>action.key===draft.pending.key);
  return {id:draft.id,history:draft.history,matched:current.matched,
    message:current.matched ? current.message : pending ?
      `确认${({switch:'换到',addon:'加购',offer:'使用','reset-offer':'取消',join:''})[pending.type]}「${pending.label}」？${pending.details ? ' '+pending.details : ''}` :
      draft.pending ? '此选项已变更。'+current.message : current.message,
    actions:(current.matched ? [] : pending ? [
      {key:'confirm:'+pending.key,type:'confirm',label:'确认'+confirmationLabels[pending.type]},
      {key:'cancel:'+pending.key,type:'cancel',label:'返回选择'},
    ] : current.actions).map(({key,type,label,details})=>({key,type,label,details}))};
}

function record(draft, prompt, label) {
  draft.history = [...draft.history,{role:'assistant',text:prompt},{role:'user',text:label}].slice(-16);
}

function save(state,user,draft,input) {
  const snapshot = memberAction(state.members,user,{type:'save',request:{...input,id:draft.orderId}},{assistant:true,newId:draft.id});
  draft.orderId ??= draft.id;
  return snapshot.groups.find(group=>group.ids.includes(draft.orderId));
}

export function changeAssistant(state,user,body) {
  state.assistant ??= {};
  let draft = state.assistant[user.id];
  if (body.type==='start') {
    const {board,shop} = context(state,body.merchant);
    const item = shop.items.find(item=>item.id===body.item);
    if (!item || !Number.isInteger(body.qty) || body.qty<1 || body.qty>20) fail(400,'请选择商品和有效数量。');
    if ((item.stock ?? Infinity)<body.qty) fail(409,'该商品库存不足，请修改数量。');
    if (body.price!==item.price) fail(409,'商品价格已更新，请重新核对后再开始。');
    if (draft?.orderId && !currentChoices(state,user,draft).matched)
      memberAction(state.members,user,{type:'withdraw',id:draft.orderId});
    draft = {id:randomUUID(),workflow:'form',merchant:shop.id,item:item.id,qty:body.qty,point:shop.point,date:board.now.slice(0,10),
      price:item.price,history:[{role:'user',text:`${shop.name} · ${item.name} × ${body.qty}`}]};
    state.assistant[user.id] = draft;
    if (body.target) changeAssistant(state,user,{type:'waiting-detail',id:draft.id,target:body.target});
    return;
  }
  if (!draft || body.id!==draft.id) fail(409,'会话已更新，请查看最新拼单。');
  const current = currentChoices(state,user,draft);
  if (current.matched) fail(409,'拼单已配对成功。');
  if (body.type==='waiting-detail') {
    const target=waitingEntries(state,user,draft).find(entry=>entry.peer.id===body.target &&
      !entry.public.mine && entry.public.mode===context(state,draft.merchant).board.mode);
    if (!target) fail(409,'这条请求已不在当前等待列表。');
    delete draft.pending;
    draft.target=target.peer.id;
    return;
  }
  if (draft.pending && body.key==='cancel:'+draft.pending.key) { delete draft.pending; return; }
  const text = typeof body.text==='string' ? body.text.trim().normalize('NFKC') : '';
  const replyKey = /^(确认|同意|是的|yes|confirm)$/i.test(text) ? body.confirmKey : body.key;
  const confirmed = Boolean(draft.pending && replyKey==='confirm:'+draft.pending.key);
  let action = current.actions.find(action=>action.key===(confirmed?draft.pending.key:replyKey));
  if (!action && !confirmed && text) {
    const time = text.match(/^(?:我(?:想|要)\s*)?(?:今天\s*)?(上午|下午|晚上)?\s*(\d{1,2})(?::([0-5]\d)|点(?:([0-5]\d)分?|(半))?)(?:\s*(am|pm))?(?:\s*取(?:货|餐)?)?$/i);
    const hour = time && Number(time[2]);
    const period = time?.[6]?.toLowerCase() ?? ({上午:'am',下午:'pm',晚上:'pm'})[time?.[1]];
    const slot = time && (period ? hour>=1 && hour<=12 : hour<=23) &&
      timeLabel((period ? hour%12 + (period==='pm'?12:0) : hour)*60+Number(time[3]??time[4]??(time[5]?30:0)));
    const selection = text.replace(/^(?:我(?:想要|想|要)?)?\s*(?:选择|选|用|加购)?\s*/,'').replace(/[吧。！!]+$/,'').trim();
    action = current.actions.find(action=>action.label===text || (confirmTypes.has(action.type) && action.label===selection) ||
      (action.type==='time' && action.slot===slot) ||
      (action.type==='wait' && /^(等|继续等|继续等待|等原店|keep waiting)$/i.test(text)));
  }
  if (!action) fail(409,confirmed || body.key?'选项已更新，请重新查看后确认。':'请选择聊天中的选项，或输入取货时间、选项名称。');
  if (confirmTypes.has(action.type) && !confirmed) {
    draft.pending = {key:action.key};
    record(draft,current.message,action.label);
    return;
  }
  const message = confirmed ? conversation(state,user,draft).message : current.message;
  delete draft.pending;
  if (action.type==='join') {
    const group = save(state,user,draft,action.order);
    if (action.ready && (!group?.ids.includes(action.peer) || group.rows.find(row=>row.id===draft.orderId)?.pay!==action.pay) ||
        !action.ready && group) fail(409,'价格或名额已变更，请重新核对拼单选项。');
    const {shop} = context(state,action.order.merchant);
    Object.assign(draft,{merchant:shop.id,item:action.order.item,point:shop.point,date:action.order.date,
      price:shop.items.find(item=>item.id===action.order.item).price});
    delete draft.target;
    delete draft.keep;
    record(draft,message,'确认加入 '+shop.name);
  } else if (action.type==='leave-detail') {
    delete draft.target;
  } else if (action.type==='time') {
    if (context(state,draft.merchant).shop.items.find(item=>item.id===draft.item)?.price!==draft.price)
      fail(409,'商品价格已变更，请重新选择商品后核对价格。');
    save(state,user,draft,slotRequest(user,draft,action.slot));
    record(draft,message,'取货时间 '+action.slot);
  } else if (action.type==='recommend') {
    draft.showRecommendations=true;
    record(draft,message,action.label);
  } else if (action.type==='wait') {
    draft.keep=true;
    if (draft.history.at(-1)?.text!==action.label) record(draft,message,action.label);
  } else if (action.type==='modify' || action.type==='retime') {
    if (draft.orderId) memberAction(state.members,user,{type:'withdraw',id:draft.orderId});
    delete draft.orderId;
    delete draft.keep;
    delete draft.showRecommendations;
    if (action.type==='modify') delete state.assistant[user.id];
    else record(draft,message,action.label);
  } else {
    const {board} = context(state,draft.merchant);
    const order = board.requests.find(r=>r.id===draft.orderId);
    if (action.type==='approve') {
      memberAction(state.members,user,{type:'confirm',id:order.id,key:action.group});
    } else {
      const changes = {switch:{merchant:action.merchant,item:action.item},addon:{addons:action.addons},
        offer:{offerSelection:action.offer},'reset-offer':{offerSelection:null}};
      const group = save(state,user,draft,{...order,...changes[action.type]});
      if ((action.type==='switch' || action.type==='offer' || action.ready) &&
          (!group?.ids.includes(action.peer) || group.rows.find(row=>row.id===order.id)?.pay!==action.pay))
        fail(409,'价格或名额已变更，请重新核对拼单选项。');
      if (action.type==='switch') {
        const {shop} = context(state,action.merchant);
        Object.assign(draft,{merchant:action.merchant,item:action.item,point:shop.point,
          price:shop.items.find(item=>item.id===action.item).price});
      }
    }
    record(draft,message,confirmed?'确认'+confirmationLabels[action.type]:action.label);
  }
}

function matches(state,user) {
  const result = [];
  for (const mode of modes) {
    const board = state.members[mode];
    for (const group of board.groups) {
      if (group.status!=='complete') continue;
      const orders = group.ids.map(id=>board.requests.find(r=>r.id===id));
      const own = orders.find(r=>r?.owner===user.id);
      if (!own || orders.some(order=>!order)) continue;
      const shop = board.directories[mode].find(m=>m.id===own.merchant);
      result.push({key:group.key,shop:group.summary?.shop ?? shop?.name,point:group.summary?.point ?? own.point,
        pickup:group.pickup,date:own.date,offer:group.offer,total:group.total,
        rows:group.rows.map(row=>{
          const order=orders.find(order=>order.id===row.id);
          return {mine:row.id===own.id,pay:row.pay,
            products:row.products ?? [{name:shop?.items.find(item=>item.id===order?.item)?.name ?? order?.item,qty:order?.qty}]};
        }),
        contacts:completedContacts(state,user,board,group)});
    }
  }
  return result;
}

export function assistantView(state,user) {
  const draft=state.assistant?.[user.id];
  const place=modes.find(mode=>state.members[mode].directories[mode].some(shop=>shop.id===draft?.merchant));
  const turn=assistantTurn(state,user);
  const chat=draft?.workflow==='natural' ? naturalView(state,user,draft) : turn?.chat??null;
  if (turn) {
    const cached=draft.model?.stamp===turn.stamp ? draft.model : null;
    chat.modelStatus=!assistantProvider(state.agent) ? 'offline' : draft.retryInput ? 'error' : cached?.status ?? 'pending';
    chat.modelRevision=turn.stamp;
    if (draft.retryInput) chat.retryText=draft.retryInput.text;
    if (cached?.status==='ready') {
      const order=new Map(cached.suggestions.map((key,index)=>[key,index]));
      chat.actions.sort((a,b)=>(order.get(a.key)??Infinity)-(order.get(b.key)??Infinity) || 0);
      const showPlatform = draft.pending || chat.matched || draft.target;
      chat.message = showPlatform && cached.message!==chat.message ? cached.message+'\n'+chat.message : cached.message;
    }
  }
  const active=assistantProvider(state.agent);
  return {chat,agentName:active?.name ?? null,matches:matches(state,user),
    waiting:waitingEntries(state,user,draft).map(entry=>entry.public),
    selection:draft?{merchant:draft.merchant,mode:place}:null};
}

export function assistantTurn(state,user) {
  const draft=state.assistant?.[user.id];
  if (!draft || draft.workflow==='natural') return null;
  const chat=conversation(state,user,draft);
  let selected={quantity:draft.qty,date:draft.date};
  let match;
  const board=modes.map(mode=>state.members[mode]).find(board=>board.directories[board.mode].some(shop=>shop.id===draft.merchant));
  if (board) {
    const shop=board.directories[board.mode].find(shop=>shop.id===draft.merchant);
    const order=board.requests.find(r=>r.id===draft.orderId && r.owner===user.id);
    selected={...selected,store:shop.name,product:shop.items.find(item=>item.id===draft.item)?.name,unitPriceSen:draft.price,
      addOns:(order?.addons??[]).map(addon=>({product:shop.items.find(item=>item.id===addon.item)?.name,quantity:addon.qty})),
      selectedTime:order?.earliest,feeSen:shop.fee,minimumSubtotalSen:shop.minimumSubtotal,
      pickupTimes:slots(shop,board.now)};
    const group=order && board.groups.find(g=>g.ids.includes(order.id));
    if (group) {
      const row=group.rows.find(row=>row.id===order.id);
      match={status:group.status,pickup:group.pickup,yourPaymentSen:row.pay,orderTotalSen:group.total,
        offer:group.offer,members:group.ids.length,yourApproval:group.confirmed.includes(order.id)};
    }
  }
  const actions=chat.actions.map(({type,label,details},index)=>({ref:'a'+(index+1),type,label,details}));
  const facts={selected,match,platformStatus:chat.message,actions};
  const provider=assistantProvider(state.agent);
  return {chat,facts,stamp:fingerprint([draft.id,draft.history,facts,chat.actions.map(action=>action.key),
    provider?.id,provider?.model,provider?.baseUrl])};
}
