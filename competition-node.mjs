import {readFileSync,writeFileSync,renameSync,existsSync,unlinkSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import {competitionAPI} from './competition-api.mjs';

const DEFAULT_MAX_SPACES = 100;

function parseMaxSpaces(value){
  const parsed=Number(value);
  return Number.isInteger(parsed)&&parsed>=1&&parsed<=10000?parsed:DEFAULT_MAX_SPACES;
}

export function competitionHandler(file,options={}){
  const maxSpaces=parseMaxSpaces(options.maxSpaces??process.env.COMPETITION_MAX_SPACES);
  let initialEntries=[];
  if(existsSync(file)){
    try{
      const parsed=JSON.parse(readFileSync(file,'utf8'));
      if(Array.isArray(parsed)) initialEntries=parsed;
    }catch{
      console.error('Could not read local competition workspace cache; starting with an empty cache.');
    }
  }
  const rows=new Map(initialEntries);
  function persist(){
    const tmp=file+'.'+randomUUID()+'.tmp';
    try{
      writeFileSync(tmp,JSON.stringify([...rows]),{mode:0o600});
      renameSync(tmp,file);
    }catch(error){
      try{unlinkSync(tmp);}catch{}
      throw error;
    }
  }
  function prune(now){
    for(const [key,row] of rows)if(row.expires<=now)rows.delete(key);
  }
  setInterval(()=>{
    try{
      const n=rows.size;
      prune(Date.now());
      if(n!==rows.size)persist();
    }catch{
      console.error('Could not prune local competition workspace cache.');
    }
  },60000).unref();
  const store={
    get(id,now){const row=rows.get(id);return row?.expires>now?row:null},
    prune(now){
      const n=rows.size;
      prune(now);
      if(n!==rows.size)persist();
    },
    save(id,payload,revision,expires,now){
      prune(now);
      const previous=rows.get(id);
      if(previous?.revision!==revision || (!revision&&rows.size>=maxSpaces))return false;
      rows.set(id,{payload,expires,revision:(revision??0)+1});
      try{
        persist();
      }catch(error){
        if(previous)rows.set(id,previous);
        else rows.delete(id);
        throw error;
      }
      return true;
    }
  };
  return async(req,res)=>{
    const request=new Request('http://'+req.headers.host+'/api/competition',{
      method:req.method,headers:req.headers,...(req.method==='POST'?{body:Readable.toWeb(req),duplex:'half'}:{})
    });
    const response=await competitionAPI(request,store,{maxSpaces,step:options.step});
    res.writeHead(response.status,Object.fromEntries(response.headers));
    res.end(await response.text());
  };
}
