// Per-user, ephemeral status. No model text, tool args, credentials or order data.
const stages = new Set(['understanding','checking_stores','finding_partners','calculating_prices','comparing_alternatives','waiting_for_approval']);
const countKeys = {checking_stores:'checkedStores',comparing_alternatives:'comparedOptions'};
const idFor = (owner,id) => JSON.stringify([owner,id]);
const limit=256, ttl=120_000;

export function normalizeProgressSnapshot(raw) {
  const events=[];
  const seen=new Set();
  for (const item of Array.isArray(raw?.events) ? raw.events : []) {
    const stage=item?.stage, status=item?.status;
    if (!stages.has(stage)) continue;
    if (status==='waiting' && stage!=='waiting_for_approval') continue;
    if (status!=='waiting' && status!=='started' && status!=='done') continue;
    if (status!=='waiting' && stage==='waiting_for_approval') continue;
    const key=stage+':'+status;
    if (seen.has(key)) continue;
    seen.add(key);
    const countKey=countKeys[stage], count=item?.facts?.[countKey];
    events.push({
      stage,
      status,
      ...(status==='done'&&countKey&&Number.isSafeInteger(count)&&count>=0?{facts:{[countKey]:count}}:{}),
    });
  }
  return {active:raw?.active===true,events};
}

export function createExecutionRegistry(now=Date.now, options={}) {
  const onUpdate=typeof options?.onUpdate==='function'?options.onUpdate:null;
  const runs=new Map();
  const sweep=()=>{
    const current=now();
    for(const [key,run] of runs) {
      if((!run.active && current-run.finishedAt>=ttl) || (run.active && current-run.updatedAt>=ttl*5)) {
        runs.delete(key);
      }
    }
  };
  return {
    start(owner,id) {
      sweep();
      if(runs.size>=limit) {
        const old=[...runs].find(([,value])=>!value.active) ?? [...runs][0];
        if(old)runs.delete(old[0]);
      }
      const startedAt=now();
      const run={active:true,events:[],startedAt,updatedAt:startedAt}, commenced=new Set(), completed=new Set();
      if(runs.size<limit)runs.set(idFor(owner,id),run);
      const notify=()=>{
        if(!onUpdate)return;
        try{onUpdate(owner,id,{active:run.active,events:structuredClone(run.events),updatedAt:run.updatedAt});}catch{}
      };
      notify();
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
          run.updatedAt=now();
          notify();
        },
        events:()=>structuredClone(run.events),
        finish(){
          if(!run.active)return;
          run.active=false;
          run.finishedAt=now();
          run.updatedAt=run.finishedAt;
          notify();
        }
      };
    },
    view(owner,id) {
      sweep();
      const run=runs.get(idFor(owner,id));
      return {active:run?.active===true,events:structuredClone(run?.events??[])};
    }
  };
}
