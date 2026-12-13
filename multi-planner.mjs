import {allocate, hasStock, inspect, quoteOptions} from './engine.mjs';

export const multiLimits = {members:5, lines:6, shops:32, quotesPerSubset:10, beam:8};
const sum = values => values.reduce((a,b)=>a+b,0);
const minutes = time => Number(time.slice(0,2))*60 + Number(time.slice(3));
const clock = n => [Math.floor(n/60),n%60].map(v=>String(v).padStart(2,'0')).join(':');
const zeroSugar = /无糖|無糖|零糖|0\s*糖|\b(?:sugar[ -]free|unsweetened|zero sugar|0% sugar)\b/i;
const milkTea = /奶茶|\bmilk tea\b/i;
const normalize = value => value.normalize('NFKC').trim().toLowerCase();

function matches(product, row, shop) {
  if (row.merchant && row.merchant!==shop.id) return false;
  const label = product.name+' '+(product.category??'');
  if (row.sugarFree && !zeroSugar.test(label)) return false;
  if (row.match==='sugar-free') return zeroSugar.test(label);
  if (row.match==='regular-milk-tea') return milkTea.test(label) && !zeroSugar.test(label);
  if (row.match==='sku') return row.item===product.id;
  return normalize(row.item)===normalize(product.name);
}

export function missingMultiFields(member) {
  const needs = [];
  if (!member.lines.length) needs.push('items');
  if (member.budget==null) needs.push('budget');
  if (!member.latest) needs.push('latest');
  return needs;
}

function quantities(order) {
  return order.rows.flatMap(row=>row.goods);
}

export function fitsMultiStock(orders, merchants) {
  const goodsByShop = new Map();
  for (const order of orders) {
    if (!goodsByShop.has(order.merchant)) goodsByShop.set(order.merchant, []);
    goodsByShop.get(order.merchant).push(...quantities(order));
  }
  for (const [id,goods] of goodsByShop) {
    const shop = merchants.find(merchant=>merchant.id===id);
    if (!shop || !hasStock(shop, goods)) return false;
  }
  return true;
}

function readBasket(member, shop, now, exact) {
  if (member.point && member.point!==shop.point) return {reason:'point'};
  const goods = [];
  const used = new Map();
  for (const [index,row] of member.lines.entries()) {
    const products = shop.items.filter(item=>matches(item,row,shop) && (!exact || item.id===exact.goods[index]?.item))
      .sort((a,b)=>a.price-b.price || a.id.localeCompare(b.id));
    if (!products.length) return {reason:'product'};
    const chosen = products.find(item=>(used.get(item.id)??0)+row.qty<=(item.stock??Infinity));
    if (!chosen) return {reason:'stock'};
    used.set(chosen.id, (used.get(chosen.id)??0)+row.qty);
    goods.push({item:chosen.id,name:chosen.name,qty:row.qty,unit:chosen.price});
  }
  const [first,...addons] = goods;
  const result = inspect({id:member.id,item:first.item,qty:first.qty,addons,point:shop.point,
    date:now.slice(0,10),earliest:member.earliest || '00:00',latest:member.latest},shop,now);
  return typeof result==='string' ? {reason:'time'} : {line:result, goods};
}

function quote(members, baskets, shop, now, locked) {
  const lines = baskets.map(b=>b.line);
  const from = Math.max(...lines.map(line=>line.from));
  const to = Math.min(...lines.map(line=>line.to));
  const preferred = members.filter(member=>member.preferred).map(member=>minutes(member.preferred)).sort((a,b)=>a-b);
  const shift = slot=>sum(preferred.map(value=>Math.abs(value-minutes(slot))));
  const midpoint = preferred.length ? preferred[Math.floor((preferred.length-1)/2)] : from;
  const pickup = locked?.pickup ?? (shop.pickupSlots
    ? shop.pickupSlots.filter(slot=>minutes(slot)>=from && minutes(slot)<=to)
      .sort((a,b)=>shift(a)-shift(b) || a.localeCompare(b))[0]
    : from<=to ? clock(Math.max(from,Math.min(to,midpoint))) : null);
  if (!pickup || minutes(pickup)<from || minutes(pickup)>to ||
      (shop.pickupSlots && !shop.pickupSlots.includes(pickup))) return {reason:'time'};
  if (!hasStock(shop,lines.flatMap(line=>line.goods))) return {reason:'stock'};
  const pricing = quoteOptions(shop, lines, now);
  if (pricing.minimumShortfall) return {reason:'minimum'};

  const volunteer = members.find(member=>member.pickup==='group' || (members.length===1 && member.pickup==='self'));
  const subtotal = sum(lines.map(line=>line.amount));
  const fee = allocate(shop.fee, lines);
  const applicable = locked ? pricing.options.filter(option=>option.id===locked.offerId) : pricing.options;
  let chosen;
  for (const option of applicable) {
    const discount = subtotal + shop.fee - option.total;
    const waivedFee = option.offers.some(offer=>offer.type==='fee-waiver');
    // A conditional volunteer only qualifies if there is a fee share to cover.
    const runner = volunteer ?? (!waivedFee && members.length>1
      ? members.find((member,i)=>member.pickup==='subsidy' && fee[i]>0) : null);
    const discounts = waivedFee ? fee : allocate(discount, lines);
    const rows = members.map((member,i)=>{
      const subsidy = !waivedFee && members.length>1 && runner?.id===member.id && runner.pickup==='subsidy'
        ? fee[i] : 0;
      const pay = lines[i].amount + fee[i] - discounts[i] - subsidy;
      return {id:member.id,goods:baskets[i].goods,subtotal:lines[i].amount,discount:discounts[i],
        fee:fee[i],subsidy,pay,adjustment:member.preferred ? minutes(pickup)-minutes(member.preferred) : null};
    });
    if (rows.some((row,i)=>row.pay>members[i].budget)) continue;
    const total = sum(rows.map(row=>row.pay));
    if (!chosen || Number(!runner)<Number(!chosen.runner) ||
        (!!runner===!!chosen.runner && total<chosen.total)) chosen = {merchant:shop.id,shop:shop.name,point:shop.point,
      date:now.slice(0,10),pickup,runner:runner?.id??null,offerId:option.id,
      offers:option.offers.map(offer=>offer.name),rows,subtotal,discount,fee:shop.fee,
      subsidy:sum(rows.map(row=>row.subsidy)),total};
  }
  return chosen ? {order:chosen} : {reason:applicable.length ? 'budget' : 'offer'};
}

// Only terms accepted by the participants belong here. Baselines and ranking can
// change independently of a locked quote.
export const multiTerms = order => JSON.stringify(order, (key,value)=>
  ['solo','saving','version','confirmed','status'].includes(key) ? undefined : value);

export function verifyMultiOrder(order, members, merchants, now) {
  const shop = merchants.find(shop=>shop.id===order.merchant);
  if (!shop || order.date!==now.slice(0,10)) return 'time';
  if (members.some(member=>!member || missingMultiFields(member).length)) return 'requirements';
  const baskets = members.map((member,i)=>readBasket(member,shop,now,order.rows[i]));
  const failure = baskets.find(b=>b.reason);
  if (failure) return failure.reason;
  const {order:current,reason} = quote(members,baskets,shop,now,order);
  if (!current) return reason;
  return multiTerms(current)===multiTerms(order) ? null : 'terms';
}

function addBaselines(order, members, baskets, shop, now) {
  const rows = order.rows.map((row,i)=>{
    // Same basket and shop, a slot inside the person's actual window, valid minimum
    // and budget. A member unable to collect alone has no actionable baseline.
    const solo = quote([members[i]],[baskets[i]],shop,now).order;
    const comparable = solo?.runner ? solo.total : null;
    return {...row,solo:comparable,saving:comparable==null ? null : comparable-row.pay};
  });
  return {...order,rows,saving:rows.some(row=>row.saving==null) ? null : sum(rows.map(row=>row.saving))};
}

function score(orders) {
  return {total:sum(orders.map(o=>o.total)), pickups:orders.length,
    missingPickup:orders.filter(o=>!o.runner).length,
    shift:sum(orders.flatMap(o=>o.rows.map(row=>Math.abs(row.adjustment??0))))};
}
const compare = (a,b) => a.missingPickup-b.missingPickup ||
  (a.total+200*a.pickups)-(b.total+200*b.pickups) || a.shift-b.shift || a.pickups-b.pickups;

export function planMultiOrder(members, merchants, now, reserved=[]) {
  if (members.length>multiLimits.members) throw RangeError('Too many participants.');
  const complete = members.filter(member=>!missingMultiFields(member).length);
  const full = (1<<complete.length)-1;
  const constrained = new Set(complete.flatMap(m=>m.lines.map(line=>line.merchant).filter(Boolean)));
  const reservedUnits = new Map();
  for (const order of reserved) {
    for (const {item,qty} of quantities(order)) {
      const key=order.merchant+'/'+item;
      reservedUnits.set(key,(reservedUnits.get(key)??0)+qty);
    }
  }
  const shops = [...merchants].sort((a,b)=>Number(constrained.has(b.id))-Number(constrained.has(a.id)) ||
    a.id.localeCompare(b.id)).slice(0,multiLimits.shops).map(shop=>({...shop,items:shop.items.map(item=>
    item.stock==null ? item : {...item,stock:Math.max(0,item.stock-(reservedUnits.get(shop.id+'/'+item.id)??0))})}));
  const candidates = new Map();
  const conflicts = new Map(complete.map(m=>[m.id,new Set()]));
  const combinedConflicts = new Set();
  let quotes = 0, transitions = 0, pruned = merchants.length>shops.length;
  for (const shop of shops) {
    const baskets = complete.map(member=>readBasket(member,shop,now));
    for (let mask=1; mask<=full; mask++) {
      const subset = complete.filter((_,i)=>mask&(1<<i));
      const selection = baskets.filter((_,i)=>mask&(1<<i));
      const problem = selection.find(b=>b.reason);
      const {order,reason} = problem ?? quote(subset,selection,shop,now);
      quotes++;
      if (!order || !fitsMultiStock([...reserved,order],merchants)) {
        if (mask===full) combinedConflicts.add(reason??'stock');
        subset.forEach(member=>conflicts.get(member.id).add(reason??'stock'));
        continue;
      }
      if (!candidates.has(mask)) candidates.set(mask,[]);
      candidates.get(mask).push(addBaselines(order,subset,selection,shop,now));
    }
  }
  for (const orders of candidates.values()) {
    orders.sort((a,b)=>compare(score([a]),score([b])));
    if (orders.length>multiLimits.quotesPerSubset) pruned=true;
    orders.splice(multiLimits.quotesPerSubset);
  }

  // Each beam state tracks assigned people and shared inventory across all its
  // suborders. Unassigned people are carried as follow-ups, never charged.
  const states = new Map([[0,[{orders:[],lastBit:0,...score([])}]]]);
  for (let mask=0; mask<full; mask++) {
    const remaining = full ^ mask;
    for (let subset=remaining; subset; subset=(subset-1)&remaining) {
      for (const base of states.get(mask)??[]) {
        for (const order of candidates.get(subset)??[]) {
          // Canonical order of adding groups avoids duplicate partitions.
          const lastBit = subset & -subset;
          if (lastBit<=base.lastBit) continue;
          transitions++;
          const orders = [...base.orders,order];
          if (!fitsMultiStock([...reserved,...orders],merchants)) continue;
          const target = mask|subset;
          const beam = states.get(target)??[];
          beam.push({orders,lastBit,...score(orders)});
          beam.sort(compare);
          if (beam.length>multiLimits.beam) {
            // Keep a combined option even if the split quotes rank higher.
            const tail = beam.findLastIndex(entry=>beam.filter(other=>
              (other.pickups===1)===(entry.pickups===1)).length>1);
            beam.splice(tail,1);
            pruned=true;
          }
          states.set(target,beam);
        }
      }
    }
  }
  const best = new Map();
  for (const [mask,plans] of states) {
    for (const plan of plans) {
      if (!plan.orders.length) continue;
      const omitted = members.filter(m=>!plan.orders.some(o=>o.rows.some(r=>r.id===m.id)));
      const grouped = plan.orders.some(o=>o.rows.length>1);
      const kind = omitted.length ? 'partial' : members.length===1 ? 'solo' : grouped && plan.pickups===1 ? 'combined' : 'split';
      const {lastBit,...display} = plan;
      const proposal = {...display,kind,omitted:omitted.map(m=>m.id),
        saving:plan.orders.some(o=>o.saving==null) ? null : sum(plan.orders.map(o=>o.saving))};
      const prior = best.get(kind);
      if (!prior || omitted.length<prior.omitted.length ||
          (omitted.length===prior.omitted.length && compare(proposal,prior)<0)) best.set(kind,proposal);
    }
  }
  const proposals = [...best.values()].sort((a,b)=>a.omitted.length-b.omitted.length || compare(a,b));
  return {proposals,participants:members.length,missing:members.flatMap(m=>{
    const fields=missingMultiFields(m);
    return fields.length ? [{id:m.id,fields}] : [];
  }), combinedConflicts:complete.length===members.length ? [...combinedConflicts] : ['requirements'],
  conflicts:Object.fromEntries([...conflicts].map(([id,reasons])=>[id,[...reasons]])),
  search:{quotes,transitions,pruned,globalOptimal:false}};
}
