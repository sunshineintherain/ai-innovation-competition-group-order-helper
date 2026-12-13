const numbers = {一:1,二:2,两:2,三:3,四:4,五:5,one:1,two:2,three:3,four:4,five:5,a:1};
export const emptyMultiMember = (name='')=>({
  name,lines:[],budget:null,earliest:null,latest:null,preferred:null,pickup:'unknown',point:null,
});

// Chat only hands off explicit participant clauses. The user reviews the draft
// in the structured editor before any requirements are saved.
export function intakeMultiOrder(text, english=false) {
  if (text.length>1000) return null;
  const source = text.normalize('NFKC');
  const parts = source.split(/[;\n]/).map(part=>part.trim());
  const self = /(?:^|[。.!?]\s*)(我(?!们)|I\b|me\s*[:：])/i;
  const peer = /^(?:(?:我(?:的)?)?室友|第[二三四五2-5]个人|(?:my )?roommate\b|(?:the )?(?:second|third|fourth|fifth) (?:person|member)\b|(?:member|person)\s*[2-5]\b)/i;
  const own = parts[0].match(self);
  if (!own || parts.length<2) return null;
  const others = parts.slice(1).filter(part=>peer.test(part));
  if (!others.length || others.length>4) return null;
  const members = [parts[0].slice(own.index+own[0].length), ...others].map((part,index)=>{
    const leading = part.match(peer)?.[0];
    const member = emptyMultiMember(index ? leading : english ? 'Me' : '我');
    const budget = part.match(/(?:预算(?:上限)?\s*(?:RM)?\s*|(?:budget|up to)\s*(?:of\s*)?(?:RM)?\s*|RM\s*)(\d{1,5}(?:\.\d{1,2})?)/i);
    if (budget) member.budget=Math.round(Number(budget[1])*100);
    const latest = part.match(/([01]\d|2[0-3]):([0-5]\d)\s*前|(?:by|until|before|最晚|(?:能|可以)等到)\s*([01]\d|2[0-3]):([0-5]\d)/i);
    if (latest) member.latest=latest[1] ? latest[1]+':'+latest[2] : latest[3]+':'+latest[4];
    const order = part.split(/[。.!?]/)[0];
    const unknown = /还没(?:有)?确定|没决定|undecided|not sure|haven.t decided/i.test(order);
    const sugarFree = /无糖|無糖|零糖|sugar[ -]free|unsweetened|zero sugar/i.test(order);
    const regular = /普通奶茶|经典奶茶|regular milk tea|classic milk tea/i.test(order);
    const count = order.match(/([一二两三四五]|\d{1,2})\s*(?:杯|份)|\b(one|two|three|four|five|a|\d{1,2})\s*(?:cups?\b|unsweetened\b|sugar[ -]free\b|regular milk teas?\b|classic milk teas?\b)/i);
    const qty = count ? numbers[count[1]??count[2]?.toLowerCase()] ?? Number(count[1]??count[2]) : 1;
    if (!unknown && (sugarFree || regular) && qty>=1 && qty<=20) {
      member.lines.push({match:sugarFree ? 'sugar-free' : 'regular-milk-tea',qty,merchant:null,item:null,
        sugarFree});
    }
    return member;
  });
  return {title:english ? 'Drink order' : '饮料拼单',members};
}
