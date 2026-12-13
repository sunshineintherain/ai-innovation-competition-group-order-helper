import {readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs';
import {Readable} from 'node:stream';
import {competitionAPI} from './competition-api.mjs';

export function competitionHandler(file){
  const rows=new Map(existsSync(file)?JSON.parse(readFileSync(file,'utf8')):[]);
  function persist(){
    writeFileSync(file+'.tmp',JSON.stringify([...rows]),{mode:0o600});
    renameSync(file+'.tmp',file);
  }
  function prune(now){
    for(const [key,row] of rows)if(row.expires<=now)rows.delete(key);
  }
  setInterval(()=>{const n=rows.size;prune(Date.now());if(n!==rows.size)persist()},60000).unref();
  const store={
    get(id,now){const row=rows.get(id);return row?.expires>now?row:null},
    save(id,payload,revision,expires,now){
      prune(now);
      if(rows.get(id)?.revision!==revision || (!revision&&rows.size>=100))return false;
      rows.set(id,{payload,expires,revision:(revision??0)+1});
      persist();
      return true;
    }
  };
  return async(req,res)=>{
    const request=new Request('http://'+req.headers.host+'/api/competition',{
      method:req.method,headers:req.headers,...(req.method==='POST'?{body:Readable.toWeb(req),duplex:'half'}:{})
    });
    const response=await competitionAPI(request,store);
    res.writeHead(response.status,Object.fromEntries(response.headers));
    res.end(await response.text());
  };
}
