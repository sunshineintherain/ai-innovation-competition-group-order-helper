const frame=document.querySelector('#frame'),prev=document.querySelector('#prev'),next=document.querySelector('#next'),step=document.querySelector('#step');
const make=(tag,text,parent=frame)=>{const el=document.createElement(tag);el.textContent=text??'';parent.append(el);return el;};
const money=value=>Number.isInteger(value)?'RM'+(value/100).toFixed(2):'Not available';
const labels={budget:'Budget',time:'Preferred pickup',deadline:'Latest pickup',earliest:'Earliest pickup',merchant:'Preferred store',product:'Product',quantity:'Quantity',acceptAddons:'Add-ons'};
const stage={understanding:'Understood request',checking_stores:'Checked available stores',finding_partners:'Looked for compatible partners',calculating_prices:'Calculated prices',comparing_alternatives:'Compared alternatives',waiting_for_approval:'Waiting for your approval'};
const pick=c=>!c?'No feasible option':[
  c.store,c.product+' × '+c.quantity,c.time,'Solo: '+money(c.soloPrice),'Group: '+money(c.groupPrice),
  c.matchingStatus==='joinable'?'Compatible demo partner':'No matched demo partner',
].join(' · ');
let index=0;
try{
  const result=await fetch('./scenario.json');
  if(!result.ok)throw Error('Replay data missing');
  const rows=await result.json();
  function draw(){
    const x=rows[index];
    frame.replaceChildren();
    step.textContent=(index+1)+' / '+rows.length;
    prev.disabled=index===0;next.disabled=index===rows.length-1;
    const dialogue=make('section',null);dialogue.className='panel';
    make('h2',x.event,dialogue);make('p',x.input,dialogue);
    if(!x.input.startsWith('['))make('p',x.reply,dialogue);
    if(x.whatIf){make('h3','What-if snapshot',dialogue);make('p','Before: '+pick(x.whatIf.before),dialogue);make('p','After: '+pick(x.whatIf.after),dialogue);}
    else for(const [i,c] of (x.comparison??[]).entries()){
      const card=make('article',null,dialogue);
      make('h3',i===0?'Top option':'Alternative '+i,card);make('p',pick(c),card);make('p',c.reason,card);
    }
    const facts=make('section',null);facts.className='panel';
    make('h2','My Requirements',facts);
    const defs=make('dl',null,facts);
    for(const [k,c] of Object.entries(x.requirements)){
      const value=k==='budget'?money(c.value):k==='acceptAddons'?(c.value?'Allowed':'Declined'):c.value;
      make('dt',labels[k]??k,defs);make('dd',(c.exclusive?'Before ':'')+value+
        ' · '+({hard:'Required',soft:'Flexible',unconfirmed:'Needs clarification'}[c.level]??''),defs);
    }
    make('p','Recorded rejections: '+x.rejectionCount,facts);
    if(!x.input.startsWith('[')){
      make('h3','Recorded execution',facts);
      const list=make('ul',null,facts);
      for(const e of x.execution){
        if(e.status==='started'||!stage[e.stage])continue;
        const count=e.facts?.checkedStores??e.facts?.comparedOptions;
        make('li',stage[e.stage]+(count==null?'':': '+count),list);
      }
    }
    const caption=make('p','Order writes by the assistant: '+x.orderWrites,facts);caption.className='caption';
  }
  prev.addEventListener('click',()=>{if(index>0){index--;draw();}});
  next.addEventListener('click',()=>{if(index+1<rows.length){index++;draw();}});
  draw();
}catch{make('p','Replay unavailable. Build the demo and serve the output directory over local HTTP.');}
