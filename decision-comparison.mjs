const byText = (a,b) => String(a??'').localeCompare(String(b??''),'en');
const clockMinutes=t=>typeof t==='string'&&/^\d{2}:\d{2}$/.test(t)?Number(t.slice(0,2))*60+Number(t.slice(3)):null;
const sen=n=>Number.isSafeInteger(n)&&n>=0?n:null;
const rm=n=>'RM'+(n/100).toFixed(2);

export function decisionFacts(o,preferredTime=null){
  if(!o)return null;
  const joined=o.type==='join', soloPrice=o.soloFeasible===false||o.underMinimum?null:sen(o.soloPay);
  const groupPrice=joined?sen(o.pay):null;
  const savings=groupPrice!==null&&soloPrice!==null?soloPrice-groupPrice:null;
  const ideal=clockMinutes(preferredTime), actual=clockMinutes(o.time);
  const waitingMinutes=ideal!==null&&actual!==null?Math.max(0,actual-ideal):null;
  const matchingStatus=joined?'joinable':'waiting';
  const requiresApproval=o.matchStatus==='approval_required';
  const reasons=[];
  if(requiresApproval)reasons.push('Requires your approval before any requirements change.');
  if(o.mode==='demo')reasons.push('Demo data.');
  if(groupPrice!==null){
    if(savings>0)reasons.push('Saves '+rm(savings)+' versus the same basket ordered alone'+(waitingMinutes>0?', with '+waitingMinutes+' more minutes until pickup':(o.time===preferredTime?', without changing your preferred pickup time':''))+'.');
    else if(savings<0)reasons.push('Costs '+rm(-savings)+' more than ordering the same basket alone.');
    else if(savings===0)reasons.push('Costs the same as ordering the same basket alone.');
    else reasons.push('A compatible partner is available; this basket does not meet the minimum when ordered alone.');
  }else{
    reasons.push('No matched partner for this option.');
    if(o.underMinimum)reasons.push('This basket does not meet the solo order minimum.');
  }
  return {
    store:o.store,product:o.product,quantity:o.quantity,time:o.time,mode:o.mode,
    addons:(o.addons??[]).map(({item,name,qty})=>({item,name,qty})),
    soloPrice,groupPrice,savings,waitingMinutes,matchingStatus,requiresApproval,
    requirementsPreserved:[...(o.retained??[])],changesRequired:(o.changes??[]).map(c=>({...c})),
    reason:reasons.join(' '),
  };
}

function score(o){return (o.changes??[]).reduce((n,c)=>n+(c.allowed?1:10),0);}
function payable(o){return o.type!=='join'&&(o.underMinimum||o.soloFeasible===false)?Infinity:(sen(o.pay)??Infinity);}
export function compareOptions(rows,ranking='preserve'){
  const group=o=>o.type==='join'?0:1;
  const key=o=>JSON.stringify([o.mode,o.merchant,o.item,o.quantity,o.type,o.time,
    (o.addons??[]).map(a=>[a.item,a.qty]).sort((a,b)=>byText(a[0],b[0]))]);
  const price=(a,b)=>payable(a)===payable(b)?0:payable(a)<payable(b)?-1:1;
  const rank=(a,b)=> {
    // A training fixture never displaces a viable live option.
    const mode=Number(a.mode==='demo')-Number(b.mode==='demo');
    return mode||(ranking==='price' ? price(a,b)||score(a)-score(b)||group(a)-group(b)
      : ranking==='earliest' ? byText(a.time,b.time)||group(a)-group(b)||price(a,b)||score(a)-score(b)
      : ranking==='fast' ? group(a)-group(b)||byText(a.time,b.time)||score(a)-score(b)||price(a,b)
      : score(a)-score(b)||group(a)-group(b)||price(a,b))||byText(a.time,b.time)||byText(a.key,b.key);
  };
  const seen=new Set();
  return [...rows].sort(rank).filter(o=>{
    const k=key(o);
    if(seen.has(k))return false;
    seen.add(k);
    return true;
  });
}


// Preserve the rank winner, but prefer different stores, baskets or matching states
// for the backups. Pickup-time variants remain available when real alternatives are scarce.
export function shortlistOptions(ranked,limit=3){
  const family=o=>JSON.stringify([o.mode,o.merchant,o.item,o.quantity,o.type,
    (o.addons??[]).map(a=>[a.item,a.qty]).sort((a,b)=>byText(a[0],b[0]))]);
  const selected=[],familySeen=new Set();
  for(const row of ranked){
    const k=family(row);
    if(familySeen.has(k))continue;
    selected.push(row);familySeen.add(k);
    if(selected.length>=limit)return selected;
  }
  for(const row of ranked){
    if(selected.includes(row))continue;
    if(selected.some(o=>family(o)===family(row)&&o.pay===row.pay))continue;
    selected.push(row);
    if(selected.length>=limit)break;
  }
  return selected;
}
