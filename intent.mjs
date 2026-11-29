const normalize = s => s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
const has = (sentence, fragment) => sentence.includes(normalize(fragment));
export const aliases = 'Aster Birch Clover Dune Echo Fern Grove Hazel Iris Jade Kite Lark'.split(' ');
export const todayOnly = '当前只支持当天取餐。请修改原文中的日期，并重新确认当天的取餐时间。';
export function differentPickupDay(text, day) {
  if (typeof text !== 'string') return false;
  const line = text.normalize('NFKC').toLowerCase();
  const [,month,date] = day.split('-').map(Number);
  if (/\b(?:tomorrow|yesterday|next\s+(?:day|week|month|year|sunday|monday|tuesday|wednesday|thursday|friday|saturday)|in\s+\d+\s+days?)\b|明[天日早晚午]|后天|昨[天日]|隔天|次日|翌日|下[周星期礼个月]/u.test(line)) return true;
  for (const match of line.matchAll(/(?<!\d)(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})(?!\d)/g)) {
    const [,y,m,d] = match;
    if ([y,m.padStart(2,'0'),d.padStart(2,'0')].join('-') !== day) return true;
  }
  for (const match of line.matchAll(/(?<![\d./-])(\d{1,2})(?:月(\d{1,2})[日号]|\/(\d{1,2})(?![\d/]))/g)) {
    const [,first,chineseDay,slashMonth] = match;
    if (chineseDay ? Number(first)!==month || Number(chineseDay)!==date : Number(first)!==date || Number(slashMonth)!==month) return true;
  }
  const months = 'january february march april may june july august september october november december'.split(' ');
  const monthNames = months.map(name=>name.length===3?name:name.slice(0,3)+'(?:'+name.slice(3)+')?').join('|');
  const namedDate = new RegExp('\\b(?:(\\d{1,2})(?:st|nd|rd|th)?\\s+('+monthNames+')|('+monthNames+')\\s+(\\d{1,2})(?:st|nd|rd|th)?)(?:,?\\s+(\\d{4}))?\\b','g');
  for (const [,dayFirst,monthSecond,monthFirst,daySecond,year] of line.matchAll(namedDate)) {
    const namedMonth = months.findIndex(name=>name.startsWith(monthSecond ?? monthFirst)) + 1;
    if (namedMonth!==month || Number(dayFirst ?? daySecond)!==date || (year && year!==day.slice(0,4))) return true;
  }
  const weekday = new Date(day+'T00:00:00Z').getUTCDay();
  const english = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  for (const match of line.matchAll(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b|(?:周|星期|礼拜)([日天一二三四五六])/g)) {
    if ((match[1] ? english.indexOf(match[1]) : '日一二三四五六'.indexOf(match[2].replace('天','日'))) !== weekday) return true;
  }
  return false;
}
function extractLimits(text,fields){
  const amount='(?:rm\\s*|马币\\s*)?(\\d+(?:\\.\\d{1,2})?)(?:\\s*(?:rm|令吉|马币|元))?';
  const max='(?:预算(?:不超过|最多|为|是)?|不超过|最多|上限|至多|不多于|budget(?: of)?|up to|at most|max(?:imum)?(?: of)?|no more than|under)';
  const unit='(?:每(?:一)?份|per (?:portion|item|serving)|each)';
  const total='(?:整单|合计|总计|一共|总共|总|total)';
  const patterns=[
    ['minSaving','(?:至少(?:要)?(?:省下?|节省)|最低节省(?:金额)?(?:为)?|save at least|minimum savings?(?: of)?)\\s*'+amount],
    ['budgetPerItem',unit+'\\s*'+max+'\\s*'+amount],
    ['budgetPerItem',max+'\\s*'+amount+'\\s*'+unit],
    ['budgetTotal','(?:'+total+'\\s*)?'+max+'\\s*'+amount],
  ];
  let remainder=text;
  for(const [key,pattern] of patterns){
    remainder=remainder.replace(new RegExp(pattern,'gi'),(_,n)=>{
      fields[key]=Math.round(Number(n)*100);
      return ' ';
    });
  }
  return remainder;
}
export function localFields(text, merchants, now, selected) {
  const line = normalize(text);
  const fields = {};
  const menuLine=extractLimits(line,fields);
  const matches = merchants.filter(m => has(line,m.name));
  const from = line.match(/\bfrom\s+([a-z][^.!?,;]*?)(?:[.!?,;]|\s+(?:between|at|today|tomorrow)|$)/);
  const namesItem = item => has(line,item.name) || new RegExp('\\b'+item.id.replace(/[^a-z0-9-]/gi,'')+'\\b').test(line);
  const menuMatches = !selected && !matches.length && !from ? merchants.filter(m=>m.items.some(namesItem)) : [];
  const shop = matches.length === 1 ? matches[0] : matches.length || from ? null : merchants.find(m => m.id === selected) ||
    (merchants.length === 1 ? merchants[0] : menuMatches.length === 1 ? menuMatches[0] : null);
  if(shop) {
    fields.merchant = shop.id;
    const price = menuLine.match(/\brm\s*(\d+(?:\.\d{1,2})?)/);
    const named = shop.items.filter(namesItem);
    const candidates = named.length ? named : price ? shop.items.filter(i=>i.price===Math.round(Number(price[1])*100)) : [];
    if(candidates.length === 1 && (!price || candidates[0].price===Math.round(Number(price[1])*100))) fields.item = candidates[0].id;
    if(!/\b(?:at|from)\s+(?:the\s+)?[^.,]*\b(?:counter|gate|lobby|hall)\b/.test(line) || has(line,shop.point)) fields.point=shop.point;
  }
  const times=[...line.matchAll(/\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/g)].map(([,h,m,p])=>{
    let hour=Number(h);
    if(Number(m)>59 || hour>(p?12:23) || (p && hour===0)) return null;
    if(p) hour=hour%12+(p==='pm'?12:0);
    return String(hour).padStart(2,'0')+':'+m;
  });
  if(times.length===2 && times.every(Boolean)) [fields.earliest,fields.latest]=times;
  const day=line.match(/\b\d{4}-\d{2}-\d{2}\b/);
  if(day) fields.date=day[0];
  else if(/tomorrow|明天/.test(line)) fields.date=new Date(Date.parse(now.slice(0,10)+'T00:00:00Z')+86400000).toISOString().slice(0,10);
  else if(/today|今天/.test(line)) fields.date=now.slice(0,10);
  const qty=line.match(/\b(\d+|one|two|three|four|five)\s*(?:x\b|portions?\b|servings?\b|sets?\b|bowls?\b|lunch\b|rice\b|of\b)/);
  const chineseQty=line.match(/(\d+|[一二两三四五六七八九十]+)\s*(?:份|碗|套)(?!预算)/);
  const count=qty?.[1]||chineseQty?.[1];
  const digits={one:1,two:2,three:3,four:4,five:5,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9};
  if(count?.includes('十')){
    const [tens,ones]=count.split('十');
    fields.qty=(digits[tens]||1)*10+(digits[ones]||0);
  } else fields.qty=count ? (digits[count] || Number(count)) : 1;
  const saving=line.match(/(?:save at least|minimum saving(?:s)?(?: of)?)\s*rm\s*(\d+(?:\.\d{1,2})?)/);
  if(saving) fields.minSaving=Math.round(Number(saving[1])*100);
  return fields;
}
export async function interpret({text,merchant},state,model) {
  if(typeof text !== 'string' || !text.trim() || text.length>700) throw Error('Enter a fictional lunch request of 1 to 700 characters.');
  let fields=localFields(text,state.merchants,state.now,merchant);
  let mode='Local English parser';
  if(model){
    try {
      const catalog=state.merchants.map(({id,name,point,items})=>({id,name,point,items}));
      const response=await fetch('http://127.0.0.1:11434/api/generate',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(6000),body:JSON.stringify({model,stream:false,format:'json',prompt:'Extract only explicitly stated pickup intent fields as JSON. Use merchant and item IDs. Omit unknowns. Keys: merchant,item,qty,point,date,earliest,latest,minSaving (integer sen). Time HH:mm in Malaysia. Today '+state.now.slice(0,10)+'. Catalog '+JSON.stringify(catalog)+'\nStudent input: '+text})});
      if(!response.ok) throw Error();
      const parsed=JSON.parse((await response.json()).response);
      const clean=Object.fromEntries(Object.entries(parsed).filter(([k,v])=>['merchant','item','qty','point','date','earliest','latest','minSaving'].includes(k)&&['string','number'].includes(typeof v)));
      fields={...fields,...clean};
      mode='Local model · '+model;
    } catch {mode='Model unavailable · local English parser';}
  }
  const shop=state.merchants.find(m=>m.id===fields.merchant);
  if(!shop) delete fields.merchant;
  if(!shop?.items.some(i=>i.id===fields.item)) delete fields.item;
  if(fields.point!==shop?.point) delete fields.point;
  const prompts={merchant:'Which merchant?',item:'Which menu item?',date:'Which pickup date?',earliest:'When can you first collect?',latest:'When must you leave?',point:'Which listed public pickup point works for you?'};
  return {fields,questions:Object.keys(prompts).filter(k=>!fields[k]).map(k=>prompts[k]),mode};
}
