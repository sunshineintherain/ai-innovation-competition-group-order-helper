import {competitionAPI} from '../competition-api.mjs';

function database(db){
  return {
    get(id,now){
      return db.prepare('SELECT payload,revision,expires FROM competition_spaces WHERE id=? AND expires>?').bind(id,now).first();
    },
    async save(id,payload,revision,expires,now){
      if(!revision)await db.prepare('DELETE FROM competition_spaces WHERE expires<=?').bind(now).run();
      const result=revision
        ? await db.prepare('UPDATE competition_spaces SET payload=?,revision=revision+1 WHERE id=? AND revision=? AND expires>?').bind(payload,id,revision,now).run()
        : await db.prepare('INSERT INTO competition_spaces SELECT ?,?,1,? WHERE (SELECT count(*) FROM competition_spaces)<100').bind(id,payload,expires).run();
      return result.meta.changes===1;
    }
  };
}

// Invoke before the existing application's authentication middleware.
export async function competitionRoute(request,env){
  const url=new URL(request.url);
  if(url.pathname==='/api/competition')return competitionAPI(request,database(env.DB));
  if(['/competition','/demo','/admin-demo'].includes(url.pathname)){
    url.pathname=url.pathname==='/admin-demo'?'/index.html':'/competition.html';
  }else if(!['/competition.mjs','/competition.css'].includes(url.pathname))return null;
  return env.ASSETS.fetch(new Request(url,request));
}
