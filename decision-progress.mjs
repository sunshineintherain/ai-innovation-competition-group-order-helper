// Per-user, ephemeral status. No model text, tool args, credentials or order data.
const stages = new Set(['understanding','checking_stores','finding_partners','calculating_prices','comparing_alternatives','waiting_for_approval']);
const countKeys = {checking_stores:'checkedStores',comparing_alternatives:'comparedOptions'};
const idFor = (owner,id) => JSON.stringify([owner,id]);
const limit=256, ttl=120_000;
export function createExecutionRegistry(now=Date.now) {
  const runs=new Map();
  const sweep=()=>{
    for(const [key,run] of runs) if(!run.active && now()-run.finishedAt>=ttl)runs.delete(key);
  };
  return {
    start(owner,id) {
      sweep();
      if(runs.size>=limit) {
        const old=[...runs].find(([,value])=>!value.active);
        if(old)runs.delete(old[0]);
      }
      const run={active:true,events:[]}, commenced=new Set(), completed=new Set();
      if(runs.size<limit)runs.set(idFor(owner,id),run);
      return {
        record(stage,status,facts) {
          if(!run.active||!stages.has(stage))return;
          if(status==='waiting') {
            if(stage!=='waiting_for_approval'||completed.has(stage))return;
            completed.add(stage);
          } else if(status==='started') {
            if(stage==='waiting_for_approval'||commenced.has(stage))return;
            commenced.add(stage);
          } else if(status==='done') {
            if(!commenced.has(stage)||completed.has(stage))return;
            completed.add(stage);
          } else return;
          const key=countKeys[stage],count=facts?.[key];
          run.events.push({stage,status,...(status==='done'&&key&&Number.isSafeInteger(count)&&count>=0?{facts:{[key]:count}}:{})});
        },
        events:()=>structuredClone(run.events),
        finish(){run.active=false;run.finishedAt=now();}
      };
    },
    view(owner,id) {
      sweep();
      const run=runs.get(idFor(owner,id));
      return {active:run?.active===true,events:structuredClone(run?.events??[])};
    }
  };
}
